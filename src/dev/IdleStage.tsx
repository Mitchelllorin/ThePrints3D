// Film branch only: a bare stage for the dancing print, so stills can be taken
// without a real upload. Not part of the app.
import { createRoot } from 'react-dom/client'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { useMemo } from 'react'
import PrintWalkabout from '../components/Viewer3D/PrintWalkabout'
import IdleLine from '../components/Viewer3D/IdleLine'

function planTexture() {
  const c = document.createElement('canvas')
  c.width = 1200; c.height = 900
  const g = c.getContext('2d')!
  g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, 1200, 900)
  g.strokeStyle = '#1b2433'; g.lineWidth = 14
  g.strokeRect(80, 80, 1040, 740)
  g.lineWidth = 8
  g.beginPath(); g.moveTo(560, 80); g.lineTo(560, 520); g.moveTo(80, 520); g.lineTo(820, 520); g.moveTo(820, 520); g.lineTo(820, 820); g.stroke()
  g.fillStyle = '#1b2433'; g.font = 'bold 44px sans-serif'
  g.fillText('LIVING', 200, 330); g.fillText('KITCHEN', 680, 330); g.fillText('BED 1', 300, 700); g.fillText('BATH', 900, 700)
  g.font = '28px sans-serif'; g.fillText('MAIN FLOOR PLAN  SCALE 1/4" = 1\'-0"', 360, 870)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Print() {
  const tex = useMemo(planTexture, [])
  return (
    <PrintWalkabout enabled width={12} depth={9}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[12, 9]} />
        <meshBasicMaterial map={tex} side={THREE.DoubleSide} />
      </mesh>
    </PrintWalkabout>
  )
}

function Stage() {
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <Canvas camera={{ position: [0, 12, 24], fov: 45 }} onCreated={({ camera }) => camera.lookAt(0, 2.5, 0)}>
        <color attach="background" args={['#0b1424']} />
        <hemisphereLight args={['#dfe8ff', '#2a2f3a', 0.9]} />
        <directionalLight position={[6, 12, 8]} intensity={1.6} />
        <gridHelper args={[60, 60, '#2c3b55', '#1c273a']} />
        <Print />
      </Canvas>
      <IdleLine />
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Stage />)
