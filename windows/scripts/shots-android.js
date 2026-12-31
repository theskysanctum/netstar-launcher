'use strict'

// Renders the Android launcher page (android/assets/index.html) without a phone, and saves
// snapshots for the download page. The page asks the Android app for its data through the
// window.NetStar bridge, so this script supplies a small stand-in bridge with sample apps.
//
//   node_modules/electron/dist/electron.exe scripts/shots-android.js
//   node_modules/electron/dist/electron.exe scripts/shots-android.js --out docs/img
//
// Each picture is taken from the page itself, at phone size, and written to docs/img.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { app, BrowserWindow } = require('electron')

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}

const repo = path.join(__dirname, '..', '..')
const out = path.resolve(repo, option('out', 'docs/img'))
const page = path.join(repo, 'android', 'assets', 'index.html')
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// A small icon drawn as an inline SVG, so the snapshot needs no files outside the page.
function icon(colour, glyph) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">` +
    `<rect width="48" height="48" rx="12" fill="${colour}"/>` +
    `<circle cx="24" cy="24" r="9" fill="rgba(255,255,255,.75)"/>` +
    `<text x="24" y="30" text-anchor="middle" font-family="Arial" font-size="13" ` +
    `font-weight="700" fill="${colour}">${glyph}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

// Sample apps and pinned choices for the pictures. They are only stand-ins for a phone's apps.
const sampleApps = [
  { key: 'com.android.dialer', label: 'Phone', package: 'com.android.dialer', icon: icon('#34a853', 'P'), system: true },
  { key: 'com.google.android.apps.messaging', label: 'Messages', package: 'com.google.android.apps.messaging', icon: icon('#4285f4', 'M'), system: true },
  { key: 'com.android.camera', label: 'Camera', package: 'com.android.camera', icon: icon('#5f6368', 'C'), system: true },
  { key: 'com.android.chrome', label: 'Chrome', package: 'com.android.chrome', icon: icon('#ea4335', 'Ch'), system: false },
  { key: 'com.google.android.youtube', label: 'YouTube', package: 'com.google.android.youtube', icon: icon('#ff0033', 'Y'), system: false },
  { key: 'com.spotify.music', label: 'Music', package: 'com.spotify.music', icon: icon('#1db954', 'Mu'), system: false },
  { key: 'com.google.android.apps.photos', label: 'Photos', package: 'com.google.android.apps.photos', icon: icon('#fbbc04', 'Ph'), system: false },
  { key: 'com.android.settings', label: 'Settings', package: 'com.android.settings', icon: icon('#7b8794', 'S'), system: true },
  { key: 'com.android.deskclock', label: 'Clock', package: 'com.android.deskclock', icon: icon('#8e99b2', 'Cl'), system: true },
  { key: 'com.android.calculator2', label: 'Calculator', package: 'com.android.calculator2', icon: icon('#a142f4', 'Ca'), system: true },
  { key: 'com.google.android.gm', label: 'Gmail', package: 'com.google.android.gm', icon: icon('#c5221f', 'G'), system: false },
  { key: 'com.google.android.apps.maps', label: 'Maps', package: 'com.google.android.apps.maps', icon: icon('#0f9d58', 'Ma'), system: false }
]
const pinned = [
  'com.android.dialer',
  'com.google.android.apps.messaging',
  'com.android.camera',
  'com.android.chrome',
  'com.google.android.youtube',
  'com.spotify.music'
]

const preload = path.join(os.tmpdir(), `netstar-shots-android-${process.pid}.js`)
fs.writeFileSync(
  preload,
  `const RealDate = Date
const fixed = new RealDate('2026-12-17T18:42:00').getTime()
class ShotDate extends RealDate {
  constructor(...parts) { super(...(parts.length ? parts : [fixed])) }
  static now() { return fixed }
}
window.Date = ShotDate
window.NetStar = {
  getAppsVersion: () => 1,
  getApps: () => ${JSON.stringify(JSON.stringify(sampleApps))},
  getPinned: () => ${JSON.stringify(JSON.stringify(pinned))},
  setPinned: () => true,
  getPalette: () => '#38bdf8',
  setPalette: () => true,
  isInstalled: () => true,
  isEscapesWallpaperActive: () => false,
  is24Hour: () => false,
  openTile: () => true,
  launchApp: () => true,
  appInfo: () => true,
  uninstall: () => true,
  toast: () => true,
  notificationsEnabled: () => false,
  requestNotificationPermission: () => true,
  openNotificationSettings: () => true,
  sendTestNotification: () => true,
  relayStatus: () => JSON.stringify({ paired: false, address: '', host: '', deviceName: 'Android phone', notificationAccess: false }),
  findComputers: () => '[]',
  connectComputer: () => JSON.stringify({ ok: false, error: 'Not paired in this sample.' }),
  forgetComputer: () => true,
  relayNotificationsEnabled: () => false,
  openRelayNotificationSettings: () => true,
  sendTestRelay: () => JSON.stringify({ ok: false, error: 'Not paired in this sample.' })
}
`,
  'utf8'
)

const shots = [
  { file: 'android-home.png', setup: '' },
  { file: 'android-netstar-menu.png', setup: "document.getElementById('netstarButton').click()" },
  { file: 'android-add-apps.png', setup: "NS.closeModal(); document.getElementById('addAppsButton').click()" },
  { file: 'android-theme.png', setup: "NS.closeModal(); document.getElementById('settingsButton').click(); document.getElementById('settingsThemeGrid').scrollIntoView({ block: 'center' })" },
  { file: 'android-settings.png', setup: "NS.closeModal(); document.getElementById('settingsButton').click()" }
]

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 390,
    height: 844,
    show: false,
    enableLargerThanScreen: true,
    useContentSize: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      contextIsolation: false,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  await win.loadFile(page)
  await wait(700)
  fs.mkdirSync(out, { recursive: true })

  // The modal cards fade in. A hidden window does not run the animation, so the pictures use the
  // final state at once, and the phone scrollbar stays out of the picture.
  await win.webContents.executeJavaScript(`(() => {
    const style = document.createElement('style')
    style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}' +
      '::-webkit-scrollbar{display:none}html{scrollbar-width:none}'
    document.head.appendChild(style)
  })()`)
  await wait(250)

  for (const shot of shots) {
    await win.webContents.executeJavaScript(shot.setup || 'true')
    await wait(300)
    const image = await win.webContents.capturePage()
    const file = path.join(out, shot.file)
    fs.writeFileSync(file, image.toPNG())
    const size = image.getSize()
    console.log(`${shot.file.padEnd(26)} ${size.width}x${size.height}, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`)
  }

  fs.rmSync(preload, { force: true })
  win.destroy()
  app.exit(0)
}).catch((error) => {
  console.error(error)
  app.exit(1)
})
