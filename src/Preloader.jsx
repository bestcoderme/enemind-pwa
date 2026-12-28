import { useEffect, useState } from 'react'
import './Preloader.css'

export default function Preloader() {
  const [visible, setVisible] = useState(true)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    // Keep the branded opening visible for about 4.8 seconds.
    const exitTimer = window.setTimeout(() => setLeaving(true), 4200)
    const removeTimer = window.setTimeout(() => setVisible(false), 4900)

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
            src={`${import.meta.env.BASE_URL}enemind.jpg`}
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
