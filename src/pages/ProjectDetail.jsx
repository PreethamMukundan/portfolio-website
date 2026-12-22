import React, { useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { projects } from '../data/projects'
import CodeBlock from '../components/CodeBlock'
import VideoPlayer from '../components/VideoPlayer'
import { MechanicNode } from '../components/Blueprint'
import ArticleBlocks, { Media } from '../components/ArticleBlocks'
import { getAssetPath } from '../utils/assetPath'

function BackLink({ to, children }) {
  return (
    <div className="flex items-center mb-6">
      <Link to={to} className="inline-flex items-center text-accent hover:text-accent-light transition-colors">
        <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
        </svg>
        {children}
      </Link>
    </div>
  )
}

const Tag = ({ children }) => (
  <span className="text-xs font-mono px-2 py-1 rounded bg-accent-500/10 border border-accent-500/30 text-accent-300">{children}</span>
)

// Mechanic written as a post (blocks): header, tags, video, then the article.
function MechanicArticle({ project, mechanic }) {
  return (
    <article className="card p-6 md:p-10 max-w-4xl mx-auto">
      <div className="text-xs uppercase tracking-widest text-accent-300 mb-2">{project.title} · Mechanic</div>
      <h1 className="text-2xl md:text-4xl font-bold mb-3 font-heading text-fg">{mechanic.title}</h1>
      {mechanic.subtitle && <p className="text-lg text-fg-muted mb-4">{mechanic.subtitle}</p>}
      {mechanic.readTime && <div className="text-sm text-fg-muted mb-4">{mechanic.readTime}</div>}
      {mechanic.tags && (
        <div className="flex flex-wrap gap-2 mb-8">
          {mechanic.tags.map(t => <Tag key={t}>{t}</Tag>)}
        </div>
      )}
      <div className="w-full h-px bg-gradient-to-r from-accent-500/60 to-transparent mb-8" />
      {mechanic.media.map(src => (
        <div key={src} className="mb-8 rounded-lg overflow-hidden shadow-lg"><Media src={src} /></div>
      ))}
      <ArticleBlocks blocks={mechanic.blocks} />
    </article>
  )
}

// Older mechanics: plain description with optional [CODE_SNIPPET_n] markers.
function MechanicLegacy({ mechanic }) {
  return (
    <div className="card p-6">
      <h3 className="text-2xl md:text-3xl font-bold mb-4 text-center font-heading text-fg">
        {mechanic.title}
      </h3>
      <div className="section-rule mx-auto mb-6 rounded-full"></div>
      <div className="space-y-6">
        {mechanic.media && mechanic.media.length > 0 && (
          <div className="w-full lg:w-80 lg:float-left lg:mr-8 mb-6">
            <div className="rounded overflow-hidden border border-line-strong">
              <Media src={mechanic.media[0]} />
            </div>
          </div>
        )}
        <div className="overflow-hidden">
          {mechanic.codeSnippets && mechanic.codeSnippets.length > 0 ? (
            <div className="space-y-4">
              {mechanic.description.split(/(\[CODE_SNIPPET_\d+\])/).map((part, idx) => {
                const match = part.match(/\[CODE_SNIPPET_(\d+)\]/)
                if (match) {
                  const snippet = mechanic.codeSnippets[parseInt(match[1])]
                  return <div key={idx} className="mt-4 overflow-x-auto"><CodeBlock code={snippet.code} language={snippet.language} /></div>
                }
                return <p key={idx} className="text-base md:text-lg whitespace-pre-line break-words">{part}</p>
              })}
            </div>
          ) : (
            <p className="text-base md:text-lg whitespace-pre-line break-words">{mechanic.description}</p>
          )}
        </div>
      </div>
      <div className="clear-both"></div>
      {mechanic.media && mechanic.media.length > 1 && (
        <div className="space-y-8">
          {mechanic.media.slice(1).map(m => (
            <div key={m} className="rounded-lg overflow-hidden shadow-lg"><Media src={m} /></div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function ProjectDetail() {
  const { projectId, mechanicId } = useParams()

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [projectId, mechanicId])

  const project = projects.find(p => p.id === projectId)
  if (!project) return <div className="container">Project not found</div>
  const mechanic = project.mechanics.find(m => m.id === mechanicId)
  if (mechanicId && !mechanic) return <div className="container">Mechanic not found</div>

  if (mechanic) {
    return (
      <div className="container">
        <BackLink to={`/projects/${project.id}`}>Back to {project.title}</BackLink>
        {mechanic.blocks ? <MechanicArticle project={project} mechanic={mechanic} /> : <MechanicLegacy mechanic={mechanic} />}
      </div>
    )
  }

  return (
    <div className="container">
      <BackLink to="/projects">Back to Projects</BackLink>
      <div className="card p-6 mb-4">
        <h2 className="text-2xl md:text-3xl font-bold mb-4 text-center font-heading text-fg">{project.title}</h2>
        <div className="section-rule mx-auto mb-6 rounded-full"></div>
        <div className="flex flex-col lg:flex-row lg:gap-8 lg:items-start">
          {(project.video || project.thumbnail) && (
            <div className="flex-shrink-0 w-full lg:w-[36rem] mb-6 lg:mb-0">
              <div className="rounded-lg overflow-hidden shadow-lg">
                {project.video ? (
                  <VideoPlayer
                    fileUrl={project.video.endsWith('.mp4') ? project.video : null}
                    url={project.video.endsWith('.mp4') ? null : project.video}
                    fallbackImage={project.thumbnail}
                    alt={`${project.title} key art`}
                  />
                ) : (
                  <img src={getAssetPath(project.thumbnail)} alt={`${project.title} key art`} className="w-full max-h-[420px] object-contain" style={{ background: 'var(--media-bg)' }} />
                )}
              </div>
            </div>
          )}
          <div className="flex-1 lg:min-h-[20rem] flex items-center">
            <p className="text-base md:text-lg leading-relaxed">{project.shortDescription}</p>
          </div>
        </div>
      </div>

      <div className="card p-6">
        <h3 className="text-2xl md:text-3xl font-bold mb-4 text-center font-heading text-fg">Project Mechanics</h3>
        <div className="section-rule mx-auto mb-6 rounded-full"></div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {project.mechanics.map(m => (
            <MechanicNode key={m.id} mechanic={m} projectId={project.id} projectTitle={project.title} descriptionLength={170} maxPins={4} />
          ))}
        </div>
      </div>
    </div>
  )
}
