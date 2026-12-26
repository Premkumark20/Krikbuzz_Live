"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export function NavigationProgress() {
  const pathname = usePathname();
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    setNavigating(false);
  }, [pathname]);

  useEffect(() => {
    if (!navigating) return;
    const safety = setTimeout(() => setNavigating(false), 6000);
    return () => clearTimeout(safety);
  }, [navigating]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || anchor.target === "_blank") return;
      if (href === pathname) return;

      setNavigating(true);
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [pathname]);

  if (!navigating) return null;

  return (
    <div
      role="progressbar"
      aria-label="Loading page"
      aria-valuetext="Loading"
      className="fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-emerald-950/60"
    >
      <div className="h-full w-1/2 animate-[pulse_0.8s_ease-in-out_infinite] rounded-r-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
    </div>
  );
}
