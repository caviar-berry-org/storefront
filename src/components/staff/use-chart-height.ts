"use client";

import { useLayoutEffect, useRef } from "react";

export function useChartHeight(pending: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const settledHeight = useRef<number>(undefined);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (pending) {
      // Apply the last settled height before the loading state can collapse the chart.
      if (settledHeight.current === undefined) return;
      element.style.minBlockSize = settledHeight.current + "px";
      return () => {
        element.style.removeProperty("min-block-size");
      };
    }
    const measure = () => {
      settledHeight.current = element.offsetHeight;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [pending]);

  return ref;
}
