'use strict'

// SendInput, the one place NetStar Shell injects input into Windows: pointer.js drives the mouse and two
// shortcuts with it, and the on-screen keyboard types every key with it. It lives in one module so
// INPUT is described once and there is only one set of koffi type names in the process.

const koffi = require('koffi')

const FLAGS = {
  move: 0x0001,
  leftDown: 0x0002,
  leftUp: 0x0004,
  rightDown: 0x0008,
  rightUp: 0x0010,
  wheel: 0x0800,
  hWheel: 0x01000,
}

const INPUT_MOUSE = 0
const INPUT_KEYBOARD = 1
const KEYEVENTF_EXTENDEDKEY = 0x0001
const KEYEVENTF_KEYUP = 0x0002
const KEYEVENTF_UNICODE = 0x0004

// The keys a real keyboard reports with the extended flag: the arrows, the six navigation keys, the
// Windows keys and the four media keys. Sent without it they arrive as their numpad twins, and a
// browser ignores them — Alt+Left is Back only when the Left is the extended key.
const EXTENDED_KEYS = new Set([
  0x21, // Page Up
  0x22, // Page Down
  0x23, // End
  0x24, // Home
  0x25, // Left
  0x26, // Up
  0x27, // Right
  0x28, // Down
  0x2d, // Insert
  0x2e, // Delete
  0x5b, // Left Windows
  0x5c, // Right Windows
  0x5d, // Menu
  // The media keys a real keyboard sends from (E0 19, E0 10, E0 24, E0 22): next, previous, stop
  // and play/pause.
  0xb0,
  0xb1,
  0xb2,
  0xb3,
])

const MOUSEINPUT = koffi.struct('SENDINPUT_MOUSEINPUT', {
  dx: 'int32',
  dy: 'int32',
  mouseData: 'uint32',
  dwFlags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'void *',
})

const KEYBDINPUT = koffi.struct('SENDINPUT_KEYBDINPUT', {
  wVk: 'uint16',
  wScan: 'uint16',
  dwFlags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'void *',
})

const HARDWAREINPUT = koffi.struct('SENDINPUT_HARDWAREINPUT', {
  uMsg: 'uint32',
  wParamL: 'uint16',
  wParamH: 'uint16',
})

const INPUTUNION = koffi.union('SENDINPUT_INPUTUNION', {
  mi: MOUSEINPUT,
  ki: KEYBDINPUT,
  hi: HARDWAREINPUT,
})

const INPUT = koffi.struct('SENDINPUT_INPUT', { type: 'uint32', u: INPUTUNION })

let api = null

// Loads user32 the first time input is sent. Throws when it cannot, so a caller can report it.
function ready() {
  if (api) return api
  const user32 = koffi.load('user32.dll')
  api = {
    send: user32.func('uint32 SendInput(uint32 count, SENDINPUT_INPUT *inputs, int size)'),
    size: koffi.sizeof(INPUT),
  }
  return api
}

function send(inputs) {
  const target = ready()
  return Number(target.send(inputs.length, inputs, target.size))
}

function mouse(flags, options) {
  const dx = Number(options && options.dx) || 0
  const dy = Number(options && options.dy) || 0
  const data = Number(options && options.data) || 0
  return send([
    {
      type: INPUT_MOUSE,
      u: { mi: { dx, dy, mouseData: data >>> 0, dwFlags: flags, time: 0, dwExtraInfo: null } },
    },
  ])
}

function move(dx, dy) {
  return mouse(FLAGS.move, { dx, dy })
}

function wheel(amount) {
  return mouse(FLAGS.wheel, { data: amount })
}

// Positive scrolls right, negative left, the way a tilt wheel does.
function hwheel(amount) {
  return mouse(FLAGS.hWheel, { data: amount })
}

function keyInput(vk, flags, scan) {
  const extended = EXTENDED_KEYS.has(vk) ? KEYEVENTF_EXTENDEDKEY : 0
  return {
    type: INPUT_KEYBOARD,
    u: { ki: { wVk: vk, wScan: scan || 0, dwFlags: (flags || 0) | extended, time: 0, dwExtraInfo: null } },
  }
}

// A key pressed and released with the modifiers held around it, in one batch, so the combination
// registers as the shortcut rather than as separate keys.
function press(vk, modifiers) {
  const held = Array.isArray(modifiers) ? modifiers : []
  const inputs = []
  for (const modifier of held) inputs.push(keyInput(modifier, 0))
  inputs.push(keyInput(vk, 0))
  inputs.push(keyInput(vk, KEYEVENTF_KEYUP))
  for (let index = held.length - 1; index >= 0; index -= 1) inputs.push(keyInput(held[index], KEYEVENTF_KEYUP))
  return send(inputs)
}

function pressOnce(vk) {
  return press(vk, [])
}

// A character typed as itself, whatever the keyboard layout: the on-screen keyboard sends what its
// keycap says, so Shift, AltGr and dead keys never get a say.
function typeChar(char) {
  const code = String(char).charCodeAt(0)
  if (!code) return 0
  return send([keyInput(0, KEYEVENTF_UNICODE, code), keyInput(0, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, code)])
}

function typeText(text) {
  let sent = 0
  for (const char of String(text)) sent += typeChar(char)
  return sent
}

module.exports = { FLAGS, ready, mouse, move, wheel, hwheel, press, pressOnce, typeText }
