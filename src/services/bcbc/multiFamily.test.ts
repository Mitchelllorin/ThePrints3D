import { describe, it, expect } from 'vitest'
import { checkGroupC6Storey, suiteSeparationMinutes, SUITE_ENTRY_DOOR, podiumProjectionM, GROUP_C_6_STOREY_MAX_AREA_M2 } from './multiFamily'

describe('BCBC 2024 multi-family rules', () => {
  it('a 5-storey, 16 m, 1 700 m² sprinklered building qualifies under 3.2.2.51', () => {
    const f = checkGroupC6Storey({ storeys: 5, heightM: 16, buildingAreaM2: 1700, sprinklered: true })
    expect(f.every((x) => x.ok)).toBe(true)
  })
  it('5 storeys over 1 800 m² fails the area limit', () => {
    const f = checkGroupC6Storey({ storeys: 5, heightM: 16, buildingAreaM2: 1900, sprinklered: true })
    expect(f.find((x) => x.ref === '3.2.2.51.(1)(d)')!.ok).toBe(false)
  })
  it('unsprinklered, 7 storeys or over 18 m fails', () => {
    const f = checkGroupC6Storey({ storeys: 7, heightM: 19, buildingAreaM2: 1000, sprinklered: false })
    expect(f.filter((x) => !x.ok).map((x) => x.ref)).toEqual(['3.2.2.51.(1)(a)', '3.2.2.51.(1)(b)', '3.2.2.51.(1)(c)', '3.2.2.51.(1)(d)'])
  })
  it('the area table is the one in the code', () => {
    expect(GROUP_C_6_STOREY_MAX_AREA_M2).toEqual({ 1: 9000, 2: 4500, 3: 3000, 4: 2250, 5: 1800, 6: 1500 })
  })
  it('suite separation is 1 h, 45 min only by exception', () => {
    expect(suiteSeparationMinutes()).toBe(60)
    expect(suiteSeparationMinutes(true)).toBe(45)
  })
  it('suite entry door: 20 min, self-closing, 6 mm bottom, 3 mm sides and top', () => {
    expect(SUITE_ENTRY_DOOR).toMatchObject({ ratingMin: 20, selfClosing: true, maxGapBottomMm: 6, maxGapSidesTopMm: 3 })
  })
  it('podium projection is 2 m under wood, 1 m under noncombustible', () => {
    expect(podiumProjectionM(true)).toBe(2)
    expect(podiumProjectionM(false)).toBe(1)
  })
})
