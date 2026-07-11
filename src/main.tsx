import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { extend } from '@react-three/fiber'
import * as THREE from 'three'
import './index.css'
import './styles/mobile.css'
import App from './App.tsx'
import { useAppStore } from './store/useAppStore'
import { useFloorplanLocalStore } from './store/useFloorplanLocalStore'

// Dev-only: expose the stores so verification scripts can inject state (e.g. a
// roof area) and read it back without driving the full trace UI. Stripped in prod.
if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).__appStore = useAppStore
  ;(window as unknown as Record<string, unknown>).__floorplanLocalStore = useFloorplanLocalStore
}

// Dev self-heal: the production build ships a PWA service worker that precaches
// the app shell. If a built/preview version was ever served on this origin, that
// service worker keeps serving the OLD cached app over the dev server — so live
// code edits never appear (this silently masked many changes on phones that had
// once loaded a built version). Unregistering alone isn't enough: the stale
// bundle already served THIS page, so the fix only lands on the NEXT load. So we
// unregister, drop the caches, and force ONE reload to pull fresh dev code.
if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(async (regs) => {
    if (regs.length === 0) return
    await Promise.all(regs.map((r) => r.unregister()))
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
    }
    // Guard against a reload loop: after unregistering, the next load has no
    // registration and returns early above; sessionStorage is a belt-and-braces.
    if (!sessionStorage.getItem('bp-sw-healed')) {
      sessionStorage.setItem('bp-sw-healed', '1')
      location.reload()
    }
  })
}

// R3F v9 requires explicit registration of Three.js classes for JSX usage.
// This registers the entire THREE namespace so elements like <mesh>,
// <boxGeometry>, <meshStandardMaterial>, etc. are recognised by the reconciler.
extend(THREE as any) // eslint-disable-line @typescript-eslint/no-explicit-any

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
