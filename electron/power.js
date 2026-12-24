'use strict'

const { execFile } = require('node:child_process')
const koffi = require('koffi')

const kernel32 = koffi.load('kernel32.dll')
const SYSTEM_POWER_STATUS = koffi.struct('NETSTAR_SYSTEM_POWER_STATUS', {
  ACLineStatus: 'uint8',
  BatteryFlag: 'uint8',
  BatteryLifePercent: 'uint8',
  SystemStatusFlag: 'uint8',
  BatteryLifeTime: 'uint32',
  BatteryFullLifeTime: 'uint32',
})
const GetSystemPowerStatus = kernel32.func('int32 GetSystemPowerStatus(_Out_ NETSTAR_SYSTEM_POWER_STATUS *status)')

let cached = null
let cachedAt = 0

function run(args, timeout = 5000) {
  return new Promise((resolve) => {
    execFile(
      'powercfg.exe',
      args,
      { windowsHide: true, timeout, maxBuffer: 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: error ? String(error.message || error) : '',
        })
      },
    )
  })
}

function battery() {
  const pointer = koffi.alloc(SYSTEM_POWER_STATUS, 1)
  if (!GetSystemPowerStatus(pointer)) return null
  const status = koffi.decode(pointer, SYSTEM_POWER_STATUS)
  const noBattery = Boolean(status.BatteryFlag & 128)
  const percent = status.BatteryLifePercent === 255 ? null : status.BatteryLifePercent
  return {
    present: !noBattery,
    percent,
    charging: Boolean(status.BatteryFlag & 8),
    ac: status.ACLineStatus === 1,
    unknown: status.ACLineStatus === 255,
    // How long until empty (or until full, while charging); 0xFFFFFFFF is Windows saying it does not
    // know, which is the usual answer for the first seconds after a charger is plugged in.
    minutes: status.BatteryLifeTime === 4294967295 ? null : Math.round(status.BatteryLifeTime / 60),
  }
}

function parsePlans(text) {
  const plans = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = /Power Scheme GUID:\s*([0-9a-f-]{36})\s*(?:\(([^)]*)\))?/i.exec(line)
    if (match) plans.push({ id: match[1], name: (match[2] || 'Power plan').trim() })
  }
  return plans
}

async function status(force = false) {
  const now = Date.now()
  if (!force && cached && now - cachedAt < 5000) return cached
  const [list, active] = await Promise.all([run(['/list']), run(['/getactivescheme'])])
  const plans = list.ok ? parsePlans(list.stdout) : []
  const activeMatch = /Power Scheme GUID:\s*([0-9a-f-]{36})/i.exec(active.stdout || '')
  cached = {
    ok: list.ok,
    battery: battery(),
    plans,
    active: activeMatch ? activeMatch[1] : '',
    error: list.ok ? '' : list.stderr || list.error,
  }
  cachedAt = now
  return cached
}

async function setPlan(id) {
  const guid = String(id || '').trim()
  if (!/^[0-9a-f-]{36}$/i.test(guid)) return { ok: false, error: 'Choose a power plan first.' }
  const result = await run(['/setactive', guid])
  if (!result.ok) return { ok: false, error: result.stderr || result.error || 'Windows rejected that power plan.' }
  cached = null
  return { ok: true, status: await status(true) }
}

module.exports = { status, setPlan, battery, parsePlans }
