/**
 * describeMemory — describe gets smarter with every building of each type.
 *
 * The General asks what a description leaves out — how tall the walls are,
 * which stud, what spacing, what roof — and offers a suggestion "Next" accepts.
 * Those suggestions were fixed: the same 8 ft for everyone, every time, however
 * many times this user had changed it to 9 ft for a garage.
 *
 * Now each answer is kept against the kind of building it was for, on this
 * phone. Once the user has given the same answer for that kind of building
 * twice, and more often than any other, it becomes the suggestion next time.
 * A garage learns garages, a house learns houses. Nothing leaves the device.
 *
 * It only changes what is pre-filled. Every answer is still the user's to change.
 */
import type { DescribeQuestion } from './describePlan'

const STORAGE_KEY = 'tp3d.describeMemory.v1'

/** Times the same answer must be given before it is offered. */
export const LEARN_AFTER = 2

/** Answers kept per question per building type, so the store stays small. */
const MAX_VALUES = 8

/** type -> question id -> answer -> times given */
export type DescribeMemory = Record<string, Record<string, Record<string, number>>>

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function loadDescribeMemory(): DescribeMemory {
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    const m = raw ? (JSON.parse(raw) as DescribeMemory) : {}
    return m && typeof m === 'object' ? m : {}
  } catch {
    return {}
  }
}

function save(m: DescribeMemory): void {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(m))
  } catch {
    /* storage is a courtesy */
  }
}

/** "Detached Garage" and "garage" are the same kind of building to learn from. */
export function typeKey(buildingType: string | undefined | null): string {
  const t = (buildingType ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim()
  if (!t) return 'any'
  // The last word names the building: "detached garage", "backyard shed".
  return t.split(/\s+/).pop() as string
}

/** Pure: the memory with one more answer recorded. */
export function withAnswer(
  m: DescribeMemory,
  buildingType: string | undefined | null,
  questionId: string,
  value: string,
): DescribeMemory {
  const v = value.trim()
  if (!v || !questionId) return m
  const t = typeKey(buildingType)
  const byQ = { ...(m[t] ?? {}) }
  const counts = { ...(byQ[questionId] ?? {}) }
  counts[v] = (counts[v] ?? 0) + 1
  // Keep the most-given answers only.
  const kept = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, MAX_VALUES)
  byQ[questionId] = Object.fromEntries(kept)
  return { ...m, [t]: byQ }
}

/** Pure: what this user usually answers, or null while they have not settled on one. */
export function learnedAnswer(
  m: DescribeMemory,
  buildingType: string | undefined | null,
  questionId: string,
): string | null {
  const counts = m[typeKey(buildingType)]?.[questionId]
  if (!counts) return null
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1])
  const [top, second] = ranked
  if (!top || top[1] < LEARN_AFTER) return null
  if (second && second[1] === top[1]) return null
  return top[0]
}

/**
 * The question with what this user usually answers pre-filled. A choice keeps
 * its options; a learned answer that is no longer one of them is ignored.
 */
export function withLearnedSuggestion(
  q: DescribeQuestion | null,
  buildingType: string | undefined | null,
  m: DescribeMemory = loadDescribeMemory(),
): DescribeQuestion | null {
  if (!q || q.kind === 'draw' || q.current) return q
  const learned = learnedAnswer(m, buildingType, q.id)
  if (!learned) return q
  if (q.kind === 'choice' && !q.options?.some((o) => o.value === learned)) return q
  return { ...q, suggested: learned }
}

/** Record an answer the user gave. */
export function rememberAnswer(
  buildingType: string | undefined | null,
  questionId: string,
  value: string,
): void {
  save(withAnswer(loadDescribeMemory(), buildingType, questionId, value))
}

/** How many kinds of building describe has learned something about. */
export function learnedTypeCount(m: DescribeMemory = loadDescribeMemory()): number {
  return Object.keys(m).filter((t) =>
    Object.keys(m[t] ?? {}).some((q) => learnedAnswer(m, t === 'any' ? '' : t, q)),
  ).length
}

export function resetDescribeMemory(): void {
  try {
    storage()?.removeItem(STORAGE_KEY)
  } catch {
    /* nothing to undo */
  }
}
