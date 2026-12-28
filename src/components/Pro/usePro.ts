/**
 * The gate. One helper, used everywhere a feature is Pro-only, so the rule lives
 * in a single place instead of eight `if (isPro)` branches drifting apart.
 *
 * They had drifted: six screens read the raw `isPro` flag and ignored this rule
 * entirely, so while the store was not live those screens stayed locked behind
 * a dead button — the very thing the rule below exists to prevent. They all go
 * through `useIsPro` now. The two places that read the flag raw are the ones
 * that report whether a PURCHASE exists (ProSection, the Settings title): those
 * must not claim a sale that never happened.
 *
 * requirePro(reason, action) either runs the action or opens the upgrade sheet
 * naming the reason. Call sites read as the thing they are doing —
 * requirePro('The measuring tape', () => setMeasureMode(true)) — which keeps the gate
 * from turning into the subject of the code around it.
 */
import { useCallback } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { readTestUnlock } from '../../services/testUnlock'
import { readTesterUnlock } from '../../services/testerCodes'
import { Capacitor } from '@capacitor/core'
import { appleTouchDeviceHere } from '../../access/accessCore'

/**
 * NO STORE, NO PAYWALL.
 *
 * A gate is only fair while there is something to buy. Until Play answers with
 * a live product, `billingLive` in the app store is false everywhere — so a locked feature
 * shows an upgrade sheet with a dead button and no way through. That is not a
 * paywall, it is a broken feature, and it would have shipped that way in the
 * first build whose entire purpose is letting people learn the app.
 *
 * So the gates arm themselves the moment the store is reachable, and stay open
 * until then. Nothing to remember at release time; setting the key turns the
 * paywall on by itself.
 */
/**
 * THE PAYWALL IS ON.
 *
 * Mitchell, 21 Sep 2026: everything was free while the closed test ran.
 * Mitchell, 23 Oct 2026: that is over, Pro is for sale. The gates still stay
 * open until Play answers with a live product (the rule above), so this cannot
 * strand anyone behind a dead upgrade button. Testers promised lifetime access
 * get it through Play Console promo codes for theprints3d_pro_unlock, not by
 * leaving this on.
 *
 * Typed `boolean`, not the literal, so flipping it is a one-word change that
 * no linter argues with.
 */
export const PRO_FREE_FOR_EVERYONE: boolean = false

/**
 * THE PUBLISHED WEB COPY IS LOCKED.
 *
 * "No store, no paywall" is right on a phone whose Play answer has not come
 * back yet. On the web copy there is never a Play answer, so the same rule
 * would hand Pro to anyone with the link. The web deploy workflow builds with
 * VITE_WEB_PRO_LOCK=1 and only that build is locked: Android, the dev server,
 * the bench and the promo bot never set it and behave as before.
 */
export const WEB_PRO_LOCK: boolean = import.meta.env?.VITE_WEB_PRO_LOCK === '1'

/**
 * AND IN A BROWSER ON AN IPHONE OR IPAD, WHATEVER THE BUILD.
 *
 * Mitchell, 27 Dec 2026: iPhones and iPads get the browser version (no App
 * Store copy yet), free parts only. Play billing does not exist there, so Pro
 * can never be bought and must never fall open for want of a store. Checked
 * on the device itself rather than by build flag, so any web copy holds it.
 */
export const APPLE_BROWSER: boolean = !isNativeApp() && appleTouchDeviceHere()

function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

/** Open because there is nothing to buy yet. Never true on a web copy or an iPhone. */
function openWithoutStore(billingLive: boolean): boolean {
  return !billingLive && !WEB_PRO_LOCK && !APPLE_BROWSER
}

/**
 * A FOURTH WAY IN, FOR THE BENCH.
 *
 * `services/testUnlock` lets a build deliberately flagged with
 * VITE_TEST_UNLOCK=1 take a code in Settings → Pro. It is checked HERE, with the
 * other three reasons, so there is still exactly one Pro rule: a feature is open
 * if it is free for everyone, bought, test-unlocked, or not for sale yet. A
 * normal build compiles the check away with the rest of the test unlock.
 *
 * AND A FIFTH, FOR THE TESTERS. `services/testerCodes` is in every build:
 * a tester's own code, typed once in Settings → Pro, opens Pro on that phone
 * for good. Same single rule, one more reason it is open.
 */

export function useIsPro(): boolean {
  const owned = useAppStore((s) => s.isPro)
  const live = useAppStore((s) => s.billingLive)
  return PRO_FREE_FOR_EVERYONE || owned || readTestUnlock() || readTesterUnlock() || openWithoutStore(live)
}

/** Whether to show a way to buy: not owned yet, and there is something to buy. */
export function useCanBuyPro(): boolean {
  const owned = useAppStore((s) => s.isPro)
  const live = useAppStore((s) => s.billingLive)
  return !PRO_FREE_FOR_EVERYONE && !owned && !readTestUnlock() && !readTesterUnlock() && live
}

export function useRequirePro(): (reason: string, action: () => void) => void {
  const isPro = useIsPro()
  const openUpgrade = useFloorplanLocalStore((s) => s.openUpgrade)
  return useCallback(
    (reason, action) => {
      if (isPro) action()
      else openUpgrade(reason)
    },
    [isPro, openUpgrade],
  )
}

/**
 * The same gate outside React — inside a store action, an event handler bound
 * once, a service. Reads the stores directly rather than through hooks.
 */
export function requirePro(reason: string, action: () => void): void {
  // Same three reasons as useIsPro. PRO_FREE_FOR_EVERYONE was missing here, so
  // editing, the tape, product placement and the trade layers would have locked
  // for closed testers the moment the Play product went live.
  const { isPro, billingLive } = useAppStore.getState()
  if (PRO_FREE_FOR_EVERYONE || isPro || readTestUnlock() || readTesterUnlock() || openWithoutStore(billingLive)) action()
  else useFloorplanLocalStore.getState().openUpgrade(reason)
}
