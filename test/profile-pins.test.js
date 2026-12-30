'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const profiles = require('../electron/profiles')

function tempBase() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'netshell-pins-'))
}

test('the first profile is Big and new profiles are Little', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  assert.equal(profiles.view(base).profiles[0].role, 'big')
  const added = profiles.add(base, { name: 'Sam' })
  assert.equal(added.ok, true)
  const sam = added.profiles.find((p) => p.name === 'Sam')
  assert.equal(sam.role, 'little')
})

test('add can set a role and a PIN', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam', role: 'big', pin: '1234' })
  assert.equal(added.ok, true)
  const sam = added.profiles.find((p) => p.name === 'Sam')
  assert.equal(sam.role, 'big')
  assert.equal(sam.pinSet, true)
  assert.equal(profiles.hasPin(base, sam.id), true)
  assert.equal(profiles.checkPin(base, sam.id, '1234').ok, true)
  assert.equal(profiles.checkPin(base, sam.id, '9999').ok, false)
  assert.equal(profiles.isAdmin(base, sam.id), true)
})

test('a locked profile refuses to open without the right PIN', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam', pin: '1234' })
  const id = added.profiles.find((p) => p.name === 'Sam').id
  assert.equal(profiles.setActiveChecked(base, id, '').ok, false)
  assert.equal(profiles.setActiveChecked(base, id, '9999').ok, false)
  const ok = profiles.setActiveChecked(base, id, '1234')
  assert.equal(ok.ok, true)
  const next = profiles.prepare(base, [])
  assert.equal(next.active.id, id)
})

test('editing a locked profile needs the current PIN', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam', pin: '1234' })
  const id = added.profiles.find((p) => p.name === 'Sam').id
  assert.equal(profiles.edit(base, id, { name: 'Samuel' }).ok, false)
  const edited = profiles.edit(base, id, { name: 'Samuel', currentPin: '1234' })
  assert.equal(edited.ok, true)
  assert.equal(edited.profiles.find((p) => p.id === id).name, 'Samuel')
})

test('a PIN can be changed and cleared', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam', pin: '1234' })
  const id = added.profiles.find((p) => p.name === 'Sam').id
  const changed = profiles.edit(base, id, { pin: '5678', currentPin: '1234' })
  assert.equal(changed.ok, true)
  assert.equal(profiles.checkPin(base, id, '5678').ok, true)
  assert.equal(profiles.checkPin(base, id, '1234').ok, false)
  const cleared = profiles.edit(base, id, { clearPin: true, currentPin: '5678' })
  assert.equal(cleared.ok, true)
  assert.equal(cleared.profiles.find((p) => p.id === id).pinSet, false)
  assert.equal(profiles.hasPin(base, id), false)
})

test('role can be changed by editing', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam' })
  const id = added.profiles.find((p) => p.name === 'Sam').id
  assert.equal(profiles.isAdmin(base, id), false)
  const edited = profiles.edit(base, id, { role: 'big' })
  assert.equal(edited.ok, true)
  assert.equal(profiles.isAdmin(base, id), true)
  assert.equal(edited.profiles.find((p) => p.id === id).role, 'big')
})

test('an invalid PIN is rejected when adding', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const bad = profiles.add(base, { name: 'Sam', pin: '12' })
  assert.equal(bad.ok, false)
  const ok = profiles.add(base, { name: 'Sam', pin: '12345' })
  assert.equal(ok.ok, true)
})