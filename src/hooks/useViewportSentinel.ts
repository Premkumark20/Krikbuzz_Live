"use client";

import { RefObject, useEffect, useRef } from "react";

interface UseViewportSentinelOptions {
  enabled: boolean;
  onIntersect: () => void;
  rootRef?: RefObject<HTMLElement | null>;
  rootMargin?: string;
}

export function useViewportSentinel({
  enabled,
  onIntersect,
  rootRef,
  rootMargin,
}: UseViewportSentinelOptions): RefObject<HTMLDivElement | null> {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const callbackRef = useRef(onIntersect);
  callbackRef.current = onIntersect;

  const effectiveMargin = rootMargin ?? (rootRef ? "0px" : "80px");

  useEffect(() => {
    if (!enabled) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          callbackRef.current();
        }
      },
      {
        root: rootRef?.current ?? null,
        rootMargin: effectiveMargin,
        threshold: 0.05,
      }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, rootRef, effectiveMargin]);

  return sentinelRef;
}
