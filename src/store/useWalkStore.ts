/**
 * Walk mode: standing in the model at eye height and walking it.
 *
 * `walking` is the only thing React needs to know. Everything that changes
 * every frame (the thumbstick under your thumb, how high the floor is under
 * you, whether there is a storey above or below) lives in `walkLive`, a plain
 * object the controls write and the HUD reads a few times a second, so walking
 * never re-renders the workspace.
 */
import { create } from 'zustand'

interface WalkStore {
  walking: boolean
  setWalking: (on: boolean) => void
}

export const useWalkStore = create<WalkStore>((set) => ({
  walking: false,
  setWalking: (on) => set({ walking: on }),
}))

export interface WalkStick { x0: number; y0: number; x: number; y: number }

export const walkLive: {
  /** The thumbstick, in screen pixels, while a thumb is on it. */
  stick: WalkStick | null
  /** Height of the floor under your feet, world metres (0 = ground floor). */
  feetY: number
  /** Whether there is a floor straight above / below to step to. */
  canUp: boolean
  canDown: boolean
  /** A storey step asked for by the HUD, taken on the next frame. */
  levelStep: -1 | 0 | 1
  /** True once the controls have placed you. */
  ready: boolean
  /** Where you stand in plan (world metres), which way you face (radians,
   *  three's yaw: 0 looks down −Z) and how fast you are going (m/s). */
  x: number
  z: number
  heading: number
  speed: number
  /** Both thumbs down: the stick sidesteps instead of turning. */
  strafing: boolean
  /** The plan at cut height round where you stand, for the minimap: segments
   *  [x0,z0,x1,z1,…] in world metres, recut as you move or change floor. */
  plan: number[]
} = {
  stick: null, feetY: 0, canUp: false, canDown: false, levelStep: 0, ready: false,
  x: 0, z: 0, heading: 0, speed: 0, strafing: false, plan: [],
}
