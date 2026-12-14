/**
 * The object a layer should put on screen: its own detailed group, or that
 * group merged down to a mesh per material when the model is too big for a
 * phone to draw stick by stick. See mergeForDisplay.
 *
 * `extraKey` is anything that changes the source in place (member colours, top
 * plates hidden), so the merge is redone when it does.
 */
import { useEffect, useMemo } from 'react'
import type * as THREE from 'three'
import { disposeMerged, isHeavyModel, mergeForDisplay, type MergeOptions } from '../../services/mergeForDisplay'
import { useWallPlans } from './useWallPlans'

/** True when the current model is big enough to draw merged. */
export function useHeavyModel(): boolean {
  return isHeavyModel(useWallPlans().length)
}

export function useMergedDisplay<T extends THREE.Object3D>(
  source: T,
  merge: boolean,
  opts?: MergeOptions,
  extraKey?: string,
  prepare?: (source: T) => void,
): THREE.Object3D
export function useMergedDisplay<T extends THREE.Object3D>(
  source: T | null,
  merge: boolean,
  opts?: MergeOptions,
  extraKey?: string,
  prepare?: (source: T) => void,
): THREE.Object3D | null
export function useMergedDisplay<T extends THREE.Object3D>(
  source: T | null,
  merge: boolean,
  opts: MergeOptions = {},
  extraKey = '',
  prepare?: (source: T) => void,
): THREE.Object3D | null {
  const optsKey = JSON.stringify(opts)
  const display = useMemo(() => {
    if (!source || !merge) return source
    prepare?.(source)
    return mergeForDisplay(source, opts)
    // opts is covered by optsKey; prepare is a fresh closure every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, merge, optsKey, extraKey])
  useEffect(() => () => { if (display && display !== source) disposeMerged(display) }, [display, source])
  return display
}
