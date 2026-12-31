'use strict'

const api = window.netstarBar
const itemsEl = document.getElementById('items')
const launcherButton = document.getElementById('launcher')
const launcherGlyph = document.getElementById('launcher-glyph')
const launcherImage = document.getElementById('launcher-image')
const volumeButton = document.getElementById('volume')
const volumeIcon = document.getElementById('volume-icon')
const batteryButton = document.getElementById('battery')
const batteryIcon = document.getElementById('battery-icon')
const batteryLevel = document.getElementById('battery-level')
const wifiButton = document.getElementById('wifi')
const wifiIcon = document.getElementById('wifi-icon')
const bluetoothButton = document.getElementById('bluetooth')
const bluetoothIcon = document.getElementById('bluetooth-icon')
const notificationsButton = document.getElementById('notifications')
const notificationsBadge = document.getElementById('notifications-badge')
const clockEl = document.getElementById('bar-clock')
const navBack = document.getElementById('nav-back')
const navForward = document.getElementById('nav-forward')

// Start 7 draws the bar at a smaller height and sends the fraction it uses, so the page is scaled
// by that same number: the strip stays compact and its buttons keep working where they are, and the
// one fraction lives in the shell rather than being written out again here.
if (api && typeof api.onCompact === 'function') {
  api.onCompact((scale) => {
    document.body.style.zoom = String(scale > 0 ? scale : 1)
  })
}

let prefs = {}
let volume = { level: 0, mute: false }
let batteryState = null
let volumeBusyUntil = 0
let volumeWheelTimer = null
let statusPaused = false
let activeStatus = ''

// Every button is kept and updated in place. Rebuilding the strip would decode every icon again and
// make it blink, so a payload only ever changes what actually differs.
//
// Each button owns an image and an initial side by side; exactly one of them is shown, so switching
// between them never touches the DOM's structure.
const entries = new Map() // key -> { button, label, img, letter, count, icon }

function initialOf(title) {
  return (String(title || '').trim().charAt(0) || '?').toUpperCase()
}

// NetStar Shell's start button swaps between a curated Material glyph and a custom image. An image
// wins when one is saved; otherwise the chosen glyph is shown.
function applyLauncher() {
  const image = typeof prefs.startIconImage === 'string' ? prefs.startIconImage : ''
  launcherImage.hidden = !image
  launcherGlyph.hidden = Boolean(image)
  if (image) {
    if (launcherImage.getAttribute('src') !== image) launcherImage.setAttribute('src', image)
  } else {
    const glyph = String(prefs.startIcon || 'grid_view')
    if (launcherGlyph.textContent !== glyph) launcherGlyph.textContent = glyph
  }
}

function applyNetwork(payload) {
  const wifi = payload && payload.wifi
  const bluetooth = payload && payload.bluetooth
  const wifiOn = Boolean(wifi && wifi.connected)
  wifiIcon.textContent = wifiOn ? 'wifi' : 'wifi_off'
  wifiButton.classList.toggle('on', wifiOn)
  const wifiTitle = wifiOn
    ? `Wi-Fi: ${wifi.ssid}${wifi.signal !== null ? ` · ${wifi.signal}%` : ''} — click for quick controls, right-click for options`
    : wifi && wifi.available
      ? 'Wi-Fi: not connected — click for quick controls, right-click for options'
      : 'Wi-Fi: no adapter'
  wifiButton.setAttribute('aria-label', wifiTitle)
  wifiButton.setAttribute('aria-pressed', String(wifiOn))

  const bluetoothOn = Boolean(bluetooth && bluetooth.on)
  const bluetoothCount = bluetooth && Array.isArray(bluetooth.devices) ? bluetooth.devices.length : 0
  bluetoothIcon.textContent = bluetoothOn ? 'bluetooth' : 'bluetooth_disabled'
  bluetoothButton.classList.toggle('on', bluetoothOn)
  const bluetoothTitle =
    !bluetooth || !bluetooth.available
      ? 'Bluetooth: no hardware'
      : bluetoothOn
        ? `Bluetooth: on${bluetoothCount ? ` · ${bluetoothCount} device${bluetoothCount === 1 ? '' : 's'}` : ''} — click for quick controls, right-click for options`
        : 'Bluetooth: off — click for quick controls, right-click for options'
  bluetoothButton.setAttribute('aria-label', bluetoothTitle)
  bluetoothButton.setAttribute('aria-pressed', String(bluetoothOn))
}

async function refreshNetwork() {
  if (statusPaused || !api || typeof api.network !== 'function') return
  try {
    applyNetwork(await api.network())
  } catch {
    // the status buttons simply keep their last state
  }
}

// The speaker follows the default output device. It opens the Audio settings pane like the other
// status buttons, while the wheel is a quick volume control and a right click toggles mute.
function renderVolume(error = '') {
  const level = Math.max(0, Math.min(1, Number(volume.level) || 0))
  const muted = Boolean(volume.mute) || level <= 0
  volumeIcon.textContent = muted ? 'volume_off' : level < 0.5 ? 'volume_down' : 'volume_up'
  volumeButton.classList.toggle('on', !muted)
  const title = error
    ? `Volume: ${error}`
    : muted
      ? 'Volume: muted — click for quick controls, scroll to adjust, right-click to unmute'
      : `Volume: ${Math.round(level * 100)}% — click for quick controls, scroll to adjust, right-click to mute`
  if (volumeButton.getAttribute('aria-label') !== title) volumeButton.setAttribute('aria-label', title)
  volumeButton.setAttribute('aria-pressed', String(muted))
}

async function refreshVolume(force = false) {
  if (!force && (statusPaused || Date.now() < volumeBusyUntil)) return
  if (!api || typeof api.audioLevel !== 'function') return
  try {
    const result = await api.audioLevel()
    if (result && result.ok) {
      volume = { level: Number(result.level) || 0, mute: Boolean(result.mute) }
      renderVolume()
    } else if (result && result.error) {
      renderVolume(result.error)
    }
  } catch {
    // keep the last known volume
  }
}

// The battery sits between the speaker and Wi-Fi. Windows' own meter is part of the taskbar, which
// NetStar Shell hides while it runs, so this is the one battery on screen: a glyph that fills with the
// charge and the percentage beside it. A machine with no battery at all shows no button, the way
// Windows leaves the meter off a desktop.
function batteryGlyph(percent) {
  if (percent >= 100) return 'battery_full'
  const step = Math.max(0, Math.min(6, Math.floor((percent / 100) * 7)))
  return `battery_${step}_bar`
}

function renderBattery(state = batteryState) {
  batteryState = state
  if (!state || !state.present) {
    batteryButton.hidden = true
    return
  }
  batteryButton.hidden = false
  const percent =
    state.percent === null || state.percent === undefined
      ? null
      : Math.max(0, Math.min(100, Math.round(state.percent)))
  const low = percent !== null && percent <= 20 && !state.charging
  batteryIcon.textContent = state.charging
    ? 'battery_charging_full'
    : percent === null
      ? 'battery_unknown'
      : batteryGlyph(percent)
  batteryLevel.textContent = percent === null ? '' : `${percent}%`
  batteryButton.classList.toggle('on', Boolean(state.charging))
  batteryButton.classList.toggle('low', low)
  const minutes = Number(state.minutes)
  // Under an hour the hours are noise, so it reads "47m left" rather than "0h 47m left".
  const left =
    Number.isFinite(minutes) && minutes > 0
      ? minutes >= 60
        ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
        : `${minutes}m`
      : ''
  const countdown = left ? ` — ${left} ${state.charging ? 'until full' : 'left'}` : ''
  const title =
    percent === null
      ? `Battery: ${state.ac ? 'on AC power' : 'charge unknown'} — click for power settings`
      : `Battery: ${percent}%${state.charging ? ', charging' : low ? ', low' : ''}${countdown || (state.ac ? ' — on AC power' : '')} — click for power settings`
  batteryButton.setAttribute('aria-label', title)
  batteryButton.removeAttribute('title')
  batteryButton.setAttribute('aria-pressed', String(Boolean(state.charging)))
}

async function refreshBattery() {
  if (!api || typeof api.battery !== 'function') return
  try {
    renderBattery(await api.battery())
  } catch {
    // the last reading stands until the next poll
  }
}

function queueVolume(level) {
  volume = { level: Math.max(0, Math.min(1, level)), mute: false }
  volumeBusyUntil = Date.now() + 500
  renderVolume()
  clearTimeout(volumeWheelTimer)
  volumeWheelTimer = setTimeout(async () => {
    volumeWheelTimer = null
    if (!api || typeof api.setAudioVolume !== 'function') return
    try {
      await api.setAudioVolume(volume.level)
      // A volume change while muted should also make the sound audible again.
      if (typeof api.setAudioMute === 'function') await api.setAudioMute(false)
      volumeBusyUntil = Date.now() + 200
      await refreshVolume(true)
    } catch {
      await refreshVolume(true)
    }
  }, 120)
}

async function toggleMute() {
  volume = { ...volume, mute: !volume.mute }
  volumeBusyUntil = Date.now() + 500
  renderVolume()
  if (!api || typeof api.setAudioMute !== 'function') return
  try {
    await api.setAudioMute(volume.mute)
    volumeBusyUntil = Date.now() + 200
    await refreshVolume(true)
  } catch {
    await refreshVolume(true)
  }
}

function tickClock() {
  clockEl.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

launcherButton.addEventListener('click', () => {
  if (api && typeof api.launcher === 'function') api.launcher()
})

const statusButtons = {
  audio: volumeButton,
  wifi: wifiButton,
  bluetooth: bluetoothButton,
  notifications: notificationsButton,
}

function applyStatusActive(kind) {
  activeStatus = String(kind || '')
  for (const [name, button] of Object.entries(statusButtons)) {
    const active = name === activeStatus
    button.classList.toggle('active', active)
    button.setAttribute('aria-expanded', String(active))
  }
}

function applyStatusPaused(paused) {
  statusPaused = Boolean(paused)
  if (!statusPaused) {
    refreshNetwork()
    refreshVolume(true)
  }
}

volumeButton.addEventListener('click', () => {
  if (api && typeof api.statusPanel === 'function') api.statusPanel('audio')
})
volumeButton.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  toggleMute()
})
volumeButton.addEventListener(
  'wheel',
  (event) => {
    const direction = Math.sign(Number(event.deltaY) || 0)
    if (!direction) return
    event.preventDefault()
    queueVolume(volume.level - direction * 0.05)
  },
  { passive: false },
)

wifiButton.addEventListener('click', () => {
  if (api && typeof api.statusPanel === 'function') api.statusPanel('wifi')
})
// A native menu opens at the pointer unless it is told where to go; the button's own corner is
// passed so the menu opens by the control that was right-clicked, wherever the pointer sits.
function menuPoint(button) {
  const rect = button.getBoundingClientRect()
  return { x: Math.round(window.screenX + rect.left), y: Math.round(window.screenY + rect.top) }
}

wifiButton.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  if (api && typeof api.statusMenu === 'function') api.statusMenu('wifi', menuPoint(wifiButton))
})
batteryButton.addEventListener('click', () => {
  if (api && typeof api.settings === 'function') api.settings('power')
})
bluetoothButton.addEventListener('click', () => {
  if (api && typeof api.statusPanel === 'function') api.statusPanel('bluetooth')
})
bluetoothButton.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  if (api && typeof api.statusMenu === 'function') api.statusMenu('bluetooth', menuPoint(bluetoothButton))
})
notificationsButton.addEventListener('click', () => {
  if (api && typeof api.statusPanel === 'function') api.statusPanel('notifications')
})

// The notifications button wears the count of what has arrived since the list was last opened.
// The main process owns that list, so the badge rides in with the window buttons.
function applyNotifications(state) {
  const unread = Math.max(0, Number(state && state.unread) || 0)
  notificationsBadge.hidden = unread === 0
  notificationsBadge.textContent = unread > 9 ? '9+' : String(unread)
  const label = unread ? `${unread} new notification${unread === 1 ? '' : 's'}` : 'Notifications'
  notificationsButton.setAttribute('aria-label', label)
}

tickClock()
setInterval(tickClock, 1000)
refreshNetwork()
setInterval(() => {
  if (!statusPaused) refreshNetwork()
}, 30000)
renderVolume()
refreshVolume()
setInterval(() => {
  if (!statusPaused) refreshVolume()
}, 2000)
// A laptop's charge moves slowly, so this asks less often than the speaker does; the reading is a
// single IOCTL, which is why it can be asked at all from a bar that is only visible some of the time.
refreshBattery()
setInterval(refreshBattery, 20000)

// A program NetStar Shell ships draws its Material glyph here too, with no picture or initial behind it:
// the button and the program's tile then wear the same mark.
function setIcon(entry, item) {
  const glyph = String(item.glyph || '')
  const next = glyph ? '' : String(item.icon || '')
  if (next !== entry.icon || glyph !== entry.glyph) {
    entry.icon = next
    entry.glyph = glyph
    if (next && entry.img.getAttribute('src') !== next) entry.img.setAttribute('src', next)
    if (glyph && entry.glyphEl.textContent !== glyph) entry.glyphEl.textContent = glyph
    entry.img.hidden = !next
    entry.glyphEl.hidden = !glyph
    entry.letter.hidden = Boolean(next || glyph)
  }
  if (!next && !glyph) {
    const text = initialOf(item.title)
    if (entry.letter.textContent !== text) entry.letter.textContent = text
  }
}

function createEntry(item) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'bar-item'
  // Left click: maximise, or minimise when that app already has the foreground.
  button.addEventListener('click', () => {
    if (api) api.press(item.key)
  })
  // Right click: ask before closing. A grouped button closes one window per click.
  button.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    if (api) api.close(item.key)
  })

  const img = document.createElement('img')
  img.className = 'bar-icon'
  img.alt = ''
  img.hidden = true

  const glyphEl = document.createElement('span')
  glyphEl.className = 'bar-glyph icon'
  glyphEl.hidden = true

  const letter = document.createElement('span')
  letter.className = 'bar-letter'
  letter.hidden = true

  const label = document.createElement('span')
  label.className = 'bar-title'
  label.textContent = item.title

  button.append(img, glyphEl, letter, label)
  // Nothing is known about the picture yet, so the first update always sets it.
  const entry = { button, label, img, glyphEl, letter, count: null, icon: null, glyph: null }
  setIcon(entry, item)
  return entry
}

function updateEntry(entry, item) {
  const className = item.active ? 'bar-item active' : 'bar-item'
  if (entry.button.className !== className) entry.button.className = className

  if (entry.label.textContent !== item.title) entry.label.textContent = item.title

  if (item.count > 1) {
    if (!entry.count) {
      entry.count = document.createElement('span')
      entry.count.className = 'bar-count'
      entry.button.append(entry.count)
    }
    const text = String(item.count)
    if (entry.count.textContent !== text) entry.count.textContent = text
  } else if (entry.count) {
    entry.count.remove()
    entry.count = null
  }

  setIcon(entry, item)
}

navBack.addEventListener('click', () => {
  if (api && typeof api.navBack === 'function') api.navBack()
})

navForward.addEventListener('click', () => {
  if (api && typeof api.navForward === 'function') api.navForward()
})

function apply(items) {
  const seen = new Set()
  for (const item of items) {
    seen.add(item.key)
    let entry = entries.get(item.key)
    if (!entry) {
      entry = createEntry(item)
      entries.set(item.key, entry)
      // A new app joins at the end and keeps its place. The list arrives in z-order, so following it
      // moved the buttons under the pointer whenever a window was raised — a click could land on a
      // different app than the one the user aimed at.
      itemsEl.append(entry.button)
    }
    updateEntry(entry, item)
  }
  for (const [key, entry] of entries) {
    if (seen.has(key)) continue
    entry.button.remove()
    entries.delete(key)
  }
}

// The bar's active window uses the same accent as the launcher's selection, and the start button
// follows the icon choice saved in Settings.
function applyPrefs(next) {
  prefs = { ...prefs, ...(next || {}) }
  applyLauncher()
  if (typeof window.applyNetStarTheme === 'function') window.applyNetStarTheme(prefs)
}

if (api) {
  if (api.prefs) api.prefs().then(applyPrefs).catch(() => applyPrefs({}))
  if (api.onPrefs) api.onPrefs(applyPrefs)
  if (api.onStatusActive) api.onStatusActive(applyStatusActive)
  if (api.onStatusPaused) api.onStatusPaused(applyStatusPaused)
  api.onWindows((payload) => {
    apply(Array.isArray(payload && payload.items) ? payload.items : [])
    applyNotifications(payload && payload.notifications)
  })
}
