'use strict'

// The on-screen key grid: it draws the keys, keeps the selection, shift, caps and modifier state,
// and hands every key to the host to be typed into the focused window. All navigation arrives as
// actions from the host's keyboard window — NetStar Shell's electron/keyboard.js is the one today — since
// the window itself never takes focus.
//
// The grid is drawn in the shell's own theme, which sits beside it in the core (../theme): the host
// passes the prefs it saved through window.keyboard.prefs — palette, secondary, dim and font — and the
// theme module applies them, so the grid looks the same in either program.
//
// Two layouts share the one window: the full keyboard, and the controller pad drawn for a PIN field.
// The host says which before each open, so a PIN field never gets the full grid with the letters
// simply unreachable.

const api = window.keyboard
const beforeEl = document.getElementById('before')
const afterEl = document.getElementById('after')
const rowsEl = document.getElementById('rows')
const padEl = document.getElementById('pad')
const hintEl = document.getElementById('hint')
const predictionsEl = document.getElementById('predictions')
const predictionEl = document.getElementById('prediction')

const VK = {
  TAB: 0x09,
  ENTER: 0x0d,
  BACK: 0x08,
  LEFT: 0x25,
  UP: 0x26,
  RIGHT: 0x27,
  DOWN: 0x28,
  SPACE: 0x20,
  CTRL: 0x11,
  ALT: 0x12,
  WIN: 0x5b,
}

const SHIFT_TAP_MS = 350 // a second tap inside this window locks (caps lock)
const NORMAL_HINT =
  'D-pad move · R-stick move window · L2/R2 size · A type · X backspace · Y space · L1/R1 words · R3 shift · B close'
const NINTENDO_HINT =
  'D-pad move · R-stick move window · L2/R2 size · B type · Y backspace · X space · L1/R1 words · R3 shift · A close'
// The PIN pad follows the keypad Windows 11 draws when a controller is plugged in at sign-in: each
// button types its own digit, so there is no key to walk to and no highlight.
const PIN_HINT =
  'The buttons type their digits · View backspace · A enter · B close · R-stick move window'
const PIN_NINTENDO_HINT =
  'The buttons type their digits · Minus backspace · A enter · B close · R-stick move window'

// The dictionary sits beside this page in words.js: the 20,000 most common English words, in the
// order they are used. The short list below is only a fallback for a host that ships the grid without
// that file.
const FALLBACK_WORDS = (
  'a about above after again against all almost along already also always am an and another any anyone ' +
  'anything are around as ask at away back bad be because been before being below best better between ' +
  'big both bring but buy by call came can cannot car care carry change check child children city close ' +
  'come could country course cut day did different do does done dont down draw drive each early easy eat ' +
  'end enough even ever every everyone everything example eye face family far fast father feel few find ' +
  'fine fire first five follow food for found four free friend from full game games gave get give go good ' +
  'got great green group grow had half hand happy hard has have he head hear heart help her here high him ' +
  'his hold home hope hot hour house how however idea if important in inside into is it its job just keep ' +
  'key kind know land large last late later learn leave left less let letter life light like line list ' +
  'little live long look lose lot love low made main make man many may maybe me mean men might mind minute ' +
  'miss money more morning most mother move much music must my name near need never new next nice night ' +
  'no none nor not nothing now number of off often oh old on once one only open or other our out over own ' +
  'page paper part pass past pay people perhaps person phone pick place plan play please point put question ' +
  'quick quite rain read ready real really red remember rest right room run said same saw say school see ' +
  'seem seen send set seven she short should show side since six small so some someone something sometimes ' +
  'son soon sorry sound start state stay still stop story such sure take talk tell ten than thank thanks ' +
  'that the their them then there these they thing think this those though three through time to today ' +
  'together too took top town try turn two under until up upon us use very wait walk want was watch water ' +
  'way we week well went were what when where which while white who whole why will win window wish with ' +
  'without woman women word work world would write wrong year yes yesterday yet you young your ' +
  'account address answer app back button cancel change channel confirm connect console controller ' +
  'delete display download email enter error exit file folder hello help home install keyboard launch ' +
  'library login logout menu message movie music name netflix network next night note okay online open ' +
  'password pause photo picture play please power previous profile queue record remove rename repeat ' +
  'resume save search select settings setup sign skip song start stop store stream switch title update ' +
  'user video volume welcome wifi youtube'
).split(' ')

const WORDS =
  Array.isArray(window.KEYBOARD_WORDS) && window.KEYBOARD_WORDS.length ? window.KEYBOARD_WORDS : FALLBACK_WORDS
const MAX_SUGGESTIONS = 6
// The words common enough to count as whole on their own. A rare entry such as "hel" is in the
// dictionary too, but nobody typing it means the word: they mean "help".
const COMMON_WORDS = new Set(WORDS.slice(0, 3000))

function charKey(char, shifted) {
  return { label: char, shift: shifted || '', action: 'char', char }
}

// The console keyboard's layout, row for row: the number line, qwerty, home, letters, then the
// command line with Shift, Backspace, Space and Line Break, and the bottom line with the arrows and
// the keys that change what the grid types. The symbol page keeps the same two command lines, so a
// hand on the pad never has to learn a second shape.
const COMMAND_ROW = [
  { label: 'Shift', action: 'shift', compact: '⇧' },
  { label: 'Bksp', action: 'backspace', compact: '⌫' },
  { label: 'Space', action: 'space', wide: true },
  { label: 'Line Break', action: 'key', vk: VK.ENTER, line: true, compact: '⏎' },
]

// The bottom line holds ten keys, so they are cut to the width of a letter key and the page key takes
// the room its word needs.
function bottomRow(pageLabel) {
  return [
    { label: '←', action: 'key', vk: VK.LEFT, narrow: true },
    { label: '↑', action: 'key', vk: VK.UP, narrow: true },
    { label: '↓', action: 'key', vk: VK.DOWN, narrow: true },
    { label: '→', action: 'key', vk: VK.RIGHT, narrow: true },
    { label: pageLabel, action: 'page', mid: true },
    { label: 'Tab', action: 'key', vk: VK.TAB, narrow: true },
    { label: 'Ctrl', action: 'modifier', vk: VK.CTRL, narrow: true },
    { label: 'Alt', action: 'modifier', vk: VK.ALT, narrow: true },
    { label: 'Win', action: 'modifier', vk: VK.WIN, narrow: true, compact: '⊞' },
    { label: 'Done', action: 'done', narrow: true, compact: 'OK' },
  ]
}

const TEXT_LAYOUT = [
  { indent: 0, keys: '1234567890'.split('').map((char) => charKey(char)) },
  { indent: 0, keys: 'qwertyuiop'.split('').map((char) => charKey(char)) },
  { indent: 0, keys: 'asdfghjkl'.split('').map((char) => charKey(char)) },
  { indent: 0, keys: 'zxcvbnm'.split('').map((char) => charKey(char)) },
  { indent: 0, keys: COMMAND_ROW },
  { indent: 0, keys: bottomRow('Symbols') },
]

// The symbol page: the same grid, holding the marks the letter page has no room for.
const SYMBOL_LAYOUT = [
  { indent: 0, keys: '!@#$%^&*()'.split('').map((char) => charKey(char)) },
  { indent: 0, keys: ['-', '_', '=', '+', '[', ']', '{', '}', '\\', '|'].map((char) => charKey(char)) },
  { indent: 0, keys: [';', ':', "'", '"', ',', '.', '<', '>', '/', '?'].map((char) => charKey(char)) },
  { indent: 0, keys: ['`', '~', '^', '&', '*', '(', ')'].map((char) => charKey(char)) },
  { indent: 0, keys: COMMAND_ROW },
  { indent: 0, keys: bottomRow('Letters') },
]

let mode = 'text'
let layout = TEXT_LAYOUT
let selectedRow = 0
let selectedCol = 0
let text = ''
let cursor = 0
let shift = false
let caps = false
let lastShiftAt = 0
let nintendo = false
let pick = 0 // which suggestion R1 would take
let lastWord = '' // the word the pick belongs to, so a new word starts at the top of the list
let focus = 'grid' // 'grid' for the keys, 'predictions' once the D-pad has walked into the list
const modifiers = new Set()
const keyEls = []

function applyHint() {
  if (mode === 'pin') hintEl.textContent = nintendo ? PIN_NINTENDO_HINT : PIN_HINT
  else hintEl.textContent = nintendo ? NINTENDO_HINT : NORMAL_HINT
  // The pad's own button names follow the controller that is plugged in.
  for (const name of document.querySelectorAll('.pad-name[data-xbox]')) {
    name.textContent = nintendo ? name.dataset.nintendo : name.dataset.xbox
  }
}

// The PIN mode swaps the letter grid for the controller pad. The grid is kept in the page, so coming
// back to it draws the same keys rather than rebuilding them.
function showPad(on) {
  padEl.hidden = !on
  rowsEl.hidden = on
}

function buildRows() {
  rowsEl.textContent = ''
  keyEls.length = 0
  for (const row of layout) {
    const rowEl = document.createElement('div')
    rowEl.className = 'row'
    rowEl.style.setProperty('--indent', `${row.indent}px`)
    const elements = []
    for (const key of row.keys) {
      const el = document.createElement('span')
      const classes = ['key']
      if (key.action !== 'char') classes.push('action')
      if (key.wide) classes.push('wide')
      if (key.line) classes.push('line')
      if (key.narrow) classes.push('narrow')
      if (key.mid) classes.push('mid')
      el.className = classes.join(' ')
      const label = document.createElement('span')
      label.className = 'label'
      label.textContent = key.label
      el.append(label)
      if (key.shift) {
        const badge = document.createElement('span')
        badge.className = 'badge'
        badge.textContent = key.shift
        el.append(badge)
      }
      if (key.compact) {
        el.classList.add('compact-label')
        const compact = document.createElement('span')
        compact.className = 'compact'
        compact.textContent = key.compact
        el.append(compact)
      }
      rowEl.append(el)
      elements.push({ el, label })
    }
    rowsEl.append(rowEl)
    keyEls.push(elements)
  }
}

function shiftedChar(key) {
  if (key.shift) return shift ? key.shift : key.char
  return shift ? key.char.toUpperCase() : key.char
}

function render() {
  keyEls.forEach((row, rowIndex) => {
    row.forEach((entry, colIndex) => {
      const key = layout[rowIndex].keys[colIndex]
      entry.el.classList.toggle('selected', rowIndex === selectedRow && colIndex === selectedCol)
      entry.el.classList.toggle(
        'on',
        (key.action === 'modifier' && modifiers.has(key.vk)) || (key.action === 'shift' && (shift || caps)),
      )
      if (key.action === 'char' && /[a-z]/.test(key.char)) {
        entry.label.textContent = shift ? key.char.toUpperCase() : key.char
      }
    })
  })
  // A PIN is never drawn: the message line shows one dot per digit, and so much after the caret.
  beforeEl.textContent = mode === 'pin' ? '•'.repeat(cursor) : text.slice(0, cursor)
  afterEl.textContent = mode === 'pin' ? '•'.repeat(text.length - cursor) : text.slice(cursor)
  // The right column shows the key under the selection at a size that reads across a room, and the
  // word being typed beside it — or the word it is about to become.
  renderPredictions()
}

// The big box lists the words the typed letters could become, most used first, with the one R1 would
// take marked. The bar under it shows the word as it stands.
function renderPredictions() {
  const word = currentWord()
  if (word !== lastWord) {
    lastWord = word
    pick = 0
  }
  const list = suggestions()
  if (pick >= list.length) pick = 0
  // An empty list cannot hold the D-pad: the keys take it back.
  if (!list.length) focus = 'grid'
  predictionsEl.classList.toggle('focused', focus === 'predictions')
  predictionsEl.textContent = ''
  for (let index = 0; index < list.length; index += 1) {
    const item = document.createElement('span')
    item.className = index === pick ? 'prediction-item selected' : 'prediction-item'
    item.textContent = cased(list[index], word)
    predictionsEl.append(item)
  }
  predictionEl.textContent = word
}

// The word the cursor is in, from the letters just before it.
function currentWord() {
  const match = /([A-Za-z']+)$/.exec(text.slice(0, cursor))
  return match ? match[1] : ''
}

// The words that start with what has been typed, most used first. A word already typed whole is not
// half of a longer one, so "the" offers nothing instead of turning into "them".
function suggestions() {
  const word = currentWord()
  if (!word) return []
  const lower = word.toLowerCase()
  if (COMMON_WORDS.has(lower)) return []
  const out = []
  for (const candidate of WORDS) {
    if (candidate.length <= word.length || !candidate.startsWith(lower)) continue
    out.push(candidate)
    if (out.length === MAX_SUGGESTIONS) break
  }
  return out
}

// The player's own capital is kept: "Hel" offers "Hello", not "hello".
function cased(candidate, typed) {
  if (!typed) return candidate
  return typed[0] === typed[0].toUpperCase() ? candidate[0].toUpperCase() + candidate.slice(1) : candidate
}

// R1 takes the marked word: only the letters still missing are typed, so the word lands whole.
function acceptPrediction() {
  const next = suggestions()[pick]
  if (!next) return
  const rest = cased(next, currentWord()).slice(currentWord().length)
  if (!rest) return
  api.type(rest)
  insert(rest)
  focus = 'grid'
  render()
}

// L1 walks down the list, so a word other than the first is one press away.
function nextWord() {
  const list = suggestions()
  if (list.length < 2) return
  pick = (pick + 1) % list.length
  render()
}

// One character, or the rest of a predicted word: the cursor moves past whatever was added.
function insert(value) {
  text = text.slice(0, cursor) + value + text.slice(cursor)
  cursor += value.length
}

function toggleShift() {
  const now = Date.now()
  const double = now - lastShiftAt <= SHIFT_TAP_MS
  lastShiftAt = now
  if (caps) {
    // Any tap while locked turns it off entirely.
    caps = false
    shift = false
  } else if (double) {
    caps = true
    shift = true
  } else {
    shift = !shift
  }
}

// A modifier combination runs a command instead of typing text, so nothing is previewed.
function command(vk) {
  api.combo(vk, [...modifiers])
  modifiers.clear()
}

function press(key) {
  switch (key.action) {
    case 'char': {
      if (modifiers.size && /[a-z0-9]/i.test(key.char)) {
        command(key.char.toUpperCase().charCodeAt(0))
      } else {
        const char = shiftedChar(key)
        api.type(char)
        insert(char)
        if (shift && !caps) shift = false
      }
      break
    }
    case 'key': {
      if (key.vk === VK.LEFT) cursor = Math.max(0, cursor - 1)
      else if (key.vk === VK.RIGHT) cursor = Math.min(text.length, cursor + 1)
      if (modifiers.size) command(key.vk)
      else api.key(key.vk)
      // Enter is the end of what was being typed, so it goes through and then the keyboard goes with
      // it: on the PIN pad that is the submit, and on the full grid it is Done without reaching for B.
      if (key.vk === VK.ENTER) api.close()
      break
    }
    case 'space':
      if (modifiers.size) command(VK.SPACE)
      else {
        api.type(' ')
        insert(' ')
      }
      break
    case 'backspace':
      api.key(VK.BACK)
      if (cursor > 0) {
        text = text.slice(0, cursor - 1) + text.slice(cursor)
        cursor -= 1
      }
      break
    case 'modifier':
      if (modifiers.has(key.vk)) modifiers.delete(key.vk)
      else modifiers.add(key.vk)
      break
    case 'shift':
      toggleShift()
      break
    case 'page':
      setLayout(layout === TEXT_LAYOUT ? SYMBOL_LAYOUT : TEXT_LAYOUT)
      break
    case 'done':
      api.close()
      break
    default:
      break
  }
  render()
}

// A new grid keeps the selection where it was, pulled back inside the rows the new page has.
function setLayout(next) {
  layout = next
  buildRows()
  selectedRow = Math.min(selectedRow, layout.length - 1)
  selectedCol = Math.min(selectedCol, layout[selectedRow].keys.length - 1)
  render()
}

// The D-pad walks the keys, and a press of right on the last key of a row carries on into the
// prediction list: up and down pick a word there, left comes back to the keys, and A takes the word.
function move(rowDelta, colDelta) {
  if (focus === 'predictions') {
    if (colDelta < 0) {
      focus = 'grid'
      selectedCol = layout[selectedRow].keys.length - 1
      render()
      return
    }
    const list = suggestions()
    if (rowDelta && list.length) {
      pick = Math.max(0, Math.min(list.length - 1, pick + rowDelta))
      render()
    }
    return
  }
  if (colDelta > 0 && selectedCol >= layout[selectedRow].keys.length - 1 && suggestions().length) {
    focus = 'predictions'
    pick = 0
    render()
    return
  }
  const nextRow = Math.min(layout.length - 1, Math.max(0, selectedRow + rowDelta))
  selectedRow = nextRow
  selectedCol = Math.min(layout[nextRow].keys.length - 1, Math.max(0, selectedCol + colDelta))
  render()
}

// A fresh keyboard each time it opens: it is typing into a new, unknown context, not continuing a
// previous session.
function reset() {
  text = ''
  cursor = 0
  shift = false
  caps = false
  lastShiftAt = 0
  selectedRow = 0
  selectedCol = 0
  pick = 0
  lastWord = ''
  focus = 'grid'
  modifiers.clear()
  render()
}

const ACTIONS = {
  up: () => move(-1, 0),
  down: () => move(1, 0),
  left: () => move(0, -1),
  right: () => move(0, 1),
  accept: () => (focus === 'predictions' ? acceptPrediction() : press(layout[selectedRow].keys[selectedCol])),
  // With the controller pad up there is no selected key, so A is the submit instead.
  enter: () => press({ action: 'key', vk: VK.ENTER }),
  backspace: () => press({ action: 'backspace' }),
  space: () => press({ action: 'space' }),
  shift: () => {
    toggleShift()
    render()
  },
  predict: acceptPrediction,
  nextWord,
  reset,
}

// The grid is drawn in the shell's own theme — palette, secondary, dim and font — so the host passes
// the prefs it saved and the theme module beside this page applies them exactly as every shell page
// does. The page's own width is the scale the host sized the window to.
function applyPrefs(prefs) {
  if (typeof window.applyNetStarTheme === 'function') window.applyNetStarTheme(prefs || {})
  applyScale()
}

function applyScale() {
  // The host sizes the window to the display's scale, so the page's own width is that scale: every
  // key is drawn in multiples of --ui and keeps its proportions on a 4K television. 872 is the
  // window's width at scale 1, which is the panel's own width plus a few pixels of slack.
  const scale = Math.max(0.36, Math.min(2.4, innerWidth / 872))
  document.documentElement.style.setProperty('--ui', scale.toFixed(3))
}

window.addEventListener('resize', applyScale, { passive: true })

if (api) {
  if (api.prefs) api.prefs().then(applyPrefs).catch(() => applyPrefs({}))
  if (api.onPrefs) api.onPrefs(applyPrefs)
  if (api.onHint) {
    api.onHint((value) => {
      nintendo = Boolean(value)
      applyHint()
    })
  }
  if (api.onMode) {
    api.onMode((value) => {
      const next = value === 'pin' ? 'pin' : 'text'
      if (next === mode) return
      mode = next
      document.body.classList.toggle('pin', mode === 'pin')
      showPad(mode === 'pin')
      // The pad draws its own buttons, so the grid stays the letter page underneath it.
      setLayout(TEXT_LAYOUT)
      reset()
      applyHint()
    })
  }
  api.onAction((action) => {
    // The controller pad names the digit its button types, since there is no key to walk to.
    const digit = /^type:(\d)$/.exec(action)
    if (digit) {
      press({ action: 'char', char: digit[1] })
      return
    }
    const run = ACTIONS[action]
    if (run) run()
  })
}

buildRows()
applyHint()
applyScale()
render()
