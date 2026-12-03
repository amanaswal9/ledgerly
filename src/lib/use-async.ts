import { useCallback, useEffect, useRef, useState } from "react";
import type { DependencyList } from "react";

interface AsyncState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  // Runs the loader again, keeping the current data on screen meanwhile.
  reload: () => void;
}

// Loads data when the component mounts and whenever `deps` change.
// A response that arrives after a newer request has started is dropped, so a
// slow query can never overwrite a fresher one.
export function useAsync<T>(loader: () => Promise<T>, deps: DependencyList): AsyncState<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const request = ++latest.current;
    setLoading(true);

    loader()
      .then((result) => {
        if (request === latest.current) {
          setData(result);
          setError(null);
        }
      })
      .catch((reason) => {
        if (request === latest.current) {
          setError(reason);
        }
      })
      .finally(() => {
        if (request === latest.current) {
          setLoading(false);
        }
      });
    // The loader is recreated on every render, so callers list its inputs in deps.
  }, [...deps, version]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  return { data, error, loading, reload };
}
