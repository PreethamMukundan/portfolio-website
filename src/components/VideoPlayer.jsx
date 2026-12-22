import React, { useState } from 'react'
import { embedYouTube } from '../utils/embedYouTube'
import { getAssetPath } from '../utils/assetPath'
import { useLazyVideo } from '../utils/useLazyVideo'

// Article / project video. Starts muted and looping while on screen (unless the visitor prefers
// reduced motion), with full controls so it can be paused, scrubbed, unmuted or made fullscreen.
// fallbackImage is shown if the video file is missing or fails to load.
export default function VideoPlayer({ fileUrl, url, fallbackImage, alt = '' }) {
  const embed = embedYouTube(url)
  const [failed, setFailed] = useState(false)
  const { ref, near, allowAutoplay } = useLazyVideo()

  if (fileUrl && failed && fallbackImage) {
    return (
      <img
        src={getAssetPath(fallbackImage)}
        alt={alt}
        className="w-full max-h-[420px] object-contain rounded"
        style={{ background: 'var(--media-bg)' }}
      />
    )
  }

  if (fileUrl) {
    const src = getAssetPath(fileUrl)
    return (
      <video
        ref={ref}
        src={near ? (allowAutoplay ? src : `${src}#t=0.1`) : undefined}
        poster={fallbackImage ? getAssetPath(fallbackImage) : undefined}
        onError={() => setFailed(true)}
        aria-label={alt || undefined}
        controls
        muted
        loop
        playsInline
        preload={near ? 'metadata' : 'none'}
        className="video-player w-full aspect-video rounded"
      />
    )
  }

  if (embed) {
    return (
      <div className="w-full aspect-video rounded overflow-hidden">
        <iframe title={alt || 'video'} className="w-full h-full" src={embed} loading="lazy" allowFullScreen />
      </div>
    )
  }
  if (url) return <a href={url} target="_blank" rel="noreferrer" className="text-accent">Open video</a>
  return <div className="text-muted">No media</div>
}
