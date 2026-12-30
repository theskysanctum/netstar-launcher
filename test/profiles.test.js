'use strict'

// Profiles on one PC: first-run migration, the picker rule, and adding, editing, switching and
// deleting a profile. Every test drives the module with a temporary folder.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const profiles = require('../electron/profiles')

function tempBase() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'netshell-profiles-'))
}

function put(base, rel, text) {
  const file = path.join(base, ...rel.split('/'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

test('first run makes Main from the existing stores and leaves shared files at the root', () => {
  const base = tempBase()
  put(base, 'settings.json', '{"accent":"#ff0000"}')
  put(base, 'apps.json', '{"sites":[]}')
  put(base, 'logs/netshell.log', 'started\n')
  put(base, 'gaming.json', '{"romsRoot":"D:/Games"}')
  put(base, 'api.json', '{"github":{}}')
  put(base, 'netconnect.json', '{"devices":[]}')

  const start = profiles.prepare(base, [])

  assert.equal(start.active.id, 'default')
  assert.equal(start.active.name, 'Main')
  assert.equal(start.needsPicker, false)
  assert.equal(start.dataDir, path.join(base, 'profiles', 'default'))
  assert.ok(fs.existsSync(path.join(base, 'profiles', 'default', 'settings.json')))
  assert.ok(fs.existsSync(path.join(base, 'profiles', 'default', 'logs', 'netshell.log')))
  assert.ok(!fs.existsSync(path.join(base, 'settings.json')))
  assert.ok(fs.existsSync(path.join(base, 'gaming.json')))
  assert.ok(fs.existsSync(path.join(base, 'api.json')))
  assert.ok(fs.existsSync(path.join(base, 'netconnect.json')))
  assert.ok(fs.existsSync(profiles.registryFile(base)))
})

test('the registry survives a restart and a damaged file falls back to one usable profile', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam', color: '#22c55e', icon: 'star' })
  assert.equal(added.ok, true)
  assert.equal(added.profiles.length, 2)

  const again = profiles.prepare(base, [])
  assert.equal(again.registry.profiles.length, 2)
  assert.equal(again.active.id, 'default')

  fs.writeFileSync(profiles.registryFile(base), 'not json')
  const recovered = profiles.view(base)
  assert.equal(recovered.profiles.length, 1)
  assert.equal(recovered.profiles[0].id, 'default')
})

test('adding checks names, duplicates and the limit', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  assert.equal(profiles.add(base, { name: '   ' }).ok, false)
  assert.equal(profiles.add(base, { name: 'main' }).ok, false)
  const first = profiles.add(base, { name: 'Sam', color: '#22c55e', icon: 'star' })
  assert.equal(first.ok, true)
  const sam = first.profiles.find((profile) => profile.name === 'Sam')
  assert.match(sam.id, /^p-[a-z0-9]+$/)
  assert.equal(sam.color, '#22c55e')
  assert.equal(sam.icon, 'star')
  assert.equal(profiles.add(base, { name: 'SAM' }).ok, false)
  assert.equal(profiles.add(base, { name: 'Alex', color: 'nonsense', icon: 'nope' }).profiles.find((p) => p.name === 'Alex').color, '#38bdf8')

  for (const name of ['Two', 'Three', 'Four', 'Five', 'Six']) {
    assert.equal(profiles.add(base, { name }).ok, true)
  }
  assert.equal(profiles.view(base).profiles.length, 8)
  const full = profiles.add(base, { name: 'Eight' })
  assert.equal(full.ok, false)
  assert.match(full.error, /8 profiles/)
})

test('editing changes name, colour and icon but never a taken name', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam' })
  const id = added.profiles.find((profile) => profile.name === 'Sam').id
  const edited = profiles.edit(base, id, { name: 'Samuel', color: '#ec4899', icon: 'pets' })
  assert.equal(edited.ok, true)
  const sam = edited.profiles.find((profile) => profile.id === id)
  assert.equal(sam.name, 'Samuel')
  assert.equal(sam.color, '#ec4899')
  assert.equal(sam.icon, 'pets')
  assert.equal(profiles.edit(base, id, { name: 'Main' }).ok, false)
  assert.equal(profiles.edit(base, 'p-missing', { name: 'X' }).ok, false)
})

test('the active profile is not deleted; deleting another removes its folder', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam' })
  const id = added.profiles.find((profile) => profile.name === 'Sam').id
  fs.writeFileSync(path.join(profiles.profileDir(base, id), 'settings.json'), '{}')

  assert.equal(profiles.remove(base, 'default').ok, false)
  assert.equal(profiles.remove(base, id).ok, true)
  assert.ok(!fs.existsSync(profiles.profileDir(base, id)))
  assert.equal(profiles.view(base).profiles.length, 1)
})

test('switching moves the active mark to the chosen profile and keeps it', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam' })
  const id = added.profiles.find((profile) => profile.name === 'Sam').id
  assert.equal(profiles.setActive(base, 'p-missing').ok, false)
  assert.equal(profiles.setActive(base, id).ok, true)
  const next = profiles.prepare(base, [])
  assert.equal(next.active.id, id)
  assert.equal(next.dataDir, path.join(base, 'profiles', id))
})

test('the picker appears only with two profiles, when asked, and not on a relaunch', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  const added = profiles.add(base, { name: 'Sam' })
  const id = added.profiles.find((profile) => profile.name === 'Sam').id

  assert.equal(profiles.prepare(base, []).needsPicker, true)
  assert.equal(profiles.prepare(base, ['--profile-chosen']).needsPicker, false)
  assert.equal(profiles.setAskAtStart(base, false).ok, true)
  assert.equal(profiles.prepare(base, []).needsPicker, false)
  assert.equal(profiles.setAskAtStart(base, true).askAtStart, true)

  const forced = profiles.prepare(base, [`--profile=${id}`])
  assert.equal(forced.needsPicker, false)
  assert.equal(forced.active.id, id)
  assert.equal(profiles.view(base).active, id)

  const spaced = profiles.prepare(base, ['--profile', 'default'])
  assert.equal(spaced.active.id, 'default')
})

test('profile ids are safe folder names and a forged id is refused', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  assert.equal(profiles.setActive(base, '../outside').ok, false)
  assert.equal(profiles.edit(base, '../../x', { name: 'X' }).ok, false)
  assert.equal(profiles.remove(base, '../..').ok, false)
})

test('the view marks the active profile and lists in registry order', () => {
  const base = tempBase()
  profiles.prepare(base, [])
  profiles.add(base, { name: 'Sam' })
  const shown = profiles.view(base)
  assert.equal(shown.profiles[0].name, 'Main')
  assert.equal(shown.profiles[0].active, true)
  assert.equal(shown.profiles[1].name, 'Sam')
  assert.equal(shown.profiles[1].active, false)
  assert.equal(shown.askAtStart, true)
})
