/**
 * FamilyIcon — the 3D Learning Family's one set of in-app button marks.
 *
 * The same file, the same names and the same paths in CircuiTry3D, ThePrints3D
 * and AutoMotive3D (Dec 31 2026). Thin line, no colour of its own: it takes the
 * text colour of whatever holds it, so it sits inside a button or label in
 * place of an emoji. Brand things (app icons, wordmarks, store art) stay real
 * 3D; buttons use these. The Arena mark is the shared shield and swords.
 * Change a path here and copy the file to the other two apps.
 */
import type { ReactNode } from "react";

const PATHS: Record<string, ReactNode> = {
  "pencil": (
    <>
      <path d="M16.7 3.9a2.1 2.1 0 0 1 3 3L9.4 17.2l-4 1 1-4Z" />
      <path d="M15.2 5.4 18.2 8.4" />
    </>
  ),
  "hammer": (
    <>
      <path d="M14.5 5.5 18.5 9.5" />
      <path d="M12.5 3.5h4l4 4-2.5 2.5-4-4" />
      <path d="M14 8 4.5 17.5a1.4 1.4 0 0 0 2 2L16 10" />
    </>
  ),
  "eye": (
    <>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "eye-off": (
    <>
      <path d="M2.5 12s3.5-6.5 9.5-6.5c1.6 0 3 .4 4.2 1M21.5 12s-3.5 6.5-9.5 6.5c-1.6 0-3-.4-4.2-1" />
      <path d="M4 20 20 4" />
    </>
  ),
  "sparkle": (
    <>
      <path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9Z" />
      <path d="M19 16.5v4M17 18.5h4" />
    </>
  ),
  "bolt": (
    <>
      <path d="M13.4 2.5 5.6 13.2h5l-.9 8.3 8.3-11h-5.1z" />
    </>
  ),
  "plus": (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
  "camera": (
    <>
      <path d="M3.5 7.5h3.2l1.6-2.6h7.4l1.6 2.6h3.2v12h-17z" />
      <circle cx="12" cy="13.3" r="3.6" />
    </>
  ),
  "sheet": (
    <>
      <path d="M6 2.8h8l4 4v14.4H6z" />
      <path d="M14 2.8v4h4" />
      <path d="M9 11.5h6M9 15h4" />
    </>
  ),
  "learn": (
    <>
      <path d="M2.8 8.6 12 4.2l9.2 4.4L12 13z" />
      <path d="M6.4 10.6v4.5c0 1.9 2.5 3.2 5.6 3.2s5.6-1.3 5.6-3.2v-4.5" />
      <path d="M21.2 8.6v5.4" />
    </>
  ),
  "trash": (
    <>
      <path d="M4 7h16M9.5 7V4.5h5V7" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v5.5M14 11v5.5" />
    </>
  ),
  "pin": (
    <>
      <path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  "export": (
    <>
      <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" />
      <path d="M4.5 13.5v6h15v-6" />
    </>
  ),
  "import": (
    <>
      <path d="M12 3.5V15M7.5 10.5 12 15l4.5-4.5" />
      <path d="M4.5 13.5v6h15v-6" />
    </>
  ),
  "wrench": (
    <>
      <path d="M14.6 4.2a4 4 0 0 0-4.9 5.2L4 15.1 6.9 18l5.7-5.7a4 4 0 0 0 5.2-4.9l-2.5 2.5-2.3-.6-.6-2.3z" />
    </>
  ),
  "nut": (
    <>
      <path d="M12 3.2l7.6 4.4v8.8L12 20.8l-7.6-4.4V7.6z" />
      <circle cx="12" cy="12" r="3.1" />
    </>
  ),
  "thermo": (
    <>
      <path d="M10 4.5a2 2 0 0 1 4 0v9.8a4 4 0 1 1-4 0z" />
      <path d="M12 9v8" />
    </>
  ),
  "sound": (
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  "search": (
    <>
      <circle cx="10.4" cy="10.4" r="6.4" />
      <path d="M15.2 15.2 21 21" />
    </>
  ),
  "key": (
    <>
      <circle cx="8" cy="8" r="4.3" />
      <circle cx="8" cy="8" r="1.2" />
      <path d="M11.1 11.1 20 20M16.8 16.8l2-2M14.4 14.4l1.6-1.6" />
    </>
  ),
  "fuel": (
    <>
      <path d="M4.5 20.5V5a1.5 1.5 0 0 1 1.5-1.5h6A1.5 1.5 0 0 1 13.5 5v15.5" />
      <path d="M3.5 20.5h11" />
      <path d="M7 7.5h4" />
      <path d="M13.5 10.5h2a1.5 1.5 0 0 1 1.5 1.5v4.5a1.5 1.5 0 0 0 3 0V8.5L17.5 6" />
    </>
  ),
  "flag": (
    <>
      <path d="M5 21V4" />
      <path d="M5 4.5h12l-2.5 4 2.5 4H5" />
    </>
  ),
  "slow": (
    <>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2" />
    </>
  ),
  "tap": (
    <>
      <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M12 9.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M15 10.5a1.5 1.5 0 0 1 3 0v4c0 3.6-2.4 6-6 6s-5.2-1.7-6.4-4l-1.4-2.7a1.3 1.3 0 0 1 2.2-1.3L9 14" />
    </>
  ),
  "summit": (
    <>
      <path d="M3 19.5 9.5 8l3.5 6 2.5-3.5 5.5 9z" />
      <path d="M8 10.5l1.5 1.5 1.5-1.5" />
    </>
  ),
  "dice": (
    <>
      <path d="M7 3.5h10a3.5 3.5 0 0 1 3.5 3.5v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5z" />
      <circle cx="8.5" cy="8.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="15.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="8.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="8.5" cy="15.5" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  "trophy": (
    <>
      <path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0z" />
      <path d="M7.5 6H4.5a3 3 0 0 0 3 4M16.5 6h3a3 3 0 0 1-3 4" />
      <path d="M12 13.5v3.5M8.5 20.5h7M9.5 17h5v3.5" />
    </>
  ),
  "lock": (
    <>
      <path d="M5.5 10.5h13v10h-13z" />
      <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
    </>
  ),
  "bulb": (
    <>
      <path d="M9 17.5h6M10 20.5h4" />
      <path d="M12 3.5a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1v1h5v-1c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3.5Z" />
    </>
  ),
  "arena": (
    <>
      <path d="M12 6.5 16.5 8v4c0 3-2 5.2-4.5 6.5C9.5 17.2 7.5 15 7.5 12V8z" />
      <path d="M5 4l3.6 3.6M15.4 14.4l2.1 2.1M16 18l3-3M17.5 16.5 20 19" />
      <path d="M19 4l-3.6 3.6M8.6 14.4l-2.1 2.1M8 18l-3-3M6.5 16.5 4 19" />
    </>
  ),
  "film": (
    <>
      <path d="M3.5 6h17v12h-17z" />
      <path d="M7 6v12M17 6v12M3.5 10h3.5M3.5 14h3.5M17 10h3.5M17 14h3.5" />
    </>
  ),
  "chat": (
    <>
      <path d="M4 4.5h16v11.4h-9.4L5.6 20v-4.1H4z" />
      <path d="M8 9h8M8 12.2h5" />
    </>
  ),
  "settings": (
    <>
      <path d="M4 7h16M4 12h16M4 17h16" />
      <circle cx="9" cy="7" r="1.9" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.9" fill="currentColor" stroke="none" />
      <circle cx="8.2" cy="17" r="1.9" fill="currentColor" stroke="none" />
    </>
  ),
  "grid": (
    <>
      <path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4z" />
      <path d="M16.75 13.5V20M13.5 16.75H20" />
    </>
  ),
  "layers": (
    <>
      <path d="M12 3.5 20.5 8 12 12.5 3.5 8z" />
      <path d="M3.5 12l8.5 4.5 8.5-4.5" />
      <path d="M3.5 16l8.5 4.5 8.5-4.5" />
    </>
  ),
  "info": (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 11v5.4M12 7.7h.01" />
    </>
  ),
  "systems": (
    <>
      <circle cx="12" cy="12" r="2.6" />
      <circle cx="5" cy="5.5" r="1.9" />
      <circle cx="19" cy="5.5" r="1.9" />
      <circle cx="12" cy="20" r="1.9" />
      <path d="M6.5 6.9 10.1 10.3M17.5 6.9 13.9 10.3M12 14.6v3.5" />
    </>
  )
};

export type FamilyIconName = keyof typeof PATHS;

export default function FamilyIcon({ name, size = "1.1em", className = "family-icon" }: { name: string; size?: number | string; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ verticalAlign: "-0.18em", flex: "none" }}
    >
      {PATHS[name]}
    </svg>
  );
}
