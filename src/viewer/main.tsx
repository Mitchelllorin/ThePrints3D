/**
 * THE BROWSER VIEWER — theprints3d.com/view/
 *
 * A building someone sent, in 3D, in any phone's browser, with no app to
 * install. It is the app's own 3D view and nothing else: no drawing, no plan
 * reader, no Pro tools, no saving. What it opens comes in the link (see
 * services/shareLink) or from a saved job file, and it stays on this phone.
 *
 * Deliberately NOT started here: the job autosave (nothing is kept), the plan
 * corpus capture (nothing is collected), billing, and the PWA service worker.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { extend } from '@react-three/fiber'
import * as THREE from 'three'
import '../index.css'
import '../styles/mobile.css'
import AppErrorBoundary from '../components/AppErrorBoundary'
import ViewerApp from './ViewerApp'

// R3F v9: register the THREE classes for JSX, as the app does.
extend(THREE as any) // eslint-disable-line @typescript-eslint/no-explicit-any

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <ViewerApp />
    </AppErrorBoundary>
  </StrictMode>,
)
