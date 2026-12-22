// Files that scripts/prepare-video.mjs writes next to each video.
export const posterFor = (src) => src.replace(/\.mp4$/, '.poster.webp')
export const previewFor = (src) => src.replace(/\.mp4$/, '.preview.mp4')
