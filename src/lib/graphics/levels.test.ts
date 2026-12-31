/** The Graphics level (31 Dec 2026): the same four choices in all three apps. */
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { GRAPHICS_LEVELS, graphicsProfile, nextPixelRatio, resolveLevel } from './levels'

test('the four choices are the same four in every app of the family', () => {
  assert.deepEqual(GRAPHICS_LEVELS.map((l) => l.label), ['Auto', 'Low', 'Medium', 'High'])
})

test('Auto is High on a computer and Medium on a touch screen', () => {
  assert.equal(resolveLevel('auto', false), 'high')
  assert.equal(resolveLevel('auto', true), 'medium')
})

test('Low on a phone is exactly what the app drew before: 1.5x, no studio', () => {
  const p = graphicsProfile('low', true, 3)
  assert.equal(p.dprMax, 1.5)
  assert.equal(p.environment, false)
  assert.equal(p.shadowMap, 2048)
})

test('Medium on a phone draws up to 2x with the studio reflections', () => {
  const p = graphicsProfile('medium', true, 3)
  assert.equal(p.dprMax, 2)
  assert.equal(p.environment, true)
})

test('High on a computer has the finer shadow map', () => {
  assert.equal(graphicsProfile('high', false, 2).shadowMap, 4096)
  assert.equal(graphicsProfile('high', true, 3).shadowMap, 2048)
})

test('a 1x screen is never asked for less than 1x', () => {
  assert.equal(graphicsProfile('medium', false, 1).dprMax, 1)
})

test('slow frames step down a quarter, quick frames step back up, within the bounds', () => {
  assert.equal(nextPixelRatio(30, 2, 1, 2), 1.75)
  assert.equal(nextPixelRatio(30, 1, 1, 2), 1)
  assert.equal(nextPixelRatio(10, 1.5, 1, 2), 1.75)
  assert.equal(nextPixelRatio(10, 2, 1, 2), 2)
  assert.equal(nextPixelRatio(18, 1.5, 1, 2), 1.5)
})
