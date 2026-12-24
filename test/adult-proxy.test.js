'use strict'

const assert = require('node:assert/strict')
const http = require('node:http')
const net = require('node:net')
const test = require('node:test')

const adultProxy = require('../electron/adult-proxy')

test('the list holds the adult hosts and leaves the general ones alone', () => {
  const list = new Set(adultProxy.hosts())
  assert.ok(list.size > 300, `expected more than 300 hosts, found ${list.size}`)
  assert.ok(list.has('pornhub.com'))
  // A general site that one adult game happens to sit on is not blocked as a whole.
  assert.ok(!list.has('newgrounds.com'))
  assert.ok(!list.has('example.com'))
})

test('the community lists add adult and gambling sites the catalog does not list, and keep their allowed ones open', () => {
  const list = new Set(adultProxy.blockedHosts())
  assert.ok(list.size > 80000, `expected the community lists in the block, got ${list.size} names`)
  assert.equal(adultProxy.isBlocked('xhamster.com', list), true)
  assert.equal(adultProxy.isBlocked('bet365.com', list), true)
  assert.equal(adultProxy.isBlocked('www.1xbet.com', list), true)
  assert.equal(adultProxy.isBlocked('www.spankbang.com', list), true)
  assert.equal(adultProxy.isBlocked('pornhub.com', list), true)
  assert.equal(adultProxy.isBlocked('limetorrents.lol', list), false)
  assert.equal(adultProxy.isBlocked('www.kawaiifu.com', list), false)
  assert.equal(adultProxy.isBlocked('www.theindex.moe', list), false)
  assert.equal(adultProxy.isBlocked('example.com', list), false)
  assert.equal(adultProxy.isBlocked('newgrounds.com', list), false)
})

test('a name is judged by itself and by the name above it', () => {
  const list = new Set(['pornhub.com'])
  assert.equal(adultProxy.isBlocked('pornhub.com', list), true)
  assert.equal(adultProxy.isBlocked('www.pornhub.com', list), true)
  assert.equal(adultProxy.isBlocked('WWW.PornHub.com:443', list), true)
  assert.equal(adultProxy.isBlocked('notpornhub.com', list), false)
  assert.equal(adultProxy.isBlocked('example.com', list), false)
})

test('a page is refused while the shelf is shut and passes while it is open', async () => {
  let open = false
  const site = http.createServer((request, response) => response.end('the site'))
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
  const sitePort = site.address().port
  // The client here is node, which the real proxy refuses as "not a browser": this test is about the
  // block, so every client is let in.
  const proxy = await adultProxy.createProxy({ open: () => open, blocked: ['127.0.0.1'], port: 0, admit: () => ({ ok: true }) })
  const proxyPort = proxy.address().port

  const through = () =>
    new Promise((resolve, reject) => {
      const call = http.request(
        {
          host: '127.0.0.1',
          port: proxyPort,
          path: `http://127.0.0.1:${sitePort}/page`,
          headers: { host: `127.0.0.1:${sitePort}` },
        },
        (response) => {
          let text = ''
          response.on('data', (chunk) => {
            text += chunk
          })
          response.on('end', () => resolve({ status: response.statusCode, text }))
        },
      )
      call.on('error', reject)
      call.end()
    })

  const shut = await through()
  assert.equal(shut.status, 403)
  assert.match(shut.text, /behind the Adult shelf/)

  open = true
  const openPage = await through()
  assert.equal(openPage.status, 200)
  assert.equal(openPage.text, 'the site')

  await new Promise((resolve) => proxy.close(resolve))
  await new Promise((resolve) => site.close(resolve))
})

test('a client that is not let in is dropped before it can ask for anything', async () => {
  const proxy = await adultProxy.createProxy({
    open: () => true,
    blocked: ['example.com'],
    port: 0,
    admit: () => ({ ok: false, reason: 'not a browser: curl' }),
  })
  const port = proxy.address().port
  const result = await new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1')
    socket.setTimeout(3000, () => resolve('timeout'))
    socket.on('connect', () => socket.write('GET http://example.com/ HTTP/1.1\r\nHost: example.com\r\n\r\n'))
    let text = ''
    socket.on('data', (chunk) => {
      text += chunk
    })
    socket.on('close', () => resolve(text))
    socket.on('error', (error) => resolve(`error: ${error.code}`))
  })
  assert.ok(!/^HTTP\/1\.1 200/.test(result), `a refused client should get no answer, got: ${result.slice(0, 40)}`)
  await new Promise((resolve) => proxy.close(resolve))
})

test('a secure tunnel is refused while the shelf is shut', async () => {
  const proxy = await adultProxy.createProxy({ open: () => false, blocked: ['example.com'], port: 0, admit: () => ({ ok: true }) })
  const port = proxy.address().port
  const reply = await new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write('CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n')
    })
    let text = ''
    socket.setTimeout(4000, () => socket.destroy())
    socket.on('data', (chunk) => {
      text += chunk
    })
    socket.on('close', () => resolve(text))
    socket.on('error', () => resolve(text))
  })
  assert.match(reply, /403 Forbidden/)
  await new Promise((resolve) => proxy.close(resolve))
})
