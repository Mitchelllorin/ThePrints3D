/**
 * WALL SIZES, ONE ROW PER KIND OF WALL (Mitchell, 16 Dec 2026).
 *
 * Each row is the kind's list of sizes. Tap a size to add it; tap one that is
 * on to make it the size new walls get (filled); tap the filled one to take it
 * off, as long as another stays on. Used by Settings > Framing and by the
 * Describe It step, so both read the same way.
 */
import { sizeChipText, sizeChoicesFor, sizesOf, tapSize, wallKindDef, type WallKind, type WallSizes } from '../../data/wallKinds'
import styles from './WallSizePicker.module.css'

export default function WallSizePicker({ kinds, sizes, material, onChange }: {
  kinds: readonly WallKind[]
  sizes: WallSizes | undefined
  material: 'wood' | 'steel'
  onChange: (next: WallSizes) => void
}) {
  return (
    <div className={styles.wrap}>
      <p className={styles.hint}>Tap a size to add it. Tap it again to make it the size new walls get.</p>
      {kinds.map((kind) => {
        const list = sizesOf(sizes, kind)
        // A size already on the list stays on offer even in the other material.
        const offered = [...sizeChoicesFor(kind, material), ...list].filter((k, i, a) => a.indexOf(k) === i)
        const def = wallKindDef(kind)
        return (
          <div key={kind} className={styles.row} role="group" aria-label={def.label}>
            <span className={styles.label}>
              {def.label} <span className={styles.now}>· new walls {sizeChipText(list[0])}</span>
            </span>
            <div className={styles.chips}>
              {offered.map((key) => {
                const at = list.indexOf(key)
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={at >= 0}
                    className={`${styles.chip} ${at === 0 ? styles.first : at > 0 ? styles.on : ''}`}
                    onClick={() => onChange({ ...sizes, [kind]: tapSize(list, key) })}
                  >
                    {sizeChipText(key)}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
