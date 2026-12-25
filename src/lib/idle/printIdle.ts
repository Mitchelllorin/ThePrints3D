/**
 * What the print says while it is off the clock: one dry line per idle, shown
 * along the top edge while it dances (Mitchell, 24 Dec: "why don't they
 * alternate and say a bunch of different things each time"). Same idea as the
 * dancers in CircuiTry3D and AutoMotive3D. A routine with lines of its own
 * uses them about half the time; the rest come from the shared pool, and
 * nothing is said again until ten others have gone by.
 */
export const LINES: Record<string, string[]> = {
  any: [
    'Drawn to scale. Mostly.',
    'Not for construction.',
    'Revision B. Feeling loose.',
    'Load path: unclear.',
    'Plumb, level and square. Pick two.',
    'Sixteen on centre. Give or take.',
    'Pending inspection.',
    'Approved. By nobody.',
    'All dimensions approximate.',
    'Field verify.',
    'No stamp. No problem.',
    'Point load. Point taken.',
    'Bearing wall. Barely.',
    'Header sized for this.',
    'Code minimum effort.',
    'Off the clock. Off the table.',
    'Back to work when you are.',
    'Measure twice. Dance once.',
  ],
  walk: ['Gone to the lumber yard.', 'Back after lunch.', 'Site visit.'],
  jacks: ['Stretching the span.', 'Warm-up before the pour.'],
  twist: ['Racking. On purpose.', 'Shear wall, technically.'],
  shuffle: ['Stepping off the footprint.', 'Layout day.'],
}

/** Next line for a routine, never one of the last `recent` said. `rand` is 0..1. */
export function nextLine(routine: string, said: string[] = [], rand = Math.random(), recent = 10): string {
  const ownAll = LINES[routine] || []
  const anyAll = LINES.any
  const keep = Math.min(recent, ownAll.length + anyAll.length - 1)
  const fresh = (list: string[]) => list.filter((l) => !said.slice(-keep).includes(l))
  const own = fresh(ownAll)
  const any = fresh(anyAll)
  const from = own.length && (rand < 0.5 || !any.length) ? own : any
  const k = Math.floor((rand < 0.5 ? rand * 2 : (rand - 0.5) * 2) * from.length)
  return from[Math.min(k, from.length - 1)]
}

/** The routines on the spot, in the order the idles take them. */
export const ROUTINES = ['shuffle', 'walk', 'twist', 'jacks'] as const
export type Routine = (typeof ROUTINES)[number]

/**
 * The one shared bit of state between the print in the 3D scene, which writes
 * it every frame it is up, and the line on the page, which reads it.
 */
export const printIdle = {
  /** The line for this idle. */
  line: '',
  /** How much of it shows now, 0 to 1. */
  show: 0,
  /** Lines said so far, so the next is never a recent repeat. */
  said: [] as string[],
  /** Which routine the next idle takes. */
  next: 0,
}

/** Starts a new idle: picks the routine and the line. */
export function beginIdle(): Routine {
  const routine = ROUTINES[printIdle.next % ROUTINES.length]
  printIdle.next += 1
  printIdle.line = nextLine(routine, printIdle.said)
  printIdle.said.push(printIdle.line)
  if (printIdle.said.length > 40) printIdle.said.splice(0, printIdle.said.length - 40)
  return routine
}

/** One beat of the dance, seconds. */
export const BEAT = 0.5

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

type Hand = [number, number, number]
type Foot = [number, number, number, number]

/** Where the print's limbs are this moment, in print sizes. */
export interface Pose {
  /** Extra height of the sheet over standing, and its twist and sway. */
  lift: number
  yaw: number
  roll: number
  /** Each foot: x, lift off the floor, z (from under the hip), heel-up pitch. */
  feet: Foot[]
  /** Each hand from its shoulder, in arm lengths: out, up, forward. */
  hands: Hand[]
}

/** Arms hanging at its sides. */
export const HANG: Hand = [0.12, -0.9, 0.08]

/**
 * The dance moves. `tp` is seconds into the routine, and `env` eases the moves
 * in from standing and back out before it walks off, so nothing ever snaps.
 */
export function danceAt(routine: Routine, tp: number, env: number, hipX: number): Pose {
  const b = tp / BEAT
  const toward = (to: Hand): Hand => [
    HANG[0] + (to[0] - HANG[0]) * env,
    HANG[1] + (to[1] - HANG[1]) * env,
    HANG[2] + (to[2] - HANG[2]) * env,
  ]
  if (routine === 'shuffle') {
    // A side shuffle on the beat: one foot steps out, the other follows, the
    // sheet sways over them, and the arms pump in turn.
    const side = Math.sin((Math.PI * b) / 2)
    const lift = (k: number) => Math.max(0, Math.sin(Math.PI * (b + k))) * 0.035 * env
    return {
      lift: Math.abs(Math.sin(Math.PI * b)) * 0.02 * env - 0.012 * env,
      yaw: side * 0.16 * env,
      roll: side * 0.06 * env,
      feet: [
        [-hipX + side * 0.06 * env, lift(0), 0.02 * env, lift(0) * 6],
        [hipX + side * 0.06 * env, lift(1), -0.02 * env, lift(1) * 6],
      ],
      hands: [
        toward([0.35, -0.15 + 0.45 * Math.max(0, Math.sin(Math.PI * b)), 0.4]),
        toward([0.35, -0.15 + 0.45 * Math.max(0, -Math.sin(Math.PI * b)), 0.4]),
      ],
    }
  }
  if (routine === 'twist') {
    // The twist: knees bent, the sheet swivels over planted feet, and halfway
    // through it sinks low and comes back up. The arms swing against it.
    const s = Math.sin(Math.PI * b)
    const low = smooth(2.6, 3.8, tp) * (1 - smooth(4.8, 6.0, tp))
    return {
      lift: -(0.03 + 0.06 * low) * env,
      yaw: s * 0.45 * env,
      roll: Math.sin((Math.PI * b) / 2) * 0.03 * env,
      feet: [
        [-hipX, 0, 0, Math.max(0, s) * 0.35 * env],
        [hipX, 0, 0, Math.max(0, -s) * 0.35 * env],
      ],
      hands: [toward([0.55, -0.25, 0.35 + 0.4 * s]), toward([0.55, -0.25, 0.35 - 0.4 * s])],
    }
  }
  if (routine === 'jacks') {
    // Jumping jacks, a little under one a second: hop, feet out, hands up over
    // the top of the sheet, and back.
    const j = ((1 - Math.cos(tp * Math.PI * 2 * 0.95)) / 2) * env
    const hop = Math.sin(j * Math.PI) * 0.03
    return {
      lift: hop,
      yaw: 0,
      roll: 0,
      feet: [
        [-hipX - 0.06 * j, hop, 0, 0],
        [hipX + 0.06 * j, hop, 0, 0],
      ],
      hands: [toward([0.35 + 0.35 * j, -0.6 + 1.5 * j, 0.1]), toward([0.35 + 0.35 * j, -0.6 + 1.5 * j, 0.1])],
    }
  }
  return {
    lift: 0,
    yaw: 0,
    roll: 0,
    feet: [[-hipX, 0, 0, 0], [hipX, 0, 0, 0]],
    hands: [[...HANG], [...HANG]],
  }
}
