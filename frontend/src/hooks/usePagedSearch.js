import { startTransition, useCallback, useEffect, useState } from "react";

// Only text input waits for more keystrokes. Page changes and retries run immediately.
export default function usePagedSearch(load, initial = {}) {
  const [request, setRequest] = useState(() => ({
    query: { search: "", page: 1, ...initial }, delay: false,
  }));
  const [response, setResponse] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function run() {
      try {
        const data = await load(request.query, signal);
        if (!Array.isArray(data?.results)) throw new Error("Invalid search response");
        if (!signal.aborted) startTransition(() => setResponse({ request, data }));
      } catch {
        if (!signal.aborted) setResponse({ request, failed: true });
      }
    }
    const timer = request.delay ? setTimeout(run, 180) : null;
    if (!request.delay) run();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, request]);

  const setFilters = useCallback((changes) => {
    setRequest(({ query }) => ({
      query: { ...query, ...changes, page: 1 },
      delay: Boolean(changes.search?.trim()),
    }));
  }, []);

  const setPage = useCallback((page) => {
    setRequest(({ query }) => ({ query: { ...query, page } }));
  }, []);

  const refresh = useCallback(() => setRequest(({ query }) => ({ query })), []);
  const loading = response?.request !== request;
  return {
    query: request.query, setFilters, setPage, refresh, loading,
    failed: !loading && Boolean(response.failed),
    // Keep the last committed page and its own labels while the next request runs.
    data: response?.data,
    appliedQuery: response?.request.query,
  };
}
