import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { fileURLToPath } from 'node:url'

const stub = fileURLToPath(new URL('./src/viewer/stubs/planReaderStub.ts', import.meta.url))

/**
 * THE BROWSER VIEWER'S BUILD: theprints3d.com/view/ (view.html, src/viewer).
 *
 * Its own build, beside the app's, so the website carries the viewer and not
 * the app: only what view.html reaches is bundled. No PWA service worker — a
 * link should always open the viewer that is live now, not a cached one.
 *
 * WHERE IT GOES: theprints3d.com is the ThePrints3D---Site repository, a static
 * Next.js export uploaded to Cloudflare Pages. `npm run build:view`, then copy
 * dist-view/view.html to that repo's public/view/index.html and dist-view/assets
 * to public/view/assets; the site's own upload carries it from there.
 */
export default defineConfig({
  base: '/view/',
  // The site's pages, the plan-reading model and the app's icons are not the
  // viewer's: nothing from public/ is copied. Its favicon is the site's own.
  publicDir: false,
  // The plan reader's libraries stay out: the viewer reads no plans.
  resolve: {
    alias: [
      { find: /^pdfjs-dist\/build\/pdf\.worker\.min\.mjs\?url$/, replacement: stub },
      { find: /^pdfjs-dist$/, replacement: stub },
      { find: /^onnxruntime-web$/, replacement: stub },
    ],
  },
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  build: {
    outDir: 'dist-view',
    emptyOutDir: true,
    rollupOptions: { input: 'view.html' },
  },
})
