import type { CodingTestCase, CodingTestResult } from "@/lib/types/interview";

export type PyodideRuntimeStatus =
  | "idle"
  | "loading"
  | "ready"
  | "error";

export interface PyodideProgressState {
  status: PyodideRuntimeStatus;
  percent: number;
  stage: string;
  error?: string;
}

export interface PyodideRunOutput {
  stdout: string;
  error: string | null;
  timedOut: boolean;
  results: CodingTestResult[];
}

type ProgressListener = (state: PyodideProgressState) => void;

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Main-thread client managing the Pyodide Web Worker with hard timeout termination.
 * If user code enters an infinite loop (e.g. `while True: pass`), `worker.terminate()`
 * kills the worker cleanly after 5 seconds without freezing the UI tab.
 */
export class PyodideWorkerRunner {
  private worker: Worker | null = null;
  private statusState: PyodideProgressState = {
    status: "idle",
    percent: 0,
    stage: "Python runtime not loaded yet",
  };
  private listeners = new Set<ProgressListener>();
  private readyPromise: Promise<void> | null = null;
  private resolveReady: (() => void) | null = null;
  private rejectReady: ((err: Error) => void) | null = null;
  private activeRun: {
    runId: string;
    timer: number;
    resolve: (output: PyodideRunOutput) => void;
    tests: CodingTestCase[];
    hidden: boolean;
    stdoutBuffer: string;
  } | null = null;
  private runCounter = 0;
  private isDisposed = false;

  private getAssetBaseUrl(): string {
    if (typeof window === "undefined") return "/api/pyodide";
    return `${window.location.origin}/api/pyodide`;
  }

  private updateState(next: PyodideProgressState): void {
    this.statusState = next;
    for (const listener of this.listeners) {
      try {
        listener(next);
      } catch {
        // Ignore subscriber errors.
      }
    }
  }

  getState(): PyodideProgressState {
    return this.statusState;
  }

  onProgress(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    listener(this.statusState);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private spawnWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }

    const worker = new Worker("/pyodide-worker.js", { type: "module" });
    this.worker = worker;

    worker.onmessage = (event: MessageEvent) => {
      if (this.isDisposed) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "progress") {
        this.updateState({
          status: "loading",
          percent: Number(msg.percent) || 0,
          stage: String(msg.stage || "Loading Python runtime..."),
        });
        return;
      }

      if (msg.type === "ready") {
        this.updateState({
          status: "ready",
          percent: 100,
          stage: "Python runtime ready",
        });
        this.resolveReady?.();
        this.resolveReady = null;
        this.rejectReady = null;
        return;
      }

      if (msg.type === "init_error") {
        const message = String(
          msg.message ||
            "Could not load the in-browser Python runtime (Pyodide)."
        );
        this.updateState({
          status: "error",
          percent: 0,
          stage: "Python runtime failed to load",
          error: message,
        });
        const err = new Error(message);
        this.rejectReady?.(err);
        this.resolveReady = null;
        this.rejectReady = null;
        this.readyPromise = null;
        this.terminateWorkerOnly();
        return;
      }

      if (msg.type === "stdout" && this.activeRun && this.activeRun.runId === msg.runId) {
        if (this.activeRun.stdoutBuffer.length < 20500) {
          this.activeRun.stdoutBuffer += String(msg.text || "");
        }
        return;
      }

      if (msg.type === "result" && this.activeRun && this.activeRun.runId === msg.runId) {
        const pending = this.activeRun;
        window.clearTimeout(pending.timer);
        this.activeRun = null;
        pending.resolve({
          stdout: String(msg.stdout || pending.stdoutBuffer || ""),
          error: msg.error ? String(msg.error) : null,
          timedOut: false,
          results: Array.isArray(msg.results)
            ? (msg.results as CodingTestResult[])
            : [],
        });
      }
    };

    worker.onerror = (event: ErrorEvent) => {
      if (this.isDisposed) return;
      const message =
        event.message ||
        "The Python Web Worker encountered an unexpected error while loading.";
      this.updateState({
        status: "error",
        percent: 0,
        stage: "Python runtime failed to load",
        error: message,
      });
      this.rejectReady?.(new Error(message));
      this.resolveReady = null;
      this.rejectReady = null;
      this.readyPromise = null;

      if (this.activeRun) {
        const pending = this.activeRun;
        window.clearTimeout(pending.timer);
        this.activeRun = null;
        pending.resolve({
          stdout: pending.stdoutBuffer,
          error: message,
          timedOut: false,
          results: pending.tests.map((t) => ({
            testId: t.id,
            description: t.description,
            passed: false,
            expected: JSON.stringify(t.expected),
            error: message,
            hidden: pending.hidden,
          })),
        });
      }

      this.terminateWorkerOnly();
    };

    return worker;
  }

  private terminateWorkerOnly(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore termination errors.
      }
      this.worker = null;
    }
  }

  init(): Promise<void> {
    if (this.statusState.status === "ready" && this.worker) {
      return Promise.resolve();
    }
    if (this.readyPromise) {
      return this.readyPromise;
    }

    this.updateState({
      status: "loading",
      percent: 5,
      stage: "Starting Python Web Worker...",
    });

    const worker = this.spawnWorker();
    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });

    worker.postMessage({
      type: "init",
      baseUrl: this.getAssetBaseUrl(),
    });

    return this.readyPromise;
  }

  retryInit(): Promise<void> {
    this.terminateWorkerOnly();
    this.readyPromise = null;
    this.resolveReady = null;
    this.rejectReady = null;
    return this.init();
  }

  async runTests(params: {
    code: string;
    functionName: string;
    tests: CodingTestCase[];
    hidden?: boolean;
    timeoutMs?: number;
  }): Promise<PyodideRunOutput> {
    const {
      code,
      functionName,
      tests,
      hidden = false,
      timeoutMs = DEFAULT_TIMEOUT_MS,
    } = params;

    try {
      await this.init();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Python runtime failed to load. Click Retry Python to try again.";
      return {
        stdout: "",
        error: msg,
        timedOut: false,
        results: tests.map((t) => ({
          testId: t.id,
          description: t.description,
          passed: false,
          expected: JSON.stringify(t.expected),
          error: msg,
          hidden,
        })),
      };
    }

    // Cancel any previous runaway run if still active
    if (this.activeRun) {
      window.clearTimeout(this.activeRun.timer);
      this.activeRun = null;
      this.terminateWorkerOnly();
      this.readyPromise = null;
      await this.init();
    }

    const worker = this.spawnWorker();
    const runId = `run-${++this.runCounter}-${Date.now()}`;

    return await new Promise<PyodideRunOutput>((resolve) => {
      const timer = window.setTimeout(() => {
        if (!this.activeRun || this.activeRun.runId !== runId) return;
        const capturedStdout = this.activeRun.stdoutBuffer;
        this.activeRun = null;

        // Immediately terminate the worker to kill any infinite loop cleanly!
        this.terminateWorkerOnly();
        this.readyPromise = null;
        this.resolveReady = null;
        this.rejectReady = null;
        this.updateState({
          status: "idle",
          percent: 0,
          stage: "Python worker restarted after timeout",
        });

        const timeoutMsg = `Execution timed out after ${Math.round(timeoutMs / 1000)} seconds (possible infinite loop). Check your loop conditions and try again.`;
        resolve({
          stdout: capturedStdout,
          error: timeoutMsg,
          timedOut: true,
          results: tests.map((t) => ({
            testId: t.id,
            description: t.description,
            passed: false,
            expected: JSON.stringify(t.expected),
            error: timeoutMsg,
            hidden,
          })),
        });
      }, timeoutMs);

      this.activeRun = {
        runId,
        timer,
        resolve,
        tests,
        hidden,
        stdoutBuffer: "",
      };

      worker.postMessage({
        type: "run",
        runId,
        baseUrl: this.getAssetBaseUrl(),
        code,
        functionName,
        tests,
        hidden,
      });
    });
  }

  dispose(): void {
    this.isDisposed = true;
    if (this.activeRun) {
      window.clearTimeout(this.activeRun.timer);
      this.activeRun = null;
    }
    this.terminateWorkerOnly();
    this.listeners.clear();
  }
}
