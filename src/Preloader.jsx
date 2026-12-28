import { useEffect, useState } from 'react'
import './Preloader.css'

export default function Preloader() {
  const [visible, setVisible] = useState(true)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    const exitTimer = window.setTimeout(() => setLeaving(true), 1900)
    const removeTimer = window.setTimeout(() => setVisible(false), 2500)

    return () => {
      window.clearTimeout(exitTimer)
      window.clearTimeout(removeTimer)
    }
  }, [])

  if (!visible) return null

  return (
    <div
      className={`brand-preloader${leaving ? ' brand-preloader--leaving' : ''}`}
      role="status"
      aria-label="Loading Enemind"
      aria-live="polite"
    >
      <div className="preloader-brand">
        <div className="preloader-logo-orbit">
          <span className="preloader-orbit-ring" aria-hidden="true" />
          <span className="preloader-logo-halo" aria-hidden="true" />
          <img
            className="preloader-logo"
            src="/enemind-icon.png"
            alt="Enemind brain and circuit logo"
            fetchPriority="high"
          />
        </div>
        <div className="preloader-wordmark">enemind</div>
        <span className="preloader-loading-line" aria-hidden="true" />
      </div>
    </div>
  )
}
