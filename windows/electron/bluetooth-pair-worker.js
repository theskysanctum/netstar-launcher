'use strict'

// Runs in a separate Node/Electron process. BluetoothAuthenticateDevice blocks until the native
// Windows pairing wizard closes, so it must never run on the launcher's main process.
const koffi = require('koffi')

const SYSTEMTIME = koffi.struct('NETSTAR_BT_WORKER_SYSTEMTIME', {
  wYear: 'uint16',
  wMonth: 'uint16',
  wDayOfWeek: 'uint16',
  wDay: 'uint16',
  wHour: 'uint16',
  wMinute: 'uint16',
  wSecond: 'uint16',
  wMilliseconds: 'uint16',
})
const BLUETOOTH_DEVICE_INFO = koffi.struct('NETSTAR_BT_WORKER_DEVICE_INFO', {
  dwSize: 'uint32',
  Address: 'uint64',
  ulClassofDevice: 'uint32',
  fConnected: 'int32',
  fRemembered: 'int32',
  fAuthenticated: 'int32',
  stLastSeen: SYSTEMTIME,
  stLastUsed: SYSTEMTIME,
  szName: koffi.array('uint16', 248),
})
const bth = koffi.load('bthprops.cpl')
const BluetoothAuthenticateDevice = bth.func(
  'uint32 BluetoothAuthenticateDevice(void *parent, void *radio, NETSTAR_BT_WORKER_DEVICE_INFO *info, str16 passkey, uint32 length)',
)

function respond(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`, () => process.exit(payload.ok ? 0 : 1))
}

const text = String(process.argv[2] || '').trim().replace(/[^0-9a-f]/gi, '')
if (!/^[0-9a-f]{12}$/i.test(text)) {
  respond({ ok: false, error: 'That Bluetooth device is invalid.' })
} else {
  try {
    const info = koffi.alloc(BLUETOOTH_DEVICE_INFO, 1)
    koffi.encode(info, BLUETOOTH_DEVICE_INFO, {
      dwSize: koffi.sizeof(BLUETOOTH_DEVICE_INFO),
      Address: BigInt(`0x${text}`),
    })
    const result = BluetoothAuthenticateDevice(null, null, info, null, 0)
    respond(
      result === 0
        ? { ok: true }
        : { ok: false, error: `Windows could not pair that device (${result}).` },
    )
  } catch (error) {
    respond({ ok: false, error: String((error && error.message) || error) })
  }
}
