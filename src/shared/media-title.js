'use strict'

// The name a film is listed under, from the file it lives in. One rule, used by the library in the
// main process and by the player page, so a film is called the same thing in both places.
//
// A release name carries its quality in the file name: "Sintel.2010.720p.BluRay.x264.mkv" is
// "Sintel 2010". The words before the first such tag are the title, and dots and underscores between
// words are spaces.
//
// This is the JavaScript copy of the rule kept beside the shared page. The Wails shell implements
// the same rule in Go (internal/core/media/media.go); the Go tests cover both.

;(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.MediaTitle = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const TAG =
    /(?:^|[\s.\-_])(?:2160p|1080p|1080i|720p|576p|480p|4k|uhd|x264|x265|h264|h265|hevc|av1|webrip|web[- ]?dl|web|bluray|blu[- ]?ray|brrip|bdrip|dvdrip|hdtv|remux|proper|repack|extended|aac|ac3|dts|ddp?5|truehd|atmos)(?:$|[\s.\-_])/i

  /** The title of a film from its path: its own words, without the quality tags after them. */
  function titleOf(file) {
    const base = (String(file || '').split(/[\\/]/).pop() || '').replace(/\.[^.]+$/, '')
    const words = base.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim()
    const tag = TAG.exec(words)
    const title = (tag && tag.index > 0 ? words.slice(0, tag.index) : words).trim()
    return title.replace(/[\s\-–]+$/, '') || base || 'Film'
  }

  return { titleOf }
})
