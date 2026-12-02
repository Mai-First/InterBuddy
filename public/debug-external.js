(function () {
  var errors = [];
  var cspViolations = [];

  window.addEventListener("error", function (event) {
    errors.push({
      type: "error",
      message: event.message || String(event.error || "unknown"),
      filename: event.filename || "",
      lineno: event.lineno || 0,
    });
    renderDiagnostics();
  });

  window.addEventListener("unhandledrejection", function (event) {
    errors.push({
      type: "unhandledrejection",
      message: String(event.reason || "unknown"),
    });
    renderDiagnostics();
  });

  document.addEventListener("securitypolicyviolation", function (event) {
    cspViolations.push({
      directive: event.violatedDirective,
      effectiveDirective: event.effectiveDirective,
      blockedURI: event.blockedURI,
      disposition: event.disposition,
    });
    renderDiagnostics();
  });

  var extCount = 0;
  function wireExternalButton() {
    var btn = document.getElementById("debug-external-btn");
    var out = document.getElementById("debug-external-count");
    if (btn && out && !btn.dataset.wired) {
      btn.dataset.wired = "1";
      btn.addEventListener("click", function () {
        extCount += 1;
        out.textContent = String(extCount);
      });
    }
  }

  function collectDiagnostics() {
    var resources = [];
    try {
      var entries = performance.getEntriesByType("resource") || [];
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        if (
          e.name.indexOf("/_next/") !== -1 ||
          e.name.indexOf("debug-external") !== -1
        ) {
          resources.push({
            name: e.name,
            initiatorType: e.initiatorType,
            transferSize: e.transferSize,
            encodedBodySize: e.encodedBodySize,
            responseStatus:
              typeof e.responseStatus === "number" ? e.responseStatus : null,
          });
        }
      }
    } catch (err) {
      resources.push({ error: String(err) });
    }

    var localStorageOk = false;
    var localStorageErr = null;
    try {
      window.localStorage.setItem("__ib_probe", "1");
      window.localStorage.removeItem("__ib_probe");
      localStorageOk = true;
    } catch (err) {
      localStorageErr = String(err);
    }

    var reactRootEl = document.getElementById("debug-react-btn");
    var reactFiberKeys = [];
    if (reactRootEl) {
      var keys = Object.keys(reactRootEl);
      for (var k = 0; k < keys.length; k++) {
        if (keys[k].indexOf("__react") === 0) {
          reactFiberKeys.push(keys[k]);
        }
      }
    }

    return {
      href: window.location.href,
      origin: window.location.origin,
      inIframe: window.top !== window.self,
      userAgent: navigator.userAgent,
      readyState: document.readyState,
      externalScriptRan: true,
      inlineScriptRan: Boolean(window.__IB_INLINE_PROBE__),
      nextFlightChunks: Array.isArray(window.__next_f)
        ? window.__next_f.length
        : null,
      turbopackLoaded: Boolean(window.TURBOPACK),
      reactFiberAttached: reactFiberKeys.length > 0,
      localStorageOk: localStorageOk,
      localStorageErr: localStorageErr,
      cspViolations: cspViolations,
      errors: errors,
      resources: resources,
    };
  }

  var sent = false;
  function renderDiagnostics() {
    wireExternalButton();
    var diag = collectDiagnostics();
    var pre = document.getElementById("debug-diagnostics-output");
    if (pre) {
      pre.textContent = JSON.stringify(diag, null, 2);
    }
    if (!sent && document.readyState === "complete") {
      sent = true;
      try {
        fetch("/api/debug/hydration-log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(diag),
        }).catch(function () {});
      } catch {
        // Ignore network errors when reporting diagnostics
      }
    }
  }

  window.addEventListener("load", function () {
    setTimeout(renderDiagnostics, 800);
    setTimeout(renderDiagnostics, 2500);
  });
  if (document.readyState === "complete") {
    setTimeout(renderDiagnostics, 500);
  }
  renderDiagnostics();
})();
