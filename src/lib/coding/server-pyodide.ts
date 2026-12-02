import { access } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import type { CodingTestCase } from "@/lib/types/interview";

/**
 * Server-side Pyodide verifier for generated coding problems.
 *
 * Runs Gemini's generated reference solution against EVERY visible and hidden
 * test in the exact same Pyodide Python runtime used by the browser Web Worker,
 * with a deterministic Python step-limit guard so an accidental infinite loop
 * in a generated solution fails fast and triggers regeneration.
 */

const REQUIRED_PYODIDE_FILES = [
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
] as const;

export class PyodideRuntimeError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PyodideRuntimeError";
  }
}

interface PyodideInstanceLike {
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    set: (name: string, value: unknown) => void;
    delete: (name: string) => void;
  };
}

let pyodidePromise: Promise<PyodideInstanceLike> | null = null;

function resolveServerPyodideDir(): string {
  try {
    const req = createRequire(import.meta.url);
    return path.dirname(req.resolve("pyodide/package.json"));
  } catch {
    return path.join(process.cwd(), "node_modules", "pyodide");
  }
}

async function assertPyodideAssetsPresent(pyodideDir: string): Promise<void> {
  const missing: string[] = [];
  for (const filename of REQUIRED_PYODIDE_FILES) {
    try {
      await access(path.join(pyodideDir, filename));
    } catch {
      missing.push(filename);
    }
  }
  if (missing.length > 0) {
    throw new PyodideRuntimeError(
      `Missing Pyodide runtime asset(s) in ${pyodideDir}: ${missing.join(", ")}`
    );
  }
}

export async function assertServerPyodideFilesPresent(): Promise<void> {
  const pyodideDir = resolveServerPyodideDir();
  await assertPyodideAssetsPresent(pyodideDir);
}

async function getServerPyodide(): Promise<PyodideInstanceLike> {
  if (!pyodidePromise) {
    const loader = (async () => {
      const pyodideDir = resolveServerPyodideDir();
      // Check required runtime files BEFORE calling loadPyodide() so Emscripten never
      // spawns parallel fs.readFile promises that reject with ENOENT as unhandledRejections.
      await assertPyodideAssetsPresent(pyodideDir);

      try {
        const { loadPyodide } = await import("pyodide");
        const py = await loadPyodide({ indexURL: pyodideDir });
        return py as unknown as PyodideInstanceLike;
      } catch (err) {
        if (err instanceof PyodideRuntimeError) throw err;
        const detail = err instanceof Error ? err.message : String(err);
        throw new PyodideRuntimeError(
          `Failed to initialize server Pyodide runtime: ${detail}`,
          { cause: err }
        );
      }
    })();

    // Prevent Node unhandledRejection and clear cached promise so future requests can retry cleanly.
    pyodidePromise = loader;
    loader.catch(() => {
      if (pyodidePromise === loader) {
        pyodidePromise = null;
      }
    });
  }
  return pyodidePromise;
}

export interface ServerVerificationFailure {
  id: string;
  description: string;
  expected: string;
  actual?: string;
  error?: string;
}

export interface ServerVerificationResult {
  allPassed: boolean;
  passedCount: number;
  totalCount: number;
  failures: ServerVerificationFailure[];
}

const VERIFY_HARNESS_PYTHON = `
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

def _ib_run_verification(payload_json):
    payload = json.loads(payload_json)
    source = payload["code"]
    fn_name = payload["functionName"]
    tests = payload["tests"]
    max_steps = int(payload.get("maxSteps", 400000))

    steps = [0]
    def _trace(frame, event, arg):
        if event == "line":
            steps[0] += 1
            if steps[0] > max_steps:
                raise TimeoutError("Reference solution exceeded execution step limit (possible infinite loop)")
        return _trace

    ns = {}
    failures = []
    passed_count = 0

    stdout_buf = io.StringIO()
    old_stdout = sys.stdout
    try:
        sys.stdout = stdout_buf
        sys.settrace(_trace)
        exec(compile(source, "<reference_solution>", "exec"), ns)
    except Exception as exc:
        sys.settrace(None)
        sys.stdout = old_stdout
        err_msg = f"{type(exc).__name__}: {exc}"
        for t in tests:
            failures.append({
                "id": t["id"],
                "description": t["description"],
                "expected": json.dumps(t["expected"]),
                "error": err_msg,
            })
        return json.dumps({
            "allPassed": False,
            "passedCount": 0,
            "totalCount": len(tests),
            "failures": failures,
        })
    finally:
        sys.settrace(None)
        sys.stdout = old_stdout

    fn = ns.get(fn_name)
    if not callable(fn):
        for t in tests:
            failures.append({
                "id": t["id"],
                "description": t["description"],
                "expected": json.dumps(t["expected"]),
                "error": f"Function '{fn_name}' was not defined in referenceSolution",
            })
        return json.dumps({
            "allPassed": False,
            "passedCount": 0,
            "totalCount": len(tests),
            "failures": failures,
        })

    for t in tests:
        steps[0] = 0
        args_copy = copy.deepcopy(t["args"])
        expected = t["expected"]
        try:
            sys.stdout = stdout_buf
            sys.settrace(_trace)
            actual = fn(*args_copy)
            sys.settrace(None)
            sys.stdout = old_stdout
            if _ib_values_equal(actual, expected):
                passed_count += 1
            else:
                failures.append({
                    "id": t["id"],
                    "description": t["description"],
                    "expected": json.dumps(expected),
                    "actual": repr(actual),
                })
        except Exception as exc:
            sys.settrace(None)
            sys.stdout = old_stdout
            failures.append({
                "id": t["id"],
                "description": t["description"],
                "expected": json.dumps(expected),
                "error": f"{type(exc).__name__}: {exc}",
            })

    return json.dumps({
        "allPassed": len(failures) == 0 and passed_count == len(tests),
        "passedCount": passed_count,
        "totalCount": len(tests),
        "failures": failures,
    })
`;

let harnessInstalled = false;

export async function verifyReferenceSolutionInPyodide(params: {
  code: string;
  functionName: string;
  tests: CodingTestCase[];
}): Promise<ServerVerificationResult> {
  const py = await getServerPyodide();

  if (!harnessInstalled) {
    await py.runPythonAsync(VERIFY_HARNESS_PYTHON);
    harnessInstalled = true;
  }

  const payload = JSON.stringify({
    code: params.code,
    functionName: params.functionName,
    tests: params.tests,
    maxSteps: 450000,
  });

  py.globals.set("_ib_verify_payload", payload);
  try {
    const raw = (await py.runPythonAsync(
      "_ib_run_verification(_ib_verify_payload)"
    )) as string;
    return JSON.parse(raw) as ServerVerificationResult;
  } finally {
    try {
      py.globals.delete("_ib_verify_payload");
    } catch {
      // Ignore cleanup failure.
    }
  }
}
