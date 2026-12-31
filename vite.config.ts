import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'

/** A folder at the top of this repo, as the forward-slash path the watcher matches on. */
const rootFolder = (name: string) =>
  fileURLToPath(new URL(name, import.meta.url)).replace(/\\/g, '/')

/**
 * The published web copy only (the build that sets VITE_WEB_PRO_LOCK=1).
 *
 * Cloudflare Pages refuses any file over 25 MiB, and the full onnxruntime engine
 * behind the AI wall reader is just past that. The CPU-only engine is 13 MB and
 * runs the same model; a request for WebGPU drops back to the CPU by itself.
 * Android and the dev server never set the flag, so they keep the full engine.
 */
const webCopy = process.env.VITE_WEB_PRO_LOCK === '1'

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  resolve: {
    alias: webCopy
      ? [{ find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm' }]
      : [],
  },
  /**
   * The engine starts its worker from its own built file. Left alone, that file
   * imports Vite's preload helper from the page's entry script, which touches
   * `document`, so the worker dies and the wall reader never runs. Giving the
   * helper its own file keeps the entry script out of the worker.
   */
  build: webCopy
    ? {
        rolldownOptions: {
          output: { codeSplitting: { groups: [{ name: 'preload-helper', test: /vite[\\/]preload-helper/ }] } },
        },
      }
    : {},
  server: {
    // Bind all interfaces so the dev server is reachable on the local network.
    host: '0.0.0.0',
    /**
     * ONE APP, ONE PORT, ALWAYS — so a phone bookmark stays true.
     *
     * This used to default to 5173 and let Vite walk upward if that was taken,
     * with the launcher scanning 5173–5190 afterwards to find where it landed.
     * Fine from the laptop, where something else does the finding. Useless from
     * a phone, where you have typed a URL by hand and it silently points at
     * whatever was serving last time — which is the real reason testing on the
     * real device kept not happening. A moving address cannot be bookmarked.
     *
     * So the port is fixed and `strictPort` makes it fail LOUDLY when something
     * already holds it. That is the honest answer on this machine anyway: only
     * one dev server runs at a time here, so "5173 is busy" means "the other
     * project is still up", and being told that beats being quietly moved to
     * 5174 and wondering why the phone shows the wrong app.
     *
     * The number is per app so each one can have its own home-screen icon:
     *   3000  CircuiTry3D      5176  TheCell3D
     *   5173  ThePrints3D      5177  ThePyramids3D
     *   5174  AutoMotive3D     5178  AnyPlanet3D
     *   5175  AnyBody3D
     *
     * PORT still wins when the harness assigns one.
     */
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
    strictPort: true,
    /**
     * Folders the app never imports from, about 52,000 files between them.
     * Watching them slows the cold start on this laptop. Anchored to the repo
     * root on purpose: matching any folder named data would stop src/data reloading.
     */
    watch: {
      ignored: [`${rootFolder('.venv-train')}/**`, `${rootFolder('data')}/**`],
    },
    /**
     * Let a tunnel reach the dev server.
     *
     * Vite checks the Host header and rejects anything it does not recognise,
     * which is right — it is what stops a hostile page on another origin from
     * driving your dev server. A tunnel (ngrok, Cloudflare, localtunnel) sends
     * its own hostname, so without this the phone gets a bare "Blocked request.
     * This host is not allowed" and nothing else, which reads like the tunnel
     * is broken when it is working perfectly.
     *
     * Named tunnel domains only — NOT `true`, which would turn the check off
     * altogether. The LAN address and localhost are allowed by Vite already.
     */
    allowedHosts: [
      '.ngrok-free.dev', '.ngrok-free.app', '.ngrok.app', '.ngrok.io',
      '.loca.lt', '.trycloudflare.com',
      /**
       * The laptop, by name.
       *
       * Vite waves through IP addresses and localhost, but a BARE HOSTNAME is
       * not an IP, so `http://rainmaker:5173` from the phone gets "Blocked
       * request. This host is not allowed" — which reads like the network is
       * broken when it is working perfectly. Tailscale's MagicDNS serves the
       * machine under its own name and again under the tailnet's `.ts.net`
       * domain, so both are named here.
       */
      'rainmaker',
      '.ts.net',
    ],
  },
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false, // use our own public/manifest.json
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff,woff2}'],
        // PDF.js worker and large files are loaded on-demand; don't pre-cache them
        globIgnores: ['**/pdf.worker*'],
        runtimeCaching: [
          {
            urlPattern: /\.pdf$/i,
            handler: 'NetworkOnly',
          },
        ],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5 MB
      },
    }),
  ],
})
