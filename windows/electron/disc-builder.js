'use strict'

// NetStar Disc Builder: makes the disc images and folders that the Disc Loader reads, and converts
// disc images. It follows the Creator of the Batocera SkyDisc add-on: the same jobs, the same disc
// layout, the same name limits and the same output names. It is a thin front end for three
// command-line tools:
//
//   xorriso       a folder to an ISO 9660 + Joliet image, and an ISO to an optical disc
//   extract-xiso  a folder to an Xbox XISO, a full Xbox image to a XISO, and a XISO to a folder
//   chdman        an ISO, CUE/BIN or GDI to CHD, and a CHD back to an ISO or a CUE/BIN
//
// It is part of NetStar Launcher itself. The tools are looked for in <userData>/disc-tools first,
// then on the PATH; the sheet shows which are missing and Get tools downloads them from each
// project's own release. No job writes into its source folder: an output folder is used when one is
// picked, and the source's own folder is used when it is not.

const { app, dialog, shell } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { readJsonSync, writeJsonSync } = require('./store-file')
const format = require('./disc-format')

const TOOLS = ['xorriso', 'extract-xiso', 'chdman']

const JOBS = {
  // The one this builder is for: a folder of `<platform key>/<ROM files>` becomes a loader disc the
  // Disc Loader reads, with the root, emu and rom markers written for every game.
  'loader-folder': { label: 'Loader disc → folder', kind: 'folder', tool: '', output: 'folder' },
  'loader-iso': { label: 'Loader disc → ISO', kind: 'folder', tool: 'xorriso', output: 'iso' },
  iso: { label: 'Any folder → ISO', kind: 'folder', tool: 'xorriso', output: 'iso' },
  chd: { label: 'Disc image → CHD', kind: 'file', tool: 'chdman', output: 'chd' },
  'chd-to-iso': { label: 'DVD CHD → ISO', kind: 'file', tool: 'chdman', output: 'iso' },
  'chd-to-cue': { label: 'CD CHD → CUE/BIN', kind: 'file', tool: 'chdman', output: 'cue' },
  xiso: { label: 'Xbox folder → Xbox ISO (XISO)', kind: 'folder', tool: 'extract-xiso', output: 'iso' },
  'xiso-image': { label: 'Full Xbox ISO → XISO (in place)', kind: 'file', tool: 'extract-xiso', output: 'inplace' },
  'xiso-extract': { label: 'Xbox ISO → folder', kind: 'file', tool: 'extract-xiso', output: 'folder' },
  burn: { label: 'ISO → optical disc (erases the disc)', kind: 'file', tool: 'xorriso', output: 'burn' },
}

let child = null
let sink = () => {}
let parentWindow = () => undefined

/** Where the page's log and status events go. The launcher's main process points this at its window. */
function setSender(fn) {
  sink = typeof fn === 'function' ? fn : () => {}
}

/** The window the file pickers belong to. */
function setParent(fn) {
  parentWindow = typeof fn === 'function' ? fn : () => undefined
}

function send(channel, payload) {
  sink(channel, payload)
}

function settingsFile() {
  return path.join(app.getPath('userData'), 'disc-builder.json')
}

function readSettings() {
  try {
    const saved = readJsonSync(settingsFile(), {})
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

function saveSettings(next) {
  try {
    writeJsonSync(settingsFile(), next)
  } catch {
    // A settings file that cannot be written costs the next form fill, not the build.
  }
}

/** The folder the tools are kept in. A build holds them under the launcher's own data folder. */
function toolsDir() {
  const folder = path.join(app.getPath('userData'), 'disc-tools')
  fs.mkdirSync(folder, { recursive: true })
  return folder
}

/**
 * The full path of a tool: the disc-tools folder first, then the PATH.
 * A Cygwin or MSYS build of xorriso comes with its own small tree, so the usual
 * `usr/bin` place inside `disc-tools/msys64` is looked in too.
 */
function resolveTool(name) {
  const tools = toolsDir()
  const local = [
    path.join(tools, `${name}.exe`),
    path.join(tools, name),
    path.join(tools, 'msys64', 'usr', 'bin', `${name}.exe`),
    path.join(tools, 'cygwin64', 'bin', `${name}.exe`),
  ]
  for (const candidate of local) {
    if (fs.existsSync(candidate)) return candidate
  }
  const found = spawnSync('where', [name], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
  if (found && found.status === 0) {
    const first = String(found.stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean)
    if (first) return first
  }
  return ''
}

function tools() {
  const found = {}
  for (const name of TOOLS) found[name] = resolveTool(name)
  return found
}

// --- Getting the tools --------------------------------------------------------------------------

// Each tool comes from its own project page, and the newest release is used.
const TOOL_SOURCES = {
  xorriso: { repo: 'dEajL3kA/xorriso-win32', asset: /\.zip$/i, form: 'msys' },
  'extract-xiso': { repo: 'XboxDev/extract-xiso', asset: /win64_release\.zip$/i, form: 'exe' },
  chdman: { repo: 'mamedev/mame', asset: /b_x64\.exe$/i, form: 'mame' },
}

function sizeText(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

async function downloadFile(url, target) {
  const response = await fetch(url, { headers: { 'User-Agent': 'NetStar-Disc-Builder' } })
  if (!response.ok) throw new Error(`The download answered ${response.status}.`)
  const bytes = Buffer.from(await response.arrayBuffer())
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, bytes)
  return bytes.length
}

function runAndWait(file, args) {
  return new Promise((resolve, reject) => {
    const spawnChild = spawn(file, args, { windowsHide: true })
    let output = ''
    spawnChild.stdout.on('data', (chunk) => {
      output += String(chunk)
    })
    spawnChild.stderr.on('data', (chunk) => {
      output += String(chunk)
    })
    spawnChild.on('error', reject)
    spawnChild.on('close', (code) =>
      code === 0
        ? resolve(output)
        : reject(new Error(`${path.basename(file)} stopped with code ${code}. ${output.slice(-300)}`)),
    )
  })
}

/** A zip is unpacked with PowerShell's own Expand-Archive; a MAME installer unpacks itself. */
async function releaseAsset(repo, pattern) {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { 'User-Agent': 'NetStar-Disc-Builder', Accept: 'application/vnd.github+json' },
  })
  if (!response.ok) throw new Error(`The release page answered ${response.status}.`)
  const release = await response.json()
  const asset = (release.assets || []).find((item) => pattern.test(item.name))
  if (!asset) throw new Error(`No download named like ${pattern} in ${repo}'s newest release.`)
  return { name: asset.name, url: asset.browser_download_url, size: asset.size }
}

function findFile(folder, name) {
  const entries = fs.readdirSync(folder, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(folder, entry.name)
    if (entry.isDirectory()) {
      const inside = findFile(full, name)
      if (inside) return inside
    } else if (entry.name.toLowerCase() === name.toLowerCase()) {
      return full
    }
  }
  return ''
}

async function installTool(name, log) {
  const source = TOOL_SOURCES[name]
  if (!source) throw new Error(`${name} has no download here.`)

  const work = fs.mkdtempSync(path.join(os.tmpdir(), `netstar-get-${name.replace(/[^a-z0-9]/gi, '')}-`))
  try {
    const asset = await releaseAsset(source.repo, source.asset)
    log(`Getting ${asset.name} (${sizeText(asset.size)}) from ${source.repo}.\n`)
    const file = path.join(work, asset.name)
    const bytes = await downloadFile(asset.url, file)
    log(`Downloaded ${sizeText(bytes)}.\n`)

    if (source.form === 'mame') {
      const out = path.join(work, 'mame')
      fs.mkdirSync(out, { recursive: true })
      await runAndWait(file, ['-y', `-o${out}`])
      const found = findFile(out, `${name}.exe`)
      if (!found) throw new Error('chdman.exe was not in the MAME archive.')
      fs.copyFileSync(found, path.join(toolsDir(), `${name}.exe`))
      return
    }

    const out = path.join(work, 'unpacked')
    fs.mkdirSync(out, { recursive: true })
    await runAndWait('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Expand-Archive -LiteralPath '${file}' -DestinationPath '${out}' -Force`,
    ])

    if (source.form === 'exe') {
      const found = findFile(out, `${name}.exe`)
      if (!found) throw new Error(`${name}.exe was not in the zip.`)
      fs.copyFileSync(found, path.join(toolsDir(), `${name}.exe`))
      return
    }

    // An MSYS build needs its DLLs and an etc/fstab two folders above usr/bin.
    const target = path.join(toolsDir(), 'msys64')
    fs.mkdirSync(path.join(target, 'usr', 'bin'), { recursive: true })
    fs.mkdirSync(path.join(target, 'etc'), { recursive: true })
    for (const entry of fs.readdirSync(out)) {
      if (/\.(exe|dll)$/i.test(entry)) fs.copyFileSync(path.join(out, entry), path.join(target, 'usr', 'bin', entry))
    }
    fs.writeFileSync(path.join(target, 'etc', 'fstab'), 'none / cygdrive binary,posix=0,noacl,user 0 0\n')
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

async function downloadTools() {
  const missing = TOOLS.filter((name) => !resolveTool(name))
  if (missing.length === 0) return { ok: true, got: [], tools: tools() }
  const got = []
  const failed = []
  for (const name of missing) {
    try {
      await installTool(name, (text) => send('disc:builder-log', text))
      if (!resolveTool(name)) throw new Error('It was unpacked, but it is not in the disc-tools folder.')
      got.push(name)
      send('disc:builder-log', `${name} is ready.\n`)
    } catch (error) {
      failed.push(`${name}: ${String(error.message || error)}`)
      send('disc:builder-log', `${name} failed: ${String(error.message || error)}\n`)
    }
  }
  send('disc:builder-tools', { tools: tools() })
  if (failed.length) return { ok: false, error: failed.join(' '), got, tools: tools() }
  return { ok: true, got, tools: tools() }
}

/**
 * Some Windows builds of xorriso are Cygwin or MSYS programs, and they want their own
 * form of path: /c/tmp/x for MSYS, /cygdrive/c/tmp/x for Cygwin. The DLL beside the tool
 * tells which one it is. Any other tool keeps the path as Windows gives it.
 */
function pathStyle(tool) {
  const folder = path.dirname(tool)
  if (fs.existsSync(path.join(folder, 'msys-2.0.dll'))) return 'msys'
  if (fs.existsSync(path.join(folder, 'cygwin1.dll'))) return 'cygwin'
  return ''
}

function toolPath(tool, target) {
  const style = pathStyle(tool)
  if (!style) return target
  const absolute = path.resolve(target)
  const drive = absolute.slice(0, 1).toLowerCase()
  const rest = absolute.slice(2).replace(/\\/g, '/')
  return style === 'msys' ? `/${drive}${rest}` : `/cygdrive/${drive}${rest}`
}

/** A safe base name for the result: the source's own name, without its extension. */
function baseName(source, kind) {
  if (kind === 'folder') return path.basename(path.resolve(source).replace(/[\\/]+$/, '')) || 'disc'
  return path.basename(source, path.extname(source)) || 'disc'
}

/** The result file must be free, or replaced when the user asked for that. */
function freeFile(file, force) {
  if (!fs.existsSync(file)) return
  if (!force) throw new Error(`${file} already exists. Turn on Replace to replace it.`)
  if (format.isDirectory(file)) throw new Error(`${file} is a folder, not a file.`)
  fs.rmSync(file, { force: true })
}

/** The result folder must be free, or replaced when the user asked for that. */
function freeFolder(folder, force) {
  if (!fs.existsSync(folder)) return
  if (!force) throw new Error(`${folder} already exists. Turn on Replace to replace it.`)
  if (!format.isDirectory(folder) || format.isLink(folder)) {
    throw new Error(`${folder} exists and is not a folder. Remove it yourself.`)
  }
  fs.rmSync(folder, { recursive: true, force: true })
}

/** The command line for a job, or an Error with a sentence the sheet can show. */
function commandFor(job, source, outputDir, options = {}) {
  const spec = JOBS[job]
  if (!spec) throw new Error('That job is not one this builder knows.')
  const tool = spec.tool ? resolveTool(spec.tool) : ''
  if (spec.tool && !tool) throw new Error(`${spec.tool} is not here. Press Get tools, or put it on the PATH.`)
  if (!fs.existsSync(source)) throw new Error('That source is not there any more.')

  const kind = spec.kind === 'folder' ? 'folder' : 'file'
  const name = baseName(source, kind)
  const asToolPath = (target) => toolPath(tool, target)
  const args = []
  const command = { tool, args, result: '', folder: false, inPlace: false, burned: false, device: '' }

  if (job === 'iso' || job === 'loader-iso') {
    command.result = path.join(outputDir, `${name}.iso`)
    args.push(
      '-as',
      'mkisofs',
      '-iso-level',
      '3',
      '-J',
      '-R',
      '-V',
      format.sanitizeLabel(options.label || name),
      '-o',
      asToolPath(command.result),
      asToolPath(source),
    )
  } else if (job === 'xiso') {
    command.result = path.join(outputDir, `${name}.iso`)
    args.push('-c', source, command.result)
  } else if (job === 'xiso-image') {
    command.result = path.resolve(source)
    command.inPlace = true
    args.push('-r', command.result)
  } else if (job === 'xiso-extract') {
    command.result = path.join(outputDir, name)
    command.folder = true
    args.push('-x', '-d', command.result, source)
  } else if (job === 'chd') {
    command.result = path.join(outputDir, `${name}.chd`)
    const extension = path.extname(source).toLowerCase()
    // A CD image is a CUE or a GDI; everything else is treated as a DVD image (an ISO).
    args.push(extension === '.cue' || extension === '.gdi' ? 'createcd' : 'createdvd', '-i', source, '-o', command.result)
  } else if (job === 'chd-to-iso') {
    command.result = path.join(outputDir, `${name}.iso`)
    args.push('extractdvd', '-i', source, '-o', command.result)
  } else if (job === 'chd-to-cue') {
    command.result = path.join(outputDir, `${name}.cue`)
    args.push('extractcd', '-i', source, '-o', command.result)
  } else if (job === 'burn') {
    command.burned = true
    command.device = String(options.device || '').trim()
    args.push('-as', 'cdrecord', '-v', '-eject', `dev=${command.device}`, asToolPath(source))
  }
  return command
}

function run(payload) {
  if (child) return { ok: false, error: 'A build is already running. Wait for it to end.' }
  const job = String((payload && payload.job) || '')
  const spec = JOBS[job]
  if (!spec) return { ok: false, error: 'Pick a job first.' }

  const sourceText = String((payload && payload.source) || '').trim()
  if (!sourceText) return { ok: false, error: 'Pick a source first.' }
  const source = path.resolve(sourceText)
  if (!fs.existsSync(source)) return { ok: false, error: 'That source is not there.' }
  if (spec.kind === 'folder' && !format.isDirectory(source)) return { ok: false, error: 'That source is not a folder.' }
  if (spec.kind === 'file' && !format.isFile(source)) return { ok: false, error: 'That source is not a file.' }

  const label = String((payload && payload.label) || '')
  const force = Boolean(payload && payload.force)
  const device = String((payload && payload.device) || '').trim()
  const yes = Boolean(payload && payload.yes)
  const picked = String((payload && payload.output) || '').trim()

  if (job === 'burn') {
    if (!/^[A-Za-z]:?$|^\/dev\/sr\d+$/.test(device)) return { ok: false, error: 'Name the optical drive, such as E:.' }
    if (!yes) return { ok: false, error: 'Burning erases the disc in the drive. Tick the box to confirm first.' }
  }

  let outputDir = ''
  if (spec.output !== 'burn' && spec.output !== 'inplace') {
    outputDir = picked ? path.resolve(picked) : path.dirname(source)
    try {
      fs.mkdirSync(outputDir, { recursive: true })
    } catch (error) {
      return { ok: false, error: `The output folder could not be made: ${String(error.message || error)}` }
    }
  }

  let plan = null
  let biosFiles = []
  if (job === 'loader-folder' || job === 'loader-iso') {
    try {
      plan = format.planLoader(source)
      biosFiles = format.planBios(source)
    } catch (error) {
      return { ok: false, error: String(error.message || error) }
    }
    const problem = format.loaderProblem(plan, source)
    if (problem) return { ok: false, error: problem }
  }

  const settings = readSettings()
  saveSettings({ ...settings, ...(picked ? { lastOutput: picked } : {}), ...(label ? { label } : {}) })

  if (job === 'loader-folder') {
    const target = path.join(outputDir, `${path.basename(source)}-disc`)
    const temporary = `${target}.building`
    try {
      freeFolder(target, force)
      fs.rmSync(temporary, { recursive: true, force: true })
      let counts
      try {
        counts = format.writeLoaderTree(plan.discs, temporary, biosFiles)
        fs.renameSync(temporary, target)
      } catch (error) {
        fs.rmSync(temporary, { recursive: true, force: true })
        throw error
      }
      send('disc:builder-done', {
        ok: true,
        result: target,
        bytes: 0,
        folder: true,
        discs: counts.games,
        bios: counts.bios,
      })
      return { ok: true }
    } catch (error) {
      return { ok: false, error: `The disc folder could not be written: ${String(error.message || error)}` }
    }
  }

  let command
  let staging = ''
  try {
    if (job === 'loader-iso') {
      command = commandFor('loader-iso', source, outputDir, { label })
      freeFile(command.result, force)
      // The tree is staged outside the source and outside the output, then the ISO is built from it.
      staging = fs.mkdtempSync(path.join(os.tmpdir(), 'netstar-loader-'))
      format.writeLoaderTree(plan.discs, staging, biosFiles)
      const from = toolPath(command.tool, source)
      const to = toolPath(command.tool, staging)
      command.args = command.args.map((arg) => (arg === from ? to : arg))
      command.games = plan.discs.length
      command.bios = biosFiles.length
    } else {
      command = commandFor(job, source, outputDir, { label, device })
      if (command.result && !command.inPlace) {
        if (command.folder) freeFolder(command.result, force)
        else freeFile(command.result, force)
      }
    }
  } catch (error) {
    if (staging) fs.rmSync(staging, { recursive: true, force: true })
    return { ok: false, error: String(error.message || error) }
  }

  const display = `${path.basename(command.tool)} ${command.args
    .map((arg) => (arg.includes(' ') ? `"${arg}"` : arg))
    .join(' ')}`
  send('disc:builder-log', `> ${display}\n`)
  send('disc:builder-running', { job, result: command.result })

  child = spawn(command.tool, command.args, { cwd: outputDir || path.dirname(source), windowsHide: true })
  const forward = (chunk) => send('disc:builder-log', String(chunk))
  child.stdout.on('data', forward)
  child.stderr.on('data', forward)
  child.on('error', (error) => {
    child = null
    if (staging) fs.rmSync(staging, { recursive: true, force: true })
    send('disc:builder-done', { ok: false, error: String(error.message || error), result: command.result || '' })
  })
  child.on('close', (code) => {
    child = null
    if (staging) fs.rmSync(staging, { recursive: true, force: true })
    if (code === 0 && command.burned) {
      send('disc:builder-done', { ok: true, burned: true, result: path.resolve(source), device: command.device })
      return
    }
    const made =
      command.result && (command.folder ? format.isDirectory(command.result) : fs.existsSync(command.result))
    if (code === 0 && made) {
      if (command.folder) {
        send('disc:builder-done', { ok: true, result: command.result, folder: true })
      } else {
        const bytes = fs.statSync(command.result).size
        send('disc:builder-done', {
          ok: true,
          result: command.result,
          bytes,
          ...(command.inPlace ? { inPlace: true } : {}),
          ...(command.games !== undefined ? { discs: command.games, bios: command.bios } : {}),
        })
      }
    } else {
      send('disc:builder-done', {
        ok: false,
        error: code === 0 ? 'The tool finished but wrote no result.' : `The tool stopped with code ${code}.`,
        result: command.result || '',
      })
    }
  })
  return { ok: true }
}

// --- The sheet's requests -----------------------------------------------------------------------

function state() {
  const settings = readSettings()
  return {
    jobs: Object.entries(JOBS).map(([id, spec]) => ({
      id,
      label: spec.label,
      kind: spec.kind,
      tool: spec.tool,
      output: spec.output,
    })),
    tools: tools(),
    platformKeys: format.platformKeys(),
    output: settings.lastOutput || '',
    label: settings.label || '',
    running: Boolean(child),
  }
}

function choose(options) {
  const parent = parentWindow()
  return parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options)
}

async function pickSource(job) {
  const spec = JOBS[String(job || '')]
  if (!spec) return { ok: false, error: 'Pick a job first.' }
  const title =
    spec.kind === 'folder'
      ? job === 'xiso'
        ? 'Choose the Xbox game folder'
        : 'Choose the folder to build'
      : job === 'burn'
        ? 'Choose the ISO to burn'
        : job === 'xiso-image'
          ? 'Choose the full Xbox disc image'
          : 'Choose the disc image'
  const result = await choose({
    title,
    properties: spec.kind === 'folder' ? ['openDirectory'] : ['openFile'],
  })
  if (result.canceled || result.filePaths.length === 0) return { ok: false, cancelled: true }
  return { ok: true, path: path.resolve(result.filePaths[0]) }
}

async function pickOutput() {
  const settings = readSettings()
  const result = await choose({
    title: 'Choose the output folder',
    buttonLabel: 'Use this folder',
    defaultPath: settings.lastOutput || app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) return { ok: false, cancelled: true }
  const folder = path.resolve(result.filePaths[0])
  saveSettings({ ...settings, lastOutput: folder })
  return { ok: true, path: folder }
}

function plan(source) {
  const target = String(source || '')
  if (!target || !fs.existsSync(target)) return { ok: false, error: 'Pick a source first.' }
  try {
    const result = format.planLoader(target)
    const bios = format.planBios(target)
    const problem = format.loaderProblem(result, target)
    if (problem) return { ok: false, error: problem }
    return {
      ok: true,
      discs: result.discs.length,
      platforms: [...new Set(result.discs.map((disc) => disc.key))],
      bios: bios.length,
      boxart: result.discs.reduce((total, disc) => total + (disc.boxart ? disc.boxart.length : 0), 0),
    }
  } catch (error) {
    return { ok: false, error: String(error.message || error) }
  }
}

function openFolder(folder) {
  const target = String(folder || '')
  if (target && fs.existsSync(target)) shell.openPath(target)
  return { ok: true }
}

module.exports = {
  setSender,
  setParent,
  state,
  pickSource,
  pickOutput,
  run,
  plan,
  download: downloadTools,
  openFolder,
  toolsDir,
}
