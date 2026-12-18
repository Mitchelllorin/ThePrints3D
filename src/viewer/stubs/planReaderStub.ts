/**
 * The browser viewer reads no plans, so the plan reader's two libraries (PDF
 * pages, the wall-finding model) are left out of its build and these stand in
 * for them (vite.view.config.ts). The app is untouched. Nothing in the viewer
 * calls them; if anything ever did, it gets a plain error instead of a 26 MB
 * download.
 */
const NOT_HERE = 'Reading plans is in the ThePrints3D app, not the browser viewer.'
const refuse = () => { throw new Error(NOT_HERE) }

// pdfjs-dist
export const GlobalWorkerOptions: { workerSrc: string } = { workerSrc: '' }
export const getDocument = refuse

// onnxruntime-web
export const env: Record<string, unknown> = { wasm: {} }
export const InferenceSession = { create: async () => refuse() }
export class Tensor { constructor() { refuse() } }

// pdfjs-dist/build/pdf.worker.min.mjs?url
export default ''
