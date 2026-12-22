import React, { useState } from 'react'
import { embedYouTube } from '../utils/embedYouTube'
import { getAssetPath } from '../utils/assetPath'
import { useLazyVideo } from '../utils/useLazyVideo'
import { posterFor } from '../utils/videoFiles'

// Article / project video. Starts muted and looping while on screen (unless the visitor prefers
// reduced motion), with full controls so it can be paused, scrubbed, unmuted or made fullscreen.
// A still from the video and a loading bar show until it can play. If the file fails to load, the
// still (or fallbackImage) stays with a note.
export default function VideoPlayer({ fileUrl, url, fallbackImage, alt = '' }) {
  const embed = embedYouTube(url)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const loaded = () => setLoading(false)
  const { ref, near, allowAutoplay } = useLazyVideo()

  if (fileUrl && failed) {
    return (
      <div className="video-frame">
        <img src={getAssetPath(fallbackImage || posterFor(fileUrl))} alt={alt} className="video-player w-full aspect-video rounded" />
        <span className="video-note">video unavailable</span>
      </div>
    )
  }

  if (fileUrl) {
    const src = getAssetPath(fileUrl)
    return (
      <div className="video-frame">
        <video
          ref={ref}
          src={near ? (allowAutoplay ? src : `${src}#t=0.1`) : undefined}
          poster={near ? getAssetPath(posterFor(fileUrl)) : undefined}
          onCanPlay={loaded}
          onPlaying={loaded}
          onSuspend={loaded}
          onWaiting={() => setLoading(true)}
          onError={() => setFailed(true)}
          aria-label={alt || undefined}
          controls
          muted
          loop
          playsInline
          preload={near ? 'metadata' : 'none'}
          className="video-player w-full aspect-video rounded"
        />
        {near && loading && <span className="video-loading" aria-hidden="true" />}
      </div>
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
