/**
 * ThePrints3D — teach store (Cloudflare Worker + R2).
 *
 * Receives fixed prints from users who turned on "Share fixed prints to teach
 * the app", and keeps them where Mitchell controls them, for retraining the wall
 * reader (`ops/train/corpus_import.py` reads these files as they are).
 *
 * NOT DEPLOYED. Deploying it, and building the app with VITE_TEACH_URL pointing
 * here, is what turns sharing on, and waits for the Play listing and privacy
 * policy to say so.
 *
 * Request (POST /contribute, JSON): the shape `buildContribution` makes in
 *   src/services/contribute.ts. Response: 200 { ok: true } | 400 | 413.
 *
 * It stores what it is sent and nothing else: no IP address, no headers.
 */

export interface Env {
  TEACH_BUCKET: R2Bucket
  /** Largest body accepted, bytes. Default 6 MB, the same cap the app uses. */
  MAX_BYTES?: string
}

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } })

const SAFE = /^[A-Za-z0-9_-]{4,80}$/

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
    const url = new URL(req.url)
    if (req.method !== 'POST' || url.pathname !== '/contribute') return json({ error: 'not_found' }, 404)

    const max = Number(env.MAX_BYTES ?? 6 * 1024 * 1024)
    const text = await req.text()
    if (text.length > max) return json({ error: 'too_large' }, 413)

    let body: {
      version?: number
      deviceId?: string
      sheets?: {
        id?: string
        truth?: { at?: number; userWallCount?: number; removedCount?: number; openings?: unknown[] }
        rasterDataUrl?: string
      }[]
    }
    try {
      body = JSON.parse(text)
    } catch {
      return json({ error: 'bad_json' }, 400)
    }
    const sheet = body.sheets?.[0]
    if (
      body.version !== 1 || !body.deviceId || !SAFE.test(body.deviceId) ||
      !sheet?.id || !SAFE.test(sheet.id) ||
      // Something of the user's own: walls traced in, walls deleted, or doors placed.
      !(sheet.truth?.userWallCount || sheet.truth?.removedCount || sheet.truth?.openings?.length) ||
      typeof sheet.truth?.at !== 'number' ||
      !String(sheet.rasterDataUrl ?? '').startsWith('data:image/')
    ) {
      return json({ error: 'bad_shape' }, 400)
    }

    // One file per print per fix: a re-fixed print lands next to the earlier
    // one, and training keeps the newest.
    const key = `prints/${sheet.id}/${body.deviceId}-${Math.floor(sheet.truth!.at!)}.json`
    await env.TEACH_BUCKET.put(key, text, { httpMetadata: { contentType: 'application/json' } })
    return json({ ok: true })
  },
}
