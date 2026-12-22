import React, { useState, useEffect } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'

const LINKS = [
  { to: '/projects', label: 'Projects' },
  { to: '/experience', label: 'Experience' },
  { to: '/education', label: 'Education' },
  { to: '/about', label: 'About' },
]

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const location = useLocation()

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 24)
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  // Close the mobile menu whenever the route changes.
  useEffect(() => { setMobileMenuOpen(false) }, [location.pathname])

  const linkClass = ({ isActive }) => `nav-link${isActive ? ' active' : ''}`

  return (
    <header className={`site-header${scrolled ? ' scrolled' : ''}`}>
      <div className="nav">
        <Link to="/" className="brand" aria-label="Preetham Mukundan, home">
          <span className="brand-mark" aria-hidden="true">PM</span>
          <span className="brand-name">
            PREETHAM
            <span>MUKUNDAN</span>
          </span>
        </Link>

        <nav className="hidden md:flex items-center" aria-label="Main">
          {LINKS.map(l => (
            <NavLink key={l.to} to={l.to} className={linkClass}>{l.label}</NavLink>
          ))}
        </nav>
        <button
          type="button"
          className={`hamburger md:hidden ${mobileMenuOpen ? 'open' : ''}`}
          onClick={() => setMobileMenuOpen(o => !o)}
          aria-label="Toggle menu"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-nav"
        >
          <span></span>
          <span></span>
          <span></span>
        </button>

        <nav id="mobile-nav" className={`nav-links md:hidden ${mobileMenuOpen ? 'open' : ''}`} aria-label="Mobile">
          {LINKS.map(l => (
            <NavLink key={l.to} to={l.to} className={linkClass}>{l.label}</NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}
