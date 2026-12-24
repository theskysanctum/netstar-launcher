'use strict'

// The PIN rules, kept away from Electron so they can be checked by `node --test` alone. Only a salted
// scrypt hash is ever stored; the digits themselves are not.

const crypto = require('node:crypto')

const PIN = /^\d{4,8}$/

function validPin(pin) {
  return PIN.test(String(pin || '').trim())
}

function newSalt() {
  return crypto.randomBytes(16).toString('hex')
}

function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), String(salt), 32).toString('hex')
}

function matches(saved, pin) {
  if (!saved || !saved.pinSet) return true
  const candidate = Buffer.from(hashPin(String(pin || '').trim(), saved.salt), 'hex')
  const known = Buffer.from(String(saved.hash || ''), 'hex')
  return known.length === candidate.length && crypto.timingSafeEqual(known, candidate)
}

module.exports = { PIN, validPin, newSalt, hashPin, matches }
