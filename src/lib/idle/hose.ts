/**
 * A soft tube bent through a joint: the dancing print's legs and arms. The same
 * build as CircuiTry3D's and AutoMotive3D's dancers: a quadratic curve from the
 * hip through the knee to the ankle, with rings carried along it so the tube
 * never twists, and a little swell in the middle so it reads as rubber.
 */
import * as THREE from 'three'

const RINGS = 18
const SIDES = 12

export function createHoseGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry()
  const n = (RINGS + 1) * (SIDES + 1) * 3
  const idx: number[] = []
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SIDES; j++) {
      const a = i * (SIDES + 1) + j
      const b = a + SIDES + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  geo.setIndex(idx)
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n), 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3))
  bendHose(geo, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(0, -1, 0), 0.05, 0.04)
  return geo
}

const C = new THREE.Vector3()
const P = new THREE.Vector3()
const T = new THREE.Vector3()
const N = new THREE.Vector3()
const Bn = new THREE.Vector3()
const D = new THREE.Vector3()
const prevT = new THREE.Vector3()
const Q = new THREE.Quaternion()

/** Bends the tube from `a` through `k` to `b`, tapering from r0 to r1. */
export function bendHose(geo: THREE.BufferGeometry, a: THREE.Vector3, k: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  // The control point that puts the knee on the curve at its middle.
  C.copy(k).multiplyScalar(2).sub(D.copy(a).add(b).multiplyScalar(0.5))
  const pos = (geo.attributes.position as THREE.BufferAttribute).array as Float32Array
  const nor = (geo.attributes.normal as THREE.BufferAttribute).array as Float32Array
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS
    const u = 1 - t
    P.set(0, 0, 0).addScaledVector(a, u * u).addScaledVector(C, 2 * u * t).addScaledVector(b, t * t)
    T.copy(C).sub(a).multiplyScalar(2 * u).addScaledVector(D.copy(b).sub(C), 2 * t)
    if (T.lengthSq() < 1e-12) T.set(0, -1, 0)
    T.normalize()
    if (i === 0) {
      N.set(0, 0, 1)
      if (Math.abs(N.dot(T)) > 0.95) N.set(1, 0, 0)
      N.sub(D.copy(T).multiplyScalar(N.dot(T))).normalize()
    } else {
      Q.setFromUnitVectors(prevT, T)
      N.applyQuaternion(Q)
    }
    prevT.copy(T)
    Bn.crossVectors(T, N)
    const r = (r0 + (r1 - r0) * t) * (1 + 0.1 * Math.sin(Math.PI * t))
    for (let j = 0; j <= SIDES; j++) {
      const th = (j / SIDES) * Math.PI * 2
      const c = Math.cos(th)
      const s = Math.sin(th)
      const o = (i * (SIDES + 1) + j) * 3
      const nx = N.x * c + Bn.x * s
      const ny = N.y * c + Bn.y * s
      const nz = N.z * c + Bn.z * s
      pos[o] = P.x + nx * r
      pos[o + 1] = P.y + ny * r
      pos[o + 2] = P.z + nz * r
      nor[o] = nx
      nor[o + 1] = ny
      nor[o + 2] = nz
    }
  }
  geo.attributes.position.needsUpdate = true
  geo.attributes.normal.needsUpdate = true
  geo.computeBoundingSphere()
}

const dir = new THREE.Vector3()
const pole = new THREE.Vector3()

/**
 * Where the knee (or elbow) goes for a limb of two equal-ish bones from `root`
 * to `tip`, bending towards `towards`. A reach too far is held just short of
 * straight, so the limb never snaps.
 */
export function solveJoint(root: THREE.Vector3, tip: THREE.Vector3, a: number, b: number, towards: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  dir.copy(tip).sub(root)
  let d = dir.length()
  if (d < 1e-9) {
    dir.set(0, -1, 0)
    d = 1e-9
  } else dir.divideScalar(d)
  d = Math.min(d, (a + b) * 0.999)
  const along = (a * a - b * b + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(a * a - along * along, 0))
  pole.copy(towards).addScaledVector(dir, -towards.dot(dir))
  if (pole.lengthSq() < 1e-12) pole.set(0, 0, 1).addScaledVector(dir, -dir.z)
  pole.normalize()
  return out.copy(root).addScaledVector(dir, along).addScaledVector(pole, h)
}
