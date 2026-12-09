import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

export function offlineShell(): Plugin {
  return {
    name: 'workmeasure-offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle: { order: 'post', handler(_options, bundle) {
      const publicAssets = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'apple-touch-icon.png']
      const files = ['./', ...[...Object.keys(bundle), ...publicAssets].map(path => './' + path)]
      const revision = createHash('sha256').update(JSON.stringify(files))
      for (const output of Object.values(bundle)) {
        revision.update(output.type === 'asset' ? output.source : output.code)
      }
      for (const path of publicAssets) revision.update(readFileSync(new URL('../public/' + path, import.meta.url)))
      const version = revision.digest('hex').slice(0, 16)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const prefix = 'workmeasure:' + self.registration.scope + ':';
const shell = prefix + '${version}';
const assets = ${JSON.stringify(files)}.map(path => new URL(path, self.registration.scope).href);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(shell).then(cache => cache.addAll(assets)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== shell).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(shell).then(async cache => {
      return await cache.match(assets[0]) || fetch(request);
    }));
  } else if (assets.includes(request.url)) {
    event.respondWith(caches.open(shell).then(async cache => {
      return await cache.match(request) || fetch(request);
    }));
  }
});
` })
    } },
  }
}

