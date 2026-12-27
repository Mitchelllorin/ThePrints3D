/**
 * The one place ThePrints3D's own web address lives.
 *
 * Inside the Play/APK build there is no URL bar, so a user who wants the
 * website has no way to find it. This is that way.
 *
 * The sibling apps used to be listed here too. They live in the 3D Learning
 * Family drawer now (FamilyDrawer, from the button beside Settings), the same
 * drawer in every family app.
 *
 * SEND THE APP TO SOMEONE (Mitchell, 11 Dec 2026: sharing is what will spread
 * it). With `invite`, a second line hands a short note and the Play link to the
 * share sheet, for the framer who says "what's that?" on site. Shown at the foot
 * of Settings only, never on the launch screen.
 *
 * Containerless: no card, no border, no fill. The surface it sits on supplies
 * the background; this supplies only text.
 */

import { useState } from 'react'
import styles from './StudioCredit.module.css'
import { shareText, type ShareOutOutcome } from '../../services/shareOut'
import { inviteMessage } from '../../services/jobFile'

/** This app's own site. */
const OWN_SITE = {
  label: 'theprints3d.com',
  href: 'https://theprints3d.com',
} as const

type Props = {
  className?: string
  /** Show "Send ThePrints3D to someone" under the site link. */
  invite?: boolean
}

export default function StudioCredit({ className, invite = false }: Props) {
  const [said, setSaid] = useState<ShareOutOutcome | null>(null)
  const send = async () => {
    const outcome = await shareText({ title: 'ThePrints3D', message: inviteMessage() })
    if (outcome === 'shared' || outcome === 'cancelled') return
    setSaid(outcome)
    window.setTimeout(() => setSaid(null), 2500)
  }
  return (
    <div className={[styles.credit, className].filter(Boolean).join(' ')}>
      <a className={styles.site} href={OWN_SITE.href} target="_blank" rel="noopener noreferrer">
        {OWN_SITE.label}
      </a>
      {invite && (
        <button type="button" className={styles.invite} onClick={send}>
          {said === 'copied' ? 'Link copied' : said === 'failed' ? 'Could not open sharing' : 'Send ThePrints3D to someone'}
        </button>
      )}
    </div>
  )
}
