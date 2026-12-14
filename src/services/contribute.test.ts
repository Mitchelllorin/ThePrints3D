import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  buildContribution, needsSending, sendPending, sharingAvailable, sharingOn,
  setSharingConsent, resetSharing,
} from './contribute'
import type { CorpusSheet, CorpusCorrection } from './corpus'

// The node runner has no localStorage; give the module one.
const mem = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
})

const URL_OK = 'https://teach.example.workers.dev'

function sheet(over: Partial<CorpusSheet> = {}): CorpusSheet {
  return {
    id: 'hash1', name: 'SMITH RESIDENCE.pdf', capturedAt: 0, lastSeenAt: 0, seenCount: 1,
    raster: new Blob(['png']), source: new Blob(['pdf']), sourceName: 'SMITH RESIDENCE.pdf', sourceType: 'application/pdf',
    width: 800, height: 600,
    read: { scaleMmPerPx: 10, scaleConfidence: 'parsed', wallCount: 3, roomCount: 1, openingCount: 0, symbolCount: 0, textCount: 4 },
    detected: {
      walls: [{ x1: 0, y1: 0, x2: 100, y2: 0, thickness: 6, label: 'SMITH' }],
      rooms: [{ name: 'MASTER BED' }], openings: [], symbols: [], text: [{ text: '123 MAIN ST' }],
    },
    truth: { walls: [{ x1: 0, y1: 0, x2: 100, y2: 0, thickness: 6, source: 'user', note: 'Mr Smith' }], userWallCount: 1, at: 5 },
    ...over,
  } as CorpusSheet
}

describe('contribute — sharing fixed prints, only when chosen', () => {
  beforeEach(() => { mem.clear(); resetSharing() })

  it('is off unless the build has a place to send AND the user turned it on', () => {
    expect(sharingAvailable('')).toBe(false)
    expect(sharingAvailable('http://insecure.example')).toBe(false)
    expect(sharingOn(URL_OK)).toBe(false)
    setSharingConsent(true)
    expect(sharingOn(URL_OK)).toBe(true)
    expect(sharingOn('')).toBe(false)
    resetSharing()
    expect(sharingOn(URL_OK)).toBe(false)
  })

  it('never sends the file name, the original file, text or room names', () => {
    const corr = [
      { id: 'a', sheetId: 'hash1', at: 1, kind: 'room-name', drawingId: 'd', predicted: 'BATH', actual: 'SMITH SUITE' },
      { id: 'b', sheetId: 'hash1', at: 2, kind: 'wall-type', drawingId: 'd', predicted: 'stud-2x4', actual: 'stud-2x6' },
    ] as CorpusCorrection[]
    const c = buildContribution(sheet(), 'data:image/png;base64,AA', corr, 'dev1')
    const text = JSON.stringify(c)
    expect(text).not.toMatch(/SMITH|MAIN ST|MASTER BED|Mr Smith|\.pdf/)
    expect(c.sheets[0].truth).toMatchObject({ userWallCount: 1, at: 5 })
    expect(c.corrections[1]).toMatchObject({ predicted: 'stud-2x4', actual: 'stud-2x6' })
  })

  it('sends only prints the user fixed, and each fix once', async () => {
    expect(needsSending(sheet({ truth: undefined }))).toBe(false)
    expect(needsSending(sheet({ raster: null }))).toBe(false)
    setSharingConsent(true)
    const doFetch = vi.fn(async () => new Response('{}', { status: 200 }))
    const sheets = [sheet(), sheet({ id: 'untouched', truth: undefined })]
    // FileReader is a browser API; give the node runner a minimal one.
    vi.stubGlobal('FileReader', class {
      result = 'data:image/png;base64,AA'
      onload: (() => void) | null = null
      readAsDataURL() { setTimeout(() => this.onload?.(), 0) }
    })
    expect(await sendPending(sheets, async () => [], URL_OK, doFetch as unknown as typeof fetch)).toBe(1)
    expect(doFetch).toHaveBeenCalledTimes(1)
    expect(await sendPending(sheets, async () => [], URL_OK, doFetch as unknown as typeof fetch)).toBe(0)
    // Fixed again later: goes again.
    expect(await sendPending([sheet({ truth: { walls: [], userWallCount: 2, at: 9 } })], async () => [], URL_OK, doFetch as unknown as typeof fetch)).toBe(1)
  })

  it('sends nothing while sharing is off, whatever the build says', async () => {
    const doFetch = vi.fn()
    expect(await sendPending([sheet()], async () => [], URL_OK, doFetch as unknown as typeof fetch)).toBe(0)
    expect(doFetch).not.toHaveBeenCalled()
  })
})
