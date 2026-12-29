import { describe, it, expect } from 'vitest'
import { askConstruction, knowledgeCardCount } from './constructionKnowledge'

/**
 * The in-app AI answers from these cards before it ever reaches a model — they
 * are its grounded, offline, free layer (see askBrain). So these tests are not
 * really about the data structure: they are asking the questions a tradesperson
 * would ask on site and checking the app can answer them without a network.
 */
const asked = (q: string) => askConstruction(q).map((a) => a.id)

describe('the in-app AI knows the MEP rough-in rules', () => {
  it('answers how big a hole may be bored in a stud', () => {
    expect(asked('how big a hole can I drill in a stud')).toContain('framing-bore-stud')
  })

  it('answers what slope a drain needs', () => {
    expect(asked('what slope for a drain pipe')).toContain('plumb-dwv-slope')
  })

  it('knows a joist may not be notched in the middle of the span', () => {
    expect(asked('can I notch a joist in the middle')).toContain('framing-notch-joist')
  })

  it('knows when a wire needs a nail plate', () => {
    expect(asked('nail plate for romex through a stud')).toContain('elec-bore-clearance')
  })

  it('knows the rough-in order of trades', () => {
    expect(asked('what order do the trades rough in')).toContain('mep-sequence')
  })

  it('knows how big the stack is', () => {
    expect(asked('what size is the main stack')).toContain('plumb-dwv-sizes')
  })
})

describe('Ask quotes Canadian code', () => {
  // Every card, found by asking broadly enough to reach all of them.
  const all = () => askConstruction(
    'outlet receptacle wire stud joist drain vent stack pipe duct insulation drywall finish foundation frost footing panel switch symbol rough plumbing electrical framing hvac',
    10000,
  )

  it('cites no US code on any card', () => {
    const cards = all()
    expect(cards.length).toBe(knowledgeCardCount())
    for (const c of cards) expect(c.source).not.toMatch(/\b(NEC|IPC|UPC|IRC|IECC|ADA|AHJ)\b/)
  })

  it('gives receptacle spacing from CEC 26-722 in metres', () => {
    const c = askConstruction('how far apart do outlets go').find((a) => a.id === 'elec-outlet-maxspan')
    expect(c?.source).toBe('CEC 26-722')
    expect(c?.answer).toMatch(/3\.6 m/)
  })

  it('knows the trap arm limits the runs follow', () => {
    const c = askConstruction('how far can a sink be from the vent trap arm').find((a) => a.id === 'plumb-trap-arm')
    expect(c?.answer).toMatch(/1 1\/2" 1\.8 m/)
    expect(c?.source).toMatch(/NPC 2020/)
  })

  it('gives the NBC stud rule, not the IRC one', () => {
    const c = askConstruction('how big a hole can I drill in a stud').find((a) => a.id === 'framing-bore-stud')
    expect(c?.source).toBe('NBC 9.23.5.3')
    expect(c?.answer).toMatch(/2\/3/)
  })
})
