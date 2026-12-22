import React, { useState } from 'react'
import { getAssetPath } from '../utils/assetPath'
import { useLazyVideo } from '../utils/useLazyVideo'
import { posterFor, previewFor } from '../utils/videoFiles'

// Muted looping preview for cards: a still first, then the short preview clip fades in over it.
// Only downloads when near the screen and only plays while visible. Under reduced motion it stays
// on the still. Falls back to the full video if there is no preview clip.
const VideoPreview = ({ src, alt, className }) => {
  const { ref, near, allowAutoplay } = useLazyVideo()
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(0)
  const [noPoster, setNoPoster] = useState(false)
  const file = failed === 0 ? previewFor(src) : src
  const url = getAssetPath(file)
  const load = near && failed < 2 && (allowAutoplay || noPoster)
  return (
    <div className="video-preview">
      {near && !noPoster && (
        <img src={getAssetPath(posterFor(src))} alt="" className={className} onError={() => setNoPoster(true)} />
      )}
      <video
        ref={ref}
        src={load ? (allowAutoplay ? url : `${url}#t=0.1`) : undefined}
        aria-label={alt}
        className={`${className} video-preview-clip ${ready ? 'is-ready' : ''}`}
        onLoadedData={() => setReady(true)}
        onError={() => setFailed((n) => n + 1)}
        muted
        loop
        playsInline
        preload={load ? 'metadata' : 'none'}
      />
      {load && !ready && <span className="video-loading" aria-hidden="true" />}
    </div>
  )
}

export default VideoPreview
