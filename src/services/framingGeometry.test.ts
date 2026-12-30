import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildFloorDeck, buildFloorJoists, buildRoofByType, buildFinkTrussRoof, buildWallFraming, buildRidgeRoof, ridgeIsShaped, openingPlies, trimmerPlies, OPENING_DOUBLE_SPAN_M, buildWallEnvelope, buildWallCladding, buildWallDrywall, buildVeneerSupport, buildBoxOut, buildBulkhead, kingsPerEnd, jacksPerEnd } from './framingGeometry'
import {
  sheathingLayer, wrbLayer, wallTakesEnvelope, claddingSpec, recommendedWrb, boardSpec,
  finishesVisible,
} from './constructionCode'
import { outwardSign, inwardSign } from './wallFacing'

const meshCount = (g: THREE.Object3D) => {
  let n = 0
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++ })
  return n
}

/** First mesh in a group, in traversal order. */
const firstMesh = (g: THREE.Object3D): THREE.Mesh => {
  let found: THREE.Mesh | null = null
  g.traverse((o) => { const m = o as THREE.Mesh; if (!found && m.isMesh) found = m })
  if (!found) throw new Error('group has no meshes')
  return found
}

/** Every mesh whose nameplate text matches. */
const withInfo = (g: THREE.Object3D, re: RegExp) => {
  const out: THREE.Mesh[] = []
  g.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh && typeof m.userData.info === 'string' && re.test(m.userData.info)) out.push(m)
  })
  return out
}

describe('exterior envelope: sheathing + housewrap', () => {
  const base = { length: 6, height: 2.44, thickness: 0.1905, outward: 1 as const }
  const wood = sheathingLayer('wood')
  const steel = sheathingLayer('steel')

  it('specs glass-mat on steel and OSB on wood', () => {
    // Steel studs + wood sheathing is not how these walls are built.
    expect(wood.label).toMatch(/OSB/)
    expect(steel.label).toMatch(/Glass-mat/)
    expect(steel.brand).toMatch(/DensGlass/)
    expect(wrbLayer()!.brand).toMatch(/Tyvek/)
  })

  it('stacks outward from the stud face: sheathing, then wrap', () => {
    const g = buildWallEnvelope({ ...base, sheathing: wood, wrb: wrbLayer() })
    const sheets = withInfo(g, /OSB/)
    const wrap = withInfo(g, /housewrap/i)
    expect(sheets.length).toBeGreaterThan(0)
    expect(wrap.length).toBeGreaterThan(0)
    const studFace = base.thickness / 2
    const sheathZ = Math.min(...sheets.map((m) => m.position.z))
    const wrapZ = Math.min(...wrap.map((m) => m.position.z))
    // Both outboard of the studs, and the wrap sits on TOP of the sheathing.
    expect(sheathZ).toBeGreaterThan(studFace)
    expect(wrapZ).toBeGreaterThan(sheathZ)
  })

  it('puts the skin on the side the caller says is outside', () => {
    const plus = buildWallEnvelope({ ...base, outward: 1, sheathing: wood, wrb: null })
    const minus = buildWallEnvelope({ ...base, outward: -1, sheathing: wood, wrb: null })
    expect(withInfo(plus, /OSB/).every((m) => m.position.z > 0)).toBe(true)
    expect(withInfo(minus, /OSB/).every((m) => m.position.z < 0)).toBe(true)
  })

  it('omits the wrap when it is switched off, keeping the sheathing', () => {
    const g = buildWallEnvelope({ ...base, sheathing: wood, wrb: null })
    expect(withInfo(g, /OSB/).length).toBeGreaterThan(0)
    expect(withInfo(g, /housewrap/i).length).toBe(0)
  })

  it('cuts both layers around a door, and counts sheets for takeoff', () => {
    const solid = buildWallEnvelope({ ...base, sheathing: wood, wrb: wrbLayer() })
    const holed = buildWallEnvelope({
      ...base, sheathing: wood, wrb: wrbLayer(),
      openings: [{ centerM: 3, widthM: 1.8, type: 'door' }],
    })
    expect(holed.userData.sheetCount as number).toBeLessThan(solid.userData.sheetCount as number)
    expect(withInfo(holed, /housewrap/i).length).toBeGreaterThan(0)
    // No wrap piece may span the doorway at door height.
    for (const m of withInfo(holed, /housewrap/i)) {
      m.geometry.computeBoundingBox()
      const bb = m.geometry.boundingBox!
      const x0 = m.position.x + bb.min.x, x1 = m.position.x + bb.max.x
      const y0 = m.position.y + bb.min.y, y1 = m.position.y + bb.max.y
      const overlaps = x0 < 0.9 && x1 > -0.9 && y0 < 2.06 && y1 > 0
      expect(overlaps).toBe(false)
    }
  })

  it('offers a WRB per what goes over it, and none when the sheathing carries it', () => {
    // Tar paper is not obsolete — still the norm under stucco and adhered stone.
    expect(wrbLayer('housewrap')?.brand).toMatch(/Tyvek/)
    expect(wrbLayer('felt')?.label).toMatch(/felt/i)
    expect(wrbLayer('fluid')?.label).toMatch(/Fluid/i)
    // ZIP-style sheathing already has the barrier on its face; a second one would
    // be wrong, so there is no layer to add.
    expect(wrbLayer('integrated')).toBeNull()
    expect(wrbLayer()?.label).toMatch(/housewrap/i)   // default
  })

  it('renders whichever barrier is chosen, still outboard of the sheathing', () => {
    for (const kind of ['housewrap', 'felt', 'fluid'] as const) {
      const layer = wrbLayer(kind)!
      const g = buildWallEnvelope({ ...base, sheathing: wood, wrb: layer })
      const sheets = withInfo(g, /OSB/)
      const barrier = withInfo(g, new RegExp(layer.label.split(' ')[0], 'i'))
      expect(barrier.length).toBeGreaterThan(0)
      expect(Math.min(...barrier.map((m) => m.position.z)))
        .toBeGreaterThan(Math.min(...sheets.map((m) => m.position.z)))
    }
  })

  it('offers OSB and plywood on wood, glass-mat regardless on steel', () => {
    expect(sheathingLayer('wood', 'osb').label).toMatch(/OSB/)
    expect(sheathingLayer('wood', 'plywood').label).toMatch(/plywood/i)
    // Different real thicknesses — the wall's outside face genuinely moves.
    expect(sheathingLayer('wood', 'plywood').thicknessM)
      .toBeGreaterThan(sheathingLayer('wood', 'osb').thicknessM)
    // Steel ignores the wood choice entirely.
    expect(sheathingLayer('steel', 'plywood').label).toMatch(/Glass-mat/)
  })

  it('only exterior stud walls take an envelope', () => {
    expect(wallTakesEnvelope('exterior-bearing', 'wood-2x8')).toBe(true)
    expect(wallTakesEnvelope('partition', 'wood-2x4')).toBe(false)
    expect(wallTakesEnvelope('interior-bearing', 'wood-2x6')).toBe(false)
    expect(wallTakesEnvelope('exterior-bearing', 'cmu')).toBe(false)  // its own assembly
  })
})

describe('finishes appear when you say, not when you pull the wall', () => {
  it('holds finishes back until asked, in "later" mode', () => {
    expect(finishesVisible('later', false, false)).toBe(false)
    expect(finishesVisible('later', true, false)).toBe(true)
  })

  it('clads as you build, in "live" mode', () => {
    expect(finishesVisible('live', false, false)).toBe(true)
  })

  it('hides finishes mid-trace either way — you cannot draw through a clad wall', () => {
    expect(finishesVisible('live', true, true)).toBe(false)
    expect(finishesVisible('later', true, true)).toBe(false)
  })
})

describe('the wall rule, whole matrix', () => {
  // Only exterior walls get sheathing; interior walls get board on BOTH faces.
  // Locked as a table because it is the rule most easily broken by a change
  // somewhere else — every role, stated once.
  const ROLES = [
    { role: 'exterior-bearing', sheathed: true },
    { role: 'interior-bearing', sheathed: false },
    { role: 'interior-non-bearing', sheathed: false },
    { role: 'partition', sheathed: false },
  ] as const

  it('sheathes exterior walls and nothing else', () => {
    for (const { role, sheathed } of ROLES) {
      expect(wallTakesEnvelope(role, 'wood-2x6')).toBe(sheathed)
    }
  })

  it('boards interior walls both sides, exterior walls one', () => {
    for (const { role, sheathed } of ROLES) {
      // DrywallLayer asks exactly this question to decide bothSides.
      const bothSides = !wallTakesEnvelope(role, 'wood-2x6')
      expect(bothSides).toBe(!sheathed)
      const g = buildWallDrywall({ length: 6, height: 2.44, thickness: 0.14, bothSides, inward: 1 })
      const sides = new Set<number>()
      g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) sides.add(Math.sign(m.position.z)) })
      expect(sides.size).toBe(bothSides ? 2 : 1)
    }
  })

  it('treats a wall with NO role as interior — the safe way to be wrong', () => {
    // Legacy/auto walls carry no role. Boarding both faces and leaving them
    // unsheathed is recoverable; sheathing an interior partition is not.
    expect(wallTakesEnvelope(undefined, 'wood-2x6')).toBe(false)
  })

  it('leaves masonry out of it entirely', () => {
    // CMU is a solid assembly, not a sheathed stud wall — no sheathing either way.
    expect(wallTakesEnvelope('exterior-bearing', 'cmu')).toBe(false)
  })
})

describe('drywall goes inside, sheathing goes outside', () => {
  const base = { length: 6, height: 2.44, thickness: 0.1905 }

  it('boards both faces of an interior partition', () => {
    const g = buildWallDrywall({ ...base, bothSides: true })
    const zs = new Set<number>()
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) zs.add(Math.sign(m.position.z)) })
    expect(zs.has(1)).toBe(true)
    expect(zs.has(-1)).toBe(true)
  })

  it('boards an exterior wall on the INSIDE face only', () => {
    // The outside face takes sheathing + WRB + cladding. Drywall out there would
    // be nonsense, and it used to happen: bothSides defaulted to true for every
    // wall, so exterior walls got boarded outside and then sheathed over the top.
    for (const inward of [1, -1] as const) {
      const g = buildWallDrywall({ ...base, bothSides: false, inward })
      const meshes: THREE.Mesh[] = []
      g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) meshes.push(m) })
      expect(meshes.length).toBeGreaterThan(0)
      expect(meshes.every((m) => Math.sign(m.position.z) === inward)).toBe(true)
    }
  })

  it('knows which boards can go behind tile in a wet area', () => {
    // Cement board tolerates water; KERDI-BOARD IS the waterproofing. Plain
    // gypsum behind a shower is how you rot a wall out.
    expect(boardSpec('gypsum-half').wetRated).toBe(false)
    expect(boardSpec('mold-resistant').wetRated).toBe(false)   // resists mould, still not a tile backer
    expect(boardSpec('cement-board').wetRated).toBe(true)
    expect(boardSpec('glassmat-tile').wetRated).toBe(true)
    expect(boardSpec('foam-waterproof').wetRated).toBe(true)
    expect(boardSpec('foam-waterproof').brand).toMatch(/Schluter/)
    // Only Type X is fire-rated — the board a garage separation needs.
    expect(boardSpec('gypsum-type-x').fireRated).toBe(true)
    expect(boardSpec('gypsum-half').fireRated).toBe(false)
  })

  it('boards at the chosen product real thickness', () => {
    // 5/8" Type X is genuinely thicker than 1/2" gypsum, so the finished face
    // moves — the same reason OSB and plywood are not interchangeable outside.
    const half = boardSpec('gypsum-half')
    const typeX = boardSpec('gypsum-type-x')
    expect(typeX.thicknessM).toBeGreaterThan(half.thicknessM)
    const a = buildWallDrywall({ ...base, bothSides: false, inward: 1, board: half })
    const b = buildWallDrywall({ ...base, bothSides: false, inward: 1, board: typeX })
    expect(firstMesh(b).position.z).toBeGreaterThan(firstMesh(a).position.z)
    expect(withInfo(b, /Type X/).length).toBeGreaterThan(0)
  })

  it('never lands drywall and sheathing on the same face of a wall', () => {
    // The two layers ask the SAME module which way the wall faces, so this holds
    // by construction — but it is the failure that would look worst, so lock it.
    const wall = { x1: 0, y1: 0, x2: 100, y2: 0, level: 0 }
    const centroid = { x: 50, y: 50 }   // building sits below the wall in plan
    const out = outwardSign(wall, centroid)
    const inn = inwardSign(wall, centroid)
    expect(inn).toBe(out === 1 ? -1 : 1)

    const board = buildWallDrywall({ ...base, bothSides: false, inward: inn })
    const skin = buildWallEnvelope({
      ...base, outward: out, sheathing: sheathingLayer('wood'), wrb: null,
    })
    expect(Math.sign(firstMesh(board).position.z))
      .not.toBe(Math.sign(firstMesh(skin).position.z))
  })
})

describe('cladding', () => {
  const base = { length: 6, height: 2.44, standoff: 0.11, outward: 1 as const }

  it('stands brick off on a cavity, and hangs lap siding tight', () => {
    const brick = claddingSpec('brick-veneer')!
    const lap = claddingSpec('vinyl-lap')!
    // Brick's drained cavity is why a brick wall's outside face lands further out.
    expect(brick.gapM).toBeGreaterThan(0)
    expect(brick.needsLedge).toBe(true)
    expect(lap.gapM).toBe(0)
    expect(lap.needsLedge).toBe(false)
    // Rainscreen panel is furred off too.
    expect(claddingSpec('panel')!.gapM).toBeGreaterThan(0)
    expect(claddingSpec('none')).toBeNull()
  })

  it('lays coursed siding in courses and continuous finishes in one skin', () => {
    const lap = buildWallCladding({ ...base, spec: claddingSpec('fiber-cement-lap')! })
    const stucco = buildWallCladding({ ...base, spec: claddingSpec('stucco')! })
    expect(lap.userData.courseCount as number).toBeGreaterThan(1)
    expect(stucco.userData.courseCount as number).toBe(0)
    // Courses should roughly cover the wall at the spec'd exposure.
    const exposure = claddingSpec('fiber-cement-lap')!.exposureM!
    expect(lap.userData.courseCount as number).toBe(Math.ceil(base.height / exposure))
  })

  it('sits outboard of everything already on the wall', () => {
    const g = buildWallCladding({ ...base, spec: claddingSpec('wood-lap')! })
    const meshes = withInfo(g, /Wood lap/)
    expect(meshes.length).toBeGreaterThan(0)
    for (const m of meshes) expect(m.position.z).toBeGreaterThan(base.standoff)
  })

  it('puts brick further out than lap siding on the same wall', () => {
    const lapSpec = claddingSpec('vinyl-lap')!
    const brickSpec = claddingSpec('brick-veneer')!
    const lapZ = base.standoff + lapSpec.gapM + lapSpec.thicknessM / 2
    const brickZ = base.standoff + brickSpec.gapM + brickSpec.thicknessM / 2
    expect(brickZ - lapZ).toBeGreaterThan(0.05)   // ~4", a real footprint change
  })

  it('honours the outward side', () => {
    const spec = claddingSpec('vinyl-lap')!
    const out = buildWallCladding({ ...base, outward: -1, spec })
    expect(withInfo(out, /Vinyl/).every((m) => m.position.z < 0)).toBe(true)
  })

  it('cuts around a door, coursed and continuous alike', () => {
    const door = [{ centerM: 3, widthM: 1.8, type: 'door' as const }]
    for (const kind of ['fiber-cement-lap', 'stucco'] as const) {
      const g = buildWallCladding({ ...base, spec: claddingSpec(kind)!, openings: door })
      const meshes = withInfo(g, /./)
      expect(meshes.length).toBeGreaterThan(0)
      for (const m of meshes) {
        m.geometry.computeBoundingBox()
        const bb = m.geometry.boundingBox!
        const x0 = m.position.x + bb.min.x, x1 = m.position.x + bb.max.x
        const y0 = m.position.y + bb.min.y, y1 = m.position.y + bb.max.y
        // Doorway is x -0.9..0.9, y 0..2.06 in wall-local space.
        const overlaps = x0 < 0.9 - 1e-6 && x1 > -0.9 + 1e-6 && y0 < 2.06 - 1e-6 && y1 > 1e-6
        expect(overlaps).toBe(false)
      }
    }
  })

  it('asks for felt behind wet-applied finishes and housewrap behind the rest', () => {
    // Stucco and adhered stone bond to synthetic wrap and ruin its drainage.
    expect(recommendedWrb('stucco')).toBe('felt')
    expect(recommendedWrb('stone-veneer')).toBe('felt')
    expect(recommendedWrb('vinyl-lap')).toBe('housewrap')
    expect(recommendedWrb('brick-veneer')).toBe('housewrap')
  })

  it('asks for an air/vapour barrier on steel, and lets a wet finish overrule it', () => {
    // Steel walls are sheathed in DensGlass and detailed with an AVB, not
    // housewrap — housewrap there is a residential answer to a commercial wall.
    expect(recommendedWrb('none', 'steel')).toBe('avb')
    expect(recommendedWrb('panel', 'steel')).toBe('avb')
    expect(recommendedWrb('vinyl-lap', 'steel')).toBe('avb')
    // …but a wet-applied finish still wins: it will wreck a membrane it bonds to
    // no matter what is behind it.
    expect(recommendedWrb('stucco', 'steel')).toBe('felt')
    // Wood is unchanged.
    expect(recommendedWrb('vinyl-lap', 'wood')).toBe('housewrap')
  })

  it('renders the air/vapour barrier like any other', () => {
    const avb = wrbLayer('avb')!
    expect(avb.label).toMatch(/vapour/i)
    const g = buildWallEnvelope({
      length: 6, height: 2.44, thickness: 0.1524, outward: 1,
      sheathing: sheathingLayer('steel'), wrb: avb,
    })
    const sheets = withInfo(g, /Glass-mat/)
    const barrier = withInfo(g, /vapour/i)
    expect(sheets.length).toBeGreaterThan(0)
    expect(barrier.length).toBeGreaterThan(0)
    expect(Math.min(...barrier.map((m) => m.position.z)))
      .toBeGreaterThan(Math.min(...sheets.map((m) => m.position.z)))
  })
})

describe('floor openings are framed (BCBC 9.23.9.5, 9.23.9.6)', () => {
  const base = { lenX: 8, lenZ: 6, element: '2x10', ocM: 0.4064 }
  // A 3'x10' stairwell: header spans the 0.91 m dimension → under 1.2 m → single.
  const stairwell = { x: 0, z: 0, w: 0.91, d: 3.05 }

  it('doubles the header only past 1.2 m (9.23.9.5)', () => {
    expect(openingPlies(0.91)).toBe(1)                          // 3 ft
    expect(OPENING_DOUBLE_SPAN_M).toBe(1.2)
    expect(openingPlies(1.2)).toBe(1)
    expect(openingPlies(1.21)).toBe(2)
    expect(openingPlies(2.4)).toBe(2)                           // 8 ft
  })

  it('doubles the trimmers once the header passes 800 mm (9.23.9.6)', () => {
    expect(trimmerPlies(0.8)).toBe(1)
    expect(trimmerPlies(0.91)).toBe(2)
    const g = buildFloorJoists({ ...base, holes: [stairwell] })
    expect(withInfo(g, /Trimmer joist · 2-ply/).length).toBeGreaterThan(0)
    expect(withInfo(g, /Opening header · single/).length).toBe(2)
  })

  it('hangs the tail joists on the header, and hangs nothing at the rim', () => {
    const plain = buildFloorJoists({ ...base })
    expect(plain.children.filter((c) => c.userData.label === 'Joist hanger')).toHaveLength(0)
    const g = buildFloorJoists({ ...base, holes: [stairwell] })
    expect(g.children.filter((c) => c.userData.label === 'Joist hanger').length).toBeGreaterThan(0)
  })

  it('adds headers AND trimmers around an opening', () => {
    const g = buildFloorJoists({ ...base, holes: [stairwell] })
    // Both must exist. Trimmers were entirely missing before, which left the cut
    // joists with nothing carrying them.
    expect(withInfo(g, /Opening header/).length).toBeGreaterThan(0)
    expect(withInfo(g, /Trimmer joist/).length).toBeGreaterThan(0)
  })

  it('frames a narrow opening single and a wide one doubled', () => {
    // Orientation matters: joists span the SHORTER dimension, so with lenX 8 x
    // lenZ 6 they run along Z and the header crosses them along X. The header's
    // span is therefore the opening's X extent (w) — widen that, not d.
    const narrow = buildFloorJoists({ ...base, holes: [{ x: 0, z: 0, w: 0.91, d: 3.05 }] })
    const wide = buildFloorJoists({ ...base, holes: [{ x: 0, z: 0, w: 2.4, d: 3.05 }] })
    // Two edges x plies. Narrow: 1 ply each side = 2. Wide: 2 plies each side = 4.
    expect(withInfo(narrow, /Opening header/).length).toBe(2)
    expect(withInfo(wide, /Opening header/).length).toBe(4)
    expect(withInfo(narrow, /single/).length).toBeGreaterThan(0)
    expect(withInfo(wide, /2-ply/).length).toBeGreaterThan(0)
  })

  it('leaves the clear opening clear — no joist crosses it', () => {
    const g = buildFloorJoists({ ...base, holes: [stairwell] })
    const commons = withInfo(g, /^2x10 · /)   // common joists only, not header/trimmer
    for (const m of commons) {
      m.geometry.computeBoundingBox()
      const bb = m.geometry.boundingBox!
      const x0 = m.position.x + bb.min.x, x1 = m.position.x + bb.max.x
      const z0 = m.position.z + bb.min.z, z1 = m.position.z + bb.max.z
      const overlaps = x0 < stairwell.w / 2 && x1 > -stairwell.w / 2
        && z0 < stairwell.d / 2 && z1 > -stairwell.d / 2
      expect(overlaps).toBe(false)
    }
  })

  it('still cuts the deck over the opening', () => {
    const solid = buildFloorDeck({ lenX: 8, lenZ: 6 })
    const holed = buildFloorDeck({ lenX: 8, lenZ: 6, holes: [stairwell] })
    expect(holed.userData.sheetCount as number).toBeLessThanOrEqual(solid.userData.sheetCount as number)
  })

  it('CUTS the sheets it touches instead of deleting them', () => {
    // The opening used to delete every sheet it clipped, so the hole in the deck
    // came out up to a full 4x8 oversize on each side and sheets visibly vanished
    // when stairs were placed. Nothing may intrude on the opening, but the deck
    // must still reach right up to its edge.
    const g = buildFloorDeck({ lenX: 8, lenZ: 6, holes: [stairwell] })
    const sheets: THREE.Mesh[] = []
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) sheets.push(m) })
    expect(sheets.length).toBeGreaterThan(0)

    const hx0 = -stairwell.w / 2, hx1 = stairwell.w / 2
    const hz0 = -stairwell.d / 2, hz1 = stairwell.d / 2
    let nearestGapX = Infinity
    for (const m of sheets) {
      m.geometry.computeBoundingBox()
      const bb = m.geometry.boundingBox!
      const x0 = m.position.x + bb.min.x, x1 = m.position.x + bb.max.x
      const z0 = m.position.z + bb.min.z, z1 = m.position.z + bb.max.z
      // Nothing overlaps the clear opening.
      expect(x0 < hx1 - 1e-6 && x1 > hx0 + 1e-6 && z0 < hz1 - 1e-6 && z1 > hz0 + 1e-6).toBe(false)
      // How close the decking gets to the opening, measured beside it.
      if (z0 < hz1 && z1 > hz0) {
        if (x1 <= hx0) nearestGapX = Math.min(nearestGapX, hx0 - x1)
        if (x0 >= hx1) nearestGapX = Math.min(nearestGapX, x0 - hx1)
      }
    }
    // Decking reaches the opening edge (bar the sheet joint), not a sheet away.
    expect(nearestGapX).toBeLessThan(0.05)
  })

  it('labels a cut piece differently from a full sheet', () => {
    const g = buildFloorDeck({ lenX: 8, lenZ: 6, holes: [stairwell] })
    expect(withInfo(g, /cut to opening/).length).toBeGreaterThan(0)
    expect(withInfo(g, /4×8/).length).toBeGreaterThan(0)
  })
})

describe('roof renders for every type (regression lock)', () => {
  const opts = { lenX: 9, lenZ: 7, pitch: 0.5, ocM: 0.6096 }
  it('Fink truss produces geometry', () => {
    expect(meshCount(buildFinkTrussRoof(opts))).toBeGreaterThan(0)
  })
  for (const type of ['Truss', 'Gable', 'Hip', 'Shed', 'Flat', 'Gambrel', 'Saltbox']) {
    it(`buildRoofByType('${type}') produces geometry`, () => {
      expect(meshCount(buildRoofByType(type, opts))).toBeGreaterThan(0)
    })
  }
})

describe('gable-end rake termination', () => {
  const opts = { lenX: 9, lenZ: 7, pitch: 0.5, ocM: 0.6096 }
  const infos = (g: THREE.Object3D) => {
    const out: string[] = []
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push((o.userData?.info as string) ?? '') })
    return out
  }

  /**
   * A rake is the sloped termination at a gable end. This USED to be built as a
   * box tilted to the pitch and labelled "Rake fascia", and that is what this
   * test asserted — a rotation greater than zero on a mesh with that name.
   *
   * It is built better than that now: an extruded PROFILE, whose top edge
   * follows the roof surface and whose ends are cut plumb, so the two boards
   * butt in one line at the peak instead of horning up past each other. The
   * slope lives in the geometry, not in a rotation, and the mesh is named
   * "Rake board". So the old assertion could only ever fail — it was testing
   * for a shape the code deliberately stopped making.
   *
   * What it should assert is the INTENT: a gable end gets a sloped rake, a
   * hipped or flat roof does not.
   */
  const rakeBoards = (g: THREE.Object3D) =>
    infos(g).filter((i) => i.startsWith('Rake board')).length

  /** The rake soffit runs up the slope, so it genuinely is tilted. */
  const tiltedRakeSoffits = (g: THREE.Object3D) => {
    let n = 0
    g.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && m.userData?.info === 'Rake soffit') {
        if (Math.abs(m.rotation.x) > 0.05 || Math.abs(m.rotation.z) > 0.05) n++
      }
    })
    return n
  }

  it('gable & truss roofs get a rake board on each slope of both gable ends', () => {
    // Two ends × two slopes.
    expect(rakeBoards(buildRoofByType('Gable', opts))).toBe(4)
    expect(rakeBoards(buildRoofByType('Truss', opts))).toBe(4)
  })

  it('the rake soffit follows the pitch rather than lying flat', () => {
    expect(tiltedRakeSoffits(buildRoofByType('Gable', opts))).toBeGreaterThan(0)
    expect(tiltedRakeSoffits(buildRoofByType('Truss', opts))).toBeGreaterThan(0)
  })

  it('hip / flat / shed keep the four-side boxed eave (no rake)', () => {
    for (const type of ['Hip', 'Flat', 'Shed', 'Gambrel', 'Saltbox']) {
      expect(rakeBoards(buildRoofByType(type, opts)), type).toBe(0)
    }
  })
})

describe('a hip roof framed to BC code', () => {
  const hipOf = (g: THREE.Object3D, re: RegExp) => {
    const out: THREE.Mesh[] = []
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && re.test(String(m.userData.info))) out.push(m) })
    return out
  }
  it('hips 50 mm deeper than the commons (9.23.14.6)', () => {
    const g = buildRoofByType('Hip', { lenX: 12, lenZ: 8, pitch: 0.5, ocM: 0.4064 })
    const hip = hipOf(g, /^Hip rafter/)[0], common = hipOf(g, /^Hip · /)[0]
    const depthOf = (m: THREE.Mesh) => (m.geometry as THREE.BoxGeometry).parameters.height
    expect(depthOf(hip) - depthOf(common)).toBeGreaterThanOrEqual(0.05)
  })
  it('jack rafters fill both hip ends, with a king common up each end wall', () => {
    const g = buildRoofByType('Hip', { lenX: 12, lenZ: 8, pitch: 0.5, ocM: 0.4064 })
    expect(hipOf(g, /^Hip jack/).length).toBeGreaterThan(20)
    expect(hipOf(g, /^King common/)).toHaveLength(2)
  })
})

describe('fire blocks in a wall taller than a storey (BCBC 9.10.16.2)', () => {
  const rowsOf = (g: THREE.Object3D) => {
    const ys = new Set<number>()
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && /fire block/.test(String(m.userData.info))) ys.add(Math.round(m.position.y * 1000)) })
    return ys.size
  }
  it('none in an ordinary storey, where the plates are the fire blocks', () => {
    expect(rowsOf(buildWallFraming({ length: 3, height: 2.44, thickness: 0.14 }))).toBe(0)
  })
  it('a row at least every 3 m up a two-storey stairwell wall', () => {
    expect(rowsOf(buildWallFraming({ length: 3, height: 5.8, thickness: 0.14 }))).toBe(1)
    expect(rowsOf(buildWallFraming({ length: 3, height: 8.9, thickness: 0.14 }))).toBe(2)
  })
})

describe('a wall standing on concrete (BCBC 9.23.7, 9.23.6.1)', () => {
  const infoOf = (g: THREE.Object3D, re: RegExp) => {
    const out: THREE.Mesh[] = []
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && re.test(String(m.userData.info))) out.push(m) })
    return out
  }
  it('sets a treated sill plate on a sill gasket and bolts it down', () => {
    const g = buildWallFraming({ length: 6, height: 2.44, thickness: 0.14, onConcrete: { seal: 'gasket' } })
    // 6 m is past a 16' stick, so the sill comes in two pieces, both treated.
    expect(infoOf(g, /PT bottom plate/)).toHaveLength(2)
    expect(infoOf(g, /^Sill gasket, 5.5"/)).toHaveLength(1)
    // 6 m: a bolt near each end and none more than 2.4 m apart is 4 bolts (shank and washer each).
    expect(infoOf(g, /anchor bolt/).length).toBe(8)
  })
  it('none of it on a wood floor', () => {
    const g = buildWallFraming({ length: 6, height: 2.44, thickness: 0.14 })
    expect(infoOf(g, /gasket|anchor bolt|PT bottom/)).toHaveLength(0)
  })
})

describe('buildRidgeRoof — drag-the-ridge shapes', () => {
  const base = { lenX: 9, lenZ: 7, pitch: 0.5, ocM: 0.6096 }
  const infos = (g: THREE.Object3D) => {
    const out: string[] = []
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push((o.userData?.info as string) ?? '') })
    return out
  }

  it('centred, no inset → a plain gable (rafters + ridge + gable studs, no hips)', () => {
    const g = buildRidgeRoof(base)
    expect(meshCount(g)).toBeGreaterThan(0)
    const i = infos(g)
    expect(i).toContain('Ridge board')
    expect(i).toContain('Gable stud')
    expect(i).not.toContain('Hip rafter')
  })

  it('end insets add hip rafters and drop the gable studs on that end', () => {
    const g = buildRidgeRoof({ ...base, insetA: 0.3, insetB: 0.3 })
    expect(infos(g)).toContain('Hip rafter')
    expect(infos(g)).not.toContain('Gable stud')   // both ends hipped
  })

  it('one inset → hip on that end, gable studs still on the flush end', () => {
    const i = infos(buildRidgeRoof({ ...base, insetB: 0.3 }))
    expect(i).toContain('Hip rafter')
    expect(i).toContain('Gable stud')
  })

  it('cross-offset keeps a single ridge but skews the slopes (still renders)', () => {
    const g = buildRidgeRoof({ ...base, crossFrac: 0.5 })
    expect(meshCount(g)).toBeGreaterThan(0)
    expect(infos(g)).toContain('Ridge board')
  })

  it('ridgeIsShaped flags only real shape changes', () => {
    expect(ridgeIsShaped(undefined)).toBe(false)
    expect(ridgeIsShaped({ crossFrac: 0, insetA: 0, insetB: 0 })).toBe(false)
    expect(ridgeIsShaped({ crossFrac: 0.4 })).toBe(true)
    expect(ridgeIsShaped({ insetA: 0.3 })).toBe(true)
  })
})

describe('door/window openings get framed (regression lock)', () => {
  const base = { length: 4, height: 2.44, thickness: 0.14 }
  it('a door opening adds a header spanning the rough opening', () => {
    const g = buildWallFraming({ ...base, openings: [{ centerM: 2, widthM: 0.9, type: 'door', heightM: 2.06 }] })
    expect(meshCount(g)).toBeGreaterThan(0)
    // The header spans roughly the opening width — wider than a stud, narrower
    // than the full-length plates. A solid wall has no such member.
    let header = false
    g.traverse((o) => {
      const m = o as THREE.Mesh
      const w = (m.geometry as THREE.BoxGeometry)?.parameters?.width
      if (typeof w === 'number' && w > 0.6 && w < base.length - 0.4) header = true
    })
    expect(header).toBe(true)
  })
})

describe('floor openings (stairwell/shaft holes)', () => {
  const area = { lenX: 8, lenZ: 6 }

  it('opens the deck without wasting the sheets it cuts', () => {
    // This used to assert the count DROPPED, which only held because every sheet
    // the opening touched was deleted outright. Sheets are cut now, so a partly
    // clipped sheet is still one sheet you buy — the count should not fall unless
    // a sheet lands entirely inside the opening. What must change is the covered
    // area, not the order quantity.
    const solid = buildFloorDeck({ ...area })
    const holed = buildFloorDeck({ ...area, holes: [{ x: 0, z: 0, w: 2, d: 3 }] })
    expect(solid.userData.sheetCount as number).toBeGreaterThan(0)
    expect(holed.userData.sheetCount as number).toBeLessThanOrEqual(solid.userData.sheetCount as number)
    // The opening is genuinely open: less plywood on the floor than before.
    const deckArea = (g: THREE.Object3D) => {
      let a = 0
      g.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        m.geometry.computeBoundingBox()
        const bb = m.geometry.boundingBox!
        a += (bb.max.x - bb.min.x) * (bb.max.z - bb.min.z)
      })
      return a
    }
    expect(deckArea(holed)).toBeLessThan(deckArea(solid))
  })

  it('no holes → deck unchanged', () => {
    const a = buildFloorDeck({ ...area }).userData.sheetCount as number
    const b = buildFloorDeck({ ...area, holes: [] }).userData.sheetCount as number
    expect(a).toBe(b)
  })

  it('builds a joist field with framed openings without throwing', () => {
    const g = buildFloorJoists({ ...area, element: '2x10', ocM: 0.4064, holes: [{ x: 0, z: 0, w: 2, d: 2 }] })
    // Header/trimmer members + segmented joists still leave a populated group.
    expect(g.children.length).toBeGreaterThan(0)
  })
})

describe('two walls meeting make ONE framed corner', () => {
  const base = { length: 4, height: 2.44, thickness: 0.14, material: 'wood' as const }
  const studsIn = (g: THREE.Object3D) => {
    const out: THREE.Mesh[] = []
    g.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.geometry.computeBoundingBox()
      const bb = m.geometry.boundingBox!
      if (bb.max.y - bb.min.y > base.height * 0.6) out.push(m)   // tall members only
    })
    return out
  }

  it('gives the THROUGH wall a backer the butting wall can nail to', () => {
    // The 'lap' wall carries the corner: an extra member set back in depth,
    // turned across the wall — the third stud of a three-stud corner.
    const through = buildWallFraming({ ...base, capLap: { start: 'lap' } })
    const plain = buildWallFraming({ ...base })
    const offCentre = studsIn(through).filter((m) => Math.abs(m.position.z) > 1e-6)
    expect(offCentre.length).toBeGreaterThan(0)
    expect(studsIn(through).length).toBeGreaterThan(studsIn(plain).length)
  })

  it('does NOT double up the wall that butts into the post', () => {
    // Framing both sides is the bug: two packs side by side, tied to nothing.
    const butting = buildWallFraming({ ...base, capLap: { start: 'back' } })
    const plain = buildWallFraming({ ...base })
    expect(studsIn(butting).length).toBeLessThan(studsIn(plain).length)
    expect(studsIn(butting).every((m) => Math.abs(m.position.z) < 1e-6)).toBe(true)
  })

  it('puts the doubling on ONE side of the corner, not both', () => {
    // The count near the corner is not the story — a three-stud corner plus the
    // butting wall's single end stud is four members either way. What matters is
    // WHERE they are: all the doubling belongs to the through wall, and the
    // butting wall arrives with one stud that nails to it. Two independent
    // doubled ends is the bug, however the totals happen to add up.
    const half = base.length / 2
    // The corner now reaches past the inside corner (the butting wall's
    // depth), so look that far in.
    const nearCorner = (g: THREE.Object3D) =>
      studsIn(g).filter((m) => m.position.x < -half + 0.2).length
    const through = nearCorner(buildWallFraming({ ...base, capLap: { start: 'lap' } }))
    const butting = nearCorner(buildWallFraming({ ...base, capLap: { start: 'back' } }))
    const plain = nearCorner(buildWallFraming({ ...base }))
    expect(through).toBeGreaterThan(plain)   // carries the post
    expect(butting).toBeLessThan(plain)      // butts into it
  })

  it('puts the nailer on the room side, at the inside corner, without sharing space', () => {
    const half = base.length / 2
    for (const side of [1, -1] as const) {
      for (const other of [0.089, 0.14]) {
        const g = buildWallFraming({ ...base, capLap: { start: 'lap' }, cornerOther: { start: { depthM: other, side } } })
        const nailers = withInfo(g, /corner nailer/)
        expect(nailers).toHaveLength(1)
        const n = nailers[0] as THREE.Mesh
        n.geometry.computeBoundingBox()
        const bb = n.geometry.boundingBox!
        // On the face the butting wall is on.
        expect(Math.sign(n.position.z)).toBe(side)
        // Reaches past the inside corner, which is `other` in from the outside.
        expect(n.position.x + bb.max.x).toBeGreaterThan(-half + other)
        // Clear of the end stud (the first 1-1/2").
        expect(n.position.x + bb.min.x).toBeGreaterThanOrEqual(-half + 0.038 - 1e-6)
      }
    }
  })

  it('trims the butting wall to the through wall\'s real inside face', () => {
    // A 2x4 butting into a 2x6 stops 5-1/2" short, not 3-1/2".
    const g = buildWallFraming({ ...base, thickness: 0.089, capLap: { start: 'back' }, cornerOther: { start: { depthM: 0.14, side: 1 } } })
    const ends: number[] = []
    g.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.geometry.computeBoundingBox()
      const bb = m.geometry.boundingBox!
      if (bb.max.y - bb.min.y > base.height * 0.6) ends.push(m.position.x + bb.min.x)
    })
    expect(Math.min(...ends)).toBeCloseTo(-base.length / 2 + 0.14, 3)
  })

  it('leaves a wall with no corner exactly as it was', () => {
    const a = studsIn(buildWallFraming({ ...base })).length
    const b = studsIn(buildWallFraming({ ...base, capLap: {} })).length
    expect(a).toBe(b)
  })
})

describe('hiding services that run outside the wall', () => {
  it('frames a box-out as a closed frame, floor to ceiling, and boards it', () => {
    const g = buildBoxOut({ widthM: 0.45, depthM: 0.35, heightM: 2.44 })
    // Four corners, plates both ways top and bottom, and drywall on the faces
    // you can see — a chase in a corner shows two.
    expect(withInfo(g, /chase stud/)).toHaveLength(4)
    expect(withInfo(g, /chase bottom plate/)).toHaveLength(4)
    expect(withInfo(g, /chase top plate/)).toHaveLength(4)
    expect(withInfo(g, /board/)).toHaveLength(2)
    expect(g.userData.boardSqM as number).toBeGreaterThan(0)
  })

  it('fireblocks the box-out where it passes the ceiling', () => {
    // R302.11: a concealed vertical space gets blocked at the ceiling, and the
    // block is a member somebody buys, not a note on a drawing.
    expect(withInfo(buildBoxOut({ widthM: 0.4, depthM: 0.3, heightM: 2.44 }), /fireblock/)).toHaveLength(1)
  })

  it('boards every face when the chase stands free', () => {
    const g = buildBoxOut({ widthM: 0.4, depthM: 0.4, heightM: 2.44, exposedFaces: 4 })
    expect(withInfo(g, /board/)).toHaveLength(4)
  })

  it('builds a bulkhead as two ladders tied across the bottom', () => {
    const g = buildBulkhead({ lengthM: 3.6, widthM: 0.4, dropM: 0.3 })
    expect(withInfo(g, /ladder plate/)).toHaveLength(4)        // top and bottom, both ladders
    // A rung at each END plus the field rungs at 24" o.c. between them: on a
    // 3.6m run that is 7 per ladder, two ladders. Ends matter — that is where
    // the ladder meets the wall and where the board needs something to land on.
    expect(withInfo(g, /ladder rung/).length).toBe(14)
    const rungXs = withInfo(g, /ladder rung/).map((m) => m.position.x).sort((a, b) => a - b)
    expect(rungXs[0]).toBeCloseTo(-3.6 / 2 + 0.038 / 2, 6)
    expect(rungXs[rungXs.length - 1]).toBeCloseTo(3.6 / 2 - 0.038 / 2, 6)
    // Ties at 16" — more of them than rungs, which is the point of the spacing.
    expect(withInfo(g, /cross tie/).length).toBeGreaterThan(7)
    expect(withInfo(g, /board/)).toHaveLength(2)               // face and underside
  })

  it('fireblocks both ends where a bulkhead dies into a wall', () => {
    const into = buildBulkhead({ lengthM: 3, widthM: 0.4, dropM: 0.3 })
    const free = buildBulkhead({ lengthM: 3, widthM: 0.4, dropM: 0.3, endsAtWall: false })
    expect(withInfo(into, /fireblock/)).toHaveLength(2)
    expect(withInfo(free, /fireblock/)).toHaveLength(0)
  })

  it('refuses to build something too small to be real', () => {
    expect(buildBoxOut({ widthM: 0.01, depthM: 0.01, heightM: 2.4 }).children).toHaveLength(0)
    expect(buildBulkhead({ lengthM: 0.05, widthM: 0.4, dropM: 0.3 }).children).toHaveLength(0)
  })
})

describe('the wall being met carries the tee', () => {
  const base = { length: 4, height: 2.44, thickness: 0.14, material: 'wood' as const }
  const tallCount = (g: THREE.Object3D) => {
    let n = 0
    g.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.geometry.computeBoundingBox()
      const bb = m.geometry.boundingBox!
      if (bb.max.y - bb.min.y > base.height * 0.6) n++
    })
    return n
  }

  it('packs studs and a backer where a wall lands mid-span', () => {
    const plain = buildWallFraming({ ...base })
    const teed = buildWallFraming({ ...base, tees: [2] })
    expect(tallCount(teed)).toBeGreaterThan(tallCount(plain))
    const backers = withInfo(teed, /tee backer/)
    expect(backers).toHaveLength(1)
    // Turned across the wall, like the corner backer — that is the nailing face.
    expect(Math.abs(backers[0].position.z)).toBeGreaterThan(0)
  })

  it('puts the tee backer on the face the partition lands on', () => {
    const back = withInfo(buildWallFraming({ ...base, tees: [2], teeSides: [-1] }), /tee backer/)
    expect(back).toHaveLength(1)
    expect(back[0].position.z).toBeLessThan(0)
  })

  it('stands the tee studs at a 2x6 partition\'s faces', () => {
    const studXs = (g: THREE.Object3D) => {
      const xs: number[] = []
      g.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh || !/stud/.test(String(m.userData.info ?? ''))) return
        m.geometry.computeBoundingBox()
        const bb = m.geometry.boundingBox!
        if (bb.max.y - bb.min.y > base.height * 0.6 && Math.abs(m.position.z) < 1e-6) xs.push(m.position.x)
      })
      return xs
    }
    const mid = 2 - base.length / 2
    const g = buildWallFraming({ ...base, tees: [2], teeWidths: [0.14] })
    const near = studXs(g).filter((x) => Math.abs(x - mid) < 0.1)
    // Wood at each drywall edge: 2-3/4" either side of the partition's centre.
    expect(near.some((x) => x - 0.019 <= mid - 0.07 && x + 0.019 >= mid - 0.07)).toBe(true)
    expect(near.some((x) => x - 0.019 <= mid + 0.07 && x + 0.019 >= mid + 0.07)).toBe(true)
  })

  it('ignores a hit at the very end, which is a corner and already packed', () => {
    const teed = buildWallFraming({ ...base, tees: [0.01] })
    expect(withInfo(teed, /tee backer/)).toHaveLength(0)
  })

  it('frames nothing extra when no wall lands on it', () => {
    const a = tallCount(buildWallFraming({ ...base }))
    const b = tallCount(buildWallFraming({ ...base, tees: [] }))
    expect(a).toBe(b)
  })
})

describe('stud layout is pulled from the outside face', () => {
  const base = { length: 4, height: 2.44, thickness: 0.14, material: 'wood' as const }
  const STUD_W = 0.038      // 1-1/2" stud face
  const OC = 0.4064         // 16" on centre
  const half = base.length / 2

  /** X of every full-height member — the studs, not plates or blocking. */
  const studXs = (g: THREE.Object3D) => {
    const out: number[] = []
    g.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.geometry.computeBoundingBox()
      const bb = m.geometry.boundingBox!
      if (bb.max.y - bb.min.y > base.height * 0.6) out.push(m.position.x)
    })
    return out.sort((a, b) => a - b)
  }

  it('lands a stud centre one spacing in from the face, so 4ft sheets break on a stud', () => {
    const xs = studXs(buildWallFraming({ ...base }))
    // 3 x 16" = 48" exactly: the sheet edge must find a stud centre there.
    for (const n of [1, 2, 3]) {
      const want = -half + OC * n
      expect(xs.some((x) => Math.abs(x - want) < 1e-6)).toBe(true)
    }
  })

  it('sets the end studs flush with the wall instead of hanging past the corner', () => {
    const xs = studXs(buildWallFraming({ ...base }))
    expect(Math.min(...xs)).toBeCloseTo(-half + STUD_W / 2, 6)
    expect(Math.max(...xs)).toBeCloseTo(half - STUD_W / 2, 6)
  })
})

describe('masonry veneer stands on something', () => {
  const base = { length: 6, height: 2.44, standoff: 0.12, outward: 1 as const }
  const brick = claddingSpec('brick-veneer')!
  const lap = claddingSpec('vinyl-lap')!

  it('builds nothing for cladding that hangs on the wall', () => {
    // Lap siding is fastened to the wall; it does not need a shelf.
    expect(meshCount(buildVeneerSupport({ ...base, spec: lap }))).toBe(0)
  })

  it('gives brick a ledge wide enough to carry veneer AND cavity', () => {
    const g = buildVeneerSupport({ ...base, spec: brick })
    const ledge = withInfo(g, /Brick ledge/)[0]
    expect(ledge).toBeTruthy()
    ledge.geometry.computeBoundingBox()
    const depth = ledge.geometry.boundingBox!.max.z - ledge.geometry.boundingBox!.min.z
    // Perching brick on its own thickness leaves the cavity unsupported.
    expect(depth).toBeGreaterThan(brick.thicknessM + brick.gapM)
  })

  it('puts the ledge BELOW the wall base, so the veneer bears on its top', () => {
    const g = buildVeneerSupport({ ...base, spec: brick })
    expect(withInfo(g, /Brick ledge/)[0].position.y).toBeLessThan(0)
  })

  it('flashes the ledge and turns it UP behind the veneer', () => {
    const g = buildVeneerSupport({ ...base, spec: brick })
    expect(withInfo(g, /Through-wall flashing/).length).toBe(1)
    const upturn = withInfo(g, /Flashing upturn/)[0]
    expect(upturn).toBeTruthy()
    // Behind the veneer, not out in the cavity.
    expect(upturn.position.z).toBeLessThan(base.standoff + 1e-6)
  })

  it('weeps the first course — flashing without weeps is a bucket', () => {
    const g = buildVeneerSupport({ ...base, spec: brick })
    const weeps = withInfo(g, /Weep/)
    expect(weeps.length).toBeGreaterThan(0)
    // Inside the 33" the code allows, at every gap.
    const xs = weeps.map((m) => m.position.x).sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(0.84)
    // Just above the flashing, not up the wall.
    expect(Math.max(...weeps.map((m) => m.position.y))).toBeLessThan(0.15)
  })

  it('ties the veneer back no more than 24 inches apart each way', () => {
    const g = buildVeneerSupport({ ...base, spec: brick })
    const ties = withInfo(g, /Veneer tie/)
    expect(ties.length).toBeGreaterThan(0)
    // Round finely enough to group a row without inventing spacing: at 1mm,
    // 0.4 and 1.0096 read as 610mm apart and a legal 24" course looks illegal.
    const rows = [...new Set(ties.map((m) => Math.round(m.position.y * 1e5)))].sort((a, b) => a - b)
    for (let i = 1; i < rows.length; i++) expect((rows[i] - rows[i - 1]) / 1e5).toBeLessThanOrEqual(0.6096 + 1e-6)
  })

  it('honours the outward side, like the rest of the envelope', () => {
    const out = buildVeneerSupport({ ...base, outward: -1, spec: brick })
    expect(withInfo(out, /Brick ledge/)[0].position.z).toBeLessThan(0)
  })
})

describe('housewrap gets taped', () => {
  const base = {
    length: 6, height: 2.7, thickness: 0.14, outward: 1 as const,
    sheathing: sheathingLayer('wood', 'osb'),
  }

  it('tapes the course laps and every opening', () => {
    // A wrap is not weathertight because it is stapled up — it is weathertight
    // because the seams and penetrations are taped. If the model does not draw
    // it, the model is showing a wall that would fail an inspection.
    const g = buildWallEnvelope({
      ...base,
      wrb: wrbLayer('housewrap'),
      openings: [{ centerM: 3, widthM: 1.2, type: 'window' }],
    })
    const tape = withInfo(g, /tape/i)
    expect(tape.length).toBeGreaterThan(4)   // laps + head/sill/two jambs
  })

  it('does NOT tape a barrier that has no seams', () => {
    // Fluid-applied is monolithic; taping it would be showing work nobody does.
    const g = buildWallEnvelope({ ...base, wrb: wrbLayer('fluid') })
    expect(withInfo(g, /tape/i).length).toBe(0)
  })

  it('does not tape when there is no barrier at all', () => {
    const g = buildWallEnvelope({ ...base, wrb: null })
    expect(withInfo(g, /tape/i).length).toBe(0)
  })
})

describe('members are individually addressable', () => {
  // Without an id a joist is anonymous geometry: you can see it and you can
  // never select it. Studs already carry ids from the framing engine; the
  // deck's members had none, which is why "select a member" worked on walls
  // and nowhere else.
  it('gives every joist its own id and label', () => {
    const g = buildFloorJoists({ lenX: 6, lenZ: 4, element: '2x10', ocM: 0.4064 })
    const ids = g.children.map((c) => c.userData.id).filter(Boolean)
    expect(ids.length).toBeGreaterThan(3)
    expect(new Set(ids).size).toBe(ids.length)      // unique
    expect(g.children.every((c) => !c.userData.id || c.userData.label)).toBe(true)
  })

  it('keeps ids distinct between two decks', () => {
    // Two floors in one scene must not hand out the same id, or isolating a
    // joist on one storey would light up its twin on the other.
    const a = buildFloorJoists({ lenX: 6, lenZ: 4, element: '2x10', ocM: 0.4064, idPrefix: 'deck0' })
    const b = buildFloorJoists({ lenX: 6, lenZ: 4, element: '2x10', ocM: 0.4064, idPrefix: 'deck1' })
    const idsA = new Set(a.children.map((c) => c.userData.id))
    const overlap = b.children.filter((c) => idsA.has(c.userData.id))
    expect(overlap).toHaveLength(0)
  })

  it('names the slab too', () => {
    const g = buildFloorJoists({ lenX: 6, lenZ: 4, element: 'Concrete Slab', ocM: 0.4 })
    const slab = g.children.find((c) => /slab/i.test(String(c.userData.id ?? '')))
    expect(slab).toBeTruthy()
  })
})

describe('stud packs under point loads', () => {
  const studsAt = (g: THREE.Group) => {
    const xs: number[] = []
    g.traverse((o) => { if (o instanceof THREE.Mesh && o.userData.info === '2×4 wood stud') xs.push(+o.position.x.toFixed(4)) })
    return xs.sort((a, b) => a - b)
  }
  const base = { length: 4, height: 2.44, thickness: 0.09, material: 'wood' as const }

  it('frames a 5-pack as five studs side by side, all marked pack', () => {
    const g = buildWallFraming({ ...base, packs: [{ atM: 2, studs: 5 }] })
    const pack: number[] = []
    g.traverse((o) => { if (o instanceof THREE.Mesh && o.userData.member === 'pack' && Math.abs(o.position.x) < 0.2) pack.push(o.position.x) })
    pack.sort((a, b) => a - b)
    expect(pack).toHaveLength(5)
    for (let i = 1; i < 5; i++) expect(pack[i] - pack[i - 1]).toBeCloseTo(0.0381, 3)
    expect((pack[0] + pack[4]) / 2).toBeCloseTo(0, 3)
  })

  it('replaces the field studs it lands on instead of doubling them', () => {
    const plain = studsAt(buildWallFraming(base))
    const packed = studsAt(buildWallFraming({ ...base, packs: [{ atM: 2, studs: 3 }] }))
    const near = (xs: number[]) => xs.filter((x) => Math.abs(x) < 0.1)
    expect(near(packed)).toHaveLength(3)
    expect(packed.length).toBeLessThanOrEqual(plain.length + 3)
    // no two studs occupy the same place
    for (let i = 1; i < packed.length; i++) expect(packed[i] - packed[i - 1]).toBeGreaterThan(0.03)
  })

  it('stays inside the wall when placed at the very end', () => {
    const xs = studsAt(buildWallFraming({ ...base, packs: [{ atM: 4, studs: 5 }] }))
    expect(Math.max(...xs)).toBeLessThanOrEqual(2)
  })

  it('is not framed through a rough opening', () => {
    const g = buildWallFraming({ ...base, openings: [{ centerM: 2, widthM: 0.9, type: 'door' }], packs: [{ atM: 2, studs: 3 }] })
    let inOpening = 0
    g.traverse((o) => { if (o instanceof THREE.Mesh && o.userData.member === 'pack' && Math.abs(o.position.x) < 0.4) inOpening++ })
    expect(inOpening).toBe(0)
  })
})

describe('studs at the sides of an opening — BCBC 9.23.10.6', () => {
  it('one king a side at every span', () => {
    for (const m of [0.9, 2.4, 3.1, 4.9]) expect(kingsPerEnd(m)).toBe(1)
  })
  it('one jack a side up to a 3 m lintel, two past it, none in a partition', () => {
    expect(jacksPerEnd(0.9)).toBe(1)
    expect(jacksPerEnd(3.0)).toBe(1)
    expect(jacksPerEnd(3.01)).toBe(2)
    expect(jacksPerEnd(0.9, false)).toBe(0)
  })
})

describe('plates in stock lengths, joints staggered (BCBC 9.23.11.3)', () => {
  const plates = (g: THREE.Object3D, role: string) => {
    const out: Array<{ a: number; b: number }> = []
    g.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && m.userData.cut?.role === role) {
        const box = new THREE.Box3().setFromObject(m)
        out.push({ a: box.min.x, b: box.max.x })
      }
    })
    return out.sort((p, q) => p.a - q.a)
  }
  it('splices a 30 ft wall, every piece 16 ft or less, cap joints a stud space or more off the top plate joints', () => {
    const g = buildWallFraming({ length: 9.144, height: 2.44, thickness: 0.14, spacingM: 0.4064 })
    const top = plates(g, 'top plate'), cap = plates(g, 'cap plate')
    expect(top.length).toBeGreaterThan(1)
    for (const p of [...top, ...cap]) expect(p.b - p.a).toBeLessThan(4.8768 + 1e-6)
    const joints = (ps: Array<{ a: number; b: number }>) => ps.slice(1).map((p) => p.a)
    for (const j of joints(cap)) for (const k of joints(top)) expect(Math.abs(j - k)).toBeGreaterThan(0.4064 - 1e-6)
  })
  it('stops the cap either side of a wall that laps over it at a tee (BCBC 9.23.11.4)', () => {
    const g = buildWallFraming({ length: 4, height: 2.44, thickness: 0.14, teeLaps: [{ atM: 2, widthM: 0.09 }] })
    const cap = plates(g, 'cap plate')
    expect(cap).toHaveLength(2)
    expect(cap[1].a - cap[0].b).toBeCloseTo(0.09, 3)
    expect(plates(g, 'top plate')).toHaveLength(1)
  })
  it('runs an arriving wall\'s cap on over the wall it lands on', () => {
    const plain = plates(buildWallFraming({ length: 3, height: 2.44, thickness: 0.09, endTrim: { end: 0.07 } }), 'cap plate')
    const lapped = plates(buildWallFraming({ length: 3, height: 2.44, thickness: 0.09, endTrim: { end: 0.07 }, capReach: { end: 0.14 } }), 'cap plate')
    expect(lapped[0].b - plain[0].b).toBeCloseTo(0.14, 3)
  })
})

describe('blocking staggered so each block is end-nailed', () => {
  it('steps alternate blocks up and down a block depth', () => {
    const g = buildWallFraming({ length: 3, height: 2.44, thickness: 0.09 })
    const ys: number[] = []
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.cut?.role === 'blocking') ys.push(m.position.y) })
    expect(ys.length).toBeGreaterThan(2)
    for (let i = 1; i < ys.length; i++) expect(Math.abs(ys[i] - ys[i - 1])).toBeCloseTo(0.038, 3)
  })
})

describe('a floor at any angle', () => {
  // An 8 x 6 box with its far-right corner cut off at 45°, 2 m back each way.
  const outline: Array<[number, number]> = [[-4, -3], [4, -3], [4, 1], [2, 3], [-4, 3]]
  const inside = (x: number, z: number) => {
    let c = false
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [xi, zi] = outline[i], [xj, zj] = outline[j]
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
    }
    return c
  }

  it('cuts every joist to the shape, so none runs out past the diagonal', () => {
    const g = buildFloorJoists({ lenX: 8, lenZ: 6, element: '2x10', ocM: 0.4064, outline })
    const joists = g.children.filter((o) => /OC/.test(String(o.userData.info))) as THREE.Mesh[]
    expect(joists.length).toBeGreaterThan(5)
    for (const m of joists) {
      const box = new THREE.Box3().setFromObject(m)
      // Both ends of the joist's centreline are in the floor (a hair of slack).
      const c = box.getCenter(new THREE.Vector3())
      const alongX = box.max.x - box.min.x > box.max.z - box.min.z
      const ends = alongX ? [[box.min.x + 0.01, c.z], [box.max.x - 0.01, c.z]] : [[c.x, box.min.z + 0.01], [c.x, box.max.z - 0.01]]
      for (const [x, z] of ends) expect(inside(x, z)).toBe(true)
    }
    // A rim board along the diagonal too.
    expect(g.children.filter((o) => /Rim joist/.test(String(o.userData.info))).length).toBe(outline.length)
  })

  it('a slab is the shape, not the box', () => {
    const g = buildFloorJoists({ lenX: 8, lenZ: 6, element: 'Concrete Slab', ocM: 0.4, outline })
    const box = new THREE.Box3().setFromObject(g.children[0])
    expect(box.max.x).toBeCloseTo(4, 3)
    expect(box.max.z).toBeCloseTo(3, 3)
    // …and the cut corner is gone: no slab at (3.5, 2.5).
    const ray = new THREE.Raycaster(new THREE.Vector3(3.5, 5, 2.5), new THREE.Vector3(0, -1, 0))
    expect(ray.intersectObject(g, true).length).toBe(0)
    const hit = new THREE.Raycaster(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0))
    expect(hit.intersectObject(g, true).length).toBeGreaterThan(0)
  })

  it('subfloor sheets stop at the diagonal, and fewer are used', () => {
    const square = buildFloorDeck({ lenX: 8, lenZ: 6 })
    const cut = buildFloorDeck({ lenX: 8, lenZ: 6, outline })
    expect(cut.userData.sheetCount).toBeLessThanOrEqual(square.userData.sheetCount)
    expect(cut.children.some((o) => /cut to the wall/.test(String(o.userData.info)))).toBe(true)
    const ray = new THREE.Raycaster(new THREE.Vector3(3.7, 5, 2.7), new THREE.Vector3(0, -1, 0))
    expect(ray.intersectObject(cut, true).length).toBe(0)
  })
})
