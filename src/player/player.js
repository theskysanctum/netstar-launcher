'use strict'

// The Media Center's player: one film, the pad's few controls, and nothing else on screen.

const api = window.player
const film = document.getElementById('film')
const band = document.getElementById('band')
const noteEl = document.getElementById('note')
const nameEl = document.getElementById('name')
const timeEl = document.getElementById('time')
const fillEl = document.getElementById('fill')

const HINT = 'A play or pause · ← → ten seconds · ↑ ↓ volume · B close'
const FADE_MS = 2600

let fadeTimer = 0
let noteTimer = 0
let reported = 0
let frameAt = 0
let frameCanvas = null
let failed = false

const FAILED = 'This file cannot be played here.'

// What the film is doing, handed to the Go player so the phone's media remote can show it. The
// title lives in the Go player, so only the playing state travels.
function report() {
  if (!api || typeof api.state !== 'function') return
  const now = Date.now()
  if (now - reported < 900) return
  reported = now
  api.state({ playing: !film.paused && !film.ended, ended: film.ended })
}

function showBand(message) {
  if (failed) return
  band.classList.add('on')
  if (message) {
    noteEl.textContent = message
    noteEl.classList.add('on')
    clearTimeout(noteTimer)
    noteTimer = setTimeout(() => noteEl.classList.remove('on'), FADE_MS)
  }
  clearTimeout(fadeTimer)
  fadeTimer = setTimeout(() => band.classList.remove('on'), FADE_MS)
}

function clock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const pad = (value) => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`
}

function paint() {
  const length = film.duration
  const at = film.currentTime
  timeEl.textContent = Number.isFinite(length) ? `${clock(at)} / ${clock(length)}` : clock(at)
  fillEl.style.width = Number.isFinite(length) && length > 0 ? `${Math.min(100, (at / length) * 100)}%` : '0%'
}

// A file the webview cannot decode keeps its message on screen until the player closes or another
// film opens; a pause event must not replace it with "Paused" and leave a black screen.
function failFilm() {
  failed = true
  clearTimeout(noteTimer)
  clearTimeout(fadeTimer)
  noteEl.textContent = FAILED
  noteEl.classList.add('on')
  band.classList.add('on')
  report()
}

// Starts the film, saying plainly what happened when the webview refuses: a blocked autoplay is a
// press of A away, while a codec the window cannot play is named as such.
function playFilm() {
  const attempt = film.play()
  if (!attempt || typeof attempt.catch !== 'function') return
  attempt.catch((error) => {
    if (error && error.name === 'AbortError') return
    if (error && error.name === 'NotAllowedError') {
      showBand('Press A or click the picture to play.')
      report()
    } else {
      failFilm()
    }
  })
}

// Takes a small JPEG of the film frame now and then for the phone's now-playing card. The phone
// asks for it at /now-art by its key, so the picture is sent only when it changes.
function captureFrame() {
  if (!api || typeof api.frame !== 'function') return
  if (film.readyState < 2 || !film.videoWidth || !film.videoHeight) return
  const now = Date.now()
  if (now - frameAt < 1500) return
  frameAt = now
  try {
    const width = Math.min(480, film.videoWidth)
    const height = Math.max(1, Math.round((film.videoHeight * width) / film.videoWidth))
    if (!frameCanvas) frameCanvas = document.createElement('canvas')
    frameCanvas.width = width
    frameCanvas.height = height
    const context = frameCanvas.getContext('2d')
    if (!context) return
    context.drawImage(film, 0, 0, width, height)
    const data = frameCanvas.toDataURL('image/jpeg', 0.6)
    if (data && data.startsWith('data:image/jpeg')) api.frame(data)
  } catch {
    // A frame picture is extra; a canvas refusal leaves the card with its title.
  }
}

// info comes from the Go player state: the title and the local stream URL. The stream URL carries
// a one-use token that stops working when another film opens or the player closes.
function open(info) {
  const data = info && typeof info === 'object' ? info : {}
  const src = String(data.src || '')
  if (!src) return
  nameEl.textContent = String(data.title || 'Film')
  film.volume = 1
  frameAt = 0
  failed = false
  film.src = src
  playFilm()
  paint()
  showBand(HINT)
  reported = 0
  report()
}

function toggle() {
  if (film.paused) {
    playFilm()
    showBand(HINT)
  } else {
    film.pause()
    showBand(HINT)
  }
}

function seek(seconds) {
  if (!Number.isFinite(film.duration)) return
  film.currentTime = Math.max(0, Math.min(film.duration, film.currentTime + seconds))
  paint()
  showBand(`${seconds > 0 ? 'Forward' : 'Back'} ${Math.abs(seconds)}s · ${clock(film.currentTime)}`)
}

function volume(delta) {
  film.volume = Math.max(0, Math.min(1, Math.round((film.volume + delta) * 10) / 10))
  showBand(`Volume ${Math.round(film.volume * 100)}%`)
}

if (api) {
  api.onOpen((info) => open(info))
  api.onAction((action) => {
    if (action === 'toggle') toggle()
    else if (action === 'seek-back') seek(-10)
    else if (action === 'seek-forward') seek(10)
    else if (action === 'volume-up') volume(0.1)
    else if (action === 'volume-down') volume(-0.1)
  })
}

film.addEventListener('timeupdate', () => {
  paint()
  report()
  captureFrame()
})
film.addEventListener('loadedmetadata', () => {
  paint()
  reported = 0
  report()
})
film.addEventListener('loadeddata', () => captureFrame())
film.addEventListener('seeked', () => {
  paint()
  captureFrame()
})
film.addEventListener('error', failFilm)
film.addEventListener('play', () => {
  showBand('')
  reported = 0
  report()
})
film.addEventListener('pause', () => {
  showBand('Paused')
  report()
})
film.addEventListener('ended', () => {
  showBand('The end')
  report()
})
// A click on the picture is the same as A, so a mouse can drive it too.
film.addEventListener('click', toggle)
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (api) api.close()
  } else if (event.key === ' ') {
    event.preventDefault()
    toggle()
  } else if (event.key === 'ArrowLeft') seek(-10)
  else if (event.key === 'ArrowRight') seek(10)
  else if (event.key === 'ArrowUp') {
    event.preventDefault()
    volume(0.1)
  } else if (event.key === 'ArrowDown') {
    event.preventDefault()
    volume(-0.1)
  }
})

if (window.applyNetStarTheme) {
  if (api && typeof api.prefs === 'function') {
    api.prefs()
      .then((prefs) => window.applyNetStarTheme(prefs || {}))
      .catch(() => {})
  }
}

showBand(HINT)
