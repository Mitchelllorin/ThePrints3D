/**
 * Point loads carried down to the foundation (Mitchell, 14 Dec 2026: "Point
 * loads and stud packs ?").
 */
import { describe, it, expect, vi } from 'vitest'
vi.mock('./pdfRasterizer', () => ({ rasterizePDF: vi.fn(), rasterizeImage: vi.fn(), rasterizeFile: vi.fn() }))
import { carryPointLoads, beamLandings, type LoadWall } from './pointLoads'
import { memberKind } from './memberColours'
import { buildWallFraming } from './framingGeometry'
import * as THREE from 'three'
import { useAppStore } from '../store/useAppStore'
import { useConfigStore } from '../store/useConfigStore'
import { parseDescription } from './describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from './describe/describePlan'

/** A 6 m wall along x on every storey, one above the other. */
const stack = (levels: number[], extra: Partial<LoadWall> = {}): LoadWall[] =>
  levels.map((level, key) => ({ key, level, ax: 0, az: 0, bx: 6, bz: 0, thickM: 0.14, solid: false, openings: [], packs: [], ...extra }))

describe('carrying a load down', () => {
  it('a pack on the top floor gets a pack under it on every storey to the foundation', () => {
    const walls = stack([0, 1, 2, 3])
    walls[3] = { ...walls[3], packs: [{ atFrac: 0.5, studs: 3 }] }
    const { packs, notes } = carryPointLoads(walls, [])
    expect(packs.map((p) => p.key).sort()).toEqual([0, 1, 2])
    for (const p of packs) { expect(p.atFrac).toBeCloseTo(0.5); expect(p.studs).toBe(3); expect(p.load).toMatch(/3-pack on level/) }
    expect(notes).toEqual([])
  })

  it('stops at concrete, and flags a load over an opening or with no wall under it', () => {
    const walls = stack([-1, 0, 1])
    walls[0] = { ...walls[0], solid: true }
    walls[2] = { ...walls[2], packs: [{ atFrac: 0.5, studs: 3 }, { atFrac: 0.1, studs: 2 }] }
    walls[1] = { ...walls[1], openings: [{ t: 0.1, widthM: 0.9 }] }
    const { packs, notes } = carryPointLoads(walls, [{ level: 0, x: 3, z: 4, studs: 3, load: 'Post' }])
    expect(packs.map((p) => p.key)).toEqual([1])     // under the 3-pack only; nothing in the concrete
    expect(notes.map((n) => n.text).join(' ')).toMatch(/over an opening on the ground floor/)
    expect(notes.map((n) => n.text).join(' ')).toMatch(/Post: no wall under it/)
  })

  it('leaves a hand-placed pack alone, and puts nothing twice where one is already', () => {
    const walls = stack([0, 1])
    walls[1] = { ...walls[1], packs: [{ atFrac: 0.5, studs: 3 }] }
    walls[0] = { ...walls[0], packs: [{ atFrac: 0.51, studs: 4 }] }
    expect(carryPointLoads(walls, []).packs).toEqual([])
  })

  it('a beam end lands on the storey under its floor, a post one storey further down', () => {
    const land = beamLandings([{ level: 3, ends: [{ x: 0, z: 0, onWall: true }, { x: 0, z: 9, onWall: false }], posts: [{ x: 0, z: 9 }], plies: 4, spanM: 4, label: 'LVL' }])
    expect(land.map((l) => l.level)).toEqual([2, 1])
    expect(land[0].studs).toBe(4)                     // as wide as the beam's 4 plies
    expect(land[1].load).toMatch(/Post under the flush beam on level 3/)
  })
})

describe('the load path in the colour-coded framing', () => {
  it('point-load packs and beam posts each have their own colour', () => {
    const g = buildWallFraming({ length: 4, height: 2.44, thickness: 0.14, packs: [{ atM: 2, studs: 3, point: true }] })
    let point = 0
    g.traverse((o) => { if (o.userData.member === 'point') point++ })
    expect(point).toBe(3)
    expect(memberKind({ member: 'point' })).toBe('point')
    expect(memberKind({ info: 'Post under the beam · 6x6 or 3-ply 2x6, on a footing' })).toBe('post')
    expect(memberKind({ info: 'Joist hanger' })).toBeNull()
    expect(g).toBeInstanceOf(THREE.Group)
  })
})

describe('a described lo-rise', () => {
  const s = () => useAppStore.getState()
  it('comes with its loads carried down, and running it again changes nothing', () => {
    useConfigStore.getState().set({ buildType: 'residential-single', mfPodium: true, mfParkadeLevels: 0 })
    let spec = parseDescription('4 storey apartment building')
    for (let i = 0; i < 40; i++) { const q = nextQuestion(spec); if (!q) break; spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '') }
    s().clearWorkspace()
    s().buildFromDescription(toBuild(spec))
    const loadPacks = () => s().drawings[0].parsedWalls.flatMap((w) => (w.studPacks ?? []).filter((p) => p.load).map((p) => ({ ...p, level: w.level ?? 0 })))
    const first = loadPacks()
    expect(first.length).toBeGreaterThan(5)
    expect(new Set(first.map((p) => p.level)).has(0)).toBe(true)   // down to the ground floor
    const again = s().carryPointLoads(s().drawings[0].id)
    expect(again.added).toBe(first.length)
    expect(loadPacks()).toEqual(first)
    // A hand-placed pack stays, and gets one under it.
    const id = s().drawings[0].id
    const idx = s().drawings[0].parsedWalls.findIndex((w) => w.source === 'user' && (w.level ?? 0) === 2 && !w.studPacks?.length && (w.wallRole ?? '').endsWith('bearing') && Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 100)
    expect(idx).toBeGreaterThanOrEqual(0)
    s().updateUserWall(id, s().drawings[0].parsedWalls.slice(0, idx).filter((w) => w.source === 'user').length, { studPacks: [{ atFrac: 0.5, studs: 5 }] })
    s().carryPointLoads(id)
    const hand = s().drawings[0].parsedWalls[idx]
    expect(hand.studPacks?.some((p) => !p.load && p.studs === 5)).toBe(true)
    // Under it: a 5-pack in the wall below, or, where that wall has an
    // opening, a note that the header there has to carry it.
    const carried = loadPacks().some((p) => p.level === 1 && (p.load ?? '').startsWith('5-pack on level 2'))
      || s().pointLoadNotes.some((n) => n.startsWith('5-pack on level 2'))
    expect(carried).toBe(true)
    s().undo()
    expect(loadPacks().some((p) => (p.load ?? '').startsWith('5-pack on level 2'))).toBe(false)
  })
})
