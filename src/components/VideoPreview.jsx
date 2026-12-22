import React from 'react'
import { getAssetPath } from '../utils/assetPath'
import { useLazyVideo } from '../utils/useLazyVideo'

// Muted looping preview for cards. Only downloads when near the screen and only plays while
// visible. Under reduced motion it shows the first frame and never plays.
const VideoPreview = ({ src, alt, className }) => {
  const { ref, near, allowAutoplay } = useLazyVideo()
  const url = getAssetPath(src)
  return (
    <video
      ref={ref}
      src={near ? (allowAutoplay ? url : `${url}#t=0.1`) : undefined}
      aria-label={alt}
      className={className}
      muted
      loop
      playsInline
      preload={near ? 'metadata' : 'none'}
      style={{ pointerEvents: 'none', background: 'var(--media-bg)' }}
    />
  )
}

export default VideoPreview
