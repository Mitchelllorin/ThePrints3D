import { FALLBACK_ICON, PLACE_ICONS, type IconShape } from './placeIconPaths'

/** One Place item's plan symbol, thin and monochrome like the rest of the rail. */
export default function PlaceIcon({ type, size = 22 }: { type: string; size?: number }) {
  const shapes = PLACE_ICONS[type] ?? FALLBACK_ICON
  return (
    <svg
      viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden
    >
      {shapes.map((s, i) => <Shape key={i} s={s} />)}
    </svg>
  )
}

function Shape({ s }: { s: IconShape }) {
  const fill = 'fill' in s && s.fill ? 'currentColor' : undefined
  const fillOpacity = 'fill' in s ? s.fill : undefined
  const dash = 'dash' in s ? s.dash : undefined
  if ('d' in s) return <path d={s.d} strokeDasharray={dash} fill={fill} fillOpacity={fillOpacity} />
  if ('rect' in s) {
    const [x, y, w, h, r] = s.rect
    return <rect x={x} y={y} width={w} height={h} rx={r ?? 0} strokeDasharray={dash} fill={fill} fillOpacity={fillOpacity} />
  }
  if ('circle' in s) {
    const [cx, cy, r] = s.circle
    return <circle cx={cx} cy={cy} r={r} strokeDasharray={dash} fill={fill} fillOpacity={fillOpacity} />
  }
  const [cx, cy, rx, ry] = s.ellipse
  return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={fill} fillOpacity={fillOpacity} />
}
