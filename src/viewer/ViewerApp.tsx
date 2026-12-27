/**
 * The browser viewer's one screen: the building, the floors down the right
 * edge, and along the top its name and the way to get the app. No panel: the
 * name is plain text over the model and the buttons are outlined text
 * (CLAUDE.md, no panel by default).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import CSSVarInjector from '../components/Settings/CSSVarInjector'
import ModelViewer from '../components/Viewer3D/ModelViewer'
import FloorBar from '../components/Layout/FloorBar'
import { restoreJob, useAppStore } from '../store/useAppStore'
import { useFloorplanLocalStore } from '../store/useFloorplanLocalStore'
import {
  decodeShareData, openSharedBuilding, readShareHash, ShareLinkError, type ShareTarget,
} from '../services/shareLink'
import { JOB_FILE_EXT, jobFromFileText, playLink } from '../services/jobFile'
import { deserializeDrawing } from '../services/projectStorage'
import styles from './Viewer.module.css'

type Shown =
  | { kind: 'opening' }
  | { kind: 'empty' }
  | { kind: 'open'; name: string; target: ShareTarget }
  | { kind: 'error'; message: string }

/** Every storey something stands on, bottom up: what the floor bar lists. */
function useFloors(): number[] {
  const key = useAppStore((s) => {
    const set = new Set<number>()
    for (const d of s.drawings) for (const w of d.parsedWalls) if (w.source === 'user') set.add(w.level ?? 0)
    for (const a of s.floorsAreas) set.add(a.level ?? 0)
    for (const a of s.roofAreas) set.add(a.level ?? 0)
    for (const o of s.placedObjects) set.add(o.level ?? 0)
    return [...set].sort((a, b) => a - b).join(',')
  })
  return useMemo(() => (key ? key.split(',').map(Number) : []), [key])
}

/** The address's #part, kept live: a new link tapped while open arrives here. */
function onHashChange(changed: () => void): () => void {
  window.addEventListener('hashchange', changed)
  return () => window.removeEventListener('hashchange', changed)
}
const currentHash = () => window.location.hash

const COULD_NOT_OPEN = 'This building could not be opened. Ask for the link to be sent again.'

export default function ViewerApp() {
  const hash = useSyncExternalStore(onHashChange, currentHash)
  const link = useMemo(() => readShareHash(hash), [hash])
  /** How the link in the address came out, once it has been read. */
  const [fromLink, setFromLink] = useState<{ hash: string; shown: Shown } | null>(null)
  /** A job file opened here. A link in the address comes first. */
  const [fromFile, setFromFile] = useState<Shown | null>(null)
  const [hint, setHint] = useState(true)
  const fileInput = useRef<HTMLInputElement>(null)
  const floors = useFloors()

  const shown: Shown = link.data
    ? fromLink?.hash === hash ? fromLink.shown : { kind: 'opening' }
    : fromFile ?? { kind: 'empty' }

  // Open whatever the link carries. Nothing is fetched: the building is in the link.
  useEffect(() => {
    const { data, target } = link
    if (!data) return
    let live = true
    decodeShareData(data)
      .then((p) => {
        if (!live) return
        openSharedBuilding(p)
        setFromLink({ hash, shown: { kind: 'open', name: p.name, target } })
      })
      .catch((e: unknown) => {
        if (!live) return
        console.error('Viewer: the link did not open', e)
        setFromLink({ hash, shown: { kind: 'error', message: e instanceof ShareLinkError ? e.message : COULD_NOT_OPEN } })
      })
    return () => { live = false }
  }, [hash, link])

  // The hint goes at the first touch on the building, or after a while.
  useEffect(() => {
    if (shown.kind !== 'open' || !hint) return
    const off = () => setHint(false)
    const t = window.setTimeout(off, 12000)
    window.addEventListener('pointerdown', off, { once: true })
    return () => { window.clearTimeout(t); window.removeEventListener('pointerdown', off) }
  }, [shown.kind, hint])

  /** A saved job file (.prints3d.json), opened here and kept nowhere. */
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    // A file is not a link: take any old link off the address, so the file shows.
    history.replaceState(null, '', window.location.pathname)
    const r = jobFromFileText(await f.text(), 'viewer')
    if (!r.ok) { setFromFile({ kind: 'error', message: r.message }); return }
    const job = r.project
    restoreJob(job.drawings.map(deserializeDrawing), job.snapshot ?? null, job)
    // On the ground storey: level 0, with any parkade below it (levels -1 down).
    useFloorplanLocalStore.getState().setActiveLevel(0)
    setFromFile({ kind: 'open', name: job.name, target: {} })
  }

  const open = shown.kind === 'open'
  return (
    <div className={styles.root}>
      <CSSVarInjector />
      {/* The 3D is there from the start so it is warm when the building lands. */}
      <div className={`${styles.scene} ${open ? '' : styles.sceneAway}`} inert={!open}>
        <ModelViewer />
      </div>

      <header className={styles.top}>
        <span className={styles.name} title={open ? shown.name : undefined}>
          {open ? shown.name : 'ThePrints3D'}
        </span>
        {/* Marked, so Play Console counts installs that came from a shared link. */}
        <a className={styles.get} href={playLink('viewer')} target="_blank" rel="noopener noreferrer">
          Get ThePrints3D
        </a>
      </header>

      {open && floors.length > 0 && (
        <div className={styles.right}>
          <FloorBar floors={floors} />
        </div>
      )}

      {open && hint && (
        <p className={styles.hint} aria-live="polite">
          Drag to turn it. Pinch to zoom. Tap a floor to see it on its own.
        </p>
      )}

      {shown.kind === 'opening' && <p className={styles.middle}>Opening the building…</p>}

      {(shown.kind === 'empty' || shown.kind === 'error') && (
        <div className={styles.middle}>
          <p className={styles.say}>
            {shown.kind === 'error'
              ? shown.message
              : 'Open a building someone sent you: tap their link, or open the job file they saved.'}
          </p>
          <button type="button" className={styles.action} onClick={() => fileInput.current?.click()}>
            Open a job file
          </button>
          <p className={styles.small}>
            The building stays on this phone. Nothing is uploaded.
          </p>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        accept={`${JOB_FILE_EXT},application/json,.json`}
        className={styles.hidden}
        onChange={(e) => { void onFile(e) }}
      />
    </div>
  )
}
