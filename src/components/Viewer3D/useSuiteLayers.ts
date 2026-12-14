/**
 * The suite layers' On/Off flags (see services/suiteLayers), for the layers
 * that draw walls, doors, fixtures and balconies.
 */
import { useShallow } from 'zustand/react/shallow'
import { useUISettingsStore } from '../../store/useUISettingsStore'
import type { SuiteLayerFlags } from '../../services/suiteLayers'

export function useSuiteLayers(): SuiteLayerFlags {
  return useUISettingsStore(useShallow((s) => ({
    partyWallsVisible: s.partyWallsVisible,
    insideWallsVisible: s.insideWallsVisible,
    entryDoorsVisible: s.entryDoorsVisible,
    passageDoorsVisible: s.passageDoorsVisible,
    patioDoorsVisible: s.patioDoorsVisible,
    kitchensVisible: s.kitchensVisible,
    bathFixturesVisible: s.bathFixturesVisible,
    balconiesVisible: s.balconiesVisible,
    bulkheadsVisible: s.bulkheadsVisible,
    sprinklersVisible: s.sprinklersVisible,
  })))
}
