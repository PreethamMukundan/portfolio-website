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

// Code panel with a title bar (file name + language), copy button and line numbers.
export default function CodeBlock({ code, language = 'javascript', filename }) {
  const [copied, setCopied] = useState(false)
  const lang = language === 'html' ? 'markup' : language

  const html = useMemo(() => {
    const grammar = Prism.languages[lang]
    return grammar ? Prism.highlight(code, grammar, lang) : code.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  }, [code, lang])

  const lineCount = code.split('\n').length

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
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <span className="code-dot" style={{ background: '#ff5f57' }} />
          <span className="code-dot" style={{ background: '#febc2e' }} />
          <span className="code-dot" style={{ background: '#28c840' }} />
        </div>
        <span className="code-window-title">{filename || ''}</span>
        <span className="code-lang">{LANGUAGE_LABELS[language] || language}</span>
        <button type="button" onClick={copy} className="code-copy" aria-label="Copy code">
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="code-window-body">
        <pre className="code-gutter" aria-hidden="true">
          {Array.from({ length: lineCount }, (_, i) => i + 1).join('\n')}
        </pre>
        <pre className={`code-content language-${lang}`}>
          <code className={`language-${lang}`} dangerouslySetInnerHTML={{ __html: html }} />
        </pre>
      </div>
    </div>
  )
}
