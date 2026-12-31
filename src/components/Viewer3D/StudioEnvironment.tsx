/**
 * The studio every material reflects (31 Dec 2026, the graphics upgrade).
 *
 * The scene had no environment, so a metal had nothing to reflect: a steel stud
 * is metalness 0.95, and with only point and directional lights its faces that
 * miss the key go near black. Hold-downs, anchor bolts and hangers the same.
 * Lumber was flat on every side the key missed. A room of soft lights, built
 * from Lightformers once (no download, no picture file), gives every surface a
 * gradient: brighter facing up, a bright edge where steel turns away.
 *
 * Set out like the sky over a job site: one wide panel overhead, a warm panel on
 * the key light's side, a cool one opposite, a low bounce off the ground. Held
 * at a modest intensity: the job is reflection and shape, not a brighter scene.
 * AutoMotive3D's studio is the same idea, set for an engine on a stand.
 */
import { Environment, Lightformer } from '@react-three/drei'

export default function StudioEnvironment() {
  return (
    <Environment resolution={256} frames={1} environmentIntensity={0.65}>
      {/* Overhead sky */}
      <Lightformer form="rect" intensity={2.2} color="#eef4ff" position={[0, 12, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[22, 22, 1]} />
      {/* Warm key, the directional light's side */}
      <Lightformer form="rect" intensity={2.4} color="#fff1dc" position={[10, 6, 8]} rotation={[0, -Math.PI / 4, 0]} scale={[10, 8, 1]} />
      {/* Cool fill opposite */}
      <Lightformer form="rect" intensity={1.2} color="#d6e4ff" position={[-10, 5, -8]} rotation={[0, Math.PI * 0.75, 0]} scale={[10, 8, 1]} />
      {/* Ground bounce */}
      <Lightformer form="rect" intensity={0.45} color="#c8b89a" position={[0, -6, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[22, 22, 1]} />
    </Environment>
  )
}
