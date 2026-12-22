import React, { useMemo, useState } from 'react'
import Prism from 'prismjs'
import 'prismjs/components/prism-c'
import 'prismjs/components/prism-cpp'
import 'prismjs/components/prism-sql'
import 'prismjs/components/prism-ini'
import 'prismjs/components/prism-json'
import 'prismjs/components/prism-bash'
import 'prismjs/components/prism-python'
import 'prismjs/themes/prism-tomorrow.css'

const LANGUAGE_LABELS = {
  cpp: 'C++', c: 'C', javascript: 'JavaScript', js: 'JavaScript', sql: 'SQL', python: 'Python',
  ini: 'INI', json: 'JSON', bash: 'Shell', html: 'HTML', markup: 'HTML',
}

// Snippets longer than this start collapsed to PREVIEW_LINES with a "Show all" button.
const COLLAPSE_AFTER = 26
const PREVIEW_LINES = 18

// highlight: [3, 7, '10-12'] -> Set {3, 7, 10, 11, 12}
function parseHighlight(highlight) {
  const lines = new Set()
  for (const item of highlight || []) {
    const [a, b] = String(item).split('-').map(Number)
    for (let n = a; n <= (b || a); n++) lines.add(n)
  }
  return lines
}

function FileIcon() {
  return (
    <svg className="code-tab-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 1.5h6l3 3v10h-9z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M9.5 1.5v3h3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  )
}

/*
  Code panel styled like an Unreal editor tab: file tab, language badge, copy button,
  line numbers, optional highlighted lines, and long snippets collapsed by default.
*/
export default function CodeBlock({ code, language = 'javascript', filename, highlight }) {
  const [copied, setCopied] = useState(false)
  const lang = language === 'html' ? 'markup' : language
  const label = LANGUAGE_LABELS[language] || language

  const html = useMemo(() => {
    const grammar = Prism.languages[lang]
    return grammar ? Prism.highlight(code, grammar, lang) : code.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  }, [code, lang])

  const lineCount = code.split('\n').length
  const marked = useMemo(() => parseHighlight(highlight), [highlight])
  const collapsible = lineCount > COLLAPSE_AFTER
  const [expanded, setExpanded] = useState(false)
  const collapsed = collapsible && !expanded

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked: ignore */ }
  }

  return (
    <div className="code-window">
      <div className="code-window-bar">
        <span className="code-tab" title={filename || label}>
          <FileIcon />
          <span className="code-tab-name">{filename || `${label} snippet`}</span>
        </span>
        <span className="code-lang">{label}</span>
        <button type="button" onClick={copy} className="code-copy" aria-label={copied ? 'Copied' : 'Copy code'}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <span className="sr-only" aria-live="polite">{copied ? 'Code copied to clipboard' : ''}</span>
      </div>

      <div className="code-body-wrap">
      <div
        className={`code-window-body${collapsed ? ' is-collapsed' : ''}`}
        style={collapsed ? { '--preview-lines': PREVIEW_LINES } : undefined}
      >
        <div className="code-scroll">
          {marked.size > 0 && (
            <div className="code-marks" aria-hidden="true">
              {[...marked].filter(n => n <= lineCount).map(n => (
                <span key={n} className="code-mark" style={{ '--line': n - 1 }} />
              ))}
            </div>
          )}
          <pre className="code-gutter" aria-hidden="true">
            {Array.from({ length: lineCount }, (_, i) => (
              <span key={i} className={marked.has(i + 1) ? 'is-marked' : undefined}>{i + 1}{'\n'}</span>
            ))}
          </pre>
          <pre className={`code-content language-${lang}`}>
            <code className={`language-${lang}`} dangerouslySetInnerHTML={{ __html: html }} />
          </pre>
        </div>
      </div>
      {collapsed && <div className="code-fade" aria-hidden="true" />}
      </div>

      {collapsible && (
        <button
          type="button"
          className="code-expand"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
        >
          {expanded ? 'Show less' : `Show all ${lineCount} lines`}
        </button>
      )}
    </div>
  )
}
