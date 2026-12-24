'use strict'

const fs = require('node:fs')
const path = require('node:path')

const PROGRAM_FILES = process.env.ProgramFiles || 'C:\\Program Files'
const PROGRAM_FILES_X86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
const LOCAL_APPDATA = process.env.LOCALAPPDATA || ''
const ROAMING_APPDATA = process.env.APPDATA || ''

/** Under both program folders: where most of these keep themselves. */
function inProgramFiles(...parts) {
  return [path.join(PROGRAM_FILES, ...parts), path.join(PROGRAM_FILES_X86, ...parts)]
}

function inLocalAppData(...parts) {
  return LOCAL_APPDATA ? [path.join(LOCAL_APPDATA, ...parts)] : []
}

function inRoamingAppData(...parts) {
  return ROAMING_APPDATA ? [path.join(ROAMING_APPDATA, ...parts)] : []
}

// Brave is the one required program: NetStar Shell's web apps open in it, so its tile is on the Apps tab
// whether or not it is installed, and a press says it is missing. Keep it in sync with requires.txt.
const BRAVE_PATHS = [
  ...inProgramFiles('BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ...inLocalAppData('BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ...inLocalAppData('Programs', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
]

/**
 * The programs the installer's Ninite run puts on this PC, with the usual place each keeps its own
 * executable. Only the ones actually found become tiles, so an app that was never installed leaves
 * nothing behind and one that is uninstalled takes its tile with it. The runtimes in that bundle
 * (.NET, the JDKs, Node, Python, the VC++ redistributables, WebView2) have no window to open and are
 * deliberately not here, and neither is Steam or Epic: both are game launchers, and the Gaming tab
 * already carries their tiles.
 */
const INSTALLED_APPS = [
  { id: '7zip', name: '7-Zip', paths: inProgramFiles('7-Zip', '7zFM.exe') },
  // Audacity 4 installs into a folder named after it and keeps the program in bin under its own
  // numbered name; older versions keep a plain folder with the program beside the rest.
  {
    id: 'audacity',
    name: 'Audacity',
    paths: [
      ...inProgramFiles('Audacity', 'Audacity.exe'),
      ...inProgramFiles('Audacity *', 'Audacity.exe'),
      ...inProgramFiles('Audacity *', 'bin', 'Audacity*.exe'),
    ],
  },
  {
    id: 'bitwarden',
    name: 'Bitwarden',
    paths: [...inLocalAppData('Programs', 'Bitwarden', 'Bitwarden.exe'), ...inProgramFiles('Bitwarden', 'Bitwarden.exe')],
  },
  // Discord keeps a folder per version, so the newest one is found rather than a stale path.
  { id: 'discord', name: 'Discord', paths: inLocalAppData('Discord', 'app-*', 'Discord.exe') },
  { id: 'dockerdesktop', name: 'Docker Desktop', paths: inProgramFiles('Docker', 'Docker', 'Docker Desktop.exe') },
  // GIMP names its folder after its version and keeps tools beside the app in bin, so the app's own
  // executables are named rather than matched.
  {
    id: 'gimp',
    name: 'GIMP',
    paths: [
      ...inProgramFiles('GIMP *', 'bin', 'gimp-3.exe'),
      ...inProgramFiles('GIMP *', 'bin', 'gimp-3.0.exe'),
      ...inProgramFiles('GIMP *', 'bin', 'gimp-2.10.exe'),
      ...inProgramFiles('GIMP *', 'bin', 'gimp-2.8.exe'),
    ],
  },
  { id: 'git', name: 'Git Bash', paths: inProgramFiles('Git', 'git-bash.exe') },
  { id: 'githubdesktop', name: 'GitHub Desktop', paths: inLocalAppData('GitHubDesktop', 'GitHubDesktop.exe') },
  { id: 'greenshot', name: 'Greenshot', paths: inProgramFiles('Greenshot', 'Greenshot.exe') },
  { id: 'handbrake', name: 'HandBrake', paths: inProgramFiles('HandBrake', 'HandBrake.exe') },
  { id: 'libreoffice', name: 'LibreOffice', paths: inProgramFiles('LibreOffice', 'program', 'soffice.exe') },
  { id: 'obsstudio', name: 'OBS Studio', paths: inProgramFiles('obs-studio', 'bin', '64bit', 'obs64.exe') },
  { id: 'putty', name: 'PuTTY', paths: inProgramFiles('PuTTY', 'putty.exe') },
  {
    id: 'telegram',
    name: 'Telegram',
    paths: [
      ...inLocalAppData('Telegram Desktop', 'Telegram.exe'),
      ...inRoamingAppData('Telegram Desktop', 'Telegram.exe'),
    ],
  },
  { id: 'thunderbird', name: 'Thunderbird', paths: inProgramFiles('Mozilla Thunderbird', 'thunderbird.exe') },
  { id: 'vlc', name: 'VLC', paths: inProgramFiles('VideoLAN', 'VLC', 'vlc.exe') },
  {
    id: 'vscode',
    name: 'Visual Studio Code',
    paths: [...inLocalAppData('Programs', 'Microsoft VS Code', 'Code.exe'), ...inProgramFiles('Microsoft VS Code', 'Code.exe')],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    paths: [...inLocalAppData('WhatsApp', 'WhatsApp.exe'), ...inLocalAppData('Programs', 'WhatsApp', 'WhatsApp.exe')],
  },
  { id: 'winscp', name: 'WinSCP', paths: inProgramFiles('WinSCP', 'WinSCP.exe') },
]

/** A path segment with * in it, as a regular expression. */
function segmentPattern(segment) {
  const escaped = segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^\\\\]*')
  return new RegExp(`^${escaped}$`, 'i')
}

/**
 * The path a pattern names, or '' when nothing is there. A pattern may put * in more than one
 * segment; the highest name wins, so an app that keeps a folder per version is found at its newest.
 */
function resolvePath(pattern) {
  if (!pattern) return ''
  if (!pattern.includes('*')) return fs.existsSync(pattern) ? pattern : ''
  const [drive, ...rest] = pattern.split(path.sep)
  let current = [drive + path.sep]
  for (const segment of rest) {
    const next = []
    for (const base of current) {
      if (!segment.includes('*')) {
        const candidate = path.join(base, segment)
        if (fs.existsSync(candidate)) next.push(candidate)
        continue
      }
      let names = []
      try {
        names = fs.readdirSync(base)
      } catch {
        continue
      }
      const wanted = segmentPattern(segment)
      for (const name of names.sort().reverse()) {
        if (wanted.test(name)) next.push(path.join(base, name))
      }
    }
    current = next
    if (!current.length) return ''
  }
  return current[0] || ''
}

function firstExisting(patterns) {
  for (const pattern of patterns) {
    const found = resolvePath(pattern)
    if (found) return found
  }
  return ''
}

function bravePath() {
  return firstExisting(BRAVE_PATHS)
}

// The Apps tab asks for this list every few seconds, and each answer is a handful of directory
// reads, so it is kept for a moment: an app installed in the meantime still shows up quickly.
let cached = { at: 0, apps: [] }
const CACHE_MS = 5000

/**
 * The Apps tab's permanent tiles, alphabetically: Brave always, then whichever of the installer's
 * programs are on this PC.
 */
function permanentApps() {
  const now = Date.now()
  if (now - cached.at < CACHE_MS) return cached.apps

  const apps = [{ id: 'brave', name: 'Brave', target: bravePath(), permanent: true }]
  for (const app of INSTALLED_APPS) {
    const target = firstExisting(app.paths)
    if (!target) continue
    apps.push({ id: app.id, name: app.name, target, permanent: true })
  }
  apps.sort((left, right) => left.name.localeCompare(right.name, 'en', { sensitivity: 'base' }))

  cached = { at: now, apps }
  return apps
}

module.exports = { bravePath, permanentApps, INSTALLED_APPS, resolvePath }
