"use client";

import { useEffect, useState } from "react";

let cachedSampleMode: boolean | null = null;
let inflightPromise: Promise<boolean> | null = null;

function fetchSampleMode(): Promise<boolean> {
  if (cachedSampleMode !== null) {
    return Promise.resolve(cachedSampleMode);
  }
  if (!inflightPromise) {
    inflightPromise = fetch("/api/mode", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { sampleMode?: boolean } | null) => {
        cachedSampleMode = data?.sampleMode === true;
        return cachedSampleMode;
      })
      .catch(() => false);
  }
  return inflightPromise;
}

export function useSampleMode(): boolean {
  const [sampleMode, setSampleMode] = useState<boolean>(
    cachedSampleMode ?? false
  );

  useEffect(() => {
    let active = true;
    void fetchSampleMode().then((enabled) => {
      if (active) {
        setSampleMode(enabled);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return sampleMode;
}
