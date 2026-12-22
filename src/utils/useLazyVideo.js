import { useEffect, useRef, useState } from 'react'

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/*
  Keeps a <video> cheap:
  - `near` turns true once the video is within ~300px of the screen, so the src is only
    attached (and downloading starts) when the visitor is about to see it.
  - While at least 30% visible it plays (if autoplay is allowed), otherwise it pauses.
  - If the visitor pauses it themselves, it stays paused until they press play again.
*/
export function useLazyVideo({ autoplay = true } = {}) {
  const ref = useRef(null)
  const [near, setNear] = useState(false)
  const allowAutoplay = autoplay && !prefersReducedMotion()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return }

    const nearObs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setNear(true); nearObs.disconnect() }
    }, { rootMargin: '300px 0px' })
    nearObs.observe(el)

    let userPaused = false
    let ourPause = false
    let visible = false
    const tryPlay = () => {
      if (visible && allowAutoplay && !userPaused && el.paused && el.currentSrc) el.play().catch(() => {})
    }
    const onPause = () => { if (!ourPause) userPaused = true; ourPause = false }
    const onPlay = () => { userPaused = false }
    el.addEventListener('pause', onPause)
    el.addEventListener('play', onPlay)
    // The src is attached a moment after the video comes near the screen; start once it can play.
    el.addEventListener('loadeddata', tryPlay)
    el.addEventListener('loadedmetadata', tryPlay) // iOS loads no frames until play() is called

    const playObs = new IntersectionObserver(([e]) => {
      visible = e.intersectionRatio >= 0.3
      if (visible) {
        tryPlay()
      } else if (!el.paused) {
        ourPause = true
        el.pause()
      }
    }, { threshold: [0, 0.3] })
    playObs.observe(el)

    return () => {
      nearObs.disconnect()
      playObs.disconnect()
      el.removeEventListener('pause', onPause)
      el.removeEventListener('play', onPlay)
      el.removeEventListener('loadeddata', tryPlay)
      el.removeEventListener('loadedmetadata', tryPlay)
    }
  }, [allowAutoplay])

  return { ref, near, allowAutoplay }
}
