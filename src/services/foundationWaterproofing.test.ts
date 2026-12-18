import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { FOUNDATION_WP, buildFoundationWaterproofing } from './foundationWaterproofing'

const infos = (g: THREE.Group) => g.children.map((c) => c.userData.info as string)

describe('buildFoundationWaterproofing', () => {
  it('puts a membrane and a drainage board on the outside face', () => {
    const g = buildFoundationWaterproofing({ length: 10, height: 3, thickness: 0.3, outward: 1, drain: false })
    expect(infos(g)).toContain(FOUNDATION_WP.membrane.label)
    expect(infos(g)).toContain(FOUNDATION_WP.drainBoard.label)
    expect(infos(g)).not.toContain(FOUNDATION_WP.drainPipe.label)
    for (const c of g.children) expect(c.position.z).toBeGreaterThan(0.15)
    // Membrane against the concrete, the board outside it.
    const mem = g.children.find((c) => c.userData.info === FOUNDATION_WP.membrane.label)!
    const board = g.children.find((c) => c.userData.info === FOUNDATION_WP.drainBoard.label)!
    expect(board.position.z).toBeGreaterThan(mem.position.z)
  })

  it('runs the membrane the full height in courses', () => {
    const g = buildFoundationWaterproofing({ length: 5, height: 3.2, thickness: 0.3, outward: -1, drain: false })
    const courses = g.children.filter((c) => c.userData.info === FOUNDATION_WP.membrane.label)
    expect(courses).toHaveLength(4)
    const top = Math.max(...courses.map((c) => c.position.y + ((c as THREE.Mesh).geometry as THREE.BoxGeometry).parameters.height / 2))
    expect(top).toBeGreaterThan(3.19)
    for (const c of g.children) expect(c.position.z).toBeLessThan(0)
  })

  it('lays the perimeter drain in stone below the base on the lowest level', () => {
    const g = buildFoundationWaterproofing({ length: 8, height: 3, thickness: 0.3, outward: 1, drain: true })
    const pipe = g.children.find((c) => c.userData.info === FOUNDATION_WP.drainPipe.label)!
    const stone = g.children.find((c) => c.userData.info === FOUNDATION_WP.stone.label)!
    expect(pipe.position.y).toBeLessThan(0)
    expect(stone.position.y).toBeLessThan(0)
    expect(pipe.position.z).toBeCloseTo(stone.position.z)
  })

  it('draws nothing on a wall too short to have a face', () => {
    expect(buildFoundationWaterproofing({ length: 0.01, height: 3, thickness: 0.3, outward: 1, drain: true }).children).toHaveLength(0)
  })
})

describe('a cast wall above grade', () => {
  it('takes the barrier straight on its face with no sheathing board', async () => {
    const { buildWallEnvelope } = await import('./framingGeometry')
    const { wrbLayer } = await import('./constructionCode')
    const g = buildWallEnvelope({ length: 4, height: 3, thickness: 0.3, outward: 1, sheathing: null, wrb: wrbLayer('fluid') })
    expect(g.userData.sheetCount).toBe(0)
    expect(g.children.length).toBeGreaterThan(0)
    for (const c of g.children) expect(c.userData.layer).toBe('sheathing') // the barrier's meshes share the skin's layer
  })
})
