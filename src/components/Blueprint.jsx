import React from 'react'
import { Link } from 'react-router-dom'
import VideoPreview from './VideoPreview'

/*
  Blueprint-graph pieces, drawn in the design-doc style:
  - MechanicNode: a mechanic card shaped like an Unreal Blueprint node
    (coloured header by category, exec pins, tags as typed data pins).
  - ExecWire: a decorative exec wire that links one Home section to the next.
*/

// Node header colours, loosely after Blueprint node kinds. CSS vars so both themes can tune them.
const CATEGORIES = {
  tools: { label: 'Tools', color: 'var(--bp-tools)' },
  ui: { label: 'UI', color: 'var(--bp-ui)' },
  movement: { label: 'Movement', color: 'var(--bp-movement)' },
  data: { label: 'Data', color: 'var(--bp-data)' },
  network: { label: 'Network', color: 'var(--bp-network)' },
  ai: { label: 'AI', color: 'var(--bp-ai)' },
  gameplay: { label: 'Gameplay', color: 'var(--bp-gameplay)' },
}

// First match wins, so more specific categories come first.
const RULES = [
  ['tools', ['Editor Tools', 'Editor Scripting', 'Telemetry']],
  ['ui', ['UI', 'UI Architecture', 'CommonUI', 'UE MVVM', 'HUD']],
  ['movement', ['Character Movement', 'Mover']],
  ['data', ['Data-Driven Design', 'Items']],
  ['network', ['Networking', 'Network Prediction', 'Epic Online Services', 'Online Subsystem']],
]
// Mechanics without tags (older posts) are matched by id.
const ID_RULES = [
  [/\bai\b|ai-/, 'ai'],
  [/movement/, 'movement'],
]

export function mechanicCategory(m) {
  const tags = m.tags || []
  for (const [key, list] of RULES) if (tags.some((t) => list.includes(t))) return { key, ...CATEGORIES[key] }
  for (const [re, key] of ID_RULES) if (re.test(m.id || '')) return { key, ...CATEGORIES[key] }
  return { key: 'gameplay', ...CATEGORIES.gameplay }
}

// Pin colours borrowed from Blueprint variable types (bool, int, float, string, object, vector, struct).
const PIN_COLORS = ['var(--pin-1)', 'var(--pin-2)', 'var(--pin-3)', 'var(--pin-4)', 'var(--pin-5)', 'var(--pin-6)', 'var(--pin-7)']
const COMMON_TAGS = new Set(['Unreal Engine 5', 'C++'])

function pinColor(tag) {
  let h = 0
  for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) >>> 0
  return PIN_COLORS[h % PIN_COLORS.length]
}

function ExecPin({ className = '' }) {
  return (
    <svg className={`bp-exec ${className}`} viewBox="0 0 12 14" aria-hidden="true">
      <path d="M1 1h5.5L11 7l-4.5 6H1z" />
    </svg>
  )
}

/** A mechanic card drawn as a Blueprint node. */
export function MechanicNode({ mechanic, projectId, projectTitle, descriptionLength = 110, showMedia = true, maxPins = 3 }) {
  const cat = mechanicCategory(mechanic)
  const video = mechanic.media && mechanic.media[0]
  const pins = (mechanic.tags || []).filter((t) => !COMMON_TAGS.has(t)).slice(0, maxPins)
  const desc = mechanic.description || ''
  return (
    <Link to={`/projects/${projectId}/${mechanic.id}`} className="bp-node group" style={{ '--node-c': cat.color }}>
      <div className="bp-node-head">
        <span className="bp-node-icon" aria-hidden="true">ƒ</span>
        <span className="min-w-0">
          <span className="bp-node-kind">{cat.label} · {projectTitle}</span>
          <span className="bp-node-title">{mechanic.title}</span>
        </span>
      </div>

      {showMedia && (
        <div className="bp-node-media">
          {video
            ? <VideoPreview src={video} alt={mechanic.title} className="w-full h-full object-cover" />
            : <div className="media-placeholder" aria-hidden="true"><span>{projectTitle}</span></div>}
        </div>
      )}

      <div className="bp-node-body">
        <div className="bp-node-row">
          <span className="bp-pin-label"><ExecPin />{mechanic.readTime || 'Read'}</span>
          <span className="bp-pin-label bp-out">Open<ExecPin /></span>
        </div>
        <p className="bp-node-desc">{desc.slice(0, descriptionLength)}{desc.length > descriptionLength ? '…' : ''}</p>
        {pins.length > 0 && (
          <ul className="bp-pins" aria-label="Tags">
            {pins.map((t) => (
              <li key={t} className="bp-pin" style={{ '--pin-c': pinColor(t) }}>
                <span className="bp-pin-dot" aria-hidden="true" />{t}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Link>
  )
}

/** Decorative exec wire between two stacked sections. */
export function ExecWire({ flip = false }) {
  // The curve passes through its reroute dot at (rx, 90), like a reroute node in a Blueprint graph.
  const rx = flip ? 420 : 780
  const d = `M 600 6 C 600 60, ${rx} 40, ${rx} 90 S 600 120, 600 154`
  return (
    <div className="exec-wire" aria-hidden="true">
      <svg viewBox="0 0 1200 160" preserveAspectRatio="xMidYMid meet">
        <path className="exec-wire-base" d={d} />
        <path className="exec-wire-flow" d={d} />
        <path className="exec-wire-pin" d="M 593 0 h 9 l 6 6 l -6 6 h -9 z" transform="rotate(90 600 6)" />
        <circle className="exec-reroute" cx={rx} cy="90" r="7" />
        <circle className="exec-reroute-core" cx={rx} cy="90" r="2.5" />
        <path className="exec-wire-pin" d="M 593 148 h 9 l 6 6 l -6 6 h -9 z" transform="rotate(90 600 154)" />
      </svg>
    </div>
  )
}
