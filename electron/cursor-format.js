'use strict'

// The bytes of NetStar Shell's pointer: an animated cursor (.ani) whose frames are a breathing accent
// dot inside a turning black-and-white ring. It is built here, away from the file system and the
// shell helper, so the format can be checked on its own.

// Three sizes, because a 32px pointer is small on a television and Windows only stretches the frame
// it is given. The drawing is described at 32px and scaled from there.
const SIZES = [32, 48, 64]
const FRAMES = 16 // one turn, 22.5° a frame
const TAU = Math.PI * 2
const OPACITY = 0.7 // the dot is 30% transparent; the ring is drawn solid

function geometry(size) {
  const scale = size / 32
  return {
    size,
    centre: size / 2,
    ring: Math.max(1, Math.round(1 * scale)), // dark edge that keeps the dot legible
    contour: Math.max(1, Math.round(1 * scale)), // light edge outside it, for dark backgrounds
    halo: Math.max(3, Math.round(11 * scale)), // inside edge of the turning ring
    haloOuter: Math.max(4, Math.round(14 * scale)), // outside edge; a gap stays between it and the dot
    radiusMin: Math.max(2, Math.round(6 * scale)),
    radiusMax: Math.max(3, Math.round(8 * scale)),
    line: Math.max(1, Math.round(1 * scale)),
  }
}

function accentColour(accent) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(accent || ''))
  if (!match) return [242, 242, 242]
  const value = parseInt(match[1], 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

// Which quadrant of the ring sits at this point, with the pattern turned by the frame's phase. Two
// quadrants are black and two white, so a small turn is visible rather than mapping onto itself.
function ringColour(dx, dy, turn) {
  const angle = (Math.atan2(dy, dx) + turn + TAU) % TAU
  const quadrant = Math.floor((angle / TAU) * 4)
  return quadrant % 2 === 0 ? [0, 0, 0] : [255, 255, 255]
}

// One frame of the breath and the turn: the dot swells and shrinks, dimming as it goes, while the
// ring steps round. `phase` is the frame's place in the loop, 0 to 1. Neither moves the hotspot, so
// the point being clicked stays under the dot. A still ring keeps the dot's breath, which is what
// makes the pointer easy to find without a rotating shape.
function framePixels(phase, colour, crossed, size, motion) {
  const shape = geometry(size)
  const breath = (1 - Math.cos(phase * TAU)) / 2
  const radius = shape.radiusMin + (shape.radiusMax - shape.radiusMin) * breath
  const alpha = OPACITY * (0.8 + 0.2 * breath)
  const turn = motion === 'still' ? 0 : phase * TAU
  const [red, green, blue] = colour
  const samples = 4 // per axis, so the round edge is smooth at cursor size
  const perPixel = samples * samples
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let covered = 0
      let alphaSum = 0
      let redSum = 0
      let greenSum = 0
      let blueSum = 0
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const dx = x + (sx + 0.5) / samples - shape.centre
          const dy = y + (sy + 0.5) / samples - shape.centre
          // The lined dot has a see-through line standing through it, running past its top and
          // bottom edges and through the ring.
          if (crossed && Math.abs(dx) <= shape.line) continue
          const distance = Math.sqrt(dx * dx + dy * dy)
          let sampleRed = 0
          let sampleGreen = 0
          let sampleBlue = 0
          let sampleAlpha = 0
          if (distance <= radius) {
            sampleRed = red
            sampleGreen = green
            sampleBlue = blue
            sampleAlpha = alpha
          } else if (distance <= radius + shape.ring) {
            sampleAlpha = alpha
          } else if (distance <= radius + shape.ring + shape.contour) {
            // A thin light contour: on dark content the dark edge alone leaves a dark accent hard to
            // see, and on light content the dark edge still separates it from the background.
            sampleRed = 255
            sampleGreen = 255
            sampleBlue = 255
            sampleAlpha = 0.9
          } else if (distance >= shape.halo && distance <= shape.haloOuter) {
            ;[sampleRed, sampleGreen, sampleBlue] = ringColour(dx, dy, turn)
            sampleAlpha = 1
          } else {
            continue
          }
          covered += 1
          alphaSum += sampleAlpha
          redSum += sampleRed * sampleAlpha
          greenSum += sampleGreen * sampleAlpha
          blueSum += sampleBlue * sampleAlpha
        }
      }
      if (!covered) continue
      const index = ((size - 1 - y) * size + x) * 4 // DIB rows run bottom-up
      pixels[index] = Math.round(blueSum / alphaSum)
      pixels[index + 1] = Math.round(greenSum / alphaSum)
      pixels[index + 2] = Math.round(redSum / alphaSum)
      pixels[index + 3] = Math.round((255 * alphaSum) / perPixel)
    }
  }
  return pixels
}

// 1bpp mask rows, each padded to four bytes.
function maskBytes(size) {
  return size * Math.ceil(size / 32) * 4
}

// `maskFill` is the 1bpp transparency mask: 0 draws the colour data, 0xFF leaves the screen alone.
// The dot relies on its alpha channel; a cursor with no colour at all needs the mask to say so, or
// Windows paints the zeroed pixels as an opaque black square.
function bitmap(pixels, size, maskFill = 0) {
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0) // biSize
  header.writeInt32LE(size, 4) // biWidth
  header.writeInt32LE(size * 2, 8) // biHeight: the colour image plus its mask
  header.writeUInt16LE(1, 12) // biPlanes
  header.writeUInt16LE(32, 14) // biBitCount
  header.writeUInt32LE(pixels.length + maskBytes(size), 20) // biSizeImage
  return Buffer.concat([header, pixels, Buffer.alloc(maskBytes(size), maskFill)])
}

// One cursor image: directory, entry with the hotspot, then the bitmap.
function image(pixels, size, maskFill = 0) {
  const directory = Buffer.alloc(6)
  directory.writeUInt16LE(2, 2) // type 2: a cursor
  directory.writeUInt16LE(1, 4) // one image
  const entry = Buffer.alloc(16)
  entry[0] = size // 0 would mean 256
  entry[1] = size
  entry.writeUInt16LE(size / 2, 4) // x hotspot
  entry.writeUInt16LE(size / 2, 6) // y hotspot
  const data = bitmap(pixels, size, maskFill)
  entry.writeUInt32LE(data.length, 8)
  entry.writeUInt32LE(22, 12) // straight after directory and entry
  return Buffer.concat([directory, entry, data])
}

function chunk(id, data) {
  const head = Buffer.alloc(8)
  head.write(id, 0, 'ascii')
  head.writeUInt32LE(data.length, 4)
  return data.length % 2 ? Buffer.concat([head, data, Buffer.alloc(1)]) : Buffer.concat([head, data])
}

// An .ani holding the frames, laid out the way Windows' own animated cursors are: one header, then
// a framelist holding an icon chunk per frame. AF_ICON (bit 0) marks each frame as a complete cursor
// file. A rate chunk is left out on purpose — JifRate in the header already gives the speed.
function animated(images, jiffies) {
  const anih = Buffer.alloc(36)
  anih.writeUInt32LE(36, 0) // cbSize
  anih.writeUInt32LE(images.length, 4) // cFrames
  anih.writeUInt32LE(images.length, 8) // cSteps
  anih.writeUInt32LE(32, 20) // cBitCount
  anih.writeUInt32LE(1, 24) // cPlanes
  anih.writeUInt32LE(jiffies, 28) // JifRate
  anih.writeUInt32LE(1, 32) // flags
  const frames = chunk(
    'LIST',
    Buffer.concat([Buffer.from('fram', 'ascii'), ...images.map((frame) => chunk('icon', frame))]),
  )
  const riff = Buffer.alloc(12)
  riff.write('RIFF', 0, 'ascii')
  riff.writeUInt32LE(4 + 8 + 36 + frames.length, 4)
  riff.write('ACON', 8, 'ascii')
  return Buffer.concat([riff, chunk('anih', anih), frames])
}

// Two shapes: the ringed dot for the arrow, and the same thing with a vertical line through it for
// text and for links. `motion` can be spin, slow or still; still is the reduced-motion choice.
function build(accent, shape, options = {}) {
  const wanted = Number(options.size)
  const size = SIZES.includes(wanted) ? wanted : SIZES[0]
  const motion = ['spin', 'slow', 'still'].includes(options.motion) ? options.motion : 'spin'
  const colour = accentColour(accent)
  const crossed = shape === 'crossed'
  const jiffies = motion === 'slow' ? 9 : 5
  const images = []
  for (let i = 0; i < FRAMES; i += 1) images.push(image(framePixels(i / FRAMES, colour, crossed, size, motion), size))
  return animated(images, jiffies)
}

// A cursor with nothing drawn on it: every pixel transparent, so Windows has a pointer it can draw
// that leaves no mark. The hot spot and the clicks stay where they were — the pointer is taken off
// the screen without changing what it does, which is what the guide card asks for while the pad is
// walking it.
function blank(size = SIZES[0]) {
  const wanted = SIZES.includes(Number(size)) ? Number(size) : SIZES[0]
  // Every mask bit set, so nothing is drawn; the zeroed colour data is what Windows would otherwise
  // paint over the screen.
  return image(Buffer.alloc(wanted * wanted * 4), wanted, 0xff)
}

module.exports = { build, blank, SIZES, FRAMES }
