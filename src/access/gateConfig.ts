import family from '../data/family.json'
import type { GateConfig } from './gatePage'

/** The four apps the page's footer names, read from the one family list. */
const MAIN_APPS = ['CircuiTry3D', 'ThePrints3D', 'AutoMotive3D', 'ElectriMotive3D']
const SELF = 'ThePrints3D'

/**
 * What the access page says and how it looks, in ThePrints3D's own colours.
 * The wordmark keeps the family's blue, orange and green (set in gatePage).
 *
 * The Microsoft Store listing goes in `stores` once it is live, as
 * { label: 'Get it from the Microsoft Store', url: <the listing's address> }.
 * Until then the page names only what is out now.
 */
export const GATE_CONFIG: Omit<GateConfig, 'storage'> = {
  name: SELF,
  wordmark: ['The', 'Prints', '3D'],
  line: family.apps.find((a) => a.name === SELF)?.line ?? '',
  colors: {
    background: '#0f172a',
    ink: '#f1f5f9',
    inkDim: '#94a3b8',
    accent: '#38bdf8',
    accentInk: '#04121f',
    line: 'rgba(255, 255, 255, 0.2)',
    bad: '#fb923c',
  },
  storeHeading: 'Get ThePrints3D',
  storeLine: 'Everyone else can get ThePrints3D on Google Play for Android phones and tablets.',
  stores: [
    { label: 'Get it on Google Play', url: 'https://play.google.com/store/apps/details?id=com.theprints3d.app' },
  ],
  family: {
    home: family.home,
    others: family.apps
      .filter((a) => MAIN_APPS.includes(a.name) && a.name !== SELF)
      .map((a) => ({ name: a.name, site: a.site ?? family.home })),
  },
}
