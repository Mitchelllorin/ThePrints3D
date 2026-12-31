import { useState } from 'react'
import { shareEnabled, setShareEnabled } from '../../lib/fuseShare'
import styles from './PrivacyPolicy.module.css'

interface Props {
  onClose: () => void
}

/** Share my runs: the one switch for F.U.S.E. sharing. On by default, off stays off. */
function FuseShareSwitch() {
  const [on, setOn] = useState(() => shareEnabled())
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`${styles.switchRow} ${on ? styles.switchOn : ''}`}
      onClick={() => {
        setOn(!on)
        setShareEnabled(!on)
      }}
    >
      <span className={styles.switchLabel}>Share my runs (anonymous)</span>
      <span className={styles.switchState}>{on ? '✓ On' : 'Off'}</span>
    </button>
  )
}

export default function PrivacyPolicy({ onClose }: Props) {
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Privacy Policy">
      <div className={styles.modal}>
        <div className={styles.header}>
          <h2 className={styles.title}>Privacy Policy</h2>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close privacy policy">✕</button>
        </div>
        <div className={styles.content}>
          <p className={styles.lastUpdated}>Last updated: December 2026</p>

          <h3>Overview</h3>
          <p>
            ThePrints3D ("the App") turns 2D prints and drawings into interactive 3D models you can
            inspect and edit. This policy explains what data the App collects and how it is
            handled.
          </p>

          <h3>Data We Collect</h3>
          <p>
            <strong>Drawing files:</strong> PDF and image files you upload are processed entirely on-device.
            They are never transmitted to any external server.
          </p>
          <p>
            <strong>Project data:</strong> Projects you save are stored locally on your device using
            IndexedDB. No account or sign-in is required, and no project data leaves your device.
          </p>
          <p>
            <strong>F.U.S.E. run records:</strong> Every load test is recorded: which member or part
            was tested, how it failed or held, and the reading against its rating. With sharing on,
            the App sends these records to the F.U.S.E. collector run by the 3D Learning Family, where
            they are pooled with records from our other apps to show how real parts behave under
            load. A record holds no name, email, account, device identifier or location, and the
            collector keeps no IP addresses or request logs. Records already sent carry nothing that
            ties them to you, so they cannot be singled out for deletion. The web version, the
            app opened in a browser, sends the same anonymous records, and the same switch turns them
            off. Sharing is on by default; turn it off here:
          </p>
          <FuseShareSwitch />
          <p>
            <strong>Usage analytics:</strong> The App contains no analytics, crash reporting,
            advertising or tracking SDKs, and collects no personally identifiable information.
          </p>

          <h3>Product Placement and Affiliate Links</h3>
          <p>
            The App includes a catalog of building products &mdash; doors, windows, plumbing fixtures,
            HVAC equipment, kitchen and bath fittings, flooring and lighting &mdash; that you can place
            into your model. Browsing and placing products happens entirely on your device.
          </p>
          <p>
            Some catalog entries link out to a manufacturer's or retailer's own web page, and some of
            those are affiliate links, meaning we may earn a commission if you buy something after
            following one. If you tap through, that destination site is outside the App and governed by
            its own privacy policy; an affiliate link may carry a referral identifier so the referral can
            be attributed. We are not told which products you place, and we receive no personal
            information about you from these links.
          </p>

          <h3>Third-Party Services</h3>
          <p>
            The App does not integrate with third-party analytics, advertising, or tracking SDKs.
            No data is shared with third parties. F.U.S.E. records go to our own collector, hosted on
            Cloudflare, and are not sold or passed to anyone else. The only third parties involved are Google Play,
            which distributes the App, and any product website you choose to open from the catalog.
          </p>

          <h3>Permissions</h3>
          <p>
            <strong>Internet:</strong> Required for the App to load correctly inside its WebView
            container, to open product links when you tap them, and to send F.U.S.E. run records when
            sharing is on. It is never used to transmit your drawings or projects.
          </p>
          <p>
            <strong>Storage (Android 13+):</strong> Read access to image files is requested only when
            you choose to import a drawing from your device. The App reads the file you pick and
            nothing else.
          </p>

          <h3>Children's Privacy</h3>
          <p>
            The App is not directed at children under 13 and does not knowingly collect data from children.
          </p>

          <h3>Changes to This Policy</h3>
          <p>
            We may update this policy from time to time. Changes will be reflected in the "Last updated"
            date above and in the Play Store listing.
          </p>

          <h3>Contact</h3>
          <p>
            Questions, or a request to access or delete your data? Contact us at{' '}
            <a href="mailto:privacy@theprints3d.com" className={styles.link}>
              privacy@theprints3d.com
            </a>
            . We respond within 30 days.
          </p>
          <p>
            The full policy is published at{' '}
            <a href="https://theprints3d.com/privacy" className={styles.link}
               target="_blank" rel="noopener noreferrer">
              theprints3d.com/privacy
            </a>
            .
          </p>
        </div>
      </div>
    </div>
  )
}
