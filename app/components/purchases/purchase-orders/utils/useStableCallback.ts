// app/components/purchases/purchase-orders/utils/useStableCallback.ts
//
// A function whose identity never changes but which always runs the latest version of `fn`.
// Lets memoised children (lines table, tabs) skip re-rendering when the parent re-renders.

import { useCallback, useLayoutEffect, useRef } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useStableCallback<T extends (...args: any[]) => any>(fn: T): T {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback(((...args: Parameters<T>) => ref.current(...args)) as T, []);
}
