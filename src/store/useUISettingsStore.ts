import { create } from 'zustand'
import type { WrbKind, WoodSheathing, CladdingKind, BoardKind } from '../services/constructionCode'
import type { WetWallMethod } from '../services/wetWalls'
import { DEFAULT_HEATING, type HeatingType } from '../services/tradeRules'
import type { RoofCovering } from '../services/fuse'

export interface UISettings {
  // Panels / toolbars / menus
  topbarOpacity: number
  sidebarOpacity: number
  panelOpacity: number
  /** Surface colour shared by the top bar, side panel, toolbars and floaters. */
  panelColor: string
  /** Primary font / text colour (main labels, button text). */
  textColor: string
  /** Secondary font colour (hints, dim/secondary text). */
  textColorDim: string
  // Logo (2D topbar)
  logoOpacity: number
  logoSize: number
  // 3D floating logo
  logo3DVisible: boolean
  /** The gentle swing-and-float on the 3D wordmark. Default OFF: the logo parks
   *  at a fixed three-quarter angle that still shows the extrusion, so it reads
   *  as 3D without moving on a screen somebody is working on. On for the swing,
   *  and for promo footage that wants it. Governs the launch screen and the
   *  workspace badge alike — one wordmark, one setting. */
  logo3DAnimated: boolean
  logo3DOpacity: number
  logo3DFloatSpeed: number
  logo3DFloatHeight: number
  // Grid
  gridVisible: boolean
  /** The ground at grade, round a building with levels below it. */
  gradeVisible: boolean
  gridOpacity: number
  gridColor: string
  gridCellSize: number
  // Drywall boarding
  drywallVisible: boolean
  // Suite layers (services/suiteLayers): a multi-family floor pulled apart the
  // way the prints draw it — party walls, the walls inside each suite, the
  // entry, passage and patio doors, the kitchens, the baths, the balconies.
  partyWallsVisible: boolean
  insideWallsVisible: boolean
  entryDoorsVisible: boolean
  passageDoorsVisible: boolean
  patioDoorsVisible: boolean
  kitchensVisible: boolean
  bathFixturesVisible: boolean
  balconiesVisible: boolean
  bulkheadsVisible: boolean
  /** The drywall and corner bead on the suite bulkheads; off shows their 2x2 ladder framing. */
  bulkheadBoardVisible: boolean
  sprinklersVisible: boolean
  /** The elevator's layers: its block walls and pit, its steel and bars, its car and doors. */
  elevatorWallsVisible: boolean
  elevatorSteelVisible: boolean
  elevatorCarVisible: boolean
  /** The 2x6 wall framed round the shaft's block and its drywall, above the parkade. */
  elevatorFurringVisible: boolean
  drywallOrientation: 'vertical' | 'horizontal'
  /** Which interior board product goes on the studs. */
  boardKind: BoardKind
  /**
   * How a bathroom wall is made waterproof — a listed tile backer, or a bonded
   * membrane system (Schluter). Both are built; the trade is split, so this is
   * the user's call rather than ours. Default keeps the existing takeoff.
   */
  wetWallMethod: WetWallMethod
  // Exterior envelope — sheathing, then housewrap over it. Two toggles rather
  // than one, because seeing the sheathing is exactly what you want while
  // checking the panel layout, and the wrap covers it up.
  sheathingVisible: boolean
  wrapVisible: boolean
  /** Membrane, drainage board and perimeter drain on a parkade's walls below grade. */
  foundationWaterproofingVisible: boolean
  /** Which water-resistive barrier: housewrap (default), felt, fluid-applied, or
   *  integrated (sheathing already carries it — ZIP System and similar). */
  wrbKind: WrbKind
  /** OSB or CDX plywood on wood-framed exteriors (steel gets glass-mat either way). */
  woodSheathing: WoodSheathing
  /** Exterior finish over the barrier. 'none' leaves the wall dried-in. */
  cladding: CladdingKind
  /** Show the cladding, separately from WHICH cladding it is.
   *  Visibility and product choice were one control: the only way to see what
   *  was under the siding was to set the siding to 'none' and lose your choice.
   *  Every other layer has its own switch; this one now does too. */
  claddingVisible: boolean
  /** Exterior trim on the cladding: casing round openings and corner boards. */
  trimVisible: boolean
  /** Exterior flashing on the cladding: head flashing over openings, floor-line
   *  Z-flashing between storeys, base flashing. */
  flashingVisible: boolean
  /** Colour each framing member by what it is — header, jack, king, pack… — instead of all wood. */
  memberColours: boolean
  /** Hide top/cap plates and top track so the stud heads — L's, T's, packs — read from above. */
  topPlatesHidden: boolean
  /** Nameplates on the framing that matters: what is round each opening, and
   *  the packs, end posts and holdowns that carry a load down. Off by default,
   *  like every nameplate (Mitchell, 12 Dec 2026: "default them to off again"). */
  nameFraming: boolean
  /** How much every part's nameplate says when nothing is picked — see
   *  NameplateTier. 0 by default: the model is clean until you ask. A finished
   *  storey with every plate open is a wall of text with the building behind
   *  it, so full is kept for the part you pick. */
  nameplateTier: NameplateTier
  /** WHEN finishes appear, as opposed to which ones.
   *  'live'  — clad as soon as a wall exists (fine once you have stopped framing)
   *  'later' — keep the frame bare while you build; finishes appear only when you
   *            ask for them. Framing is the thing you are working on, and burying
   *            it under sheeting the moment you pull a wall is the opposite of
   *            helpful. */
  // ── How much the build does for you ────────────────────────────────────────
  //
  // Not one right answer, so not one hard-coded behaviour. Some people want to
  // trace every wall themselves — that is the point of the app and it is how you
  // learn a plan. Others want the shell to appear so they can get to the parts
  // they care about. Both are legitimate, and which one you want changes with
  // your skill and with the job, so both are settings with a helpful default.

  /** Presets: 'practice' strips the plan's walls so you trace the whole thing
   *  yourself over the print; 'ready' ships them in the data.
   *
   *  Default 'practice', because that is what a preset is FOR. It briefly
   *  defaulted to 'ready' and a preset then arrived as a finished house — walls
   *  up before you had touched it — which leaves nothing to practise on.
   *  'ready' stays for the times you want the shell handed to you; be aware it
   *  is also the mode where everything that reasons about walls has data to
   *  reason about (door orientation, seating openings, "Find the rest"), since
   *  practice legitimately empties parsedWalls. */
  presetMode: 'ready' | 'practice'
  /** IMPORTED plans: do the detected walls join the model, or is the print left
   *  bare to trace over?
   *
   *  `presetMode` answers this for the sample plans; this answers it for the
   *  sheet someone actually opened, which is the case that matters. Off by
   *  default — the app finding the walls is the faster road, and on a clean
   *  architectural PDF it is usually right. But detection on a photo, a scan or
   *  a hand-marked sheet comes back wrong often enough that the walls in the way
   *  are worse than no walls at all, and the user has to be able to say so.
   *
   *  On, nothing detected is framed: the lines stay as suggestions on the print
   *  (tap one to adopt it) and the model only holds what you draw yourself. */
  traceOwnWalls: boolean
  /** How the house is heated. Only forced air has ducts; electric baseboard is
   *  an electrical job and in-floor hydronic a plumbing one, so this decides
   *  which trade owns the work — and it must be set BEFORE devices are placed,
   *  because a baseboard under a window displaces the receptacle that would
   *  otherwise go there. See HEATING_SYSTEMS in tradeRules. */
  heatingType: HeatingType
  /** Bumped when a DEFAULT changes in a way an existing install should follow.
   *  Settings persist whole, so a stored copy of the old default would outlive
   *  the change forever otherwise. See `load()`. */
  settingsRev: number
  /** Carry the exterior shell up automatically when you move to an upper storey,
   *  so a 2nd floor starts as the 1st floor over again unless you say otherwise.
   *  Interior partitions never carry — they genuinely differ floor to floor.
   *  Off means every storey is traced or imported by hand. */
  autoCarryShellUp: boolean
  finishTiming: 'live' | 'later'
  /** Set by "Apply finishes now" — the switch the 'later' mode waits on. Reset
   *  whenever you go back to framing. */
  finishesApplied: boolean
  // ── F.U.S.E. — the years timeline ─────────────────────────────────────────
  //
  // Four of these are the questions the model genuinely cannot answer: what the
  // site is like, what the roof covering is (the app draws no covering), whether
  // the roof space breathes, and whether anything is being kept up. They persist
  // because they are facts about a real building, not a view setting — nobody
  // wants to re-answer "is the attic vented" every time they open the panel.
  /** Where the timeline's scrubber sits, 0–25 years. Persisted so closing the
   *  panel does not throw away the year you were looking at. */
  fuseYear: number
  /** A site from services/fuse SITES. */
  fuseSiteId: string
  /** The roof covering — the app draws none, so this is the user's answer. */
  fuseRoofing: RoofCovering
  /** Roof space vented (or a cold, ventilated roof). */
  fuseAtticVentilated: boolean
  /** The exterior is being kept painted / sealed on schedule. */
  fuseMaintained: boolean
  // Workspace lighting / background
  bgColor: string
  lightColor: string
  /** Directional (sun) light intensity — the main "brightness" control. */
  dirIntensity: number
  /** Ambient fill light intensity — lifts the shadows. */
  ambientIntensity: number
  // Accent
  accentColor: string
  // 3D labels / metric nameplates (floating in the model — own colour & size,
  // separate from UI text because they sit on the workspace, not on a panel).
  labelColor: string
  labelScale: number
}

/** rev 2 — presets go back to PRACTICE by default. */
/**
 * THE GLOBAL NAMEPLATE DIAL. How much every part says, all at once:
 *   0 off · 1 name · 2 name and the one figure that matters · 3 everything.
 * It is a floor, not a ceiling: the part you pick always reads out in full,
 * whatever this is set to, and drops back when you let it go.
 */
export type NameplateTier = 0 | 1 | 2 | 3

const SETTINGS_REV = 8

export const DEFAULT_UI_SETTINGS: UISettings = {
  // Menus/panels/toolbars default to ALMOST transparent so the workspace stays
  // the star (raise via Settings → Appearance → Opacity for a solid look).
  topbarOpacity: 0.3,
  sidebarOpacity: 0.3,
  panelOpacity: 0.3,
  panelColor: '#12161f',
  textColor: '#f5f7fa',
  textColorDim: '#97a4b6',
  logoOpacity: 1,
  logoSize: 1,
  logo3DVisible: true,
  logo3DAnimated: false, // parked at a three-quarter angle; swing is opt-in
  logo3DOpacity: 0.06, // floating workspace logo defaults to ALMOST invisible
  logo3DFloatSpeed: 0.7,
  logo3DFloatHeight: 0.25,
  gridVisible: true,
  gradeVisible: true,
  gridOpacity: 0.75,
  gridColor: '#2b3b5c',
  gridCellSize: 1,
  drywallVisible: false,
  partyWallsVisible: true,
  insideWallsVisible: true,
  entryDoorsVisible: true,
  passageDoorsVisible: true,
  patioDoorsVisible: true,
  kitchensVisible: true,
  bathFixturesVisible: true,
  balconiesVisible: true,
  bulkheadsVisible: true,
  bulkheadBoardVisible: true,
  sprinklersVisible: true,
  elevatorWallsVisible: true,
  elevatorSteelVisible: true,
  elevatorCarVisible: true,
  elevatorFurringVisible: true,
  drywallOrientation: 'vertical',
  boardKind: 'gypsum-half',
  wetWallMethod: 'backer-board',
  sheathingVisible: false,
  wrapVisible: false,
  foundationWaterproofingVisible: true,
  wrbKind: 'housewrap',
  woodSheathing: 'osb',
  cladding: 'none',
  claddingVisible: false,
  trimVisible: true,
  flashingVisible: true,
  // On by default (Mitchell, 15 Dec 2026: "Can we default the 🖼 to color coded").
  memberColours: true,
  topPlatesHidden: false,
  nameFraming: false,
  nameplateTier: 0,
  presetMode: 'practice',
  traceOwnWalls: false,
  heatingType: DEFAULT_HEATING,
  settingsRev: SETTINGS_REV,
  autoCarryShellUp: true,
  finishTiming: 'later',
  finishesApplied: false,
  fuseYear: 0,
  fuseSiteId: 'temperate',
  fuseRoofing: 'asphalt-shingle',
  // NOT flattered by default: an unvented roof and nothing maintained is the
  // honest starting point, and both are a single tap from being right.
  fuseAtticVentilated: false,
  fuseMaintained: false,
  bgColor: '#0b0e14',
  lightColor: '#ffffff',
  dirIntensity: 1.0,
  ambientIntensity: 0.6,
  accentColor: '#2f80ff',
  // NOT WHITE. White is the same value as the pale timber, the sheet goods and
  // the print the labels sit on, so it has nothing to contrast with and washes
  // straight into them. A light cyan reads as annotation rather than material —
  // nothing in a building is this colour — and it holds against both the dark
  // grid and a bright deck. Changeable in Settings → Model labels.
  labelColor: '#7dd3fc',
  labelScale: 1,
}

const STORAGE_KEY = 'bp3d-ui-settings'

function load(): UISettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as Partial<UISettings>
      const stored = { ...DEFAULT_UI_SETTINGS, ...saved }
      // Settings are saved as a whole object, so an install that saved the old
      // 'ready' default keeps it forever even after the default changes. Move
      // those installs over ONCE — after that the stored rev matches and the
      // user's own choice, whichever way, is what sticks.
      // Read the rev off the SAVED copy, not the merged one: merging fills the
      // missing field in from the current default, which is the very value the
      // check is trying to detect the absence of.
      if ((saved.settingsRev ?? 0) < 2) {
        stored.presetMode = 'practice'
      }
      // rev 3: the skin starts OFF. Sheathing and board have defaulted to false
      // for a while, but a stored copy from before that kept them on and no
      // amount of changing the default reaches an install that already saved
      // one — which is exactly what this rev mechanism is for. The framing is
      // the thing people build this app to look at; the skin hides it, so it is
      // opt-in. Cladding and wrap come off with them: leaving those two on
      // while sheathing goes off just puts siding on bare studs.
      if ((saved.settingsRev ?? 0) < 3) {
        stored.sheathingVisible = false
        stored.drywallVisible = false
        stored.claddingVisible = false
        stored.wrapVisible = false
      }
      /* Nameplates stopped being a boolean. An existing install carries
         `dimensionsVisible: true`, which as a mode means 'always' — the very
         clutter this change exists to remove — so the old value is translated
         rather than inherited: anyone who had them ON gets the new default,
         and anyone who had deliberately turned them OFF keeps them off. */
      if ((saved.settingsRev ?? 0) < 4) {
        const legacy = (saved as { dimensionsVisible?: boolean }).dimensionsVisible
        ;(stored as { dimensionsMode?: string }).dimensionsMode = legacy === false ? 'off' : 'selected'
        delete (stored as { dimensionsVisible?: boolean }).dimensionsVisible
      }
      /* rev 6: the three-way Selected / Always / Off became the tier dial.
         'always' put every metric on every part, which is tier 2 now — name
         and the one figure — because the full plate is for the part you pick.
         'selected' and 'off' both mean the model is quiet until you pick. */
      if ((saved.settingsRev ?? 0) < 6) {
        const mode = (stored as { dimensionsMode?: string }).dimensionsMode
        stored.nameplateTier = mode === 'always' ? 2 : 0
        delete (stored as { dimensionsMode?: string }).dimensionsMode
      }
      /* rev 5: the wordmark parks instead of swinging. Motion has defaulted ON
         since the badge existed, so every stored copy carries `true` and no
         change to the default alone would ever reach an install — the same
         trap the skin defaults were in at rev 3. The parked pose is a fixed
         three-quarter angle, so this costs nothing that made it look 3D; it
         just stops the thing moving on a screen somebody is trying to work on.
         Anyone who wants the swing turns Motion back on, and it sticks. */
      if ((saved.settingsRev ?? 0) < 5) {
        stored.logo3DAnimated = false
      }
      /* rev 7: nameplates back to OFF on every install (Mitchell, 12 Dec 2026:
         "default them to off again"). A stored tier from an earlier choice or
         from the rev 6 translation kept them on, and on a big building the
         plates and their dots covered the model so nothing could be tapped.
         Off is one tap back on, from the Names button on the rail or the top
         of Settings, and that choice sticks from here. */
      if ((saved.settingsRev ?? 0) < 7) {
        stored.nameplateTier = 0
      }
      /* rev 8: colour by member ON for every install (Mitchell, 15 Dec 2026:
         "Can we default the 🖼 to color coded"). It was opt-in, so every
         stored copy carries `false`; this turns it on once, and turning it
         off from Studs or Layers sticks from here. */
      if ((saved.settingsRev ?? 0) < 8) {
        stored.memberColours = true
      }
      if ((saved.settingsRev ?? 0) < SETTINGS_REV) {
        stored.settingsRev = SETTINGS_REV
      }
      return stored
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_UI_SETTINGS }
}

function save(s: UISettings) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)) } catch { /* ignore */ }
}

interface UISettingsStore extends UISettings {
  set: (patch: Partial<UISettings>) => void
  reset: () => void
}

export const useUISettingsStore = create<UISettingsStore>((setState) => ({
  ...load(),
  set: (patch) => setState((s) => {
    const next = { ...s, ...patch }
    save(next)
    return next
  }),
  reset: () => setState(() => {
    save(DEFAULT_UI_SETTINGS)
    return { ...DEFAULT_UI_SETTINGS }
  }),
}))
