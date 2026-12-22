import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

/** Loads a GET endpoint; re-runs when `path` changes. Pass null to skip. */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!path) {
      setLoading(false);
      return;
    }
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<T>(path);
      if (id === latest.current) setData(result);
    } catch (e: any) {
      if (id === latest.current) setError(e.message || 'Unable to load data.');
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load, setData };
}

/** Debounces a fast-changing value (e.g. a search box). */
export function useDebounced<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

type PublicConfig = { demo: boolean; preview: boolean; signup: boolean };
let configPromise: Promise<PublicConfig> | null = null;

/** Public site configuration (demo accounts, preview mode, sign-up open). Fetched once. */
export function usePublicConfig() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  useEffect(() => {
    configPromise ??= api.get<PublicConfig>('/public/config').catch(() => ({ demo: false, preview: false, signup: true }));
    let active = true;
    void configPromise.then((c) => active && setConfig(c));
    return () => {
      active = false;
    };
  }, []);
  return config;
}
