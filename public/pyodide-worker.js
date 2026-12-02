/**
 * InterBuddy Pyodide Module Web Worker (Phase 4).
 *
 * Runs user Python code off the main thread so infinite loops can be cleanly
 * terminated via worker.terminate() without freezing the browser tab.
 */

let pyodide = null;
let initPromise = null;

const RUNNER_HARNESS_PYTHON = `
import copy
import io
import json
import math
import sys
import traceback

def _ib_values_equal(actual, expected):
    if isinstance(expected, bool) or isinstance(actual, bool):
        return type(actual) is type(expected) and actual == expected
    if isinstance(expected, (int, float)) and isinstance(actual, (int, float)):
        if isinstance(expected, float) or isinstance(actual, float):
            return math.isclose(float(actual), float(expected), rel_tol=1e-6, abs_tol=1e-6)
        return actual == expected
    if isinstance(expected, list) and isinstance(actual, (list, tuple)):
        if len(actual) != len(expected):
            return False
        return all(_ib_values_equal(a, e) for a, e in zip(actual, expected))
    if isinstance(expected, dict) and isinstance(actual, dict):
        if set(actual.keys()) != set(expected.keys()):
            return False
        return all(_ib_values_equal(actual[k], expected[k]) for k in expected)
    return actual == expected

def _ib_format_val(val):
    try:
        return json.dumps(val)
    except Exception:
        return repr(val)

class _IBStreamWriter:
    def __init__(self, emit_fn, max_chars=20000, max_chunks=200):
        self._buf = io.StringIO()
        self._emit = emit_fn
        self._chars = 0
        self._chunks = 0
        self._max_chars = max_chars
        self._max_chunks = max_chunks
        self._truncated = False

    def write(self, s):
        if not s:
            return 0
        text = str(s)
        if self._chars < self._max_chars:
            remaining = self._max_chars - self._chars
            piece = text[:remaining]
            self._buf.write(piece)
            self._chars += len(piece)
            if self._emit is not None and self._chunks < self._max_chunks:
                self._chunks += 1
                try:
                    self._emit(piece)
                except Exception:
                    pass
            if len(text) > remaining and not self._truncated:
                self._truncated = True
                note = "\\n... (stdout truncated)"
                self._buf.write(note)
                if self._emit is not None:
                    try:
                        self._emit(note)
                    except Exception:
                        pass
        return len(text)

    def flush(self):
        pass

    def getvalue(self):
        return self._buf.getvalue()

def _ib_execute_tests(payload_json, emit_stdout=None):
    payload = json.loads(payload_json)
    source = payload["code"]
    fn_name = payload["functionName"]
    tests = payload["tests"]
    is_hidden = bool(payload.get("hidden", False))

    stdout_buf = _IBStreamWriter(emit_stdout)
    stderr_buf = io.StringIO()
    old_stdout, old_stderr = sys.stdout, sys.stderr
    ns = {}
    results = []
    syntax_or_load_error = None

    try:
        sys.stdout = stdout_buf
        sys.stderr = stderr_buf
        compiled = compile(source, "solution.py", "exec")
        exec(compiled, ns)
    except SyntaxError as exc:
        line_info = f" (line {exc.lineno})" if exc.lineno else ""
        syntax_or_load_error = f"SyntaxError{line_info}: {exc.msg}"
    except Exception as exc:
        tb_lines = traceback.format_exception_only(type(exc), exc)
        syntax_or_load_error = "".join(tb_lines).strip()
    finally:
        sys.stdout = old_stdout
        sys.stderr = old_stderr

    if syntax_or_load_error:
        for t in tests:
            results.append({
                "testId": t["id"],
                "description": t["description"],
                "passed": False,
                "expected": _ib_format_val(t["expected"]),
                "error": syntax_or_load_error,
                "hidden": is_hidden,
            })
        combined_stdout = stdout_buf.getvalue()
        if stderr_buf.getvalue():
            combined_stdout = (combined_stdout + "\\n" + stderr_buf.getvalue()).strip()
        return json.dumps({
            "stdout": combined_stdout,
            "error": syntax_or_load_error,
            "results": results,
        })

    fn = ns.get(fn_name)
    if not callable(fn):
        missing_err = f"Function '{fn_name}' is not defined. Keep the required function signature intact."
        for t in tests:
            results.append({
                "testId": t["id"],
                "description": t["description"],
                "passed": False,
                "expected": _ib_format_val(t["expected"]),
                "error": missing_err,
                "hidden": is_hidden,
            })
        return json.dumps({
            "stdout": stdout_buf.getvalue(),
            "error": missing_err,
            "results": results,
        })

    for t in tests:
        args_copy = copy.deepcopy(t["args"])
        expected = t["expected"]
        try:
            sys.stdout = stdout_buf
            sys.stderr = stderr_buf
            actual = fn(*args_copy)
            sys.stdout = old_stdout
            sys.stderr = old_stderr
            passed = _ib_values_equal(actual, expected)
            results.append({
                "testId": t["id"],
                "description": t["description"],
                "passed": bool(passed),
                "actual": _ib_format_val(actual),
                "expected": _ib_format_val(expected),
                "hidden": is_hidden,
            })
        except Exception as exc:
            sys.stdout = old_stdout
            sys.stderr = old_stderr
            tb_lines = traceback.format_exception_only(type(exc), exc)
            err_msg = "".join(tb_lines).strip()
            results.append({
                "testId": t["id"],
                "description": t["description"],
                "passed": False,
                "expected": _ib_format_val(expected),
                "error": err_msg,
                "hidden": is_hidden,
            })

    combined_stdout = stdout_buf.getvalue()
    if stderr_buf.getvalue():
        combined_stdout = (combined_stdout + "\\n" + stderr_buf.getvalue()).strip()

    return json.dumps({
        "stdout": combined_stdout,
        "error": None,
        "results": results,
    })
`;

function postProgress(percent, stage) {
  self.postMessage({ type: "progress", percent, stage });
}

async function initPyodide(baseUrl) {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    postProgress(8, "Loading Python runtime script...");

    const normalizedBase = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
    const { loadPyodide } = await import(`${normalizedBase}/pyodide.mjs`);

    // Wrap globalThis.fetch temporarily to report real download progress for WASM + stdlib
    const nativeFetch = globalThis.fetch.bind(globalThis);
    let trackedBytes = 0;
    let totalExpectedBytes = 12_000_000; // ~9.2MB wasm + ~2.5MB stdlib

    globalThis.fetch = async (input, init) => {
      const urlStr = typeof input === "string" ? input : input?.url || "";
      const res = await nativeFetch(input, init);
      if (!res.ok) {
        throw new Error(`Failed to fetch Python asset (${res.status}): ${urlStr}`);
      }

      const isHeavyAsset =
        urlStr.includes("pyodide.asm.wasm") ||
        urlStr.includes("python_stdlib.zip");
      if (!isHeavyAsset || !res.body) {
        return res;
      }

      const contentLen = Number(res.headers.get("content-length") || 0);
      if (urlStr.includes("pyodide.asm.wasm") && contentLen > 0) {
        totalExpectedBytes = contentLen + 2_600_000;
      }

      const reader = res.body.getReader();
      const stageLabel = urlStr.includes("pyodide.asm.wasm")
        ? "Downloading Python WebAssembly runtime..."
        : "Downloading Python standard library...";

      const trackedStream = new ReadableStream({
        async pull(controller) {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            return;
          }
          trackedBytes += value.byteLength;
          const pct = Math.min(
            88,
            12 + Math.round((trackedBytes / Math.max(totalExpectedBytes, 1)) * 76)
          );
          postProgress(pct, stageLabel);
          controller.enqueue(value);
        },
        cancel(reason) {
          return reader.cancel(reason);
        },
      });

      return new Response(trackedStream, {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });
    };

    try {
      postProgress(12, "Downloading Python WebAssembly runtime...");
      const instance = await loadPyodide({
        indexURL: `${normalizedBase}/`,
      });
      postProgress(92, "Initializing Python test harness...");
      await instance.runPythonAsync(RUNNER_HARNESS_PYTHON);
      pyodide = instance;
      postProgress(100, "Python runtime ready");
      self.postMessage({ type: "ready" });
      return instance;
    } finally {
      globalThis.fetch = nativeFetch;
    }
  })().catch((err) => {
    initPromise = null;
    pyodide = null;
    const message =
      err instanceof Error ? err.message : "Failed to initialize Python runtime.";
    self.postMessage({ type: "init_error", message });
    throw err;
  });

  return initPromise;
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "init") {
    try {
      await initPyodide(msg.baseUrl);
    } catch {
      // init_error already posted above
    }
    return;
  }

  if (msg.type === "run") {
    const { runId, baseUrl, code, functionName, tests, hidden } = msg;
    try {
      const py = await initPyodide(baseUrl);
      const payload = JSON.stringify({
        code,
        functionName,
        tests,
        hidden: Boolean(hidden),
      });
      const emitStdout = (chunk) => {
        self.postMessage({ type: "stdout", runId, text: String(chunk || "") });
      };
      py.globals.set("_ib_run_payload", payload);
      py.globals.set("_ib_emit_stdout", emitStdout);
      let rawResult;
      try {
        rawResult = await py.runPythonAsync(
          "_ib_execute_tests(_ib_run_payload, _ib_emit_stdout)"
        );
      } finally {
        try {
          py.globals.delete("_ib_run_payload");
          py.globals.delete("_ib_emit_stdout");
        } catch {
          // Ignore cleanup errors
        }
      }
      const parsed = JSON.parse(rawResult);
      self.postMessage({
        type: "result",
        runId,
        stdout: parsed.stdout || "",
        error: parsed.error || null,
        results: parsed.results || [],
      });
    } catch (err) {
      const errMessage =
        err instanceof Error ? err.message : "Python execution failed.";
      self.postMessage({
        type: "result",
        runId,
        stdout: "",
        error: errMessage,
        results: (tests || []).map((t) => ({
          testId: t.id,
          description: t.description,
          passed: false,
          expected: JSON.stringify(t.expected),
          error: errMessage,
          hidden: Boolean(hidden),
        })),
      });
    }
  }
};
