import { describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/core', () => {
  const plugin = { take: vi.fn(), addListener: vi.fn() }
  return {
    Capacitor: { isNativePlatform: () => true },
    registerPlugin: () => plugin,
    __plugin: plugin,
  }
})
vi.mock('./currentJob', () => ({ importJobFile: vi.fn() }))

import * as core from '@capacitor/core'
import { takeIncomingJob } from './incomingJob'
import { jobNameFromFileName, shareMessage, PLAY_STORE_URL } from './sharePicture'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const plugin = (core as any).__plugin

describe('a job file opened from outside the app', () => {
  it('loads the file it was handed', async () => {
    plugin.take.mockResolvedValueOnce({ text: '{"kind":"theprints3d-job"}', name: 'Smith.prints3d.json' })
    const load = vi.fn().mockResolvedValue({ ok: true, id: 'x', name: 'Smith' })
    expect(await takeIncomingJob(load)).toEqual({ ok: true, name: 'Smith' })
    expect(load).toHaveBeenCalledWith('{"kind":"theprints3d-job"}')
  })

  it('does nothing when no file was handed in', async () => {
    plugin.take.mockResolvedValueOnce({})
    const load = vi.fn()
    expect(await takeIncomingJob(load)).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })

  it('says plainly when the file is not a job', async () => {
    plugin.take.mockResolvedValueOnce({ text: 'hello' })
    const load = vi.fn().mockResolvedValue({ ok: false, message: 'That file is not a saved job.' })
    expect(await takeIncomingJob(load)).toEqual({ ok: false, message: 'That file is not a saved job.' })
  })

  it('passes on a read error from the phone', async () => {
    plugin.take.mockResolvedValueOnce({ error: 'That file could not be read.' })
    expect(await takeIncomingJob(vi.fn())).toEqual({ ok: false, message: 'That file could not be read.' })
  })
})

describe('the share message', () => {
  it('carries the Play Store link, so a phone without the app can get it', () => {
    expect(shareMessage('Smith Reno', true)).toContain(PLAY_STORE_URL)
    expect(shareMessage('Smith Reno', true)).toContain('.prints3d.json')
    expect(shareMessage(null, false)).toContain(PLAY_STORE_URL)
    expect(shareMessage(null, false)).not.toContain('.prints3d.json')
  })

  it('names the job from its file name', () => {
    expect(jobNameFromFileName('Smith-Reno.prints3d.json')).toBe('Smith Reno')
    expect(jobNameFromFileName(undefined)).toBeNull()
  })
})
