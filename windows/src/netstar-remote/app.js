'use strict'

// The phone side of NetStar Remote: the computer's shelves, and a trackpad and a keyboard for it. It
// talks to the shell over a WebSocket on the same origin it was loaded from, so there is nothing to
// configure: the page joins the computer by itself, with no code to type.

const el = (id) => document.getElementById(id)
const mainSection = el('main')
const note = el('log')

// Cursor pixels per CSS pixel of finger travel, and wheel units per pixel of a two-finger drag.
const PIXELS = 1.8
const WHEEL_PER_PIXEL = 1.5

// The token and the name live under the app's own key in this browser.
function storedValue(key) {
  const current = localStorage.getItem(`netstar-remote-${key}`)
  return current === null ? '' : current
}

function storeValue(key, value) {
  localStorage.setItem(`netstar-remote-${key}`, value)
}

function clearValue(key) {
  localStorage.removeItem(`netstar-remote-${key}`)
}

const stored = {
  token: storedValue('token'),
  name: storedValue('name'),
}

let socket = null
let retry = 0
let connectTimer = null

function say(text) {
  if (note) note.textContent = text
}

function setState(text, mode) {
  el('state').textContent = text
  const dot = el('dot')
  dot.classList.toggle('on', mode === 'on')
  dot.classList.toggle('off', mode === 'off')
}

function deviceName() {
  if (stored.name) return stored.name
  const agent = navigator.userAgent
  if (/Android/i.test(agent)) return 'Android phone'
  if (/iPhone|iPad|iPod/i.test(agent)) return 'iPhone'
  return 'Phone'
}

function showPaired(host) {
  mainSection.hidden = false
  el('title').textContent = host || 'NetStar Remote'
  showScreen(screen)
}

function send(message) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify(message))
  return true
}

// --- Asking the computer for something --------------------------------------------------------
//
// Everything the phone wants from NetStar Launcher itself goes through one shape: a call with a method and
// its arguments, answered by one result carrying the same id. The desktop side decides which methods
// exist, so the phone never has to know how the launcher reads its shelves or starts a tile.

const NOT_CONNECTED = 'Not connected to the computer yet.'
const pending = new Map()
let callCount = 0

/**
 * Ask the computer and wait for its answer. A lost answer resolves as a failure rather than leaving
 * the screen on "Loading…" for good, and the entry is dropped after five seconds either way.
 */
function call(method, ...args) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.resolve({ ok: false, error: NOT_CONNECTED })
  const id = `c${++callCount}`
  return new Promise((resolve) => {
    const entry = { resolve }
    entry.timer = setTimeout(() => {
      if (!pending.delete(id)) return
      resolve({ ok: false, error: 'The computer did not answer.' })
    }, 5000)
    pending.set(id, entry)
    send({ t: 'call', id, method, args })
  })
}

function settlePending(message) {
  const entry = pending.get(message.id)
  if (!entry) return
  pending.delete(message.id)
  clearTimeout(entry.timer)
  entry.resolve(
    message.ok
      ? { ok: true, value: message.value }
      : { ok: false, error: message.error || 'The computer refused that.' },
  )
}

function clearPending() {
  for (const entry of pending.values()) {
    clearTimeout(entry.timer)
    entry.resolve({ ok: false, error: NOT_CONNECTED })
  }
  pending.clear()
}

// The installed app relays notifications on its own, in the background, so it needs the device token
// the page holds. A browser has no bridge and simply keeps the token for itself.
function rememberTokenOnPhone(token) {
  const bridge = window.NetStarRemote
  if (!bridge || typeof bridge.rememberToken !== 'function') return
  try {
    bridge.rememberToken(String(token || ''))
  } catch {
    // An older build without the method still pairs; only background relaying is missing.
  }
}

// --- Screens ----------------------------------------------------------------------------------
//
// One function per screen. The trackpad and the keyboard each own a whole-window screen: a finger on
// the pad and a keyboard rising over the key grid have no business sharing a height.

const screens = [...document.querySelectorAll('.screen')]
// One button per other remote: Shelves at the top of Navigation, and the keyboard and the mouse
// beside its down arrow. A button opens its screen, and the arrow in the header comes back.
const remotes = [...document.querySelectorAll('[data-remote]')]
// Navigation is the screen the app opens on.
let screen = 'media'

function showScreen(name) {
  screen = name
  for (const item of screens) item.hidden = item.dataset.screen !== name
  document.body.dataset.screen = name
  // A screen opens at its top: a list left scrolled would put the row above it over the tiles, with
  // the heading that names the screen scrolled away.
  const view = screens.find((item) => item.dataset.screen === name)
  if (view) view.scrollTop = 0
  el('back').hidden = name === 'media'
  // The gear is for the screens below it; it hides while the settings screen itself is open.
  el('settings').hidden = name === 'settings'
  if (name === 'settings') openSettings()
  // The phone's keyboard belongs to the keys screen, so leaving it puts that keyboard away too.
  if (name !== 'keys') el('typing').blur()
  // The shelves are three steps: the list, one level's sorts, then one sort's tiles. Each step reads
  // what the computer says as it opens, so a view changed on the computer shows here.
  if (name === 'shelves') openShelves()
  else if (name === 'sorts') renderSortList()
  else if (name === 'tiles') openTiles()
  else if (name === 'android') openAndroidApps()
  // The media remote reads what is playing while it is open, and stops asking when it goes away.
  if (name === 'media') startNowPlaying()
  else stopNowPlaying()
}

// Each step pushed above the screen the app opened on is counted, so the phone's Home button can
// come back to that screen in one move and leave nothing above it.
function pushScreen(name) {
  const depth = ((history.state && history.state.depth) || 0) + 1
  history.pushState({ screen: name, depth }, '')
  showScreen(name)
}

// The phone's own Back key is the header's arrow: each step is an entry in the history, so Back goes
// up to the screen it came from, and only Navigation itself leaves the app. The arrow presses Back
// rather than moving the screen itself, so the two never disagree.
for (const remote of remotes) {
  remote.addEventListener('click', () => pushScreen(remote.dataset.remote))
}

el('back').addEventListener('click', () => history.back())

window.addEventListener('popstate', (event) => {
  showScreen((event.state && event.state.screen) || 'media')
})

// --- Connection -------------------------------------------------------------------------------

// No code is typed: the computer adds a phone on its network as a device and hands back a token,
// which the page and the background notification relay keep for the next connection.
function joinComputer() {
  send({ t: 'auto', name: deviceName(), ...announcement() })
}

function connect() {
  clearTimeout(connectTimer)
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
  setState('Connecting…', '')
  socket = new WebSocket(url)

  socket.addEventListener('open', () => {
    retry = 0
    setState('Connected', 'on')
    if (stored.token) {
      rememberTokenOnPhone(stored.token)
      send({ t: 'hello', token: stored.token, ...announcement() })
      return
    }
    joinComputer()
  })

  socket.addEventListener('message', (event) => {
    let message
    try {
      message = JSON.parse(event.data)
    } catch {
      return
    }
    handle(message)
  })

  socket.addEventListener('close', () => {
    socket = null
    // Nothing can answer a question now.
    clearPending()
    setState('Reconnecting…', 'off')
    retry = Math.min(retry + 1, 5)
    connectTimer = setTimeout(connect, retry * 800)
  })

  socket.addEventListener('error', () => {
    // A close follows, which is where the retry is scheduled.
  })
}

function handle(message) {
  switch (message.t) {
    case 'paired':
      stored.token = message.token
      storeValue('token', message.token)
      storeValue('name', deviceName())
      rememberTokenOnPhone(message.token)
      // An old link may carry a code in the address; clearing it keeps a reload clean.
      if (location.hash || location.search) history.replaceState(null, '', location.pathname)
      showPaired(message.host)
      say('Connected.')
      break
    case 'welcome':
      // The token the phone's background relay posts with, in case the app lost it (a reinstall of
      // the page, say) while the app still had it.
      rememberTokenOnPhone(stored.token)
      showPaired(message.host)
      break
    case 'expired':
      stored.token = ''
      clearValue('token')
      rememberTokenOnPhone('')
      // The computer forgot this phone: it joins again by itself, as it did at the start.
      joinComputer()
      break
    case 'denied':
      say(message.reason || 'The computer refused that.')
      break
    case 'ping':
      document.body.classList.remove('pinged')
      void document.body.offsetWidth
      document.body.classList.add('pinged')
      if (navigator.vibrate) navigator.vibrate([40, 60, 40])
      say('The computer is pinging you.')
      break
    case 'clip':
      // The clipboard lives on the keyboard remote: the computer's text lands in the field, where it
      // can be read, copied by hand, or sent straight back.
      showClipboard(String(message.text || ''))
      break
    case 'result':
      settlePending(message)
      break
    case 'theme':
      // The phone app's launcher colour wins when it has one; otherwise use the computer's colour.
      if (!applyPhoneTheme()) applyTheme(message.theme || message)
      break
    case 'state':
      // The computer can change its view while the phone is open, and the view decides which shelves
      // are off. The screen that draws them reads the list again.
      if (document.body.dataset.screen === 'shelves') openShelves()
      else if (document.body.dataset.screen === 'tiles') openTiles()
      break
    default:
      break
  }
}

// --- Trackpad ---------------------------------------------------------------------------------

const pad = el('pad')
const pointers = new Map()
let gesture = null
let wheelRun = 0
// A finger moves by parts of a pixel on a phone screen, and a cursor moves by whole ones. The parts
// are kept here and added to the next event, so a slow, careful drag still moves the pointer instead
// of being rounded away one event at a time.
let carryX = 0
let carryY = 0

function releaseGesture() {
  if (!gesture) return
  clearTimeout(gesture.hold)
  if (gesture.dragging) send({ t: 'mouse', button: 'left', down: false })
  gesture = null
  wheelRun = 0
}

pad.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  try {
    pad.setPointerCapture(event.pointerId)
  } catch {
    // A pointer that cannot be captured still tracks while the finger is down.
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

  if (pointers.size === 1) {
    gesture = { id: event.pointerId, at: Date.now(), moved: 0, dragging: false, multi: false }
    carryX = 0
    carryY = 0
    // Holding still presses the button, so the finger can drag a window or select text.
    gesture.hold = setTimeout(() => {
      if (!gesture || gesture.moved > 10 || scrolling) return
      gesture.dragging = true
      send({ t: 'mouse', button: 'left', down: true })
      if (navigator.vibrate) navigator.vibrate(15)
    }, 450)
    return
  }

  if (gesture) {
    if (gesture.dragging) {
      gesture.dragging = false
      send({ t: 'mouse', button: 'left', down: false })
    }
    clearTimeout(gesture.hold)
    gesture.multi = true
  }
})

pad.addEventListener('pointermove', (event) => {
  const previous = pointers.get(event.pointerId)
  if (!previous) return
  const dx = event.clientX - previous.x
  const dy = event.clientY - previous.y
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (!dx && !dy) return

  if (pointers.size >= 2) {
    wheelRun += dy
    if (Math.abs(wheelRun) >= 3) {
      // Fingers up scroll the page down: the wheel counts the other way.
      send({ t: 'wheel', amount: Math.round(-wheelRun * WHEEL_PER_PIXEL) })
      wheelRun = 0
    }
    return
  }

  if (gesture) gesture.moved += Math.abs(dx) + Math.abs(dy)
  if (scrolling) {
    // The page follows the finger, the way a touch list does.
    wheelRun += dy
    if (Math.abs(wheelRun) >= 2) {
      send({ t: 'wheel', amount: Math.round(wheelRun * WHEEL_PER_PIXEL) })
      wheelRun = 0
    }
    return
  }
  carryX += dx * PIXELS
  carryY += dy * PIXELS
  const stepX = Math.trunc(carryX)
  const stepY = Math.trunc(carryY)
  if (!stepX && !stepY) return
  carryX -= stepX
  carryY -= stepY
  send({ t: 'move', dx: stepX, dy: stepY })
})

function finishPointer(event) {
  if (!pointers.delete(event.pointerId)) return
  if (pointers.size > 0) return
  if (!gesture) return
  clearTimeout(gesture.hold)
  const quick = Date.now() - gesture.at < 350
  const still = gesture.moved < 10
  if (gesture.dragging) send({ t: 'mouse', button: 'left', down: false })
  else if (quick && still && !scrolling) send({ t: 'click', button: gesture.multi ? 'right' : 'left' })
  gesture = null
  wheelRun = 0
  carryX = 0
  carryY = 0
}

pad.addEventListener('pointerup', finishPointer)
pad.addEventListener('pointercancel', finishPointer)

// One finger is enough for everything: dragging moves the pointer, tapping clicks, holding drags,
// and this switch turns the same drag into scrolling instead of waiting for a second finger.
let scrolling = false
const scrollToggle = el('scroll-toggle')

scrollToggle.addEventListener('click', () => {
  scrolling = !scrolling
  scrollToggle.classList.toggle('on', scrolling)
  scrollToggle.setAttribute('aria-pressed', String(scrolling))
  say(scrolling ? 'Dragging the pad scrolls now.' : 'Dragging the pad moves the pointer.')
})

el('left-click').addEventListener('click', () => send({ t: 'click', button: 'left' }))
el('right-click').addEventListener('click', () => send({ t: 'click', button: 'right' }))

// --- Keyboard ---------------------------------------------------------------------------------

const typing = el('typing')
const mods = new Set()
let typed = ''
let composing = false

function renderMods() {
  for (const button of document.querySelectorAll('.mod')) {
    button.classList.toggle('on', mods.has(button.dataset.mod))
  }
}

function typeIn(text) {
  if (!text) return
  if (mods.size && text.length === 1) {
    send({ t: 'combo', key: text, modifiers: [...mods] })
    mods.clear()
    renderMods()
    return
  }
  send({ t: 'type', text })
}

// The field mirrors what the computer has received. Insertions are typed, deletions are backspaces,
// and a replacement is the difference between the two.
function flushTyping() {
  const value = typing.value
  if (value === typed) return
  if (value.length >= typed.length && value.startsWith(typed)) {
    typeIn(value.slice(typed.length))
  } else {
    let prefix = 0
    while (prefix < value.length && prefix < typed.length && value[prefix] === typed[prefix]) prefix += 1
    for (let index = typed.length; index > prefix; index -= 1) send({ t: 'key', key: 'backspace' })
    typeIn(value.slice(prefix))
  }
  typed = value
}

// A phone keyboard builds a word before committing it — swipe typing, autocorrect and accented
// letters all arrive that way. Nothing goes out while it is composing, so the computer sees the
// finished word instead of every half-formed candidate.
typing.addEventListener('compositionstart', () => {
  composing = true
})

typing.addEventListener('compositionend', () => {
  composing = false
  flushTyping()
})

typing.addEventListener('input', (event) => {
  if (composing || event.isComposing) return
  flushTyping()
})

typing.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return
  // Enter is a key on the computer, not a new line in this box.
  event.preventDefault()
  send({ t: 'key', key: 'enter' })
})

// The clipboard, two taps: the computer's text comes into the field, and the field's text goes back
// as the computer's clipboard. The field is where text lives on this remote, so the two share it.
function showClipboard(text) {
  if (!text) {
    say("The computer's clipboard is empty.")
    return
  }
  const field = el('typing')
  field.value = text
  field.select()
  // A browser on plain http may take this, and ignores the refusal where it may not.
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(() => {})
  say("Copied from the computer's clipboard.")
}

el('clip-get').addEventListener('click', () => {
  if (send({ t: 'clip-get' })) say("Reading the computer's clipboard…")
  else say('The computer is not connected.')
})

el('clip-send').addEventListener('click', () => {
  const field = el('typing')
  const text = field.value
  if (!text) {
    say('Type something first.')
    return
  }
  if (!send({ t: 'clip', text })) {
    say('The computer is not connected.')
    return
  }
  field.value = ''
  say("Copied to the computer's clipboard.")
})

for (const button of document.querySelectorAll('.mod')) {
  button.addEventListener('click', () => {
    const name = button.dataset.mod
    if (mods.has(name)) mods.delete(name)
    else mods.add(name)
    renderMods()
  })
}

for (const button of document.querySelectorAll('[data-key]')) {
  button.addEventListener('click', () => send({ t: 'key', key: button.dataset.key }))
}

for (const button of document.querySelectorAll('[data-combo]')) {
  button.addEventListener('click', () => {
    const [key, modifier] = button.dataset.combo.split(':')
    send({ t: 'combo', key, modifiers: modifier ? [modifier] : [] })
  })
}

// The phone's own keyboard only comes up on a tap, never by itself, so the arrow is how it is asked
// for again after it has been put away. The field above it is where its finished words arrive.
el('raise-keys').addEventListener('click', () => {
  typing.focus()
  say('The phone keyboard types into the computer.')
})

// --- Media remote ----------------------------------------------------------------------------
//
// The media keys go out like any other key, through SendInput, so whichever player is in front
// answers them. Pause menu asks the launcher for its card by name; its round button sits to the
// left of the launcher key. The arrows and Enter are `data-key` buttons, wired with the
// keyboard's keys above.

for (const button of document.querySelectorAll('[data-media]')) {
  button.addEventListener('click', () => {
    if (send({ t: 'key', key: button.dataset.media })) say(button.getAttribute('aria-label') || 'Sent.')
    else say('The computer is not connected.')
  })
}

// What is playing: the title, the artist, the app and the picture the player offers. The phone asks
// every two seconds while this screen is open — the computer reads Windows' media session in the
// background and answers from what it last saw — and asks for the picture only when its key changes.
let nowTimer = null
let nowArtKey = ''
let nowReading = false

function renderNowPlaying(info) {
  const idle = !info || info.idle === true || !info.title
  const art = el('now-art')
  el('now-title').textContent = idle ? 'Nothing is playing' : info.title
  const under = idle ? '' : [info.artist, info.album && info.album !== info.title ? info.album : ''].filter(Boolean).join(' · ')
  el('now-artist').textContent = under
  const state = idle || !info.status || info.status === 'Playing' ? '' : info.status.toLowerCase()
  el('now-app').textContent = idle ? '' : [info.app, state].filter(Boolean).join(' · ')
  const key = idle ? '' : info.artKey || ''
  if (!key) {
    nowArtKey = ''
    art.hidden = true
    art.removeAttribute('src')
    return
  }
  if (key === nowArtKey) return
  nowArtKey = key
  art.alt = `Art for ${info.title}`
  art.src = `now-art?v=${key}`
  art.hidden = false
}

async function readNowPlaying() {
  if (nowReading) return
  nowReading = true
  try {
    const result = await call('now.playing')
    // A slow answer for a screen that has been left is dropped rather than drawn.
    if (result.ok && document.body.dataset.screen === 'media') renderNowPlaying(result.value)
  } finally {
    nowReading = false
  }
}

function startNowPlaying() {
  stopNowPlaying()
  readNowPlaying()
  nowTimer = setInterval(readNowPlaying, 2000)
}

function stopNowPlaying() {
  clearInterval(nowTimer)
  nowTimer = null
}

// A picture that has gone since the answer was made leaves the title on its own, not a broken image.
el('now-art').addEventListener('error', () => {
  el('now-art').hidden = true
})

if (el('pause-menu')) {
  el('pause-menu').addEventListener('click', async () => {
    const result = await call('menu.toggle')
    if (!result.ok) {
      say(result.error)
      return
    }
    say(result.value && result.value.open ? 'The pause menu is open.' : 'The pause menu is closed.')
  })
}

// --- Settings ------------------------------------------------------------------------------------
//
// The gear in the header opens this screen: the facts the phone holds — which computer, its
// address, the phone's own name and the state of the link.

function openSettings() {
  el('setting-host').textContent = el('title').textContent
  el('setting-address').textContent = location.host
  el('setting-phone').textContent = stored.name || deviceName()
  el('setting-state').textContent = el('state').textContent
  // A fresh visit starts with the nearby list closed.
  el('computer-list').hidden = true
  el('computer-list').textContent = ''
  el('computer-note').hidden = true
}

el('settings').addEventListener('click', () => pushScreen('settings'))

// The search button asks the Android app for the same UDP probe the app starts with, then lists
// every NetStar Launcher computer that answers. A tap on one opens its page in the app. A browser has no
// bridge to scan the network, so it says where the search lives.
async function searchComputers() {
  const button = el('find-computers')
  const list = el('computer-list')
  const line = el('computer-note')
  const native = window.NetStarRemote
  list.hidden = true
  list.textContent = ''
  if (!native || typeof native.findComputers !== 'function') {
    line.hidden = false
    line.textContent = 'The computer search is in the newest NetStar Remote Android app, not in a browser.'
    return
  }
  // The bridge call waits while the probe looks for answers, so the screen draws this line first.
  line.hidden = false
  line.textContent = 'Searching the Wi-Fi…'
  button.disabled = true
  await new Promise((resolve) => setTimeout(resolve, 40))
  let found = []
  try {
    found = JSON.parse(native.findComputers() || '[]')
  } catch {
    found = []
  }
  button.disabled = false
  if (!Array.isArray(found) || found.length === 0) {
    line.textContent = 'No computer answered. Keep this phone on the same Wi-Fi as NetStar Launcher.'
    return
  }
  line.hidden = true
  list.hidden = false
  renderRows(
    list,
    found.map((entry) => ({
      address: entry.address,
      label: entry.name || entry.address,
      detail: entry.address,
    })),
    (entry) => openComputer(entry.address, entry.label),
  )
}

function openComputer(address, name) {
  const native = window.NetStarRemote
  if (native && typeof native.openComputer === 'function') {
    const opened = native.openComputer(String(address || ''))
    if (opened !== false) {
      say(`Opening ${name || address}…`)
      return
    }
  }
  location.href = address
}

el('find-computers').addEventListener('click', searchComputers)

// --- Android apps ---------------------------------------------------------------------------------
//
// The Android app hands over its phone's apps — a name, a package and a small icon each — and
// starts the one tapped. A browser has no bridge, so the screen says where the list lives.

if (el('open-android')) el('open-android').addEventListener('click', () => pushScreen('android'))

// The button under the pad is the taskbar launcher button: it shows or hides the NetStar Launcher launcher.
el('launcher-key').addEventListener('click', async () => {
  const result = await call('launcher.toggle')
  if (!result.ok) say(result.error)
})

function openAndroidApps() {
  const grid = el('android-apps')
  const note = el('android-note')
  const bridge = window.NetStarRemote
  grid.textContent = ''
  if (!bridge || typeof bridge.listApps !== 'function') {
    note.hidden = false
    note.textContent = 'The phone\'s apps show in the newest NetStar Remote Android app, not in a browser.'
    return
  }
  let apps = []
  try {
    apps = JSON.parse(bridge.listApps() || '[]')
  } catch {
    apps = []
  }
  if (!Array.isArray(apps) || apps.length === 0) {
    note.hidden = false
    note.textContent = 'No Android app answered.'
    return
  }
  note.hidden = true
  for (const app of apps) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'tile app'
    button.setAttribute('role', 'listitem')
    if (app.icon) {
      const icon = document.createElement('img')
      icon.className = 'app-icon'
      icon.alt = ''
      icon.src = app.icon
      button.append(icon)
    }
    const name = document.createElement('span')
    name.className = 'tile-name'
    name.textContent = app.label || app.package || 'App'
    button.append(name)
    button.addEventListener('click', () => {
      const opened = typeof bridge.openApp === 'function' ? bridge.openApp(String(app.package || '')) : false
      if (opened === false) {
        note.hidden = false
        note.textContent = `${app.label || 'That app'} did not open.`
      }
    })
    grid.append(button)
  }
}

// --- What the phone says about itself -------------------------------------------------------

// Only the installed Android app has a native side; a browser forwards no notifications.
const bridge = window.NetStarRemote

/**
 * What this side can say about itself when it connects: whether an installed app is carrying the page
 * (a browser has no native half and cannot forward notifications) and whether Android has allowed
 * notification access. Settings → Devices on the computer repeats it, so a phone that is connected
 * but silent can be told apart from a phone that never arrives.
 */
function announcement() {
  const native = Boolean(bridge && typeof bridge.notificationsEnabled === 'function')
  if (!native) return { native: false, notifications: null }
  try {
    return { native: true, notifications: bridge.notificationsEnabled() === true }
  } catch {
    return { native: true, notifications: null }
  }
}

// --- Shelves: the top levels, their sorts, then their tiles --------------------------------------
//
// The launcher's shelf row is three steps deep, and the phone walks the same steps: the top levels in
// the order its tab row draws them (Applications, Extensions, Games, Hubs, Media, Shopping), the sorts
// of the level in view (Native and Web under Applications, Stores and Titles under Games), and the
// tiles of one sort. A level with a single list has no step of its own and opens its tiles straight
// away. A sort whose tiles carry platforms, as Titles does, draws that row above the grid, and the
// search field narrows what is already on the phone.

// What the shelves screen reads before the computer has answered, or while it cannot. The answer
// replaces this list on every visit: the computer knows the counts, the sorts and which levels its
// console view leaves to the desktop view, so nothing here needs to be kept in step by hand.
const FALLBACK_SHELVES = [
  { id: 'apps', label: 'Applications', chips: [] },
  { id: 'extensions', label: 'Extensions', chips: [] },
  { id: 'games', label: 'Games', chips: [] },
  { id: 'hubs', label: 'Hubs', chips: [] },
  { id: 'media', label: 'Media', chips: [] },
  { id: 'shopping', label: 'Shopping', chips: [] },
]

const CONSOLE_NOTE =
  'The computer is in the console view, so this shelf is for the desktop view. Open the desktop view on the computer to use it.'

let shelvesList = FALLBACK_SHELVES
let shelf = 'apps'
let chip = 'native'
let platform = ''
let tilesRequest = 0
let searchTimer = null

// The shelf in view, as the computer last described it.
function shelfEntry() {
  return shelvesList.find((entry) => entry.id === shelf) || shelvesList[0]
}

function shelfChips() {
  const entry = shelfEntry()
  return entry && Array.isArray(entry.chips) ? entry.chips : []
}

function shelfLabel() {
  const entry = shelfEntry()
  return entry ? entry.label : 'Shelves'
}

function chipLabel() {
  const sort = shelfChips().find((row) => row.id === chip)
  return sort ? sort.label : ''
}

// The two steps above the tiles are lists of rows, drawn the way the remotes are: one full-width row
// per thing, with its name and a short line under it.
function renderRows(box, entries, pick) {
  box.textContent = ''
  for (const entry of entries) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'remote'
    button.setAttribute('role', 'listitem')
    const text = document.createElement('span')
    text.className = 'remote-text'
    const name = document.createElement('strong')
    name.textContent = entry.label
    text.append(name)
    if (entry.detail) {
      const line = document.createElement('span')
      line.textContent = entry.detail
      text.append(line)
    }
    button.append(text)
    button.addEventListener('click', () => pick(entry))
    box.append(button)
  }
}

// The top levels, with the count the computer gave, and a word about one its console view leaves off.
function renderShelfList() {
  const entries = shelvesList.map((entry) => ({
    id: entry.id,
    label: entry.label,
    detail: entry.desktopOnly
      ? 'Off while the computer is in the console view'
      : entry.count
        ? entry.count === 1
          ? '1 item'
          : `${entry.count} items`
        : 'Empty',
  }))
  renderRows(el('shelf-list'), entries, (entry) => openShelf(entry.id))
}

function renderSortList() {
  el('sort-title').textContent = shelfLabel()
  const entries = shelfChips().map((entry) => ({ id: entry.id, label: entry.label }))
  renderRows(el('sort-list'), entries, (entry) => openSort(entry.id))
}

function openShelf(id) {
  shelf = id
  platform = ''
  el('tiles-search').value = ''
  const chips = shelfChips()
  chip = chips.length ? chips[0].id : ''
  pushScreen(chips.length > 1 ? 'sorts' : 'tiles')
}

function openSort(id) {
  chip = id
  platform = ''
  el('tiles-search').value = ''
  pushScreen('tiles')
}

function tilesNote(text) {
  const line = el('tiles-note')
  line.textContent = text
  line.hidden = !text
}

// The platforms of the sort in view, in the order the computer listed them. A sort without them, or
// with a single one, draws no row: there would be nothing to choose. The row is the banner of the
// screen and stays over the tiles while they scroll. A search lifts its marks rather than hiding it,
// because its answer comes from every platform at once.
function renderPlatforms(groups) {
  const box = el('platforms')
  if (!groups.some((row) => row.id === platform)) platform = groups.length ? groups[0].id : ''
  box.hidden = groups.length < 2
  box.textContent = ''
  for (const group of groups) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'chip'
    button.dataset.platform = group.id
    button.setAttribute('role', 'tab')
    button.textContent = group.label
    button.addEventListener('click', () => {
      // A tap on a platform leaves a search behind: the platform is what the person asked to see.
      el('tiles-search').value = ''
      platform = group.id
      loadTiles()
    })
    box.append(button)
  }
  markPlatforms(Boolean(el('tiles-search').value.trim()))
  // The row opens on its first chip, and the chip in view is brought into the row when it sits far
  // along it, so a shelf never opens with the row scrolled where the last one left it.
  box.scrollLeft = 0
  const on = box.querySelector('.chip.on')
  if (on && on.offsetLeft + on.offsetWidth > box.clientWidth) box.scrollLeft = on.offsetLeft - 8
}

function markPlatforms(searching) {
  for (const tab of el('platforms').querySelectorAll('.chip')) {
    const on = !searching && tab.dataset.platform === platform
    tab.classList.toggle('on', on)
    tab.setAttribute('aria-selected', on ? 'true' : 'false')
  }
}

// The platform the row has marked, as it reads.
function markedPlatform() {
  const on = el('platforms').querySelector('.chip.on')
  return on ? on.textContent.trim() : ''
}

// The heading of the tiles screen: the level, the sort, and the platform in view. A search covers
// every platform, so there it names the search instead.
function tilesHeading() {
  const sort = chipLabel()
  const head = sort ? `${shelfLabel()} · ${sort}` : shelfLabel()
  const query = el('tiles-search').value.trim()
  if (query) return `${head} · “${query}”`
  // A shelf whose groups are its own sorts — Shopping's types — would say the same word twice.
  const chosen = markedPlatform()
  return chosen && chosen !== sort ? `${head} · ${chosen}` : head
}

function renderTiles(tiles) {
  const grid = el('tiles-grid')
  const searching = Boolean(el('tiles-search').value.trim())
  grid.textContent = ''
  for (const tile of tiles) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'tile'
    button.setAttribute('role', 'listitem')
    const name = document.createElement('span')
    name.className = 'tile-name'
    name.textContent = tile.name || 'Untitled'
    button.append(name)
    // The second line says what the tile is: a platform, a host, a program's folder. Under a platform
    // row it would repeat the name already pressed, so a tile of that platform leaves it off.
    if (tile.detail && (searching || el('platforms').hidden || tile.group !== platform)) {
      const detail = document.createElement('span')
      detail.className = 'tile-detail'
      detail.textContent = tile.detail
      button.append(detail)
    }
    button.addEventListener('click', () => launchTile(tile))
    grid.append(button)
  }
}

async function launchTile(tile) {
  tilesNote(`Starting ${tile.name}…`)
  const result = await call('library.launch', shelf, chip, tile.id)
  if (!result.ok) {
    tilesNote(result.error)
    return
  }
  const answer = result.value || {}
  tilesNote(answer.ok === false ? answer.error || `${tile.name} did not start.` : `Launched ${tile.name}`)
}

// What the computer answered for the sort in view: its platforms, and the tiles of the platform in
// view, or of a search that was made across all of them.
function showTiles(answer) {
  const groups = Array.isArray(answer.groups) ? answer.groups : []
  const tiles = Array.isArray(answer.tiles) ? answer.tiles : []
  const searched = el('tiles-search').value.trim()
  // The computer says which group it answered with, so the row marks that one. Without it the row
  // would mark the first group while the tiles below were another one's.
  if (answer.group) platform = String(answer.group)
  renderPlatforms(groups)
  renderTiles(tiles)
  el('tiles-title').textContent = tilesHeading()
  if (tiles.length > 0) tilesNote('')
  else tilesNote(searched ? `Nothing here matches “${searched}”.` : 'Nothing on this shelf yet.')
}

async function loadTiles() {
  const entry = shelfEntry()
  const query = el('tiles-search').value.trim()
  // Another group or another search is another list, so it opens at its top too.
  const view = el('tiles-grid').closest('.screen')
  if (view) view.scrollTop = 0
  el('tiles-title').textContent = chipLabel() ? `${shelfLabel()} · ${chipLabel()}` : shelfLabel()
  // A shelf the computer's console view leaves to the desktop view is not asked for at all: the phone
  // says why it is empty instead of showing tiles that would be refused.
  if (entry && entry.desktopOnly) {
    ++tilesRequest
    el('tiles-grid').textContent = ''
    el('platforms').hidden = true
    tilesNote(CONSOLE_NOTE)
    return
  }
  const request = ++tilesRequest
  tilesNote('Loading…')
  el('tiles-grid').textContent = ''
  // The computer narrows the list, because a sort can hold thousands of titles: one platform, or the
  // matches of a search that spans them all.
  const result = await call('library.tiles', shelf, chip, query ? '' : platform, query)
  if (request !== tilesRequest) return
  if (!result.ok) {
    tilesNote(result.error)
    return
  }
  showTiles(result.value || {})
}

// The shelves are read again on every visit: the computer may have changed its view since the last
// one, and that changes which levels are off.
async function refreshShelves() {
  const result = await call('library.shelves')
  if (!result.ok || !Array.isArray(result.value) || result.value.length === 0) return
  shelvesList = result.value
  // The level or the sort the phone was on may be gone from the answer, so both are checked.
  if (!shelvesList.some((entry) => entry.id === shelf)) shelf = shelvesList[0].id
  const chips = shelfChips()
  if (!chips.some((entry) => entry.id === chip)) chip = chips.length ? chips[0].id : ''
}

async function openShelves() {
  await refreshShelves()
  renderShelfList()
}

async function openTiles() {
  await refreshShelves()
  el('tiles-search').value = ''
  platform = ''
  await loadTiles()
}

// A pause of a fifth of a second sends one ask per word rather than one per letter.
el('tiles-search').addEventListener('input', () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => loadTiles(), 220)
})

// --- The rest of the phone app -----------------------------------------------------------------

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    // A finger that goes away with the page is not still dragging: let go before the socket does.
    releaseGesture()
    pointers.clear()
    return
  }
  if (!socket || socket.readyState > WebSocket.OPEN) connect()
})

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {})
  })
}

// --- The computer's theme --------------------------------------------------------------------
//
// The phone wears the computer's colour, so the two look like one thing. The theme is served as
// plain JSON at /theme.json, before pairing on purpose: a colour is no secret, and a phone that
// waited for a pairing would flash its own blue first. Every value is checked here, so a missing
// file, an empty answer or a field that is not a colour leaves the phone as it was.

const HEX = /^#[0-9a-f]{6}$/i
const FONT_STACKS = {
  gaming: '"Bahnschrift", "Segoe UI Variable Display", system-ui, "Roboto Condensed", sans-serif',
  clean: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, "Cascadia Mono", "Consolas", monospace',
}

function shadeOf(colour, towards, amount) {
  const from = parseInt(colour.slice(1), 16)
  const to = parseInt(towards.slice(1), 16)
  const blend = (a, b) => Math.round(a + (b - a) * amount)
  const parts = [
    blend((from >> 16) & 255, (to >> 16) & 255),
    blend((from >> 8) & 255, (to >> 8) & 255),
    blend(from & 255, to & 255),
  ]
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`
}

function applyTheme(theme) {
  const source = theme && typeof theme === 'object' ? theme : {}
  // The palette is the colour the person picked; the accent is what an older setting held.
  const colour = HEX.test(String(source.palette || ''))
    ? String(source.palette)
    : HEX.test(String(source.accent || ''))
      ? String(source.accent)
      : ''
  const root = document.documentElement.style
  if (colour) {
    const value = parseInt(colour.slice(1), 16)
    const r = (value >> 16) & 255
    const g = (value >> 8) & 255
    const b = value & 255
    root.setProperty('--accent', colour)
    root.setProperty('--shade-400', colour)
    root.setProperty('--shade-300', shadeOf(colour, '#ffffff', 0.35))
    root.setProperty('--shade-200', shadeOf(colour, '#ffffff', 0.6))
    root.setProperty('--shade-100', shadeOf(colour, '#ffffff', 0.82))
    root.setProperty('--shade-500', shadeOf(colour, '#000000', 0.35))
    root.setProperty('--shade-600', shadeOf(colour, '#000000', 0.6))
    root.setProperty('--accent-soft', `rgb(${r} ${g} ${b} / 0.10)`)
    root.setProperty('--accent-line', `rgb(${r} ${g} ${b} / 0.45)`)
    root.setProperty('--accent-glow', `rgb(${r} ${g} ${b} / 0.8)`)
    // A pale accent needs dark text on it, a deep one white, so a button stays readable.
    root.setProperty('--accent-ink', 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#08131a' : '#ffffff')
  }
  const font = FONT_STACKS[String(source.font || '').toLowerCase()]
  if (font) root.setProperty('--font-stack', font)
}

function phonePalette() {
  const bridge = window.NetStarRemote
  if (!bridge || typeof bridge.getPalette !== 'function') return ''
  try {
    const value = String(bridge.getPalette() || '')
    return HEX.test(value) ? value.toLowerCase() : ''
  } catch {
    return ''
  }
}

function applyPhoneTheme() {
  const palette = phonePalette()
  if (!palette) return false
  applyTheme({ palette })
  return true
}

function applyCurrentTheme() {
  if (!applyPhoneTheme()) loadTheme()
}

window.netstarRemoteApplyTheme = applyCurrentTheme

async function loadTheme() {
  if (applyPhoneTheme()) return
  try {
    const answer = await fetch('theme.json', { cache: 'no-store' })
    if (answer.ok) applyTheme(await answer.json())
  } catch {
    // A computer that does not answer its theme leaves the phone wearing its own colours.
  }
}

loadTheme()
// Navigation shows from the start: the remote is the whole app, with no connect screen.
showScreen('media')
connect()
