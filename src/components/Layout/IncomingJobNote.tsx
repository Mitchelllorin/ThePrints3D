/**
 * Says, in one line of plain text, that a job someone sent was opened, or why
 * it could not be. See services/incomingJob.
 */
import { useEffect, useState } from 'react'
import { watchIncomingJobs } from '../../services/incomingJob'
import styles from './IncomingJobNote.module.css'

export default function IncomingJobNote() {
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = watchIncomingJobs((o) => {
      setNote(o.ok ? { text: `Opened ${o.name}, the job you were sent.`, bad: false } : { text: o.message, bad: true })
      clearTimeout(timer)
      timer = setTimeout(() => setNote(null), 6000)
    })
    return () => { stop(); clearTimeout(timer) }
  }, [])
  if (!note) return null
  return (
    <div className={note.bad ? `${styles.note} ${styles.bad}` : styles.note} role="status" aria-live="polite">
      {note.text}
    </div>
  )
}
