// Projects from portfolioData.json, with mechanics that are written as code-heavy posts
// (src/data/<project>/) swapped in for the plain-text ones.
import data from './portfolioData.json'
import zerolockMechanics from './zerolock'

const mechanicPosts = {
  zerolock: zerolockMechanics,
}

// mechanicsNewestFirst: post-based lists are already stored newest first; the JSON ones are oldest first.
export const projects = data.projects.map((p) =>
  mechanicPosts[p.id] ? { ...p, mechanics: mechanicPosts[p.id], mechanicsNewestFirst: true } : p
)

/** Every mechanic across projects, newest project first, each project's mechanics newest first. */
export const allMechanicsNewestFirst = () =>
  [...projects].reverse().flatMap((p) =>
    (p.mechanicsNewestFirst ? p.mechanics : [...p.mechanics].reverse()).map((m) => ({ ...m, project: p }))
  )

export default projects
