/**
 * GROUND — what a multi-family building stands on, picked in Build the way
 * Excavation is picked for a house: wood right down to the ground, a cast
 * concrete podium, or a steel stud ground floor with suites at grade, and how
 * many parkade levels go below grade under a podium. Each pick changes the
 * model at once (useAppStore.setBuildingGround) and can be changed again; the
 * code lines it follows are under it.
 *
 * Describe it asks the same thing; this is where it is changed after.
 */
import { useAppStore } from '../../store/useAppStore'
import { useConfigStore } from '../../store/useConfigStore'
import { PODIUM } from '../../services/bcbc/multiFamily'
import { MAX_BELOW_GRADE } from '../../services/levels'
import { MAX_LEVELS } from '../../data/traceLayers'
import { Choice } from './ExcavationSetup'
import styles from './WorkspaceLayout.module.css'

type Ground = 'wood' | 'concrete' | 'steel'

const GROUNDS: { v: Ground; text: string }[] = [
  { v: 'wood', text: 'Wood' },
  { v: 'concrete', text: 'Cast concrete' },
  { v: 'steel', text: 'Steel stud, suites' },
]

export default function GroundSetup() {
  const podium = useConfigStore((s) => s.mfPodium)
  const mfGround = useConfigStore((s) => s.mfGround)
  const parkade = useConfigStore((s) => s.mfParkadeLevels ?? 0)
  const storeys = useConfigStore((s) => s.mfStoreys)
  const set = useConfigStore((s) => s.set)
  // The sheet the ground floor is drawn on: the one showing if it has the
  // ground floor's walls, else whichever does (each storey can be its own sheet).
  const drawingId = useAppStore((s) => {
    const hasGround = (d?: (typeof s.drawings)[number]) => (d?.parsedWalls ?? []).some((w) => w.source === 'user' && (w.level ?? 0) === 0)
    const shown = s.drawings.find((x) => x.id === s.floorplanOverlay.drawingId) ?? s.drawings[0]
    return (hasGround(shown) ? shown : s.drawings.find(hasGround))?.id ?? null
  })
  const hasGround = drawingId != null
  const ground: Ground = podium ? mfGround : 'wood'

  const pick = (g: Ground, levels: number) => {
    // A podium is a storey of its own under the wood: keep the total in range.
    const wood = g === 'wood' ? storeys : Math.min(storeys, MAX_LEVELS - 1)
    if (wood !== storeys) set({ mfStoreys: wood })
    if (drawingId) {
      useAppStore.getState().setBuildingGround(drawingId, { ground: g, parkadeLevels: levels })
    } else {
      set({ mfPodium: g !== 'wood', ...(g !== 'wood' ? { mfGround: g } : {}), mfParkadeLevels: g === 'wood' ? 0 : levels })
    }
  }

  const levelOpts = Array.from({ length: MAX_BELOW_GRADE + 1 }, (_, k) => ({ v: String(k), text: k === 0 ? 'None' : String(k) }))

  return (
    <>
      <Choice label="Ground floor" val={ground} opts={GROUNDS} onChange={(v) => pick(v, parkade)} />
      {ground !== 'wood' && (
        <Choice label="Parkade levels below grade" val={String(parkade)} opts={levelOpts} onChange={(v) => pick(ground, Number(v))} />
      )}

      {!hasGround && (
        <p className={styles.sectionNote}>Draw the ground floor's walls and the ground goes in under them.</p>
      )}
      {ground === 'wood' && (
        <p className={styles.sectionNote}>Wood frame from the foundation up. The suites start at grade.</p>
      )}
      {ground === 'concrete' && (
        <p className={styles.sectionNote}>
          Cast concrete ground storey under the wood, flush with the outside face above.
          {' '}{PODIUM.rules[0].text} ({PODIUM.rules[0].ref}). {PODIUM.rules[1].text} ({PODIUM.rules[1].ref}).
        </p>
      )}
      {ground === 'steel' && (
        <p className={styles.sectionNote}>
          Steel stud ground floor with suites, the wood storeys stacked on it, flush with its outside face.
        </p>
      )}
      {ground !== 'wood' && parkade > 0 && (
        <p className={styles.sectionNote}>
          {parkade} parkade level{parkade > 1 ? 's' : ''}: cast foundation walls on the building's outline, a slab at each level.
        </p>
      )}
    </>
  )
}
