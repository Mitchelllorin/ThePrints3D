/**
 * SEND A BUILDING AS A LINK.
 *
 * A framer wants the crew to see the building, and the crew have not all got
 * the app. So the building goes INSIDE the link: theprints3d.com/view/#b=...
 * opens it in 3D in any phone's browser, and nothing is uploaded anywhere. The
 * part after # never leaves the phone that opens it (browsers do not send it
 * to the server), so there is no server to run and nothing kept by us.
 *
 * WHAT RIDES IN THE LINK is what the user built, not what the app works out
 * from it: the walls, floors, roofs, doors and windows, stairs, balconies, the
 * notes and measurements, and the build settings that shape them (ceiling
 * height, stud size, siding). The 3D view rebuilds the framing from those on
 * the other phone. The model and build result, the plan reader's leftovers and
 * the drawing's own image are left out: a scanned print is megabytes, and the
 * building is the point. A sheet the app drew itself (Draw it, Describe it) is
 * a small SVG and does come along.
 *
 * A BUILDING MADE WITH DESCRIBE IT, NOT CHANGED SINCE, travels as its
 * description instead ("four storey apartment over P1 to P2, 8 suites a floor"
 * and the answers to the questions), and the viewer lays it out again: a link
 * of about a thousand characters instead of ten thousand, short enough for a
 * plain text message. Edit one wall and it goes as the building itself.
 *
 * Squeezed with deflate and written in base64url: a four-storey apartment over
 * two parkade levels, sent as the building, comes to about 12,000 characters,
 * which email and chat apps carry whole.
 */
import {
  captureJob, jobFingerprint, resetJob, restoreJob, useAppStore, type WorkspaceHistorySnapshot,
} from '../store/useAppStore'
import type { DescribeSpec } from './describe/parseDescription'
import { toBuild } from './describe/describePlan'
import { useConfigStore, type AppConfig } from '../store/useConfigStore'
import { useUISettingsStore, type UISettings } from '../store/useUISettingsStore'
import { useFloorplanLocalStore } from '../store/useFloorplanLocalStore'
import type { Drawing } from '../types'

/** Where links open. The page is the browser viewer (view.html). */
export const VIEW_URL = 'https://theprints3d.com/view/'
export const SHARE_VERSION = 1

/** Worked out again from the rest on the phone that opens the link. */
type Derived = 'model' | 'buildResult' | 'corrections' | 'detectedWallTypes' | 'constructionDecisions' | 'correctionCount'
export type SharedJob = Omit<WorkspaceHistorySnapshot, Derived>

/** Build settings that change what the building IS: sizes, members, units. */
const CONFIG_KEYS = [
  'activeUnit', 'lengthFormat', 'ceilingHeightM', 'buildType', 'roofOverhangIn',
  'bulkheadDropIn', 'bulkheadDepthIn', 'mfStoreys', 'mfPodium', 'mfSprinklered',
  'mfSuitesPerFloor', 'studSpacingIn', 'defaultStudSize', 'cornerType',
  'ceilingMember', 'ceilingSpacingIn', 'ceilingBoard', 'framingMaterial',
  'steelWidth', 'steelGauge', 'steelTrackTop', 'steelTrackBottom', 'steelDeflectionGapMm',
] as const satisfies readonly (keyof AppConfig)[]

/** Finishes that change how it LOOKS: board, sheathing, wrap, siding. */
const LOOK_KEYS = [
  'drywallVisible', 'drywallOrientation', 'boardKind', 'wetWallMethod',
  'sheathingVisible', 'wrapVisible', 'wrbKind', 'woodSheathing', 'cladding',
  'claddingVisible', 'memberColours', 'topPlatesHidden', 'heatingType',
  'finishTiming', 'finishesApplied',
] as const satisfies readonly (keyof UISettings)[]

/** Drawing fields a link does not need: the plan reader's working, and the
 *  walls (they travel once, in the job). */
const DRAWING_DROP = new Set([
  'file', 'rasterUrl', 'previewUrl', 'parsedWalls', 'parsedText', 'parsedSymbols',
  'parsedAnnotationCandidates', 'parseProgress',
])
/** A drawn sheet's SVG comes along up to this size; a bigger one is a print. */
const SVG_MAX_CHARS = 200_000

export interface SharedDrawing {
  meta: Record<string, unknown>
  /** The sheet itself, when the app drew it (an SVG). */
  svg?: string
}

/** The building itself: what was drawn, traced or edited. */
export interface ShareJobPayload {
  v: typeof SHARE_VERSION
  kind?: 'job'
  name: string
  drawings: SharedDrawing[]
  job: SharedJob
  config: Partial<AppConfig>
  look: Partial<UISettings>
}

/** A building made with Describe it and not changed since: its description. */
export interface ShareSpecPayload {
  v: typeof SHARE_VERSION
  kind: 'spec'
  name: string
  spec: DescribeSpec
  config: Partial<AppConfig>
  look: Partial<UISettings>
}

export type SharePayload = ShareJobPayload | ShareSpecPayload

/** A link that cannot be opened, said plainly. */
export class ShareLinkError extends Error {}

const pick = <T extends object, K extends keyof T>(o: T, keys: readonly K[]): Partial<T> => {
  const out: Partial<T> = {}
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k]
  return out
}

// ─── Making a link ───────────────────────────────────────────────────────────

/** The building on the workspace now, as a payload: its description when it
 *  is exactly what Describe it laid out, else the building itself. */
export async function currentSharePayload(): Promise<SharePayload> {
  const st = useAppStore.getState()
  const config = pick(useConfigStore.getState(), CONFIG_KEYS)
  const look = pick(useUISettingsStore.getState(), LOOK_KEYS)
  const name = st.drawings[0]?.name || 'A building'
  if (st.jobSpec && st.jobMark && jobFingerprint(st) === st.jobMark) {
    return { v: SHARE_VERSION, kind: 'spec', name, spec: st.jobSpec, config, look }
  }
  const job = captureJob()
  const drawings: SharedDrawing[] = []
  for (const d of st.drawings) {
    const meta: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(d)) if (!DRAWING_DROP.has(k)) meta[k] = v
    const f = d.file as File | null | undefined
    let svg: string | undefined
    if (f && /svg/i.test(f.type || f.name || '') && f.size <= SVG_MAX_CHARS) {
      try { svg = await f.text() } catch { svg = undefined }
    }
    drawings.push(svg ? { meta, svg } : { meta })
  }
  const { model, buildResult, corrections, detectedWallTypes, constructionDecisions, correctionCount, ...kept } = job
  void model; void buildResult; void corrections; void detectedWallTypes; void constructionDecisions; void correctionCount
  return { v: SHARE_VERSION, name, drawings, job: kept, config, look }
}

async function squeeze(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function unsqueeze(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return await new Response(stream).text()
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** Extra things a link can ask the viewer to open on. */
export interface ShareTarget {
  /** A suite by its number, "401". */
  suite?: string
}

/** The payload as the part after # (without the #). */
export async function encodeShareHash(p: SharePayload, target: ShareTarget = {}): Promise<string> {
  const data = toBase64Url(await squeeze(JSON.stringify(p)))
  const params = new URLSearchParams()
  if (target.suite) params.set('suite', target.suite)
  const extra = params.toString()
  return `b=${data}${extra ? `&${extra}` : ''}`
}

/** A whole link to the browser viewer. */
export async function shareLinkFor(p: SharePayload, target: ShareTarget = {}, base = VIEW_URL): Promise<string> {
  return `${base}#${await encodeShareHash(p, target)}`
}

// ─── Opening a link ──────────────────────────────────────────────────────────

/** What the part after # asks for: the building, and where to open on it. */
export function readShareHash(hash: string): { data: string | null; target: ShareTarget } {
  const h = hash.replace(/^#/, '')
  // The data is base64url, which has no & or =, so splitting on & is safe.
  const params = new URLSearchParams(h)
  const data = params.get('b')
  const suite = params.get('suite')?.trim()
  return { data: data && data.length ? data : null, target: suite ? { suite } : {} }
}

export async function decodeShareData(data: string): Promise<SharePayload> {
  let text: string
  try {
    text = await unsqueeze(fromBase64Url(data))
  } catch {
    throw new ShareLinkError('This link did not come through whole. Ask for it to be sent again.')
  }
  let p: SharePayload
  try { p = JSON.parse(text) as SharePayload } catch {
    throw new ShareLinkError('This link did not come through whole. Ask for it to be sent again.')
  }
  const isSpec = !!p && typeof p === 'object' && p.kind === 'spec' && !!p.spec && typeof p.spec === 'object'
  const isJob = !!p && typeof p === 'object' && p.kind !== 'spec' && !!(p as ShareJobPayload).job && Array.isArray((p as ShareJobPayload).drawings)
  if (!isSpec && !isJob) {
    throw new ShareLinkError('This link is not a ThePrints3D building.')
  }
  if (typeof p.v !== 'number' || p.v > SHARE_VERSION) {
    throw new ShareLinkError('This building was sent from a newer version of ThePrints3D. Update the app, or open it there.')
  }
  return p
}

/** The drawings a payload carries, as the workspace holds them. */
export function drawingsFromPayload(p: ShareJobPayload): Drawing[] {
  return p.drawings.map((d) => {
    let file: File | null = null
    let url = ''
    if (d.svg) {
      file = new File([d.svg], 'drawn-project.svg', { type: 'image/svg+xml' })
      url = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : ''
    }
    const walls = p.job.drawingStates.find((x) => x.id === d.meta.id)?.parsedWalls ?? []
    return {
      parsedText: [], parsedSymbols: [], parsedAnnotationCandidates: [],
      ...d.meta,
      file: file as unknown as File,
      rasterUrl: url,
      previewUrl: url || null,
      parsedWalls: walls,
    } as unknown as Drawing
  })
}

/**
 * Put a shared building on the workspace, replacing what is there. The
 * settings it was built with come first, so it frames the way it was sent.
 */
export function openSharedBuilding(p: SharePayload): void {
  useConfigStore.getState().set(pick(p.config ?? {}, CONFIG_KEYS))
  useUISettingsStore.getState().set(pick(p.look ?? {}, LOOK_KEYS))
  if (p.kind === 'spec') {
    // Laid out again from its description, as Describe it did on the phone
    // that sent it. It opens on its own: no undo back past it.
    resetJob()
    useAppStore.getState().buildFromDescription(toBuild(p.spec))
    useAppStore.setState((s) => { s.historyPast = []; s.historyFuture = [] })
    // Laying it out sets the settings it was described with (9 ft walls, 2x6);
    // the sender may have changed them since in Settings, and the building is
    // the one they are looking at, so theirs go back on top.
    useConfigStore.getState().set(pick(p.config ?? {}, CONFIG_KEYS))
    useUISettingsStore.getState().set(pick(p.look ?? {}, LOOK_KEYS))
    useFloorplanLocalStore.getState().setActiveLevel(Math.max(0, useAppStore.getState().levelNaming?.belowGrade ?? 0))
    return
  }
  const fresh = useAppStore.getState()
  const snapshot: WorkspaceHistorySnapshot = {
    ...p.job,
    model: fresh.model,
    buildResult: null,
    corrections: [],
    detectedWallTypes: [],
    constructionDecisions: fresh.constructionDecisions,
    correctionCount: 0,
  } as WorkspaceHistorySnapshot
  restoreJob(drawingsFromPayload(p), snapshot)
  // On the first storey above grade (Level 1 over a parkade, Ground on a house).
  useFloorplanLocalStore.getState().setActiveLevel(Math.max(0, p.job.levelNaming?.belowGrade ?? 0))
}
