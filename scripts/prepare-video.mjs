/*
  Makes a recording ready for the site. Needs ffmpeg on PATH (or in the FFMPEG variable).

    node scripts/prepare-video.mjs <recording> <public/assets/videos/.../Name.mp4> [still 0-1]
    node scripts/prepare-video.mjs --stills <Name.mp4> [still 0-1]     only remake still + preview

  Writes next to each other:
    Name.mp4           max 1080p, about 3-4 Mbps, index at the front so it starts right away
    Name.poster.webp   the still shown while the video loads
    Name.preview.mp4   5 s silent loop for the cards
  [still] is how far into the video the still and preview start (default 0.4).
*/
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const ffmpeg = process.env.FFMPEG || 'ffmpeg'
const run = (...args) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...args], { stdio: 'inherit' })
const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']

const args = process.argv.slice(2)
const stillsOnly = args[0] === '--stills'
if (stillsOnly) args.shift()
const [input, output] = stillsOnly ? [args[0], args[0]] : args
const still = Number(args[stillsOnly ? 1 : 2] ?? 0.4)
if (!input || !output?.endsWith('.mp4') || !(still >= 0 && still < 1)) {
  console.error('Usage: node scripts/prepare-video.mjs <recording> <output.mp4> [still 0-1]')
  process.exit(1)
}
if (!stillsOnly) {
  if (resolve(input) === resolve(output)) throw new Error('Input and output must be different files')
  run('-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-vf', "scale='min(1920,iw)':-2", ...H264,
    '-preset', 'medium', '-crf', '24', '-maxrate', '4500k', '-bufsize', '9000k', '-c:a', 'aac', '-b:a', '96k', output)
}

// ffmpeg prints the duration to stderr and exits with an error when no output is given.
let info = ''
try { execFileSync(ffmpeg, ['-hide_banner', '-i', output], { stdio: 'pipe' }) } catch (e) { info = String(e.stderr) }
const [, h, m, s] = info.match(/Duration: (\d+):(\d+):([\d.]+)/)
const start = String((h * 3600 + m * 60 + Number(s)) * still)
const base = output.slice(0, -4)
run('-ss', start, '-i', output, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libwebp', '-quality', '78', `${base}.poster.webp`)
run('-ss', start, '-t', '5', '-i', output, '-an', '-vf', 'scale=640:-2,fps=24', ...H264, '-preset', 'slow', '-crf', '28', '-maxrate', '1200k', '-bufsize', '2400k', `${base}.preview.mp4`)
console.log(`done ${base}`)
