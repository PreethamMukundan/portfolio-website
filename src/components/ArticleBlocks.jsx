import React, { useRef } from 'react'
import CodeBlock from './CodeBlock'
import VideoPlayer from './VideoPlayer'
import { getAssetPath } from '../utils/assetPath'

// Renders a post written as a list of blocks (see src/data/zerolock/*.js):
//   { type: 'p', text }                          paragraph (supports **bold** and `code`)
//   { type: 'h', text }                          section heading
//   { type: 'list', items: [] }                  bullet list
//   { type: 'steps', items: [{ title, text }] }  numbered walkthrough
//   { type: 'code', language, caption, code, note, highlight }  highlight: [3, '8-10'] marks lines
//   { type: 'table', headers: [], rows: [[]] }
//   { type: 'callout', title, text }
//   { type: 'video', src }                       local .mp4 or YouTube URL
//   { type: 'image', src, alt, caption }         screenshot; click to view full size

export function Inline({ text }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="text-fg font-semibold">{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={i} className="px-1.5 py-0.5 rounded bg-surface-muted border border-line text-fg font-mono text-[0.9em] break-words">{part.slice(1, -1)}</code>
    }
    return <React.Fragment key={i}>{part}</React.Fragment>
  })
}

export function Media({ src }) {
  const isFile = src.endsWith('.mp4')
  return <VideoPlayer fileUrl={isFile ? src : null} url={isFile ? null : src} />
}

// Screenshot that opens full size in a modal <dialog> (Esc, click or the close button to dismiss).
export function ImageFigure({ src, alt = '', caption }) {
  const dialog = useRef(null)
  const url = getAssetPath(src)
  return (
    <figure className="my-6">
      <button type="button" className="img-zoom" onClick={() => dialog.current?.showModal()} aria-label={`View full size: ${alt || caption || 'image'}`}>
        <img src={url} alt={alt} loading="lazy" decoding="async" />
        <span className="img-zoom-hint" aria-hidden="true">Click to enlarge</span>
      </button>
      {caption && <figcaption className="text-sm text-fg-muted mt-2 italic"><Inline text={caption} /></figcaption>}
      <dialog ref={dialog} className="lightbox" aria-label={alt || caption || 'Image'} onClick={() => dialog.current?.close()}>
        <img src={url} alt={alt} />
        <button type="button" className="lightbox-close" aria-label="Close">×</button>
      </dialog>
    </figure>
  )
}

function Block({ block }) {
  switch (block.type) {
    case 'h':
      return <h2 className="text-xl md:text-2xl font-bold text-fg mt-10 mb-3 font-heading">{block.text}</h2>
    case 'p':
      return <p className="text-base md:text-lg leading-relaxed text-fg-soft mb-4"><Inline text={block.text} /></p>
    case 'list':
      return (
        <ul className="list-disc pl-6 space-y-2 mb-4 text-fg-soft text-base md:text-lg">
          {block.items.map((item, i) => <li key={i}><Inline text={item} /></li>)}
        </ul>
      )
    case 'steps':
      return (
        <ol className="space-y-4 mb-6">
          {block.items.map((step, i) => (
            <li key={i} className="flex gap-4">
              <span className="flex-shrink-0 w-8 h-8 rounded-md bg-accent-500/10 border border-accent-500/50 text-accent-400 font-bold font-mono flex items-center justify-center">{i + 1}</span>
              <div>
                <div className="font-semibold text-fg">{step.title}</div>
                <div className="text-fg-soft"><Inline text={step.text} /></div>
              </div>
            </li>
          ))}
        </ol>
      )
    case 'code':
      return (
        <figure className="my-6">
          <CodeBlock code={block.code} language={block.language} filename={block.caption} highlight={block.highlight} />
          {block.note && <figcaption className="text-sm text-fg-muted mt-2 italic"><Inline text={block.note} /></figcaption>}
        </figure>
      )
    case 'table':
      return (
        <div className="overflow-x-auto mb-6">
          <table className="w-full text-sm md:text-base border-collapse">
            <thead>
              <tr>
                {block.headers.map((h, i) => (
                  <th key={i} className="text-left px-3 py-2 border-b border-accent-400/40 text-accent-200 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-b border-line">
                  {row.map((cell, c) => (
                    <td key={c} className={`px-3 py-2 align-top text-fg-soft ${c === 0 ? 'font-mono text-accent-700 whitespace-nowrap' : ''}`}><Inline text={cell} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'callout':
      return (
        <div className="mb-6 p-4 rounded-lg border-l-4 border-accent-400 bg-accent-500/10">
          {block.title && <div className="font-semibold text-accent-200 mb-1">{block.title}</div>}
          <div className="text-fg-soft"><Inline text={block.text} /></div>
        </div>
      )
    case 'image':
      return <ImageFigure src={block.src} alt={block.alt} caption={block.caption} />
    case 'video':
      return <div className="mb-6 rounded-lg overflow-hidden shadow-lg"><Media src={block.src} /></div>
    default:
      return null
  }
}

export default function ArticleBlocks({ blocks }) {
  return blocks.map((block, i) => <Block key={i} block={block} />)
}
