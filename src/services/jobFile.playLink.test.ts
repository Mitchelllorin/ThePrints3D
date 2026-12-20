import { describe, it, expect } from 'vitest'
import { playLink, PLAY_STORE_URL } from './jobFile'

describe('playLink', () => {
  it('is the store page with an encoded install referrer', () => {
    const url = new URL(playLink('takeoff'))
    expect(url.origin + url.pathname).toBe('https://play.google.com/store/apps/details')
    expect(url.searchParams.get('id')).toBe('com.theprints3d.app')
    expect(url.searchParams.get('referrer')).toBe('utm_source=theprints3d&utm_medium=share&utm_campaign=takeoff')
    expect(playLink('invite').startsWith(PLAY_STORE_URL)).toBe(true)
  })
})
