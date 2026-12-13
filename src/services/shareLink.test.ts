/**
 * A BUILDING IN A LINK. What is sent has to come back the same on the other
 * phone, a damaged link has to say so plainly, and nothing goes in it but the
 * building and the settings that shape it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./pdfRasterizer', () => ({
  rasterizePDF: vi.fn(),
  rasterizeImage: vi.fn(),
  rasterizeFile: vi.fn(),
}))

import { resetJob, useAppStore } from '../store/useAppStore'
import { useConfigStore } from '../store/useConfigStore'
import { useUISettingsStore } from '../store/useUISettingsStore'
import { parseDescription, type DescribeSpec } from './describe/parseDescription'
import { answerQuestion, nextQuestion, toBuild } from './describe/describePlan'
import {
  currentSharePayload, decodeShareData, encodeShareHash, openSharedBuilding, readShareHash,
  shareLinkFor, ShareLinkError, VIEW_URL, type ShareJobPayload,
} from './shareLink'

const s = () => useAppStore.getState()

function answerAll(spec: DescribeSpec): DescribeSpec {
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(spec)
    if (!q) return spec
    spec = answerQuestion(spec, q.id, q.suggested || q.options?.[0]?.value || '')
  }
  throw new Error('kept asking')
}

/** What the building is, to compare before and after. */
function building() {
  const st = s()
  return {
    walls: st.drawings.flatMap((d) => d.parsedWalls.map((w) => [w.x1, w.y1, w.x2, w.y2, w.level ?? 0, w.framingType, w.fireSeparation ?? null])),
    floors: st.floorsAreas.map((a) => [a.x1, a.y1, a.x2, a.y2, a.level ?? 0, a.elementType]),
    roofs: st.roofAreas.length,
    objects: st.placedObjects.map((o) => [o.type, o.label, o.level ?? 0]),
    balconies: st.balconies.length,
    naming: st.levelNaming,
  }
}

/** A hand edit after Describe it: one outside wall a little longer. */
function editOneWall() {
  useAppStore.setState((st) => {
    const w = st.drawings[0].parsedWalls.find((x) => x.source === 'user')!
    w.x2 += 5
    return st
  })
}

const APT = 'four storey apartment over a parkade P1 to P2, 8 suites a floor, 2x6 at 16, 9 ft walls, flat roof'

describe('a building in a link', () => {
  beforeEach(() => {
    resetJob()
  })

  it('a described building goes as its description, short enough to text, and comes back the same', async () => {
    s().buildFromDescription(toBuild(answerAll(parseDescription(APT))))
    const before = building()
    expect(before.walls.length).toBeGreaterThan(100)
    useConfigStore.getState().set({ ceilingHeightM: 2.74 })

    const p = await currentSharePayload()
    expect(p.kind).toBe('spec')
    const hash = await encodeShareHash(p)
    expect(hash.length).toBeLessThan(2_000)

    // Another phone: an empty workspace and default settings.
    resetJob()
    useConfigStore.getState().set({ ceilingHeightM: null })
    expect(s().drawings[0]?.parsedWalls.length ?? 0).toBe(0)

    openSharedBuilding(await decodeShareData(readShareHash(`#${hash}`).data!))
    expect(building()).toEqual(before)
    expect(useConfigStore.getState().ceilingHeightM).toBe(2.74)
    // It opens on its own: nothing to undo back into.
    expect(s().historyPast).toHaveLength(0)
  })

  it('an edited building goes as the building itself, and comes back the same', async () => {
    s().buildFromDescription(toBuild(answerAll(parseDescription(APT))))
    editOneWall()
    const before = building()

    const p = await currentSharePayload()
    expect(p.kind).not.toBe('spec')
    const hash = await encodeShareHash(p)
    // Well under the 32k a URL carries everywhere.
    expect(hash.length).toBeLessThan(20_000)

    resetJob()
    openSharedBuilding(await decodeShareData(readShareHash(`#${hash}`).data!))
    expect(building()).toEqual(before)
  })

  it('opens on a suite when the link names one', async () => {
    s().buildFromDescription(toBuild(answerAll(parseDescription('24 x 30 garage, 9 foot walls, gable roof 6/12'))))
    const link = await shareLinkFor(await currentSharePayload(), { suite: '401' })
    expect(link.startsWith(`${VIEW_URL}#b=`)).toBe(true)
    const read = readShareHash(new URL(link).hash)
    expect(read.target).toEqual({ suite: '401' })
    expect(read.data).toBeTruthy()
  })

  it('says plainly when a link did not come through whole', async () => {
    s().buildFromDescription(toBuild(answerAll(parseDescription('24 x 30 garage, 9 foot walls, gable roof 6/12'))))
    const { data } = readShareHash(`#${await encodeShareHash(await currentSharePayload())}`)
    await expect(decodeShareData(data!.slice(0, Math.floor(data!.length / 2)))).rejects.toBeInstanceOf(ShareLinkError)
    await expect(decodeShareData('not-a-building')).rejects.toThrow(/sent again|not a ThePrints3D/)
  })

  it('carries the building and its settings, nothing else', async () => {
    s().buildFromDescription(toBuild(answerAll(parseDescription('24 x 30 garage, 9 foot walls, gable roof 6/12'))))
    editOneWall()
    useUISettingsStore.getState().set({ fuseSiteId: 'my-own-site', panelColor: '#123456' })
    const p = await currentSharePayload() as ShareJobPayload
    expect(p.kind).not.toBe('spec')
    // The settings that shape the building, by name: no F.U.S.E. site, no
    // screen colours, no preferences about the app itself.
    expect(Object.keys(p.look)).not.toContain('fuseSiteId')
    expect(Object.keys(p.look)).not.toContain('panelColor')
    expect(JSON.stringify(p)).not.toContain('my-own-site')
    // What the app works out again is not sent.
    expect(p.job).not.toHaveProperty('model')
    expect(p.job).not.toHaveProperty('buildResult')
    expect(p.job).not.toHaveProperty('corrections')
    // Nor the drawing's file or its plan-reader working.
    for (const d of p.drawings) {
      expect(d.meta).not.toHaveProperty('file')
      expect(d.meta).not.toHaveProperty('rasterUrl')
      expect(d.meta).not.toHaveProperty('parsedText')
    }
  })

  it('refuses a building from a newer version, plainly', async () => {
    s().buildFromDescription(toBuild(answerAll(parseDescription('24 x 30 garage, 9 foot walls, gable roof 6/12'))))
    const p = await currentSharePayload()
    const newer = { ...p, v: 99 } as unknown as typeof p
    const { data } = readShareHash(`#${await encodeShareHash(newer)}`)
    await expect(decodeShareData(data!)).rejects.toThrow(/newer version/)
  })
})
