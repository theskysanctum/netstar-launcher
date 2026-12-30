'use strict'

// The profile picker shown at start when the registry asks for one. A small page on its own
// window: the launcher itself has not started yet, so the pad is read through the browser's
// Gamepad API here, and the choice sets the active profile and relaunches NetShell into it.

const api = window.profiles
const grid = document.getElementById('profiles')
const hint = document.getElementById('hint')
const question = document.getElementById('question')

let profileItems = []
let selected = 0
let choosing = false
const cards = []
let lastMove = { dir: 0, at: 0 }
let confirmDown = false

const pinOverlay = document.createElement('div')
pinOverlay.className = 'pin-overlay'
pinOverlay.hidden = true
const pinCard = document.createElement('div')
pinCard.className = 'pin-card'
const pinTitle = document.createElement('div')
pinTitle.className = 'pin-title'
const pinInput = document.createElement('input')
pinInput.type = 'password'
pinInput.inputMode = 'numeric'
pinInput.maxLength = 8
pinInput.className = 'pin-input'
pinInput.setAttribute('aria-label', 'Profile PIN')
const pinError = document.createElement('div')
pinError.className = 'pin-error'
const pinButtons = document.createElement('div')
pinButtons.className = 'pin-buttons'
const pinOk = document.createElement('button')
pinOk.type = 'button'
pinOk.className = 'pin-ok'
pinOk.textContent = 'Start'
const pinCancel = document.createElement('button')
pinCancel.type = 'button'
pinCancel.className = 'pin-cancel'
pinCancel.textContent = 'Cancel'
pinButtons.append(pinOk, pinCancel)
pinCard.append(pinTitle, pinInput, pinError, pinButtons)
pinOverlay.append(pinCard)
document.body.append(pinOverlay)

let pendingProfile = null

function showPinPrompt(profile) {
  pendingProfile = profile
  pinTitle.textContent = `Enter PIN for ${profile.name}`
  pinInput.value = ''
  pinError.textContent = ''
  pinOverlay.hidden = false
  setTimeout(() => pinInput.focus(), 50)
}

function hidePinPrompt() {
  pinOverlay.hidden = true
  pendingProfile = null
}

function submitPin() {
  if (!pendingProfile || choosing) return
  const profile = pendingProfile
  choosing = true
  api.choose(profile.id, pinInput.value.trim()).then((result) => {
    if (result && result.ok) {
      hint.textContent = `Starting ${profile.name}…`
      hidePinPrompt()
      return
    }
    choosing = false
    pinError.textContent = (result && result.error) || 'That PIN is not right.'
    pinInput.focus()
  }, () => {
    choosing = false
    pinError.textContent = 'NetShell could not start that profile. Try again.'
    pinInput.focus()
  })
}

pinOk.addEventListener('click', submitPin)
pinCancel.addEventListener('click', () => {
  if (!choosing) hidePinPrompt()
})

pinInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault()
    pinOk.click()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    hidePinPrompt()
  }
})

function choose(profile) {
  if (choosing || !profile) return
  if (profile.pinSet) {
    showPinPrompt(profile)
    return
  }
  choosing = true
  hint.textContent = `Starting ${profile.name}…`
  api.choose(profile.id).then((result) => {
    if (result && result.ok) return
    choosing = false
    hint.textContent = (result && result.error) || 'NetShell could not start that profile. Try again.'
  }, () => {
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
  const profile = profileItems[selected]
  if (profile && !choosing) hint.textContent = `Press A or Enter to start as ${profile.name}.`
}

function move(delta) {
  if (!profileItems.length) return
  selected = (selected + delta + profileItems.length) % profileItems.length
  paint()
}

function render() {
  grid.textContent = ''
  cards.length = 0
  profileItems.forEach((profile, index) => {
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
    if (profile.pinSet) {
      const lock = document.createElement('span')
      lock.className = 'lock-badge'
      lock.textContent = 'LOCKED'
      card.append(lock)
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
  if (choosing || !pinOverlay.hidden) return
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    choose(profileItems[selected])
  }
})

// The pad: d-pad or left stick moves, A or Start chooses. The axis repeats while it is held, at a
// pace slow enough to read the cards as they change.
function pollPad() {
  if (choosing || !pinOverlay.hidden) {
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
    if ((a || start) && !confirmDown) choose(profileItems[selected])
    confirmDown = a || start
  }
  requestAnimationFrame(pollPad)
}

async function start() {
  try {
    const state = await api.list()
    profileItems = Array.isArray(state && state.profiles) ? state.profiles : []
  } catch {
    profileItems = []
  }
  if (!profileItems.length) {
    question.textContent = 'No profiles found'
    hint.textContent = 'The launcher could not read the profile list.'
    return
  }
  const active = profileItems.findIndex((profile) => profile.active)
  selected = active === -1 ? 0 : active
  render()
  requestAnimationFrame(pollPad)
}

start()
