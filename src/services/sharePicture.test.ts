import { describe, it, expect, vi } from 'vitest'

// The share's job file and browser link need the 3D stack; these tests do not.
vi.mock('./shareLink', () => ({ currentSharePayload: vi.fn(), shareLinkFor: vi.fn() }))
vi.mock('./currentJob', () => ({ currentJobId: vi.fn(), exportCurrentJob: vi.fn(), flushJob: vi.fn() }))
import { labelInPicture, shareMessage, PLAY_STORE_URL } from './sharePicture'

describe('labelInPicture', () => {
  const canvas = { left: 0, top: 50, width: 400, height: 300 }

  it('puts a label at its place in the picture, at the device pixel ratio', () => {
    // Picture drawn at 2x: 800 x 600.
    const at = labelInPicture({ left: 90, top: 140, width: 20, height: 20 }, canvas, 800, 600)
    expect(at).toEqual({ x: 200, y: 200, scale: 2 })
  })

  it('leaves out a label whose centre is off the canvas', () => {
    expect(labelInPicture({ left: 395, top: 10, width: 20, height: 20 }, canvas, 800, 600)).toBeNull()
    expect(labelInPicture({ left: 500, top: 140, width: 20, height: 20 }, canvas, 800, 600)).toBeNull()
  })

  it('gives nothing for a canvas with no size', () => {
    expect(labelInPicture({ left: 0, top: 0, width: 1, height: 1 }, { left: 0, top: 0, width: 0, height: 0 }, 0, 0)).toBeNull()
  })
})

describe('share links', () => {
  it('marks the Play link with the kind of share, on the same store page', () => {
    const withJob = shareMessage('Smith Reno', true)
    expect(withJob).toContain(PLAY_STORE_URL + '&referrer=')
    expect(withJob).toContain('utm_campaign%3Djob')
    expect(shareMessage(null, false)).toContain('utm_campaign%3Dpicture')
  })

  it('keeps the browser link in the message beside the marked Play link', () => {
    const msg = shareMessage('Smith Reno', true, 'https://theprints3d.com/view#x')
    expect(msg).toContain('https://theprints3d.com/view#x')
    expect(msg).toContain('utm_campaign%3Djob')
  })
})
