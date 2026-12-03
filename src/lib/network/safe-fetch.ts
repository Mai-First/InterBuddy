import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import * as cheerio from "cheerio";

export const SAFE_FETCH_TIMEOUT_MS = 8000;
export const SAFE_FETCH_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const SAFE_FETCH_MAX_REDIRECTS = 3;

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const ALLOWED_CONTENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "text/plain",
]);

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
]);

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type SafeFetchErrorCode =
  | "INVALID_URL"
  | "BLOCKED_HOST"
  | "BLOCKED_IP"
  | "TOO_MANY_REDIRECTS"
  | "UNSUPPORTED_CONTENT_TYPE"
  | "BODY_TOO_LARGE"
  | "TIMEOUT"
  | "HTTP_ERROR"
  | "NETWORK_ERROR";

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;
  readonly statusCode?: number;

  constructor(code: SafeFetchErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "SafeFetchError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface DnsRecord {
  address: string;
  family: 4 | 6;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsRecord[]>;

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return null;
  const parts = ip.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return null;
  }
  return [parts[0], parts[1], parts[2], parts[3]];
}

function isBlockedIpv4Octets(a: number, b: number, c: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  return false;
}

function parseIpv6Hextets(rawIp: string): number[] | null {
  const ip = rawIp.split("%")[0].toLowerCase();
  if (!ip.includes(":")) return null;

  // Handle embedded dotted IPv4 tail (e.g., ::ffff:127.0.0.1 or ::ffff:169.254.169.254)
  let normalized = ip;
  const lastColon = ip.lastIndexOf(":");
  const tail = ip.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4Octets(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    normalized = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const doubleColonParts = normalized.split("::");
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":")
      : [];

  if (doubleColonParts.length === 1 && left.length !== 8) return null;
  if (doubleColonParts.length === 2 && left.length + right.length >= 8) return null;

  const missing = 8 - (left.length + right.length);
  const fullParts =
    doubleColonParts.length === 2
      ? [...left, ...Array<string>(missing).fill("0"), ...right]
      : left;

  if (fullParts.length !== 8) return null;
  const hextets: number[] = [];
  for (const part of fullParts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    hextets.push(Number.parseInt(part, 16));
  }
  return hextets;
}

/**
 * Returns true if the IP address is non-public (private, loopback, link-local,
 * CGNAT, multicast, unspecified, ULA, IPv4-mapped/NAT64 of a blocked IPv4, or invalid).
 */
export function isBlockedIp(rawIp: string): boolean {
  const cleaned = rawIp.trim().replace(/^\[/, "").replace(/\]$/, "");
  if (!cleaned) return true;

  const v4 = parseIpv4Octets(cleaned);
  if (v4) {
    return isBlockedIpv4Octets(v4[0], v4[1], v4[2]);
  }

  const h = parseIpv6Hextets(cleaned);
  if (!h) return true; // Fail closed on unparseable IP strings

  const allZero = h.every((x) => x === 0);
  if (allZero) return true; // ::/128 unspecified

  const isLoopback = h.slice(0, 7).every((x) => x === 0) && h[7] === 1;
  if (isLoopback) return true; // ::1/128 loopback

  // IPv4-mapped IPv6 (::ffff:0:0/96)
  const isIpv4Mapped =
    h[0] === 0 &&
    h[1] === 0 &&
    h[2] === 0 &&
    h[3] === 0 &&
    h[4] === 0 &&
    h[5] === 0xffff;
  if (isIpv4Mapped) {
    const a = (h[6] >> 8) & 0xff;
    const b = h[6] & 0xff;
    const c = (h[7] >> 8) & 0xff;
    return isBlockedIpv4Octets(a, b, c);
  }

  // IPv4-translated (::ffff:0:0:0/96) or NAT64 well-known/local prefix (64:ff9b::/96, 64:ff9b:1::/48)
  const isIpv4Translated =
    h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0;
  const isNat64 =
    h[0] === 0x0064 &&
    h[1] === 0xff9b &&
    ((h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) || h[2] === 1);
  if (isIpv4Translated || isNat64) {
    const a = (h[6] >> 8) & 0xff;
    const b = h[6] & 0xff;
    const c = (h[7] >> 8) & 0xff;
    return isBlockedIpv4Octets(a, b, c);
  }

  if ((h[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((h[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((h[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 deprecated site-local
  if ((h[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true; // 100::/64 discard
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true; // 2001:db8::/32 documentation

  return false;
}

export function isBlockedHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/\.+$/, "");
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  return false;
}

/**
 * Validates URL syntax, scheme (http/https), port (80/443 only), no credentials,
 * blocked hostnames, and IP literal blocks (including hex/decimal/IPv6 forms
 * canonicalized by WHATWG URL).
 */
export function validatePublicUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SafeFetchError("INVALID_URL", "Invalid URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SafeFetchError(
      "INVALID_URL",
      "Only http:// and https:// URLs are allowed."
    );
  }

  if (parsed.username || parsed.password) {
    throw new SafeFetchError(
      "INVALID_URL",
      "Credentials are not allowed in URLs."
    );
  }

  if (parsed.port) {
    const allowedPort = parsed.protocol === "https:" ? "443" : "80";
    if (parsed.port !== allowedPort) {
      throw new SafeFetchError(
        "INVALID_URL",
        "Only default ports 80 (http) and 443 (https) are allowed."
      );
    }
  }

  const cleanHost = parsed.hostname.replace(/^\[/, "").replace(/\]$/, "");
  if (isBlockedHostname(cleanHost)) {
    throw new SafeFetchError(
      "BLOCKED_HOST",
      `Blocked hostname: ${cleanHost}`
    );
  }

  if (net.isIP(cleanHost) !== 0 && isBlockedIp(cleanHost)) {
    throw new SafeFetchError("BLOCKED_IP", `Blocked IP address: ${cleanHost}`);
  }

  return parsed;
}

const defaultDnsLookup: DnsLookupFn = async (hostname: string) => {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records
    .filter((r) => r.family === 4 || r.family === 6)
    .map((r) => ({ address: r.address, family: r.family as 4 | 6 }));
};

/**
 * Resolves DNS and rejects if ANY resolved record is a non-public IP address.
 * Returns a single validated record to pin for the socket connection.
 */
export async function resolveAndValidateHost(
  hostname: string,
  lookupFn: DnsLookupFn = defaultDnsLookup
): Promise<DnsRecord> {
  const cleanHost = hostname.replace(/^\[/, "").replace(/\]$/, "");
  if (isBlockedHostname(cleanHost)) {
    throw new SafeFetchError("BLOCKED_HOST", `Blocked hostname: ${cleanHost}`);
  }

  const ipFamily = net.isIP(cleanHost);
  if (ipFamily === 4 || ipFamily === 6) {
    if (isBlockedIp(cleanHost)) {
      throw new SafeFetchError("BLOCKED_IP", `Blocked IP address: ${cleanHost}`);
    }
    return { address: cleanHost, family: ipFamily };
  }

  let records: DnsRecord[];
  try {
    records = await lookupFn(cleanHost);
  } catch (err) {
    throw new SafeFetchError(
      "NETWORK_ERROR",
      `DNS lookup failed for ${cleanHost}: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!records || records.length === 0) {
    throw new SafeFetchError(
      "NETWORK_ERROR",
      `DNS lookup returned no addresses for ${cleanHost}`
    );
  }

  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new SafeFetchError(
        "BLOCKED_IP",
        `DNS resolved to a blocked IP address (${rec.address}) for ${cleanHost}`
      );
    }
  }

  // Prefer IPv4 when both A and AAAA exist for reliable outbound connectivity.
  return records.find((r) => r.family === 4) ?? records[0];
}

export interface SafeFetchResult {
  finalUrl: string;
  statusCode: number;
  contentType: string;
  body: string;
}

export type SingleHopFn = (params: {
  url: URL;
  pinned: DnsRecord;
  signal: AbortSignal;
  maxBytes: number;
}) => Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}>;

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  lookupFn?: DnsLookupFn;
  singleHopFn?: SingleHopFn;
}

function requestSingleHop(params: {
  url: URL;
  pinned: DnsRecord;
  signal: AbortSignal;
  maxBytes: number;
}): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}> {
  const { url, pinned, signal, maxBytes } = params;

  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new SafeFetchError("TIMEOUT", "Request timed out."));
      return;
    }

    const isHttps = url.protocol === "https:";
    const transport = isHttps ? https : http;
    const port = url.port ? Number.parseInt(url.port, 10) : isHttps ? 443 : 80;

    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      fn();
    };

    const reqOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      headers: {
        Host: url.host,
        "User-Agent": BROWSER_USER_AGENT,
        Accept:
          "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "gzip, deflate, br",
        Connection: "close",
      },
      // Pin the exact validated IP so DNS rebinding cannot swap it after validation.
      // Node 20+ autoSelectFamily passes { all: true }, expecting an array of { address, family }.
      lookup: (_hostname, options, callback) => {
        if (options && typeof options === "object" && options.all) {
          (
            callback as unknown as (
              err: NodeJS.ErrnoException | null,
              addresses: Array<{ address: string; family: number }>
            ) => void
          )(null, [{ address: pinned.address, family: pinned.family }]);
          return;
        }
        callback(null, pinned.address, pinned.family);
      },
      ...(isHttps ? { servername: url.hostname } : {}),
    };

    const req = transport.request(reqOptions, (res) => {
      const statusCode = res.statusCode ?? 0;

      // For redirects, discard body immediately and return headers to the redirect loop.
      if (REDIRECT_STATUSES.has(statusCode)) {
        res.resume();
        done(() => resolve({ statusCode, headers: res.headers, body: "" }));
        return;
      }

      if (statusCode < 200 || statusCode >= 300) {
        res.resume();
        done(() =>
          reject(
            new SafeFetchError(
              "HTTP_ERROR",
              `Remote server returned HTTP ${statusCode}`,
              statusCode
            )
          )
        );
        return;
      }

      const rawCt = String(res.headers["content-type"] ?? "");
      const mediaType = rawCt.split(";")[0].trim().toLowerCase();
      if (!ALLOWED_CONTENT_TYPES.has(mediaType)) {
        res.destroy();
        done(() =>
          reject(
            new SafeFetchError(
              "UNSUPPORTED_CONTENT_TYPE",
              `Unsupported content-type: ${mediaType || "(none)"}`,
              statusCode
            )
          )
        );
        return;
      }

      // Check Content-Length upfront when provided
      const contentLengthHeader = res.headers["content-length"];
      if (contentLengthHeader) {
        const declared = Number.parseInt(String(contentLengthHeader), 10);
        if (Number.isFinite(declared) && declared > maxBytes) {
          res.destroy();
          done(() =>
            reject(
              new SafeFetchError(
                "BODY_TOO_LARGE",
                `Response body exceeds ${maxBytes} bytes.`
              )
            )
          );
          return;
        }
      }

      const encoding = String(res.headers["content-encoding"] ?? "")
        .trim()
        .toLowerCase();

      let wireBytes = 0;
      res.on("data", (chunk: Buffer) => {
        wireBytes += chunk.length;
        if (wireBytes > maxBytes) {
          res.destroy();
          done(() =>
            reject(
              new SafeFetchError(
                "BODY_TOO_LARGE",
                `Response exceeded ${maxBytes} bytes.`
              )
            )
          );
        }
      });

      let stream: NodeJS.ReadableStream = res;
      if (encoding === "gzip") {
        const gunzip = zlib.createGunzip();
        res.pipe(gunzip);
        stream = gunzip;
      } else if (encoding === "deflate") {
        const inflate = zlib.createInflate();
        res.pipe(inflate);
        stream = inflate;
      } else if (encoding === "br") {
        const brotli = zlib.createBrotliDecompress();
        res.pipe(brotli);
        stream = brotli;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;

      stream.on("data", (chunk: Buffer | string) => {
        const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        totalBytes += buf.length;
        if (totalBytes > maxBytes) {
          res.destroy();
          done(() =>
            reject(
              new SafeFetchError(
                "BODY_TOO_LARGE",
                `Decoded response exceeded ${maxBytes} bytes.`
              )
            )
          );
          return;
        }
        chunks.push(buf);
      });

      stream.on("end", () => {
        done(() =>
          resolve({
            statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf-8"),
          })
        );
      });

      stream.on("error", (err: Error) => {
        done(() =>
          reject(
            new SafeFetchError("NETWORK_ERROR", `Stream error: ${err.message}`)
          )
        );
      });
    });

    const onAbort = () => {
      req.destroy();
      done(() => reject(new SafeFetchError("TIMEOUT", "Request timed out.")));
    };

    signal.addEventListener("abort", onAbort, { once: true });

    req.on("error", (err: Error) => {
      done(() =>
        reject(
          new SafeFetchError("NETWORK_ERROR", `Request error: ${err.message}`)
        )
      );
    });

    req.end();
  });
}

/**
 * Fetches a public web page with strict SSRF protection:
 * - http/https only, ports 80/443 only, no URL credentials
 * - DNS resolved and every returned IP validated against private/reserved/metadata ranges
 * - Socket pinned to validated IP (prevents DNS rebinding)
 * - Manual redirects (max 3 hops) re-validating every hop
 * - 8s total timeout, 2 MB body limit, HTML/XHTML/plain-text Content-Type only
 */
export async function safeFetchPublicPage(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? SAFE_FETCH_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? SAFE_FETCH_MAX_REDIRECTS;
  const lookupFn = options.lookupFn ?? defaultDnsLookup;
  const singleHopFn = options.singleHopFn ?? requestSingleHop;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = rawUrl;
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const parsed = validatePublicUrl(currentUrl);
      const pinned = await resolveAndValidateHost(parsed.hostname, lookupFn);

      const res = await singleHopFn({
        url: parsed,
        pinned,
        signal: controller.signal,
        maxBytes,
      });

      if (REDIRECT_STATUSES.has(res.statusCode)) {
        const location = res.headers.location;
        if (!location || typeof location !== "string") {
          throw new SafeFetchError(
            "HTTP_ERROR",
            `Redirect (${res.statusCode}) missing Location header.`,
            res.statusCode
          );
        }
        if (hop >= maxRedirects) {
          throw new SafeFetchError(
            "TOO_MANY_REDIRECTS",
            `Exceeded maximum of ${maxRedirects} redirects.`
          );
        }
        currentUrl = new URL(location, parsed).toString();
        continue;
      }

      const mediaType = String(res.headers["content-type"] ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase();

      return {
        finalUrl: parsed.toString(),
        statusCode: res.statusCode,
        contentType: mediaType,
        body: res.body,
      };
    }

    throw new SafeFetchError(
      "TOO_MANY_REDIRECTS",
      `Exceeded maximum of ${maxRedirects} redirects.`
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Strips scripts, styles, navigation, headers/footers, and forms from HTML
 * and converts the remaining page content into clean plain text.
 */
export function extractReadableTextFromHtml(
  body: string,
  contentType: string
): string {
  if (contentType === "text/plain") {
    return body.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  const $ = cheerio.load(body);
  $(
    "script, style, noscript, iframe, svg, canvas, template, nav, header, footer, aside, form, [aria-hidden='true']"
  ).remove();

  // Preserve clean line boundaries around block-level elements before extracting text.
  $("br").replaceWith("\n");
  $("li").each((_, el) => {
    $(el).prepend("\n- ");
    $(el).append("\n");
  });
  $("h1, h2, h3, h4, h5, h6, p, div, section, article, tr, dt, dd").each(
    (_, el) => {
      $(el).prepend("\n");
      $(el).append("\n");
    }
  );

  const raw =
    $("main").length > 0
      ? $("main").text()
      : $("body").length > 0
        ? $("body").text()
        : $.root().text();

  const lines = raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim());

  const collapsed: string[] = [];
  let prevBlank = false;
  for (const line of lines) {
    if (!line) {
      if (!prevBlank && collapsed.length > 0) {
        collapsed.push("");
        prevBlank = true;
      }
      continue;
    }
    collapsed.push(line);
    prevBlank = false;
  }

  return collapsed.join("\n").trim();
}
