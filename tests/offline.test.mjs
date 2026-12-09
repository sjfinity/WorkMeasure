import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { offlineShell } from '../scripts/offline-shell.ts'

test('generated service worker precaches the app and export chunks under a Pages repository path', async () => {
  const bundle = {
    'assets/app.js': {type: 'chunk', code: 'console.log("app")'},
    'assets/pdf.js': {type: 'chunk', code: 'export const pdf = true'},
    'assets/style.css': {type: 'asset', source: '.ready {display:block}'},
    'index.html': {type: 'asset', source: '<html>App</html>'},
  }
  const plugin = offlineShell()
  let worker
  plugin.generateBundle.handler.call({emitFile: value => {worker = value}}, {}, bundle)
  assert.equal(worker.fileName, 'sw.js')
  let revised
  plugin.generateBundle.handler.call({emitFile: value => {revised = value}}, {}, {
    ...bundle, 'index.html': {type: 'asset', source: '<html>Revised</html>'},
  })
  assert.notEqual(worker.source, revised.source)

  const scope = 'https://example.github.io/work-measure/'
  const listeners = {}
  const files = new Set()
  const deleted = []
  const cache = {
    addAll: async assets => { for (const asset of assets) files.add(asset) },
    match: async input => {
      const url = typeof input === 'string' ? input : input.url
      return files.has(url) ? `cached ${url}` : undefined
    },
  }
  const oldKey = `workmeasure:${scope}:older`
  const otherKey = 'workmeasure:https://example.github.io/another/:revision'
  let currentKey
  let claimed = false
  runInNewContext(worker.source, {
    URL,
    self: {
      registration: {scope},
      addEventListener: (event, callback) => { listeners[event] = callback },
      clients: {claim: async () => { claimed = true }},
    },
    caches: {
      open: async key => { currentKey = key; return cache },
      keys: async () => [oldKey, currentKey, otherKey],
      delete: async key => { deleted.push(key) },
    },
    fetch: () => { throw new Error('network offline') },
  })

  async function event(name, request) {
    let result
    const accept = pending => { result = pending }
    listeners[name]({request, waitUntil: accept, respondWith: accept})
    return result
  }
  await event('install')
  assert.ok(files.has(scope + 'assets/app.js'))
  assert.ok(files.has(scope + 'assets/pdf.js'))
  assert.ok(files.has(scope + 'manifest.webmanifest'))
  await event('activate')
  assert.deepEqual(deleted, [oldKey])
  assert.equal(claimed, true)
  assert.equal(await event('fetch', {method: 'GET', mode: 'navigate', url: scope + '?test=1'}), 'cached ' + scope)
  assert.equal(await event('fetch', {method: 'GET', mode: 'cors', url: scope + 'assets/pdf.js'}), 'cached ' + scope + 'assets/pdf.js')
  assert.equal(await event('fetch', {method: 'GET', mode: 'cors', url: 'https://example.github.io/another/assets/app.js'}), undefined)
})
