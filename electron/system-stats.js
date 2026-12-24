'use strict'

// What NetStar Shell is using on this PC, for the About pane: its own processes' memory, what the PC has
// free, and the graphics card. The memory numbers are asked of Electron itself, which costs nothing.
// The video memory comes from Windows' GPU performance counters, which costs a PowerShell start, so
// that answer is kept for a few seconds and is only read while the pane is open.

const { execFile } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { app } = require('electron')

// One answer serves every question inside this window, so the counters are read a few times a minute
// at most while the pane is open.
const FRESH_MS = 3000
// A read that fails is tried again a minute later rather than on every pass: a PC with the GPU
// counters off would otherwise start PowerShell every three seconds for nothing.
const RETRY_MS = 60000
// A PowerShell start that never answers must not hold the pane.
const TIMEOUT_MS = 8000

// 'local usage' is the video memory Windows attributes to a process on its adapter, and it is the
// one counter that is there for an Electron process: its 'dedicated usage' is reported as zero when
// the compositor keeps its buffers in system memory. $pid is PowerShell's own id, so NetStar Shell's
// processes come in as another name.
const SCRIPT = [
  "param([string]$Pids = '')",
  "$wanted = @($Pids.Split(',') | Where-Object { $_ } | ForEach-Object { [int]$_ })",
  "$gpu = Get-CimInstance Win32_VideoController | Where-Object { $_.Name -and $_.Name -notmatch 'Remote|Basic' } | Select-Object -First 1",
  '$own = 0',
  '$all = 0',
  'try {',
  "  $samples = (Get-Counter '\\GPU Process Memory(*)\\*' -ErrorAction Stop).CounterSamples",
  '  foreach ($sample in $samples) {',
  "    $kind = ($sample.Path -split '\\)')[-1].Trim()",
  "    if ($sample.Path -notmatch 'local usage$') { continue }",
  '    if ($sample.CookedValue -le 0) { continue }',
  '    $all = $all + $sample.CookedValue',
  "    if ($sample.InstanceName -match 'pid_(\\d+)') {",
  '      if ($wanted -contains [int]$Matches[1]) { $own = $own + $sample.CookedValue }',
  '    }',
  '  }',
  '} catch {',
  '}',
  '[pscustomobject]@{',
  "  gpu = if ($gpu) { [string]$gpu.Name } else { '' }",
  "  driver = if ($gpu) { [string]$gpu.DriverVersion } else { '' }",
  '  vramOwn = [int64]$own',
  '  vramAll = [int64]$all',
  '} | ConvertTo-Json -Compress',
  '',
].join('\n')

let scriptFile = ''
let gpuRead = { at: 0, value: null }

function writeScript() {
  if (scriptFile && fs.existsSync(scriptFile)) return scriptFile
  scriptFile = path.join(os.tmpdir(), `netstar-about-${process.pid}.ps1`)
  fs.writeFileSync(scriptFile, SCRIPT, 'utf8')
  return scriptFile
}

function bytesOf(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

// The counters print JSON after their own banner, so the object starts at the first brace.
function parse(text) {
  const start = String(text || '').indexOf('{')
  if (start < 0) return null
  const found = JSON.parse(String(text).slice(start))
  return {
    name: String(found.gpu || ''),
    driver: String(found.driver || ''),
    own: bytesOf(found.vramOwn),
    all: bytesOf(found.vramAll),
  }
}

function readGpu(pids) {
  return new Promise((resolve) => {
    let file
    try {
      file = writeScript()
    } catch {
      resolve(null)
      return
    }
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, '-Pids', pids.join(',')],
      { windowsHide: true, timeout: TIMEOUT_MS },
      (error, stdout) => {
        if (error) {
          resolve(null)
          return
        }
        try {
          resolve(parse(stdout))
        } catch {
          resolve(null)
        }
      },
    )
  })
}

// NetStar Shell's own processes: the main one, its GPU and renderer processes, and the helpers. Working set
// is the memory Windows has to keep for a process, which is the number to show a person.
function memoryOf(metrics) {
  let used = 0
  for (const metric of metrics) {
    used += Number((metric.memory && metric.memory.workingSetSize) || 0) * 1024
  }
  return { used, total: os.totalmem(), free: os.freemem(), processes: metrics.length }
}

async function read() {
  let metrics = []
  try {
    metrics = app.getAppMetrics() || []
  } catch {
    metrics = []
  }
  const due = Date.now() - gpuRead.at > (gpuRead.value ? FRESH_MS : RETRY_MS)
  if (due) {
    const value = await readGpu(metrics.map((metric) => metric.pid))
    gpuRead = { at: Date.now(), value: value || gpuRead.value }
  }
  return {
    memory: memoryOf(metrics),
    gpu: gpuRead.value,
    windows: process.getSystemVersion(),
    uptime: Math.round(process.uptime()),
  }
}

module.exports = { read }
