import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import ThemeSync from "@/components/ThemeSync";
import "./globals.css";

export const metadata: Metadata = {
  title: "LogicLab — Precision Digital Logic & Computer Architecture Lab",
  description:
    "A zero-install virtual lab for digital logic and computer organisation: high-contrast 2D schematic CAD, 4-valued discrete-event simulator, K-map synthesizer, Verilog netlist exporter, logic analyser, 18 auto-graded labs, and a 3D architecture explainer.",
  applicationName: "LogicLab",
  keywords: [
    "digital logic simulator",
    "computer organisation",
    "virtual lab",
    "schematic editor",
    "logic gates",
    "Karnaugh map",
    "flip-flops",
    "ALU",
    "cache",
    "CPU datapath",
  ],
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" data-contrast="high" suppressHydrationWarning>
      <body className="min-h-full antialiased">
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
