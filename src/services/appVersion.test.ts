import { describe, it, expect } from 'vitest'
import { versionLabel } from './appVersion'

describe('the version the app shows', () => {
  it('a release build reads like the Play Store', () => {
    expect(versionLabel('1.0.59', '59')).toBe('Version 1.0.59')
  })
  it('a typed release name keeps its build number beside it', () => {
    expect(versionLabel('2.1', '59')).toBe('Version 2.1 (build 59)')
  })
  it('a build with no number says web, like the other two apps', () => {
    expect(versionLabel('web', '')).toBe('Version web')
  })
})
