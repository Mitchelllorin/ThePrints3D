import { describe, it, expect } from 'vitest'
import { joinRoof, joinedRoofFor, planArea, summarizeJoinedRoof, wingEnds, isOrthogonalOutline, type P2, type JoinedRoof } from './joinedRoof'

const count = (r: JoinedRoof, kind: 'ridge' | 'hip' | 'valley') => r.lines.filter((l) => l.kind === kind).length
const faceArea = (r: JoinedRoof) => r.faces.reduce((s, f) => s + planArea(f.loop), 0)
const close = (a: number, b: number, tol = 1e-3) => Math.abs(a - b) < tol

// Wall lines in metres, x across and z down. Wings 4 m wide, 6:12.
const L: P2[] = [[0, 0], [12, 0], [12, 12], [8, 12], [8, 4], [0, 4]]
const T: P2[] = [[0, 0], [16, 0], [16, 4], [10, 4], [10, 12], [6, 12], [6, 4], [0, 4]]
const U: P2[] = [[0, 0], [16, 0], [16, 10], [12, 10], [12, 4], [4, 4], [4, 10], [0, 10]]
// Main wing 4 m, side wing only 2 m wide: a lower ridge that dies into the main roof.
const narrowL: P2[] = [[0, 0], [12, 0], [12, 4], [10, 4], [10, 10], [8, 10], [8, 4], [0, 4]]

describe('joinRoof: one roof over the wings', () => {
  it('a plain box gable is one ridge, full length, at half the span times the pitch', () => {
    const r = joinRoof({ outline: [[0, 0], [10, 0], [10, 6], [0, 6]], pitch: 0.5, ends: 'gable', eaveOverhangM: 0 })!
    expect(count(r, 'ridge')).toBe(1)
    expect(count(r, 'hip') + count(r, 'valley')).toBe(0)
    const ridge = r.lines[0]
    expect(close(Math.hypot(ridge.b[0] - ridge.a[0], ridge.b[2] - ridge.a[2]), 10)).toBe(true)
    expect(close(ridge.a[1], 1.5)).toBe(true)
    expect(r.gables.length).toBe(2)
  })

  it('a plain box hip has four hips and a ridge of length minus span', () => {
    const r = joinRoof({ outline: [[0, 0], [10, 0], [10, 6], [0, 6]], pitch: 0.5, ends: 'hip', eaveOverhangM: 0 })!
    expect(count(r, 'hip')).toBe(4)
    expect(count(r, 'ridge')).toBe(1)
    const q = summarizeJoinedRoof(r)
    expect(close(q.ridgeM, 4)).toBe(true)
  })

  it('an L is ONE roof: a hip at the outside corner, a valley at the inside one, gables at the wing ends', () => {
    const r = joinRoof({ outline: L, pitch: 0.5, ends: 'gable', eaveOverhangM: 0 })!
    expect(count(r, 'hip')).toBe(1)
    expect(count(r, 'valley')).toBe(1)
    expect(count(r, 'ridge')).toBe(2)
    expect(r.gables.length).toBe(2)
    // Equal wings: both ridges at the same height (they meet, no step).
    const ridges = r.lines.filter((l) => l.kind === 'ridge')
    for (const l of ridges) { expect(close(l.a[1], 1)).toBe(true); expect(close(l.b[1], 1)).toBe(true) }
    // The miter: hip and valley both at 45° in plan, on the corner's diagonal.
    for (const l of r.lines.filter((x) => x.kind !== 'ridge')) {
      expect(close(Math.abs(l.b[0] - l.a[0]), Math.abs(l.b[2] - l.a[2]))).toBe(true)
    }
    const hip = r.lines.find((l) => l.kind === 'hip')!
    expect([hip.a, hip.b].some((p) => close(p[0], 12) && close(p[2], 0))).toBe(true)
    const valley = r.lines.find((l) => l.kind === 'valley')!
    expect([valley.a, valley.b].some((p) => close(p[0], 8) && close(p[2], 4))).toBe(true)
    // Every square metre of the footprint is under exactly one face.
    expect(close(faceArea(r), planArea(r.outer))).toBe(true)
  })

  it('a T has two valleys and the stem ridge meets the main ridge', () => {
    const r = joinRoof({ outline: T, pitch: 0.5, ends: 'gable', eaveOverhangM: 0 })!
    expect(count(r, 'valley')).toBe(2)
    expect(count(r, 'hip')).toBe(0)
    expect(r.gables.length).toBe(3)
    expect(close(faceArea(r), planArea(r.outer))).toBe(true)
  })

  it('a U has two hips and two valleys', () => {
    const r = joinRoof({ outline: U, pitch: 0.5, ends: 'gable', eaveOverhangM: 0.4 })!
    expect(count(r, 'hip')).toBe(2)
    expect(count(r, 'valley')).toBe(2)
    expect(r.gables.length).toBe(2)
    expect(close(faceArea(r), planArea(r.outer))).toBe(true)
  })

  it('a narrower wing has a lower ridge, and its valleys stop where that ridge lands', () => {
    const r = joinRoof({ outline: narrowL, pitch: 0.5, ends: 'gable', eaveOverhangM: 0 })!
    const ridges = r.lines.filter((l) => l.kind === 'ridge')
    const heights = ridges.map((l) => l.a[1]).sort((a, b) => a - b)
    expect(close(heights[0], 0.5)).toBe(true)    // 2 m wing: 1 m run × 0.5
    expect(close(heights[heights.length - 1], 1)).toBe(true)
    const valleys = r.lines.filter((l) => l.kind === 'valley')
    expect(valleys.length).toBe(2)
    for (const v of valleys) expect(Math.max(v.a[1], v.b[1])).toBeLessThan(0.5 + 1e-3)
    expect(close(faceArea(r), planArea(r.outer))).toBe(true)
  })

  it('a hip roof over an L hips every end', () => {
    const r = joinRoof({ outline: L, pitch: 0.5, ends: 'hip', eaveOverhangM: 0.3 })!
    expect(count(r, 'hip')).toBe(5)
    expect(count(r, 'valley')).toBe(1)
    expect(r.gables.length).toBe(0)
  })

  it('the overhang lowers the eave below the top plate and keeps the wall line at zero', () => {
    const r = joinRoof({ outline: L, pitch: 0.5, ends: 'gable', eaveOverhangM: 0.4 })!
    expect(close(r.eaveY, -0.2)).toBe(true)
    expect(close(r.heightAt([6, 0]), 0)).toBe(true)
  })

  it('wing ends are the walls at the tips of the wings', () => {
    const ends = wingEnds(L)
    // [12,12]→[8,12] and [0,4]→[0,0]
    expect(ends).toEqual([false, false, true, false, false, true])
  })

  it('only square-cornered outlines are joined', () => {
    expect(isOrthogonalOutline(L)).toBe(true)
    expect(isOrthogonalOutline([[0, 0], [10, 0], [6, 6]])).toBe(false)
  })

  it('a roof area joins only for gable, truss or hip types, and only over a shape', () => {
    const shape = L.map(([x, z]) => [x / 12, z / 12] as [number, number])
    expect(joinedRoofFor({ elementType: 'Gable', shape }, 12, 12, 0.5, 0)).not.toBeNull()
    expect(joinedRoofFor({ elementType: 'Hip', shape }, 12, 12, 0.5, 0)).not.toBeNull()
    expect(joinedRoofFor({ elementType: 'Flat', shape }, 12, 12, 0.5, 0)).toBeNull()
    expect(joinedRoofFor({ elementType: 'Gable' }, 12, 12, 0.5, 0)).toBeNull()
  })

  it('takeoff quantities: covering is plan area times the slope factor', () => {
    const r = joinRoof({ outline: L, pitch: 0.5, ends: 'gable', eaveOverhangM: 0 })!
    const q = summarizeJoinedRoof(r)
    expect(close(q.surfaceAreaM2, planArea(L) * Math.sqrt(1.25))).toBe(true)
    // Eave runs: the 48 m of wall less the two 4 m gable ends.
    expect(close(q.eaveM, 40)).toBe(true)
  })
})
