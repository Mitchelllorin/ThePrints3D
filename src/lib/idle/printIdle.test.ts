import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { LINES, ROUTINES, beginIdle, danceAt, nextLine, printIdle, BEAT } from './printIdle'
import { bendHose, createHoseGeometry, solveJoint } from './hose'

describe('the dancing print', () => {
  it('has short, distinct lines that end in a full stop', () => {
    const all = Object.values(LINES).flat()
    expect(new Set(all).size).toBe(all.length)
    for (const l of all) {
      expect(l.length, l).toBeLessThanOrEqual(40)
      expect(l, l).toMatch(/^[A-Z].*\.$/)
    }
  })

  it('never says a line again until ten others have gone by', () => {
    for (const routine of [...ROUTINES, 'something-new']) {
      const said: string[] = []
      for (let i = 0; i < 400; i++) {
        const next = nextLine(routine, said)
        expect(said.slice(-10), `${routine} #${i}`).not.toContain(next)
        said.push(next)
      }
    }
  })

  it('takes each routine in turn, with a fresh line every time', () => {
    const seen = new Set<string>()
    let last = ''
    for (let i = 0; i < ROUTINES.length * 3; i++) {
      seen.add(beginIdle())
      expect(printIdle.line).toBeTruthy()
      expect(printIdle.line).not.toBe(last)
      last = printIdle.line
    }
    expect([...seen].sort()).toEqual([...ROUTINES].sort())
  })

  it.each(['shuffle', 'twist', 'jacks', 'walk'] as const)('%s moves smoothly, feet on or above the floor, and starts and ends standing', (routine) => {
    const flat = (p: ReturnType<typeof danceAt>) => [p.lift, p.yaw, p.roll, ...p.feet.flat(), ...p.hands.flat()]
    const rest = flat(danceAt(routine, 0, 0, 0.1))
    let was: number[] | null = null
    for (let tp = 0; tp <= 9; tp += 0.01) {
      const env = Math.min(1, tp / 0.6) * Math.min(1, (9 - tp) / 0.8)
      const e = env * env * (3 - 2 * env)
      const p = danceAt(routine, tp, e, 0.1)
      const now = flat(p)
      expect(now.every(Number.isFinite)).toBe(true)
      for (const f of p.feet) expect(f[1]).toBeGreaterThanOrEqual(0)
      if (was) {
        const step = Math.max(...now.map((v, i) => Math.abs(v - (was as number[])[i])))
        expect(step, `${routine} at ${tp.toFixed(2)} s`).toBeLessThan(0.08)
      }
      was = now
    }
    flat(danceAt(routine, 9, 0, 0.1)).forEach((v, i) => expect(v).toBeCloseTo(rest[i], 6))
    expect(BEAT).toBeGreaterThan(0)
  })

  it('bends a limb through a joint at the right lengths, and the hose follows it', () => {
    const geo = createHoseGeometry()
    const root = new THREE.Vector3(0, 2, 0)
    const out = new THREE.Vector3()
    for (const reach of [0.5, 1.2, 1.9, 2.5]) {
      const tip = new THREE.Vector3(0.3, 2 - reach, 0.1)
      solveJoint(root, tip, 1, 1, new THREE.Vector3(0, 0, 1), out)
      expect(out.distanceTo(root)).toBeCloseTo(1, 5)
      if (reach < 1.9) expect(out.distanceTo(tip)).toBeCloseTo(1, 5)
      expect(out.z).toBeGreaterThanOrEqual(0)
      bendHose(geo, root, out, tip, 0.05, 0.04)
      expect(Array.from(geo.attributes.position.array as Float32Array).every(Number.isFinite)).toBe(true)
    }
  })
})
