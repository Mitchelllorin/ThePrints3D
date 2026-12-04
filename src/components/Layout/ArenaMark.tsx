/**
 * THE ARENA MARK — a shield with two crossed swords behind it.
 *
 * The same paths in every 3D Learning Family app, no exceptions (Mitchell,
 * 3 Dec 2026). Copied unchanged from CircuiTry3D's navGlyphs 'arena': do not
 * redraw it here. It takes currentColor, so the button decides dim and on.
 */
export default function ArenaMark({ size = 22 }: { size?: number }) {
  return (
    <svg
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
    >
      <path d="M12 6.5 16.5 8v4c0 3-2 5.2-4.5 6.5C9.5 17.2 7.5 15 7.5 12V8z" />
      <path d="M5 4l3.6 3.6M15.4 14.4l2.1 2.1M16 18l3-3M17.5 16.5 20 19" />
      <path d="M19 4l-3.6 3.6M8.6 14.4l-2.1 2.1M8 18l-3-3M6.5 16.5 4 19" />
    </svg>
  )
}
