'use strict'

const api = window.netstar
const panelInfo = {
  audio: { title: 'Audio', icon: 'volume_up' },
  wifi: { title: 'Wi-Fi', icon: 'wifi' },
  bluetooth: { title: 'Bluetooth', icon: 'bluetooth' },
  notifications: { title: 'Notifications', icon: 'notifications' },
}
const requestedPanel = new URLSearchParams(location.search).get('panel')
const panel = panelInfo[requestedPanel] ? requestedPanel : 'audio'

const statusTitle = document.getElementById('status-title')
const statusIcon = document.getElementById('status-icon')
const statusClose = document.getElementById('status-close')
const openSettings = document.getElementById('open-settings')
const audioPane = document.getElementById('audio-pane')
const wifiPane = document.getElementById('wifi-pane')
const bluetoothPane = document.getElementById('bluetooth-pane')
const audioStatus = document.getElementById('audio-status')
const audioVolume = document.getElementById('audio-volume')
const audioLevel = document.getElementById('audio-level')
const audioMute = document.getElementById('audio-mute')
const audioDevice = document.getElementById('audio-device')
const audioDevices = document.getElementById('audio-devices')
const wifiStatus = document.getElementById('wifi-status')
const wifiRadio = document.getElementById('wifi-radio')
const wifiScan = document.getElementById('wifi-scan')
const wifiNote = document.getElementById('wifi-note')
const wifiList = document.getElementById('wifi-list')
const wifiPassword = document.getElementById('wifi-password')
const wifiPasswordTitle = document.getElementById('wifi-password-title')
const wifiPasswordInput = document.getElementById('wifi-password-input')
const wifiPasswordConnect = document.getElementById('wifi-password-connect')
const wifiPasswordCancel = document.getElementById('wifi-password-cancel')
const wifiPasswordError = document.getElementById('wifi-password-error')
const bluetoothStatus = document.getElementById('bluetooth-status')
const bluetoothRadio = document.getElementById('bluetooth-radio')
const bluetoothScan = document.getElementById('bluetooth-scan')
const bluetoothNote = document.getElementById('bluetooth-note')
const bluetoothList = document.getElementById('bluetooth-list')
const notificationsPane = document.getElementById('notifications-pane')
const notificationsList = document.getElementById('notifications-list')
const notificationsCount = document.getElementById('notifications-count')
const notificationsEmpty = document.getElementById('notifications-empty')
const notificationsClear = document.getElementById('notifications-clear')
const noticeSummary = notificationsPane.querySelector('.notice-summary')
const noticeDetail = document.getElementById('notice-detail')
const noticeDetailBack = document.getElementById('notice-detail-back')
const noticeDetailIcon = document.getElementById('notice-detail-icon')
const noticeDetailTitle = document.getElementById('notice-detail-title')
const noticeDetailMeta = document.getElementById('notice-detail-meta')
const noticeDetailText = document.getElementById('notice-detail-text')
const noticeDetailNote = document.getElementById('notice-detail-note')
const noticeDetailDismiss = document.getElementById('notice-detail-dismiss')
const noticeReply = document.getElementById('notice-reply')
const noticeReplyInput = document.getElementById('notice-reply-input')
const noticeReplySend = document.getElementById('notice-reply-send')

let audioState = { output: { devices: [], level: 0, mute: false } }
let wifiState = {}
let pendingWifi = null
let wifiScanning = false
let bluetoothState = {}
let bluetoothScanning = false
let statusVisible = false

function icon(name) {
  const span = document.createElement('span')
  span.className = 'icon'
  span.setAttribute('aria-hidden', 'true')
  span.textContent = name
  return span
}

function setPill(element, text, online = false) {
  element.textContent = text
  element.classList.toggle('online', Boolean(online))
}

function addDeviceRow(list, glyph, name, meta, action) {
  const row = document.createElement('div')
  row.className = 'device-row'
  row.append(icon(glyph))

  const title = document.createElement('span')
  title.className = 'device-name'
  title.textContent = name
  row.append(title)

  if (meta) {
    const detail = document.createElement('span')
    detail.className = 'device-meta'
    detail.textContent = meta
    row.append(detail)
  }
  if (action) row.append(action)
  list.append(row)
}

function smallButton(label, onClick, primary = false) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = primary ? 'status-button primary' : 'status-button'
  button.textContent = label
  button.addEventListener('click', onClick)
  return button
}

/* ---------------------------------------------------------------- audio */

function renderAudio(result) {
  if (!result || !result.ok) {
    setPill(audioStatus, 'Unavailable')
    return
  }
  audioState = result
  const output = result.output || { devices: [], level: 0, mute: false }
  const devices = Array.isArray(output.devices) ? output.devices : []
  const current = devices.find((device) => device.default)
  setPill(audioStatus, current ? current.name : 'No default output', Boolean(current))
  const level = Math.round((Number(output.level) || 0) * 100)
  audioVolume.value = String(level)
  audioLevel.textContent = `${level}%`
  audioVolume.disabled = !current
  audioMute.disabled = !current
  audioMute.textContent = output.mute ? 'Unmute' : 'Mute'
  audioDevice.textContent = output.mute ? 'Muted' : ''

  audioDevices.textContent = ''
  for (const device of devices) {
    const use = device.default
      ? null
      : smallButton('Use', async () => {
          const changed = await api.setAudioDefault(0, device.id)
          if (changed && changed.status) renderAudio(changed.status)
          else await refreshAudio()
        })
    addDeviceRow(audioDevices, device.default ? 'speaker' : 'audio_file', device.name, device.default ? 'Default' : '', use)
  }
}

async function refreshAudio() {
  if (!api || typeof api.audioStatus !== 'function') return
  try {
    renderAudio(await api.audioStatus())
  } catch {
    setPill(audioStatus, 'Unavailable')
  }
}

audioVolume.addEventListener('input', () => {
  audioLevel.textContent = `${audioVolume.value}%`
})
audioVolume.addEventListener('change', async () => {
  if (!api || typeof api.setAudioVolume !== 'function') return
  await api.setAudioVolume(0, Number(audioVolume.value) / 100)
  await refreshAudio()
})
audioMute.addEventListener('click', async () => {
  if (!api || typeof api.setAudioMute !== 'function') return
  const output = audioState.output || { mute: false }
  await api.setAudioMute(0, !output.mute)
  await refreshAudio()
})

/* ---------------------------------------------------------------- Wi-Fi */

function closeWifiPassword() {
  pendingWifi = null
  wifiPassword.hidden = true
  wifiPasswordInput.value = ''
  wifiPasswordError.hidden = true
  wifiPasswordError.textContent = ''
}

function openWifiPassword(network) {
  pendingWifi = network
  wifiPasswordTitle.textContent = `Password for ${network.ssid}`
  wifiPasswordInput.value = ''
  wifiPasswordError.hidden = true
  wifiPassword.hidden = false
  wifiPasswordInput.focus()
}

function renderWifi(wifi) {
  wifiState = wifi || {}
  const available = Boolean(wifiState.available)
  const radioOn = Boolean(wifiState.radioOn)
  const connected = Boolean(wifiState.connected)
  const supported = wifiState.radioSupported !== false
  const signal = wifiState.signal === null || wifiState.signal === undefined ? '' : ` · ${wifiState.signal}%`
  wifiRadio.checked = radioOn
  wifiRadio.disabled = !available || !supported
  setPill(
    wifiStatus,
    !available ? 'No adapter' : !radioOn ? 'Radio off' : connected ? `${wifiState.ssid}${signal}` : 'Not connected',
    connected,
  )
  wifiScan.disabled = !available || !radioOn || !supported || wifiScanning
  if (!available) wifiNote.textContent = 'No wireless adapter was found.'
  else if (!radioOn) wifiNote.textContent = 'Turn the radio on to scan.'
}

function renderWifiNetworks(networks) {
  wifiList.textContent = ''
  const list = Array.isArray(networks) ? networks : []
  if (!list.length) return
  for (const network of list) {
    const action = network.connected
      ? null
      : smallButton(
          network.saved || !network.secured ? 'Connect' : 'Join',
          () => connectNetwork(network),
          true,
        )
    const meta = network.connected
      ? 'Connected'
      : [
          network.saved ? 'Saved' : network.secured ? 'Secured' : 'Open',
          network.signal === null || network.signal === undefined ? '' : `${network.signal}%`,
        ]
          .filter(Boolean)
          .join(' · ')
    addDeviceRow(wifiList, network.secured ? 'lock' : 'wifi', network.ssid, meta, action)
  }
}

async function scanNetworks() {
  if (!api || typeof api.scanWifi !== 'function' || wifiScanning) return
  wifiScanning = true
  wifiScan.disabled = true
  wifiNote.textContent = 'Scanning…'
  try {
    const result = await api.scanWifi()
    if (result && result.wifi) renderWifi(result.wifi)
    renderWifiNetworks(result && result.networks)
    if (result && result.error) wifiNote.textContent = result.error
    else {
      const count = result && Array.isArray(result.networks) ? result.networks.length : 0
      wifiNote.textContent = count ? `${count} network${count === 1 ? '' : 's'}` : 'No networks found.'
    }
  } catch {
    wifiNote.textContent = 'Windows could not scan for networks.'
  } finally {
    wifiScanning = false
    wifiScan.disabled = !wifiState.available || !wifiState.radioOn || wifiState.radioSupported === false
  }
}

async function refreshWifi(scan = false) {
  if (!api || typeof api.wifiStatus !== 'function') return
  try {
    const status = await api.wifiStatus()
    renderWifi(status)
    if (scan && status && status.radioOn) await scanNetworks()
  } catch {
    setPill(wifiStatus, 'Unavailable')
  }
}

async function connectNetwork(network, password = '') {
  if (!api || typeof api.connectWifi !== 'function') return
  if (network.secured && !network.saved && !password) {
    openWifiPassword(network)
    return
  }
  wifiNote.textContent = `Connecting to ${network.ssid}…`
  try {
    const result = await api.connectWifi({ ...network, password })
    if (result && result.status) renderWifi(result.status)
    if (result && result.ok) {
      closeWifiPassword()
      await scanNetworks()
      wifiNote.textContent = `Connected to ${network.ssid}.`
    } else if (result && result.needsPassword) {
      openWifiPassword(network)
    } else {
      wifiNote.textContent = (result && result.error) || 'Windows could not connect.'
      if (!wifiPassword.hidden) {
        wifiPasswordError.textContent = wifiNote.textContent
        wifiPasswordError.hidden = false
      }
    }
  } catch {
    wifiNote.textContent = 'Windows could not connect.'
  }
}

wifiRadio.addEventListener('change', async () => {
  if (!api || typeof api.setWifiRadio !== 'function') return
  wifiRadio.disabled = true
  const on = wifiRadio.checked
  wifiNote.textContent = on ? 'Turning Wi-Fi on…' : 'Turning Wi-Fi off…'
  try {
    const result = await api.setWifiRadio(on)
    if (result && result.status) renderWifi(result.status)
    if (!result || !result.ok) wifiNote.textContent = (result && result.error) || 'Windows rejected that change.'
    else if (on) await scanNetworks()
    else {
      wifiList.textContent = ''
      wifiNote.textContent = 'Wi-Fi is off.'
    }
  } catch {
    wifiNote.textContent = 'Windows rejected that change.'
  } finally {
    wifiRadio.disabled = !wifiState.available || wifiState.radioSupported === false
  }
})
wifiScan.addEventListener('click', scanNetworks)
wifiPasswordConnect.addEventListener('click', () => {
  if (pendingWifi) connectNetwork(pendingWifi, wifiPasswordInput.value)
})
wifiPasswordCancel.addEventListener('click', closeWifiPassword)
wifiPasswordInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault()
    if (pendingWifi) connectNetwork(pendingWifi, wifiPasswordInput.value)
  }
})

/* ------------------------------------------------------------ bluetooth */

function renderBluetooth(status) {
  bluetoothState = status || {}
  const available = Boolean(bluetoothState.available)
  const on = Boolean(bluetoothState.on)
  bluetoothRadio.checked = on
  bluetoothRadio.disabled = !available
  setPill(bluetoothStatus, !available ? 'No hardware' : on ? 'On' : 'Off', on)
  bluetoothScan.disabled = !available || !on || bluetoothScanning
  if (!available) bluetoothNote.textContent = 'No Bluetooth hardware.'
  else if (!on) bluetoothNote.textContent = 'Turn Bluetooth on to find devices.'

  bluetoothList.textContent = ''
  const devices = Array.isArray(bluetoothState.devices) ? bluetoothState.devices : []
  for (const device of devices) {
    const action = smallButton(
      device.remembered ? 'Unpair' : 'Pair',
      () => (device.remembered ? unpairBluetooth(device) : pairBluetooth(device)),
      !device.remembered,
    )
    addDeviceRow(
      bluetoothList,
      'bluetooth',
      device.name || device.id,
      device.connected ? 'Connected' : device.remembered ? 'Paired' : 'Nearby',
      action,
    )
  }
}

async function refreshBluetooth() {
  if (!api || typeof api.bluetoothStatus !== 'function') return
  try {
    renderBluetooth(await api.bluetoothStatus())
  } catch {
    setPill(bluetoothStatus, 'Unavailable')
  }
}

async function discoverBluetooth() {
  if (!api || typeof api.discoverBluetooth !== 'function' || bluetoothScanning) return
  bluetoothScanning = true
  bluetoothScan.disabled = true
  bluetoothNote.textContent = 'Looking for devices…'
  try {
    const result = await api.discoverBluetooth()
    if (result && result.status) renderBluetooth(result.status)
    if (result && result.error) bluetoothNote.textContent = result.error
    else {
      const count = result && Array.isArray(result.devices) ? result.devices.length : 0
      bluetoothNote.textContent = `${count} nearby device${count === 1 ? '' : 's'}.`
    }
  } catch {
    bluetoothNote.textContent = 'Windows could not search for devices.'
  } finally {
    bluetoothScanning = false
    bluetoothScan.disabled = !bluetoothState.available || !bluetoothState.on
  }
}

async function pairBluetooth(device) {
  if (!api || typeof api.pairBluetooth !== 'function') return
  bluetoothNote.textContent = `Pairing ${device.name || device.id}…`
  try {
    const result = await api.pairBluetooth(device.id)
    if (result && result.status) renderBluetooth(result.status)
    bluetoothNote.textContent = result && result.ok ? `Paired ${device.name || device.id}.` : (result && result.error) || 'Could not pair.'
  } catch {
    bluetoothNote.textContent = 'Could not pair.'
  }
}

async function unpairBluetooth(device) {
  if (!api || typeof api.unpairBluetooth !== 'function') return
  try {
    const result = await api.unpairBluetooth(device.id)
    if (result && result.status) renderBluetooth(result.status)
    bluetoothNote.textContent = result && result.ok ? `Removed ${device.name || device.id}.` : (result && result.error) || 'Could not remove.'
  } catch {
    bluetoothNote.textContent = 'Could not remove.'
  }
}

bluetoothRadio.addEventListener('change', async () => {
  if (!api || typeof api.setBluetoothRadio !== 'function') return
  bluetoothRadio.disabled = true
  const on = bluetoothRadio.checked
  try {
    const result = await api.setBluetoothRadio(on)
    if (result && result.status) renderBluetooth(result.status)
    if (!result || !result.ok) bluetoothNote.textContent = (result && result.error) || 'Windows rejected that change.'
  } catch {
    bluetoothNote.textContent = 'Windows rejected that change.'
  } finally {
    bluetoothRadio.disabled = !bluetoothState.available
  }
})
bluetoothScan.addEventListener('click', discoverBluetooth)

/* --------------------------------------------------------- notifications */

// The list the toast window keeps: a card is on screen for five seconds, and what it said reads
// here afterwards. Opening the panel marks it read, which is what the bar's badge counts.
function timeAgo(at) {
  const seconds = Math.max(0, Math.round((Date.now() - Number(at)) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return `${hours} h ago`
}

// Which day a row belongs under. The list reads like a feed, so "Today" and "Yesterday" say more than
// a date does, and anything from the past week gets its weekday instead.
function dayLabel(at) {
  const then = new Date(Number(at))
  const now = new Date()
  const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((midnight(now) - midnight(then)) / 86400000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return then.toLocaleDateString(undefined, { weekday: 'long' })
  return then.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

// One row per notification, kept between polls. The panel refreshes every couple of seconds while it
// is open, and rebuilding the list each time would take the keyboard and D-pad focus with it, so rows
// and day headings are added, removed and relabelled in place and focus is left where the reader put
// it.
const noticeRows = new Map() // id -> { row, open, glyph, title, text, meta, dot, dismiss }
const noticeDays = new Map() // day label -> its heading
const noticeItems = new Map() // id -> the notification as the panel last saw it
// The drawer reading one notification in full, or null while the list is showing.
let detailId = null
// Opening the panel marks everything read. What was new is remembered for as long as it stays open,
// or the marker would vanish on the next poll and say nothing about what had just arrived.
let newSinceOpen = new Set()

function unread(item) {
  return !item.seen || newSinceOpen.has(item.id)
}

function updateNotice(entry, item) {
  const name = item.title || 'Notification'
  entry.open.setAttribute('aria-label', item.text ? `${name}: ${item.text}` : name)
  entry.title.textContent = name
  entry.text.textContent = item.text || ''
  entry.text.hidden = !item.text
  entry.glyph.textContent = item.icon || 'notifications'
  entry.meta.textContent = timeAgo(item.at)
  entry.dot.hidden = !unread(item)
  entry.row.classList.toggle('unread', unread(item))
  entry.dismiss.setAttribute('aria-label', `Dismiss ${name}`)
}

function noticeRow(item) {
  const row = document.createElement('div')
  row.className = 'notice'

  const open = document.createElement('button')
  open.type = 'button'
  open.className = 'notice-open'

  const glyph = icon(item.icon || 'notifications')
  glyph.classList.add('notice-icon')

  const body = document.createElement('span')
  body.className = 'notice-body'
  const title = document.createElement('span')
  title.className = 'notice-title'
  const text = document.createElement('span')
  text.className = 'notice-text'
  body.append(title, text)

  const tail = document.createElement('span')
  tail.className = 'notice-tail'
  const meta = document.createElement('span')
  meta.className = 'notice-meta'
  const dot = document.createElement('span')
  dot.className = 'notice-dot'
  tail.append(meta, dot)

  open.append(glyph, body, tail)
  // A row has room for one line, so a click opens the notification in full rather than acting on it.
  open.addEventListener('click', () => openNotice(item.id))

  const dismiss = document.createElement('button')
  dismiss.type = 'button'
  dismiss.className = 'notice-dismiss'
  dismiss.append(icon('close'))
  dismiss.addEventListener('click', async () => {
    if (api && typeof api.notificationsDismiss === 'function') await api.notificationsDismiss(item.id)
    refreshNotifications()
  })

  row.append(open, dismiss)
  const entry = { row, open, glyph, title, text, meta, dot, dismiss }
  updateNotice(entry, item)
  return entry
}

function dayHeading(label) {
  let heading = noticeDays.get(label)
  if (!heading) {
    heading = document.createElement('p')
    heading.className = 'notice-day'
    heading.textContent = label
    noticeDays.set(label, heading)
  }
  return heading
}

function renderNotifications(state) {
  const items = Array.isArray(state && state.items) ? state.items : []
  const keep = new Set(items.map((item) => item.id))
  const active = document.activeElement
  let lostFocus = false

  // Only what is gone is taken away; everything else keeps its element, and with it its focus.
  for (const [id, entry] of noticeRows) {
    if (keep.has(id)) continue
    if (entry.row.contains(active)) lostFocus = true
    entry.row.remove()
    noticeRows.delete(id)
    noticeItems.delete(id)
  }

  // Newest first, so the list is walked once and every row is put under the heading for its day.
  const days = new Set()
  let previous = null
  for (const item of items) {
    const label = dayLabel(item.at)
    if (!days.has(label)) {
      days.add(label)
      const heading = dayHeading(label)
      const target = previous ? previous.nextSibling : notificationsList.firstChild
      if (target !== heading) notificationsList.insertBefore(heading, target)
      previous = heading
    }
    let entry = noticeRows.get(item.id)
    if (!entry) {
      entry = noticeRow(item)
      noticeRows.set(item.id, entry)
    } else {
      updateNotice(entry, item)
    }
    noticeItems.set(item.id, item)
    const target = previous ? previous.nextSibling : notificationsList.firstChild
    if (target !== entry.row) notificationsList.insertBefore(entry.row, target)
    previous = entry.row
  }

  for (const [label, heading] of noticeDays) {
    if (days.has(label)) continue
    heading.remove()
    noticeDays.delete(label)
  }

  const fresh = items.filter((item) => unread(item)).length
  notificationsCount.textContent = !items.length
    ? 'Nothing yet'
    : fresh
      ? `${fresh} new · ${items.length} recent`
      : `${items.length} recent · all read`
  // The drawer takes the pane's place while it is open, so the list stays out of the way until it is
  // closed, and one that was taken away underneath it closes itself.
  if (detailId !== null && !keep.has(detailId)) closeNotice({ quiet: true })
  notificationsEmpty.hidden = items.length > 0 || detailId !== null
  notificationsList.hidden = detailId !== null
  noticeSummary.hidden = detailId !== null
  notificationsClear.disabled = !items.length

  // The row that had focus can be the one that was just dismissed: move to the row that took its
  // place, or to Clear all, rather than dropping focus on the page.
  if (lostFocus) {
    const next = notificationsList.querySelector('.notice-open')
    const fallback = next || (!notificationsClear.disabled ? notificationsClear : statusClose)
    if (fallback) fallback.focus()
  }
}

// The full notification behind a row: the title in full, who sent it and when, every line of the
// text, and a reply when the sender is a phone that can be answered.
function openNotice(id) {
  const item = noticeItems.get(Number(id))
  if (!item) return
  detailId = Number(id)
  const name = item.title || 'Notification'
  noticeDetailTitle.textContent = name
  noticeDetailIcon.textContent = item.icon || 'notifications'
  const source = item.replyTo && item.replyTo.name ? item.replyTo.name : ''
  noticeDetailMeta.textContent = source ? `${source} · ${timeAgo(item.at)}` : timeAgo(item.at)
  noticeDetailText.textContent = item.text || ''
  noticeDetailText.hidden = !item.text
  noticeDetailNote.textContent = ''
  const canReply = Boolean(item.replyTo && item.replyTo.id)
  noticeReply.hidden = !canReply
  noticeReplyInput.value = ''
  noticeReplyInput.placeholder =
    canReply && item.replyTo.name ? `Reply to ${item.replyTo.name}` : 'Write back to the phone'
  noticeDetail.hidden = false
  noticeSummary.hidden = true
  notificationsList.hidden = true
  notificationsEmpty.hidden = true
  const first = canReply ? noticeReplyInput : noticeDetailBack
  first.focus()
}

// quiet is for the times there is nothing to go back to: the drawer's notification is gone, or the
// whole panel is closing. Then the list is put back for next time without asking the store again.
function closeNotice(options) {
  if (detailId === null) return
  const quiet = Boolean(options && options.quiet)
  detailId = null
  noticeDetail.hidden = true
  noticeSummary.hidden = false
  notificationsList.hidden = false
  if (quiet) return
  refreshNotifications()
  // The row that was open can be gone; focus must land on something the reader can use.
  const first =
    notificationsList.querySelector('.notice-open') || (!notificationsClear.disabled ? notificationsClear : statusClose)
  if (first) first.focus()
}

async function refreshNotifications() {
  if (!api || typeof api.notificationsState !== 'function') return
  try {
    const state = await api.notificationsState()
    const items = Array.isArray(state && state.items) ? state.items : []
    // Read before the list is marked read below, so the marker survives the poll that clears it.
    for (const item of items) if (!item.seen) newSinceOpen.add(item.id)
    renderNotifications(state)
    if (statusVisible && typeof api.notificationsSeen === 'function') await api.notificationsSeen()
  } catch {
    // the list keeps what it last showed
  }
}

notificationsClear.addEventListener('click', async () => {
  if (api && typeof api.notificationsClear === 'function') await api.notificationsClear()
  newSinceOpen = new Set()
  refreshNotifications()
})

noticeDetailBack.addEventListener('click', () => closeNotice())

noticeDetailDismiss.addEventListener('click', async () => {
  if (detailId === null) return
  const id = detailId
  closeNotice({ quiet: true })
  if (api && typeof api.notificationsDismiss === 'function') await api.notificationsDismiss(id)
  refreshNotifications()
  const first = notificationsList.querySelector('.notice-open') || statusClose
  if (first) first.focus()
})

noticeReply.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (detailId === null) return
  const text = noticeReplyInput.value.trim()
  if (!text) {
    noticeDetailNote.textContent = 'Type a reply first.'
    return
  }
  noticeReplySend.disabled = true
  noticeDetailNote.textContent = 'Sending…'
  try {
    const result =
      api && typeof api.notificationsReply === 'function' ? await api.notificationsReply(detailId, text) : null
    if (result && result.ok) {
      noticeDetailNote.textContent = `Sent to ${result.name || 'the phone'}.`
      noticeReplyInput.value = ''
    } else {
      noticeDetailNote.textContent = (result && result.reason) || 'The reply could not be sent.'
    }
  } catch {
    noticeDetailNote.textContent = 'The reply could not be sent.'
  } finally {
    noticeReplySend.disabled = false
  }
})

/* --------------------------------------------------------------- shared */

const info = panelInfo[panel] || panelInfo.audio
statusTitle.textContent = info.title
statusIcon.textContent = info.icon
document.title = `NetStar Launcher ${info.title}`
document.body.dataset.panel = panel
audioPane.hidden = panel !== 'audio'
wifiPane.hidden = panel !== 'wifi'
bluetoothPane.hidden = panel !== 'bluetooth'
notificationsPane.hidden = panel !== 'notifications'
// The notifications list has no settings page of its own.
if (panel === 'notifications') openSettings.hidden = true

if (api && typeof api.prefs === 'function' && typeof window.applyNetStarTheme === 'function') {
  const applyPrefs = (next) => window.applyNetStarTheme(next || {})
  api.prefs().then(applyPrefs).catch(() => {})
  if (typeof api.onPrefs === 'function') api.onPrefs(applyPrefs)
}

statusClose.addEventListener('click', () => {
  if (api && typeof api.closeStatus === 'function') api.closeStatus()
})
openSettings.addEventListener('click', () => {
  if (api && typeof api.openSettings === 'function') api.openSettings(panel)
})

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  event.preventDefault()
  // A notification open in full closes back to the list before the panel itself goes.
  if (panel === 'notifications' && detailId !== null) {
    closeNotice()
    return
  }
  if (panel === 'wifi' && !wifiPassword.hidden) {
    closeWifiPassword()
    return
  }
  if (api && typeof api.closeStatus === 'function') api.closeStatus()
}, true)

// The controller navigates the same focusable controls a keyboard Tab reaches.
function focusable() {
  return [...document.querySelectorAll('button:not(:disabled), input:not(:disabled)')].filter(
    (element) => element.offsetParent !== null,
  )
}
let focusIndex = -1
function moveFocus(direction) {
  const active = document.activeElement
  if (active && active.matches('input[type="range"]') && (direction === 'left' || direction === 'right')) {
    const step = Number(active.step) || 1
    const next = Number(active.value) + (direction === 'right' ? step : -step)
    active.value = String(Math.max(Number(active.min) || 0, Math.min(Number(active.max) || 100, next)))
    active.dispatchEvent(new Event('input', { bubbles: true }))
    active.dispatchEvent(new Event('change', { bubbles: true }))
    return
  }
  const list = focusable()
  if (!list.length) return
  const current = list.indexOf(active)
  focusIndex = current >= 0 ? current : 0
  const step = direction === 'up' || direction === 'left' ? -1 : 1
  focusIndex = (focusIndex + step + list.length) % list.length
  list[focusIndex].focus()
}
function acceptFocus() {
  const element = document.activeElement
  if (!element) return
  if (element.matches('button')) element.click()
  else if (element.matches('input[type="checkbox"]')) element.click()
}
if (api && typeof api.onStatusNav === 'function') {
  api.onStatusNav((action) => {
    if (action === 'accept') acceptFocus()
    else if (action === 'up' || action === 'down' || action === 'left' || action === 'right') moveFocus(action)
  })
}

function refresh() {
  if (!statusVisible || document.hidden) return
  if (panel === 'audio') refreshAudio()
  else if (panel === 'wifi') refreshWifi()
  else if (panel === 'bluetooth') refreshBluetooth()
  else refreshNotifications()
}
if (api && typeof api.onStatusVisible === 'function') {
  api.onStatusVisible((visible) => {
    statusVisible = Boolean(visible)
    // Each opening starts fresh: what was new last time was read then, the markers follow, and a
    // drawer left open goes back to the list rather than reappearing over the next opening.
    if (!statusVisible) {
      newSinceOpen = new Set()
      closeNotice({ quiet: true })
      return
    }
    refresh()
  })
}

if (panel === 'audio') refreshAudio()
if (panel === 'wifi') refreshWifi(true)
if (panel === 'bluetooth') refreshBluetooth()
if (panel === 'notifications') refreshNotifications()
setInterval(refresh, panel === 'audio' ? 2000 : panel === 'notifications' ? 2500 : 5000)
setTimeout(() => {
  // The panel opens on its own first control, never on one of the two header keys: a press at once
  // should reach the thing being read, not close the panel or leave it for Settings.
  const controls = focusable()
  const first = controls.find((element) => element !== statusClose && element !== openSettings) || controls[0]
  if (first) first.focus()
}, 60)
