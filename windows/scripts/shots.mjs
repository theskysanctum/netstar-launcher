// Shoots the website's pictures from a running NetStar Shell.
//
// The launcher draws itself, so the pictures of it should come from the launcher: the same fonts,
// the same plates, the same shelves. This script opens the launcher from the bar, puts it in a view,
// opens a shelf, and photographs the page at the size its own window has. The menu's panel and the
// console's screen are different windows, so each view is set through the app's own setting.
//
// NetStar Shell has to be running with its debug port open, since that is how a page is read from outside:
//
//   node_modules/electron/dist/electron.exe . --remote-debugging-port=9444
//
//   node scripts/shots.mjs                  the pictures the site uses, in docs/img
//   node scripts/shots.mjs --out C:/some/folder --port 9445
//   node scripts/shots.mjs --only console   only the console view's pictures
//   node scripts/shots.mjs --only menu      only the desktop view's pictures
//   node scripts/shots.mjs --only bar       only the bar's picture
//
// Force view is put back the way it was found when the script is done, and the launcher is left
// hidden.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}

const port = Number(option('port', 9444))
const out = path.resolve(option('out', path.join(import.meta.dirname, '..', '..', 'docs', 'img')))
const only = option('only', '')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// Every picture is a view, a shelf, and the words the site puts under it. The setup runs in the
// launcher's own page, the way its buttons do: the shelf names are the page's own.
const SHOTS = [
  { file: 'console-games.png', view: 'console', setup: "tab = 'gaming'; gameFilter = 'store'; applyFilter()", wait: 1400 },
  { file: 'console-hubs.png', view: 'console', setup: "tab = 'web'; webFilter = 'video'; applyFilter()", wait: 1400 },
  // The chips answer a press, so the one in the picture is pressed the way a person presses it.
  {
    file: 'console-music.png',
    view: 'console',
    setup: "tab = 'web'; applyFilter(); document.querySelector('#web-filters [data-kind=\"music\"]').click()",
    wait: 1400,
  },
  { file: 'menu-home.png', view: 'menu', setup: "menuKind = ''; applyFilter()", wait: 1200 },
  { file: 'menu-games.png', view: 'menu', setup: "menuKind = 'gaming'; tab = 'gaming'; gameFilter = 'store'; applyFilter()", wait: 1400 },
  { file: 'menu-hubs.png', view: 'menu', setup: "menuKind = 'web'; tab = 'web'; webFilter = 'video'; applyFilter()", wait: 1400 },
  { file: 'menu-shopping.png', view: 'menu', setup: "menuKind = 'shopping'; tab = 'shop'; shopFilter = 'marketplaces'; applyFilter()", wait: 1400 },
].filter((shot) => !only || shot.view === only)

async function targets() {
  const reply = await fetch(`http://127.0.0.1:${port}/json/list`)
  return reply.json()
}

async function page(match) {
  const found = (await targets()).find((t) => t.type === 'page' && t.url.endsWith(match))
  if (!found) throw new Error(`no page ${match}`)
  const ws = new WebSocket(found.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const message = JSON.parse(e.data)
    const done = pending.get(message.id)
    if (done) {
      pending.delete(message.id)
      done(message)
    }
  })
  const send = (method, params = {}) =>
    new Promise((res) => {
      const n = ++id
      pending.set(n, res)
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  const value = async (expression) => {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    return reply.result?.result?.value
  }
  return { ws, send, value }
}

/** A screenshot, or null when the page does not paint within the time given. */
async function shoot(shell, file) {
  const reply = await Promise.race([
    shell.send('Page.captureScreenshot', { format: 'png' }),
    new Promise((r) => setTimeout(() => r(null), 15000)),
  ])
  const data = reply && reply.result && reply.result.data
  if (!data) return false
  if (file) fs.writeFileSync(file, Buffer.from(data, 'base64'))
  return true
}

const bar = await page('/src/bar/index.html')
const launcher = await page('/src/desktop/index.html')
fs.mkdirSync(out, { recursive: true })
const scratch = path.join(os.tmpdir(), 'netstar-shot.png')

const showLauncher = () => bar.value('document.getElementById("launcher").click()')

// The view is the app's own setting, not the page's: the window is the display for the console and a
// narrow panel for the menu, so main places it again when the setting changes. It is put back to
// what it was at the end.
const startedView = await launcher.value('prefs.viewStyle')
const setView = async (view) => {
  const style = view === 'console' ? 'consoleui' : 'menu'
  await launcher.value(
    `savePrefs({ viewStyle: '${style}' }).then(() => { prefs.menuStyle = '${style}'; applyMenuStyle() })`,
  )
  await wait(1400)
}

// A hidden window does not paint, and the launcher starts hidden: a screenshot of it comes back
// empty. The page cannot tell whether its window is up (it reports itself visible either way), so the
// picture is the test: the bar's own button is clicked, the page is configured, the page is
// photographed, and if nothing came back the button is clicked again. A person opens the launcher the
// same way.
let up = false
for (let attempt = 0; attempt < 5 && !up; attempt += 1) {
  await showLauncher()
  await wait(900)
  await setView(SHOTS[0]?.view || 'console')
  up = await shoot(launcher, scratch)
  if (!up) await wait(400)
}
if (!up) {
  console.log('failed: the launcher did not paint. Is NetStar Shell running with --remote-debugging-port?')
  process.exit(1)
}

// The launcher window is transparent: the desktop shows through the page's own scrim. The part of
// the window the page does not paint would come back as clear pixels, which have no place in a
// picture on a web page, so the canvas behind the page is given the same dark the scrim has.
await launcher.value("document.documentElement.style.background = '#0b0e13'")

for (const shot of SHOTS) {
  const file = path.join(out, shot.file)
  await setView(shot.view)
  await launcher.value(shot.setup)
  await wait(shot.wait)
  // The window's own size is the layout the picture must keep; only the pixels are doubled on the
  // narrow menu panel, where a card on the site is nearly its full width.
  const width = await launcher.value('innerWidth')
  const height = await launcher.value('innerHeight')
  const deviceScaleFactor = width < 1000 ? 2 : 1
  await launcher.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
  await wait(600)
  const done = await shoot(launcher, file)
  await launcher.send('Emulation.clearDeviceMetricsOverride')
  console.log(
    done
      ? `${shot.file.padEnd(20)} ${width}x${height} at ${deviceScaleFactor}x, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`
      : `${shot.file.padEnd(20)} failed: the page did not paint`,
  )
}

// The bar is a strip across the whole screen: its own width is the one to keep. The console view
// keeps the full strip, so the picture of it is taken there rather than over the menu's short one.
await setView('console')
const barWidth = await bar.value('innerWidth')
const barHeight = await bar.value('innerHeight')
await bar.send('Emulation.setDeviceMetricsOverride', {
  width: barWidth,
  height: barHeight,
  deviceScaleFactor: 1,
  mobile: false,
})
await wait(800)
// The bar lists the windows open on this computer, so a picture of it for the site must not show
// anyone's programs. Each button keeps its place and size, and takes a plain name and the letter
// badge the bar draws when it has no picture for a program.
const examples = ['Notepad', 'Calculator']
const relabeled = await bar.value(`(() => {
  const names = ${JSON.stringify(examples)}
  const buttons = [...document.querySelectorAll('#items .bar-item')]
  for (const [at, button] of buttons.entries()) {
    const name = names[at] || 'Program'
    const img = button.querySelector('.bar-icon')
    const glyph = button.querySelector('.bar-glyph')
    const letter = button.querySelector('.bar-letter')
    const label = button.querySelector('.bar-title')
    if (img) img.hidden = true
    if (glyph) glyph.hidden = true
    if (letter) { letter.textContent = name[0]; letter.hidden = false }
    if (label) label.textContent = name
  }
  // One window open gives one button, and a strip with one button does not show what the caption
  // says. A second button of the same shape is added for the picture, and taken away after it.
  if (buttons.length === 1) {
    const extra = buttons[0].cloneNode(true)
    extra.dataset.shotExample = 'true'
    extra.className = 'bar-item'
    const label = extra.querySelector('.bar-title')
    const letter = extra.querySelector('.bar-letter')
    if (label) label.textContent = names[1]
    if (letter) letter.textContent = names[1][0]
    document.getElementById('items').append(extra)
  }
  return buttons.length
})()`)
console.log(`bar.png              ${relabeled} windows open, plain names for the picture`)
const barFile = path.join(out, 'bar.png')
console.log(
  (await shoot(bar, barFile))
    ? `bar.png              ${barWidth}x${barHeight}, ${(fs.statSync(barFile).size / 1024).toFixed(0)} KB`
    : 'bar.png              failed: the page did not paint',
)
await bar.value("document.querySelectorAll('#items [data-shot-example]').forEach((button) => button.remove())")
await bar.send('Emulation.clearDeviceMetricsOverride')

await launcher.value("document.documentElement.style.background = ''")

// The view goes back to the one that was found, then the window goes back to resting out of sight.
const startedStyle = startedView === 'consoleui' ? 'consoleui' : 'menu'
await launcher.value(
  `savePrefs({ viewStyle: '${startedView}' }).then(() => { prefs.menuStyle = '${startedStyle}'; applyMenuStyle() })`,
)
await wait(1200)
for (let attempt = 0; attempt < 4; attempt += 1) {
  await showLauncher()
  await wait(900)
  if (!(await shoot(launcher, scratch))) break
}
fs.rmSync(scratch, { force: true })

bar.ws.close()
launcher.ws.close()
process.exit(0)
