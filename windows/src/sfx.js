// NetStar Shell's own cues, drawn with Web Audio so they carry no files: a chime when the shell starts, a
// rise when a phone connects, a fall when one drops, and a soft bell for a phone's notification. The
// bar asks for them (electron/sfx.js) and this page is what makes the sound.
(() => {
  const api = window.netstarBar
  if (!api || typeof api.onSound !== 'function') return

  let context = null

  function audio() {
    if (!context) context = new AudioContext()
    if (context.state === 'suspended') context.resume()
    return context
  }

  // One note: a quick swell rather than a click, a decay whose length is what makes a cue read as a
  // bell or as a blip, and an optional glide down to a second pitch.
  function note(ctx, options) {
    const osc = ctx.createOscillator()
    const amp = ctx.createGain()
    osc.type = options.type || 'sine'
    osc.frequency.setValueAtTime(options.freq, options.at)
    if (options.glide) osc.frequency.exponentialRampToValueAtTime(options.glide, options.at + options.length)
    amp.gain.setValueAtTime(0.0001, options.at)
    amp.gain.exponentialRampToValueAtTime(options.gain || 0.1, options.at + 0.014)
    amp.gain.exponentialRampToValueAtTime(0.0001, options.at + options.length)
    osc.connect(amp).connect(ctx.destination)
    osc.start(options.at)
    osc.stop(options.at + options.length + 0.05)
  }

  function play(cue) {
    const ctx = audio()
    const now = ctx.currentTime + 0.01
    if (cue === 'startup') {
      // C5, E5 and G5 opening like a chord, over a low C3 that holds underneath.
      ;[523.25, 659.25, 783.99].forEach((freq, index) => {
        note(ctx, { at: now + index * 0.11, freq, length: 0.9, gain: 0.09, type: 'triangle' })
        note(ctx, { at: now + index * 0.11, freq: freq * 2, length: 0.5, gain: 0.02 })
      })
      note(ctx, { at: now, freq: 130.81, length: 1.5, gain: 0.07 })
      return
    }
    if (cue === 'connect') {
      note(ctx, { at: now, freq: 659.25, length: 0.22, gain: 0.1, type: 'triangle' })
      note(ctx, { at: now + 0.11, freq: 987.77, length: 0.42, gain: 0.1, type: 'triangle' })
      return
    }
    if (cue === 'disconnect') {
      note(ctx, { at: now, freq: 587.33, length: 0.22, gain: 0.09, type: 'triangle' })
      note(ctx, { at: now + 0.1, freq: 392, length: 0.45, gain: 0.09, type: 'triangle' })
      return
    }
    if (cue === 'notify') {
      note(ctx, { at: now, freq: 1046.5, length: 0.5, gain: 0.07 })
      note(ctx, { at: now, freq: 2093, length: 0.25, gain: 0.015 })
    }
  }

  api.onSound(play)
})()
