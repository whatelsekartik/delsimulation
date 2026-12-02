/**
 * Icon.tsx — stroke icons for UI chrome plus mini schematic symbols
 * (`PartGlyph`) for the component palette.
 */
import type { CompDef } from "@/lib/components";

const PATHS = {
  play: "M7 5v14l11-7z",
  pause: "M8 5v14M16 5v14",
  step: "M6 5v14l9-7zM18 5v14",
  reset: "M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5",
  undo: "M8 8 4 12l4 4M4 12h11a5 5 0 0 1 0 10h-3",
  redo: "M16 8l4 4-4 4M20 12H9a5 5 0 0 0 0 10h3",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  rotate: "M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  probe: "M3 12h4l3-8 4 16 3-8h4",
  cube: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5",
  moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  contrast: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 7h6.9M12 12h9M12 17h6.9",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  upload: "M12 16V5M7 9l5-5 5 5M5 20h14",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6 6 18",
  chevron: "M6 9l6 6 6-6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  alert: "M12 4 2.5 20h19zM12 10v5M12 17.5v.5",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3z",
  parts: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  book: "M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4zM5 16a4 4 0 0 1 4-4h10",
  group: "M4 4h6v6H4zM14 14h6v6h-6zM10 7h7v7",
  unpack: "M4 10V4h6M20 14v6h-6M4 4l7 7M20 20l-7-7",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
  sliders: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  wave: "M3 16h4V8h5v8h5V8h4",
  folder: "M3 6h6l2 2h10v11H3z",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  table: "M3 5h18v14H3zM3 10h18M9 5v14M15 5v14",
  code: "M8 8l-5 4 5 4M16 8l5 4-5 4M13 5l-2 14",
  search: "M11 4a7 7 0 1 0 4.9 12l4.1 4.1M11 4z",
  help: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 0 1 4.7 1.2c0 1.6-2.2 2-2.2 3.3M12 17.2v.3",
  grid: "M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16",
  map: "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14",
  alignLeft: "M4 4v16M8 7h11v4H8zM8 14h7v4H8z",
  alignTop: "M4 4h16M7 8h4v11H7zM14 8h4v7h-4z",
  distribute: "M4 4v16M20 4v16M10 8h4v8h-4z",
} as const;

export type IconName = keyof typeof PATHS;

export default function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Icon-only button with a real accessible name and tooltip. */
export function IconButton({
  icon,
  label,
  onClick,
  active,
  disabled,
  danger,
  className,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`btn btn-sm btn-icon ${active ? "btn-active" : ""} ${danger ? "btn-danger" : ""} ${className ?? ""}`}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
    >
      <Icon name={icon} />
    </button>
  );
}

/** Crisp 34×24 schematic symbol preview for every part in the palette. */
export function PartGlyph({ def }: { def: CompDef }) {
  const sym = def.symbol;
  return (
    <svg
      viewBox="0 0 36 24"
      width={36}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0 text-[var(--text)]"
    >
      {def.shape === "gate" && (sym === "and" || sym === "nand") && (
        <>
          <line x1="2" y1="8" x2="8" y2="8" />
          <line x1="2" y1="16" x2="8" y2="16" />
          <path d="M8 4h9a8 8 0 0 1 0 16H8z" fill="var(--panel)" />
          {sym === "nand" ? (
            <>
              <circle cx="28" cy="12" r="2.3" fill="var(--panel)" />
              <line x1="30.5" y1="12" x2="34" y2="12" />
            </>
          ) : (
            <line x1="25" y1="12" x2="34" y2="12" />
          )}
        </>
      )}
      {def.shape === "gate" && (sym === "or" || sym === "nor" || sym === "xor" || sym === "xnor") && (
        <>
          <line x1="2" y1="8" x2="9" y2="8" />
          <line x1="2" y1="16" x2="9" y2="16" />
          {(sym === "xor" || sym === "xnor") && <path d="M5 4q4 8 0 16" />}
          <path d="M8 4q9 0 17 8-8 8-17 8 4-8 0-16z" fill="var(--panel)" />
          {sym === "nor" || sym === "xnor" ? (
            <>
              <circle cx="28" cy="12" r="2.3" fill="var(--panel)" />
              <line x1="30.5" y1="12" x2="34" y2="12" />
            </>
          ) : (
            <line x1="25" y1="12" x2="34" y2="12" />
          )}
        </>
      )}
      {def.shape === "gate" && (sym === "not" || sym === "buf" || sym === "tristate") && (
        <>
          <line x1="2" y1="12" x2="9" y2="12" />
          <path d="M9 5v14l14-7z" fill="var(--panel)" />
          {sym === "not" ? (
            <>
              <circle cx="26" cy="12" r="2.3" fill="var(--panel)" />
              <line x1="28.5" y1="12" x2="34" y2="12" />
            </>
          ) : (
            <line x1="23" y1="12" x2="34" y2="12" />
          )}
          {sym === "tristate" && <line x1="16" y1="15.5" x2="16" y2="22" />}
        </>
      )}
      {def.shape === "switch" && (
        <>
          <rect x="4" y="5" width="24" height="14" rx="7" fill="var(--panel)" />
          <circle cx="20" cy="12" r="4" fill="var(--wire-high)" stroke="none" />
          <line x1="28" y1="12" x2="34" y2="12" />
        </>
      )}
      {def.shape === "led" && (
        <>
          <line x1="2" y1="12" x2="10" y2="12" />
          <circle cx="20" cy="12" r="7.5" fill="var(--wire-high)" fillOpacity="0.22" />
          <circle cx="20" cy="12" r="4" fill="var(--wire-high)" stroke="none" />
        </>
      )}
      {def.shape === "clock" && (
        <>
          <rect x="4" y="4" width="24" height="16" rx="4" fill="var(--panel)" />
          <path d="M8 15h4V9h4v6h4V9h4" stroke="var(--accent)" />
          <line x1="28" y1="12" x2="34" y2="12" />
        </>
      )}
      {def.shape === "probe" && (
        <>
          <line x1="2" y1="12" x2="7" y2="12" />
          <rect x="7" y="4" width="26" height="16" rx="3" fill="var(--panel)" />
          <text x="20" y="15" textAnchor="middle" fontSize="8" fontFamily="ui-monospace, monospace" fontWeight="800" fill="currentColor" stroke="none">
            0101
          </text>
        </>
      )}
      {def.shape === "const" && (
        <>
          <rect x="6" y="4" width="20" height="16" rx="3" fill="var(--panel)" />
          <text x="16" y="15.5" textAnchor="middle" fontSize="10" fontFamily="ui-monospace, monospace" fontWeight="800" fill="currentColor" stroke="none">
            0/1
          </text>
          <line x1="26" y1="12" x2="34" y2="12" />
        </>
      )}
      {def.shape === "port" && (
        <path d="M5 6h18l7 6-7 6H5z" fill="var(--panel)" />
      )}
      {def.shape === "seg7" && (
        <>
          <line x1="2" y1="12" x2="7" y2="12" />
          <rect x="7" y="2" width="24" height="20" rx="2.5" fill="#0b0f19" />
          <path d="M15 5h8M24 6v5M24 13v5M15 19h8M14 13v5M14 6v5M15 12h8" stroke="#ff2d55" strokeWidth="1.8" />
        </>
      )}
      {def.shape === "alu" && (
        <>
          <line x1="2" y1="7" x2="9" y2="7" />
          <line x1="2" y1="17" x2="9" y2="17" />
          <path d="M9 3l18 4v10L9 21V14l4-2-4-2z" fill="var(--panel)" />
          <line x1="27" y1="12" x2="34" y2="12" />
        </>
      )}
      {(def.shape === "block" || def.shape === "chip") && (
        <>
          <line x1="2" y1="8" x2="7" y2="8" />
          <line x1="2" y1="16" x2="7" y2="16" />
          <rect x="7" y="3" width="22" height="18" rx="3" fill="var(--panel)" />
          {def.clockPins?.length ? <path d="M7 13l3.5 2L7 17" strokeWidth="1.4" /> : null}
          {def.shape === "chip" && <path d="M15 3a3 3 0 0 0 6 0" strokeWidth="1.4" />}
          <line x1="29" y1="12" x2="34" y2="12" />
        </>
      )}
    </svg>
  );
}
