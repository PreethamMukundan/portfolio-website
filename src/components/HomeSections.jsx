import React from 'react'
import { Link } from 'react-router-dom'
import { projects, allMechanicsNewestFirst } from '../data/projects'
import { getAssetPath } from '../utils/assetPath'
import VideoPreview from './VideoPreview'

const minutes = (m) => parseInt(m.readTime, 10) || 0
const codeBlocks = (m) => (m.blocks || []).filter((b) => b.type === 'code').length

/** Tags used across every mechanic, most used first. */
function tagCounts() {
  const counts = new Map()
  allMechanicsNewestFirst().forEach((m) => (m.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)))
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

function Arrow() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

/* ---------- Tech strip: the systems the mechanics are built on ---------- */
export function TechStrip({ limit = 10 }) {
  const tags = tagCounts().slice(0, limit)
  if (!tags.length) return null
  return (
    <section className="tech-strip" aria-labelledby="tech-strip-title">
      <div className="tech-strip-inner">
        <div id="tech-strip-title" className="eyebrow shrink-0">Built with</div>
        <ul className="tech-strip-list">
          {tags.map(([tag, count]) => (
            <li key={tag} className="tech-chip" title={`Used in ${count} mechanic${count === 1 ? '' : 's'}`}>
              <span>{tag}</span>
              <span className="tech-chip-count" aria-label={`${count} mechanics`}>{count}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/* ---------- Latest mechanic banner ---------- */
export function LatestMechanic() {
  const latest = allMechanicsNewestFirst()[0]
  if (!latest) return null
  const href = `/projects/${latest.project.id}/${latest.id}`
  const video = latest.media && latest.media[0]
  return (
    <section aria-labelledby="latest-title" className="!mt-0">
      <Link to={href} className="card latest-banner group">
        <div className="latest-media">
          {video
            ? <VideoPreview src={video} alt={latest.title} className="w-full h-full object-cover" />
            : <div className="media-placeholder" aria-hidden="true"><span>{latest.project.title}</span></div>}
        </div>
        <div className="latest-body">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="status-pill"><span className="status-dot" aria-hidden="true" />Latest mechanic</span>
            <span className="text-xs font-mono text-fg-muted">{latest.project.title}{latest.readTime ? ` · ${latest.readTime}` : ''}</span>
          </div>
          <h3 id="latest-title" className="text-2xl md:text-3xl font-bold mt-4 group-hover:text-accent-400 transition-colors">{latest.title}</h3>
          {latest.subtitle && <p className="text-fg-muted mt-3 leading-relaxed">{latest.subtitle}</p>}
          {latest.tags && (
            <div className="flex flex-wrap gap-2 mt-5">
              {latest.tags.slice(0, 5).map((t) => (
                <span key={t} className="text-xs font-mono px-2 py-1 rounded bg-accent-500/10 border border-accent-500/30 text-accent-300">{t}</span>
              ))}
            </div>
          )}
          <span className="inline-flex items-center gap-2 mt-6 font-mono text-sm text-accent-400">
            Read the breakdown <Arrow />
          </span>
        </div>
      </Link>
    </section>
  )
}

/* ---------- Project showcase (Projects page) ---------- */
// Per-project labels that aren't in portfolioData.json.
const PROJECT_META = {
  zerolock: { tagline: 'Hero shooter · In development', badge: 'UE5 · MULTIPLAYER' },
  spraynpray: { tagline: 'Boomer shooter · Best Final Project, VFS', badge: 'FINISHED GAME' },
}

export function ProjectShowcase({ project, reverse = false, headingLevel = 'h2' }) {
  if (!project) return null
  const Heading = headingLevel
  const meta = PROJECT_META[project.id] || {}
  const mechanics = project.mechanics || []
  const newestFirst = project.mechanicsNewestFirst ? mechanics : [...mechanics].reverse()
  const stats = [
    { value: mechanics.length, label: mechanics.length === 1 ? 'System written up' : 'Systems written up' },
    { value: mechanics.reduce((n, m) => n + codeBlocks(m), 0), label: 'Code walkthroughs' },
    { value: mechanics.reduce((n, m) => n + minutes(m), 0), label: 'Minutes of reading' },
    { value: mechanics.filter((m) => m.media && m.media.length).length, label: 'Gameplay videos' },
  ].filter((s) => s.value > 0)
  const highlights = newestFirst.slice(0, 5)
  const href = `/projects/${project.id}`

  return (
    <article className={`showcase card !p-0${reverse ? ' showcase-reverse' : ''}`} aria-labelledby={`${project.id}-title`}>
      <Link to={href} className="showcase-media" tabIndex={-1} aria-hidden="true">
        <img
          src={getAssetPath(project.thumbnail)}
          alt=""
          loading="lazy"
          width="1280"
          height="720"
          className="w-full h-full object-contain"
        />
        <div className="showcase-media-label">
          <span>{project.title.toUpperCase()}</span>
          {meta.badge && <span>{meta.badge}</span>}
        </div>
      </Link>

      <div className="showcase-body">
        {meta.tagline && <div className="eyebrow">{meta.tagline}</div>}
        <Heading id={`${project.id}-title`} className="text-3xl md:text-4xl font-bold mt-3">
          <Link to={href} className="text-fg hover:text-accent-400 no-underline">{project.title}</Link>
        </Heading>
        <p className="text-fg-muted mt-4 leading-relaxed">{project.shortDescription}</p>

        {stats.length > 0 && (
          <dl className="showcase-stats" style={{ '--stat-cols': stats.length }}>
            {stats.map((s) => (
              <div key={s.label} className="showcase-stat">
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {highlights.length > 0 && (
          <div className="mt-6">
            <div className="text-xs font-mono uppercase tracking-widest text-fg-muted mb-3">Recent systems</div>
            <ul className="showcase-links">
              {highlights.map((m) => (
                <li key={m.id}>
                  <Link to={`${href}/${m.id}`} className="showcase-link">
                    <span className="truncate">{m.title}</span>
                    <Arrow />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-8 flex flex-wrap gap-3">
          <Link to={href} className="btn btn-primary">
            {mechanics.length > 1 ? `View all ${mechanics.length} systems` : 'View project'}
          </Link>
        </div>
      </div>
    </article>
  )
}
