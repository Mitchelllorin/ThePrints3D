/**
 * UPGRADE — what Pro is, what it costs, and one button.
 *
 * Deliberately NOT a centred modal. The workspace rule in this app is absolute:
 * the middle of the screen belongs to the model, and chrome lives on the
 * perimeter. So the pitch arrives as a slim sheet on the bottom edge, capped
 * well short of the model, and it says what the user just reached for rather
 * than opening with a generic sales page — they tapped a specific locked thing,
 * and the answer should be about that thing.
 *
 * The price is never written down here. It is read from the store offering, so
 * it is localised, current, and correct in every country. Until it arrives the
 * button says "Unlock Pro" and nothing else — better silent than wrong.
 */
import { useCallback, useEffect, useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { useFloorplanLocalStore } from '../../store/useFloorplanLocalStore'
import { billingAvailable, billingProvider, getProPrice, purchasePro, restorePro } from '../../services/billing'
import { APPLE_BROWSER, WEB_PRO_LOCK } from './usePro'
import styles from './UpgradeSheet.module.css'

/** Where the web copy sends people, since Pro cannot be bought in a browser. */
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.theprints3d.app'

/** What the unlock buys. Kept short — a list you can read at arm's length. */
const PRO_FEATURES = [
  'The cut list and buy list for every wall',
  'Unlimited saved jobs',
  'Full material takeoff, with CSV export',
  'The measuring tape',
  'Trade layers and product placement',
  'Exports without the watermark',
]

type Busy = null | 'buying' | 'restoring'

/** The reason passed when the sheet is opened on purpose, not by a locked tap. */
export const PRO_REASON_GENERAL = 'Pro'

export default function UpgradeSheet() {
  const reason = useFloorplanLocalStore((s) => s.upgradeReason)
  const closeSheet = useFloorplanLocalStore((s) => s.closeUpgrade)
  const setPro = useAppStore((s) => s.setPro)
  const [price, setPrice] = useState<string | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [note, setNote] = useState<string | null>(null)
  // Set after a buy or restore lands, so the sheet says it worked before it
  // goes, instead of vanishing and leaving them to guess.
  const [unlocked, setUnlocked] = useState(false)

  const open = reason !== null
  // Every way out goes through here, so the next opening starts clean.
  const closeUpgrade = useCallback(() => {
    setUnlocked(false)
    setNote(null)
    closeSheet()
  }, [closeSheet])

  // Ask the store what it costs, but only once the sheet is actually open —
  // there is no reason to talk to billing during a trace.
  useEffect(() => {
    if (!open) return
    let live = true
    void getProPrice().then((p) => {
      if (live) setPrice(p)
    })
    return () => {
      live = false
    }
  }, [open])

  // Escape closes it, like every other surface here.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeUpgrade()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, closeUpgrade])

  if (!open) return null

  // The Windows app from the Microsoft Store sells Pro through the Store. It
  // runs the web build, so this has to be told apart from a browser tab.
  const windowsStore = billingProvider() === 'microsoft'
  const storeName = windowsStore ? 'the Microsoft Store' : 'the Play Store'
  const accountName = windowsStore ? 'Microsoft account' : 'Google account'

  const buy = async () => {
    setBusy('buying')
    setNote(null)
    const result = await purchasePro()
    setBusy(null)
    if (result.status === 'purchased') {
      setPro(true)
      setUnlocked(true)
    } else if (result.status === 'cancelled') {
      // Their decision, not a failure. Close quietly rather than apologise.
      closeUpgrade()
    } else if (result.status === 'unavailable') {
      setNote(`${storeName[0].toUpperCase()}${storeName.slice(1)} is not reachable from this build.`)
    } else {
      setNote(result.message)
    }
  }

  const restore = async () => {
    setBusy('restoring')
    setNote(null)
    const result = await restorePro()
    setBusy(null)
    if (result.status === 'restored' && result.isPro) {
      setPro(true)
      setUnlocked(true)
    } else if (result.status === 'restored') {
      setNote(`No previous purchase found on this ${accountName}.`)
    } else if (result.status === 'unavailable') {
      setNote(`${storeName[0].toUpperCase()}${storeName.slice(1)} is not reachable from this build.`)
    } else {
      setNote(result.message)
    }
  }

  if (unlocked) {
    return (
      <div className={styles.sheet} role="dialog" aria-label="Pro unlocked">
        <div className={styles.head}>
          <span className={styles.reason}>Pro is unlocked. Thank you.</span>
          <button className={styles.close} onClick={closeUpgrade} aria-label="Close">✕</button>
        </div>
        <ul className={styles.list}>
          {PRO_FEATURES.map((f) => (
            <li key={f} className={styles.item}>{f}</li>
          ))}
        </ul>
        <div className={styles.actions}>
          <button className={styles.buy} onClick={closeUpgrade}>Back to the job</button>
        </div>
        <p className={styles.terms}>{windowsStore ? "It's tied to your Microsoft account. On a new PC, use Restore purchase." : "It's tied to your Google account. On a new phone, use Restore purchase."}</p>
      </div>
    )
  }

  const heading = reason === PRO_REASON_GENERAL
    ? 'ThePrints3D Pro'
    : `${reason} is part of Pro`

  return (
    <div className={styles.sheet} role="dialog" aria-label="Unlock Pro">
      <div className={styles.head}>
        <span className={styles.reason}>{heading}</span>
        <button className={styles.close} onClick={closeUpgrade} aria-label="Close">✕</button>
      </div>

      <ul className={styles.list}>
        {PRO_FEATURES.map((f) => (
          <li key={f} className={styles.item}>{f}</li>
        ))}
      </ul>

      {APPLE_BROWSER ? null : windowsStore && !billingAvailable() ? null : WEB_PRO_LOCK && !windowsStore ? (
        <div className={styles.actions}>
          <a className={styles.buy} href={PLAY_URL} target="_blank" rel="noopener noreferrer">Get it on Google Play</a>
        </div>
      ) : (
        <div className={styles.actions}>
          <button className={styles.buy} onClick={buy} disabled={busy !== null || !billingAvailable()}>
            {busy === 'buying' ? (windowsStore ? 'Opening the Store…' : 'Opening Play…') : price ? `Unlock Pro — ${price}` : 'Unlock Pro'}
          </button>
          <button className={styles.restore} onClick={restore} disabled={busy !== null || !billingAvailable()}>
            {busy === 'restoring' ? 'Checking…' : 'Restore purchase'}
          </button>
        </div>
      )}

      <p className={styles.terms}>
        {APPLE_BROWSER
          ? 'Pro is only in the Android app for now.'
          : windowsStore
          ? billingAvailable()
            ? 'One payment, yours for good. No subscription.'
            : 'Pro is not for sale in the Windows app yet.'
          : WEB_PRO_LOCK
          ? 'Pro is sold in the Android app. One payment, no subscription.'
          : billingAvailable()
            ? 'One payment, yours for good. No subscription.'
            : 'Buying is only available in the Play Store build.'}
      </p>
      {note && <p className={styles.note}>{note}</p>}
    </div>
  )
}
