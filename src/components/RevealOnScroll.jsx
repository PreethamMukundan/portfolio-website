import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// Staggered scroll reveal for cards and section titles (design system: "Stagger List").
// Elements are only hidden once JS runs, and never when the user prefers reduced motion.
// Elements framer-motion already animates (inline opacity/transform) are skipped.
const SELECTOR = '.card:not([style*="opacity"]):not([style*="transform"]), .code-window'
const STAGGER_MS = 45
const MAX_DELAY_MS = 360

export default function RevealOnScroll() {
  const { pathname } = useLocation()

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (!('IntersectionObserver' in window)) return

    const io = new IntersectionObserver((entries) => {
      // Stagger the elements that enter together, in document order.
      const entering = entries.filter(e => e.isIntersecting)
      entering.forEach((e, i) => {
        const el = e.target
        el.style.setProperty('--reveal-delay', `${Math.min(i * STAGGER_MS, MAX_DELAY_MS)}ms`)
        // Drop the reveal class afterwards so the card's own hover transitions apply again.
        el.addEventListener('transitionend', () => el.classList.remove('reveal-in'), { once: true })
        el.classList.add('reveal-in')
        el.classList.remove('reveal-pending')
        io.unobserve(el)
      })
    }, { rootMargin: '0px 0px -40px 0px', threshold: 0 })

    const track = (root) => {
      root.querySelectorAll?.(SELECTOR).forEach(el => {
        if (el.dataset.revealTracked) return
        el.dataset.revealTracked = '1'
        const r = el.getBoundingClientRect()
        // Leave anything already on screen alone so the first paint never flashes.
        if (r.top < window.innerHeight && r.bottom > 0) return
        el.classList.add('reveal-pending')
        io.observe(el)
      })
    }

    track(document)
    const mo = new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && track(n.parentNode || n))))
    mo.observe(document.getElementById('root'), { childList: true, subtree: true })

    return () => { io.disconnect(); mo.disconnect() }
  }, [pathname])

  return null
}
