import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractReadableTextFromHtml,
  isBlockedHostname,
  isBlockedIp,
  resolveAndValidateHost,
  SafeFetchError,
  safeFetchPublicPage,
  validatePublicUrl,
  type DnsLookupFn,
  type SingleHopFn,
} from "./safe-fetch.ts";

describe("isBlockedIp", () => {
  it("blocks cloud metadata, loopback, private, CGNAT, multicast, unspecified, and IPv6 ULA/link-local", () => {
    const blocked = [
      "169.254.169.254",
      "169.254.0.1",
      "127.0.0.1",
      "127.255.255.254",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.0.1",
      "192.168.1.42",
      "100.64.0.1",
      "100.127.255.254",
      "0.0.0.0",
      "0.1.2.3",
      "224.0.0.1",
      "255.255.255.255",
      "::1",
      "[::1]",
      "::",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "fe80::1%eth0",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:10.0.0.5",
      "::ffff:7f00:1",
      "64:ff9b::169.254.169.254",
      "not-an-ip",
    ];
    for (const ip of blocked) {
      assert.equal(isBlockedIp(ip), true, `Expected IP to be blocked: ${ip}`);
    }
  });

  it("allows genuinely public IPv4 and IPv6 addresses", () => {
    const allowed = [
      "93.184.216.34",
      "8.8.8.8",
      "1.1.1.1",
      "172.15.255.255",
      "172.32.0.1",
      "100.63.255.255",
      "100.128.0.1",
      "2606:4700:4700::1111",
      "2001:4860:4860::8888",
    ];
    for (const ip of allowed) {
      assert.equal(isBlockedIp(ip), false, `Expected public IP to be allowed: ${ip}`);
    }
  });
});

describe("validatePublicUrl & hostname guard", () => {
  it("blocks metadata, localhost, hex IP, decimal IP, octal IP, IPv6 loopback, non-80/443 ports, credentials, and non-http schemes", () => {
    const badUrls = [
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "https://[::1]/secret",
      "http://0x7f000001/",
      "http://2130706433/",
      "http://0177.0.0.1/",
      "http://localhost/admin",
      "https://sub.localhost/test",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://metadata/computeMetadata/v1/",
      "file:///etc/passwd",
      "ftp://example.com/job.txt",
      "javascript:alert(1)",
      "https://user:pass@example.com/jobs",
      "https://example.com:8080/jobs",
      "http://example.com:443/jobs",
      "https://example.com:80/jobs",
    ];
    for (const u of badUrls) {
      assert.throws(
        () => validatePublicUrl(u),
        SafeFetchError,
        `Expected URL to be rejected: ${u}`
      );
    }

    assert.equal(isBlockedHostname("metadata.google.internal."), true);
    assert.equal(isBlockedHostname("metadata"), true);
    assert.equal(isBlockedHostname("localhost"), true);
  });

  it("allows valid public http/https URLs on default ports", () => {
    assert.equal(
      validatePublicUrl("https://job-boards.greenhouse.io/gusto/jobs/8415853").hostname,
      "job-boards.greenhouse.io"
    );
    assert.equal(
      validatePublicUrl("https://example.com:443/careers").hostname,
      "example.com"
    );
    assert.equal(
      validatePublicUrl("http://example.com:80/careers").hostname,
      "example.com"
    );
  });
});

describe("resolveAndValidateHost & redirect SSRF guard", () => {
  it("rejects if ANY resolved DNS record is private/loopback/metadata", async () => {
    const mixedDns: DnsLookupFn = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];
    await assert.rejects(
      () => resolveAndValidateHost("dual-record.example.com", mixedDns),
      (err: unknown) => err instanceof SafeFetchError && err.code === "BLOCKED_IP"
    );
  });

  it("blocks a redirect from a public host to a private/metadata IP", async () => {
    const fakeDns: DnsLookupFn = async (host) => {
      if (host === "public.example.com") {
        return [{ address: "93.184.216.34", family: 4 }];
      }
      if (host === "rebind-target.example.com") {
        return [{ address: "10.0.0.12", family: 4 }];
      }
      throw new Error(`Unexpected DNS lookup: ${host}`);
    };

    // Case A: redirect directly to 169.254.169.254
    const hopToMetadata: SingleHopFn = async () => ({
      statusCode: 302,
      headers: { location: "http://169.254.169.254/latest/meta-data/" },
      body: "",
    });
    await assert.rejects(
      () =>
        safeFetchPublicPage("https://public.example.com/job", {
          lookupFn: fakeDns,
          singleHopFn: hopToMetadata,
        }),
      (err: unknown) => err instanceof SafeFetchError && err.code === "BLOCKED_IP"
    );

    // Case B: redirect to a hostname whose DNS resolves to private 10.0.0.12
    const hopToPrivateHost: SingleHopFn = async () => ({
      statusCode: 301,
      headers: { location: "https://rebind-target.example.com/internal" },
      body: "",
    });
    await assert.rejects(
      () =>
        safeFetchPublicPage("https://public.example.com/job", {
          lookupFn: fakeDns,
          singleHopFn: hopToPrivateHost,
        }),
      (err: unknown) => err instanceof SafeFetchError && err.code === "BLOCKED_IP"
    );
  });

  it("enforces max 3 redirects and allows valid public redirect chains", async () => {
    const fakeDns: DnsLookupFn = async () => [
      { address: "93.184.216.34", family: 4 },
    ];

    let hopCount = 0;
    const infiniteRedirect: SingleHopFn = async () => {
      hopCount += 1;
      return {
        statusCode: 302,
        headers: { location: `https://public.example.com/hop-${hopCount}` },
        body: "",
      };
    };
    await assert.rejects(
      () =>
        safeFetchPublicPage("https://public.example.com/start", {
          lookupFn: fakeDns,
          singleHopFn: infiniteRedirect,
        }),
      (err: unknown) =>
        err instanceof SafeFetchError && err.code === "TOO_MANY_REDIRECTS"
    );

    let seenPinnedIp = "";
    const validHop: SingleHopFn = async ({ url, pinned }) => {
      seenPinnedIp = pinned.address;
      if (url.pathname === "/start") {
        return {
          statusCode: 302,
          headers: { location: "/final-job" },
          body: "",
        };
      }
      return {
        statusCode: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        body: "<html><body><nav>Skip me</nav><main><h1>Software Engineer</h1><p>Build reliable systems.</p></main><script>alert(1)</script></body></html>",
      };
    };

    const res = await safeFetchPublicPage("https://public.example.com/start", {
      lookupFn: fakeDns,
      singleHopFn: validHop,
    });
    assert.equal(seenPinnedIp, "93.184.216.34");
    assert.equal(res.finalUrl, "https://public.example.com/final-job");
    const text = extractReadableTextFromHtml(res.body, res.contentType);
    assert.ok(text.includes("Software Engineer"));
    assert.ok(!text.includes("Skip me"));
    assert.ok(!text.includes("alert(1)"));
  });
});
