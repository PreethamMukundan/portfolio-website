import React, { useState } from 'react'
import { embedYouTube } from '../utils/embedYouTube'
import { getAssetPath } from '../utils/assetPath'

// fallbackImage is shown if the video file is missing or fails to load.
export default function VideoPlayer({ fileUrl, url, fallbackImage, alt = '' }) {
  const embed = embedYouTube(url)
  const [failed, setFailed] = useState(false)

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

  return (
    <div>
      {fileUrl ? (
        <video
          autoPlay
          muted
          loop
          playsInline
          src={getAssetPath(fileUrl)}
          poster={fallbackImage ? getAssetPath(fallbackImage) : undefined}
          onError={() => setFailed(true)}
          className="w-full max-h-[420px] rounded"
          style={{ pointerEvents: 'none' }}
        />
      ) : embed ? (
        <div className="w-full aspect-video rounded overflow-hidden"><iframe title="video" className="w-full h-full" src={embed} allowFullScreen/></div>
      ) : url ? (
        <a href={url} target="_blank" rel="noreferrer" className="text-accent">Open video</a>
      ) : (
        <div className="text-muted">No media</div>
      )}
    </div>
  )
}
