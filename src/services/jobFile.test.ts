import { describe, it, expect } from 'vitest'
import { jobFileName, jobFromFileText, jobToFileText } from './jobFile'
import type { SavedProject } from './projectStorage'

const job = (): SavedProject => ({
  id: 'proj_1', name: 'Smith garage', createdAt: 100, updatedAt: 200,
  drawings: [{ id: 'd1', fileName: 'plan.pdf', fileBlob: new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'application/pdf' }), rasterBlob: null } as never],
  layers: [], measurements: [], model: { status: 'idle' } as never,
  snapshot: { placedObjects: [{ id: 'o1', type: 'door' }] } as never,
})

describe('job files', () => {
  it('round-trips a job, plan sheet bytes included, under a new id', async () => {
    const text = await jobToFileText(job())
    const r = jobFromFileText(text, 'proj_new', 999)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.project.id).toBe('proj_new')
    expect(r.project.name).toBe('Smith garage')
    expect(r.project.updatedAt).toBe(999)
    const blob = r.project.drawings[0].fileBlob as Blob
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('application/pdf')
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([1, 2, 3, 250])
    expect((r.project.snapshot as unknown as { placedObjects: unknown[] }).placedObjects).toHaveLength(1)
  })
  it('says plainly when a file is not a job', () => {
    const a = jobFromFileText('not json', 'x')
    expect(a.ok).toBe(false)
    const b = jobFromFileText(JSON.stringify({ hello: 1 }), 'x')
    expect(b.ok).toBe(false)
    const c = jobFromFileText(JSON.stringify({ kind: 'theprints3d-job', version: 99, job: { drawings: [] } }), 'x')
    expect(c.ok).toBe(false)
    if (!c.ok) expect(c.message).toMatch(/newer version/)
  })
  it('names the file after the job', () => {
    expect(jobFileName('Smith garage / v2')).toBe('Smith-garage-v2.prints3d.json')
    expect(jobFileName('  ')).toBe('job.prints3d.json')
  })
})
