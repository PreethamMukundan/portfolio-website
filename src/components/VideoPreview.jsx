import React from 'react'
import { getAssetPath } from '../utils/assetPath'

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Muted looping preview for cards. Doesn't autoplay when the user prefers reduced motion.
const VideoPreview = ({ src, alt, className }) => {
  const still = prefersReducedMotion()
  return (
    <video
      src={getAssetPath(src)}
      aria-label={alt}
      className={className}
      autoPlay={!still}
      muted
      loop={!still}
      playsInline
      preload={still ? 'metadata' : 'auto'}
      style={{ pointerEvents: 'none' }}
    />
  )
}

export default VideoPreview
