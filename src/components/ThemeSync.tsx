"use client";

import { useEffect } from "react";
import { useLabStore } from "@/lib/store";

/** Keeps <html data-theme data-contrast> synchronized across every route. */
export default function ThemeSync() {
  const theme = useLabStore((s) => s.theme);
  const highContrast = useLabStore((s) => s.highContrast);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.contrast = highContrast ? "high" : "normal";
  }, [theme, highContrast]);

  return null;
}
