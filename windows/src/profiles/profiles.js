'use strict'

// The profile picker shown at start when the registry asks for one. A small page on its own
// window: the launcher itself has not started yet, so the pad is read through the browser's
// Gamepad API here, and the choice sets the active profile and relaunches NetShell into it.

const api = window.profiles
const grid = document.getElementById('profiles')
const hint = document.getElementById('hint')
const question = document.getElementById('question')

let profiles = []
let selected = 0
let choosing = false
const cards = []
let lastMove = { dir: 0, at: 0 }
let confirmDown = false

function choose(profile) {
  if (choosing || !profile) return
  choosing = true
  hint.textContent = `Starting ${profile.name}…`
  api.choose(profile.id).catch(() => {
    choosing = false
    hint.textContent = 'The launcher could not start that profile. Try again.'
  })
}

function paint() {
  cards.forEach((card, index) => {
    const on = index === selected
    card.classList.toggle('selected', on)
    card.setAttribute('aria-selected', String(on))
    if (on) card.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
  const profile = profiles[selected]
  if (profile && !choosing) hint.textContent = `Press A or Enter to start as ${profile.name}.`
}

function move(delta) {
  if (!profiles.length) return
  selected = (selected + delta + profiles.length) % profiles.length
  paint()
}

function render() {
  grid.textContent = ''
  cards.length = 0
  profiles.forEach((profile, index) => {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'card'
    card.setAttribute('role', 'option')
    card.style.setProperty('--c', profile.color || '#38bdf8')

    const avatar = document.createElement('span')
    avatar.className = 'avatar'
    avatar.setAttribute('aria-hidden', 'true')
    avatar.textContent = (profile.name || '?').trim().charAt(0).toUpperCase()

    const name = document.createElement('span')
    name.className = 'name'
    name.textContent = profile.name

    card.append(avatar, name)
    if (profile.active) {
      const badge = document.createElement('span')
      badge.className = 'active-badge'
      badge.textContent = 'LAST USED'
      card.append(badge)
    }
    card.addEventListener('click', () => {
      selected = index
      paint()
      choose(profile)
    })
    card.addEventListener('mouseenter', () => {
      selected = index
      paint()
    })
    grid.append(card)
    cards.push(card)
  })
  paint()
}

window.addEventListener('keydown', (event) => {
  if (choosing) return
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    choose(profiles[selected])
  }
})

// The pad: d-pad or left stick moves, A or Start chooses. The axis repeats while it is held, at a
// pace slow enough to read the cards as they change.
function pollPad() {
  if (choosing) {
    requestAnimationFrame(pollPad)
    return
  }
  let pad = null
  try {
    const pads = navigator.getGamepads ? navigator.getGamepads() : []
    pad = Array.from(pads).find((entry) => entry && entry.connected) || null
  } catch {
    pad = null
  }
  if (pad) {
    const now = performance.now()
    const left = Boolean(pad.buttons[14] && pad.buttons[14].pressed) || (pad.axes[0] || 0) < -0.6
    const right = Boolean(pad.buttons[15] && pad.buttons[15].pressed) || (pad.axes[0] || 0) > 0.6
    const up = Boolean(pad.buttons[12] && pad.buttons[12].pressed) || (pad.axes[1] || 0) < -0.6
    const down = Boolean(pad.buttons[13] && pad.buttons[13].pressed) || (pad.axes[1] || 0) > 0.6
    const dir = right || down ? 1 : left || up ? -1 : 0
    if (dir !== 0) {
      if (dir !== lastMove.dir || now - lastMove.at > 320) {
        lastMove = { dir, at: now }
        move(dir)
      }
    } else {
      lastMove = { dir: 0, at: now }
    }
    const a = Boolean(pad.buttons[0] && pad.buttons[0].pressed)
    const start = Boolean(pad.buttons[9] && pad.buttons[9].pressed)
    if ((a || start) && !confirmDown) choose(profiles[selected])
    confirmDown = a || start
  }
  requestAnimationFrame(pollPad)
}

async function start() {
  try {
    const state = await api.list()
    profiles = Array.isArray(state && state.profiles) ? state.profiles : []
  } catch {
    profiles = []
  }
  if (!profiles.length) {
    question.textContent = 'No profiles found'
    hint.textContent = 'The launcher could not read the profile list.'
    return
  }
  const active = profiles.findIndex((profile) => profile.active)
  selected = active === -1 ? 0 : active
  render()
  requestAnimationFrame(pollPad)
}

start()
