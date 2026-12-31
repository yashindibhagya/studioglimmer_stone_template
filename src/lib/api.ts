"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Calls the app's JSON API. Failures throw an Error whose message is ready to show to the user. */
export async function api<T = unknown>(url: string, init?: { method?: string; json?: unknown; form?: FormData }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init?.method ?? (init?.json !== undefined || init?.form ? "POST" : "GET"),
      headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.form ?? (init?.json !== undefined ? JSON.stringify(init.json) : undefined),
    });
  } catch {
    throw new Error("Could not reach the server. Check that the app is still running.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `The request failed (${res.status}).`);
  return data as T;
}

export interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (updater: (prev: T | null) => T | null) => void;
}

/** Loads a GET endpoint and keeps it in state. Pass null to skip. */
export function useApi<T>(url: string | null): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(url !== null);
  // Only the most recent request may update state, so a slow early response cannot overwrite a newer one.
  const latest = useRef(0);
  const load = useCallback(
    (target: string): Promise<void> => {
      const ticket = ++latest.current;
      return api<T>(target).then(
        (result) => {
          if (ticket !== latest.current) return;
          setData(result);
          setError(null);
          setLoading(false);
        },
        (e: Error) => {
          if (ticket !== latest.current) return;
          setError(e.message);
          setLoading(false);
        },
      );
    },
    [],
  );
  useEffect(() => {
    if (url) void load(url);
  }, [url, load]);
  const reload = useCallback(() => (url ? load(url) : Promise.resolve()), [url, load]);
  return { data, error, loading, reload, setData: (u) => setData(u) };
}
