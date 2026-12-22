import React from 'react'
import { projects } from '../data/projects'
import { ProjectShowcase } from '../components/HomeSections'

export default function Projects() {
  // Newest project first.
  const ordered = [...projects].reverse()
  return (
    <div className="container">
      <h1 className="text-4xl font-bold mb-4 text-center font-heading text-fg">Projects</h1>
      <div className="section-rule mx-auto mb-12 rounded-full"></div>
      <div className="flex flex-col gap-10">
        {ordered.map((p, i) => (
          <ProjectShowcase key={p.id} project={p} reverse={i % 2 === 1} />
        ))}
      </div>
    </div>
  )
}
