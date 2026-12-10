import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const walk = (dir) =>
  readdirSync(join(root, dir)).flatMap((f) => (statSync(join(root, dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

test('service worker precaches every app file (and nothing missing)', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const listed = [...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]);
  const onDisk = [...walk('js'), ...walk('css'), ...walk('icons'), 'index.html', 'manifest.webmanifest'];
  for (const f of onDisk) assert.ok(listed.includes(f), `sw.js is missing ${f}`);
  for (const f of listed) assert.ok(existsSync(join(root, f)), `sw.js lists missing file ${f}`);
});

test('manifest is valid and uses relative URLs (works under a GitHub Pages sub-path)', () => {
  const m = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.ok(m.icons.some((i) => i.sizes === '192x192') && m.icons.some((i) => i.sizes === '512x512'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const u of [m.start_url, m.scope, ...m.icons.map((i) => i.src)]) assert.ok(!u.startsWith('/'), `absolute URL ${u}`);
  for (const i of m.icons) assert.ok(existsSync(join(root, i.src)), i.src);
});

test('index.html only references relative paths', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:href|src)="([^"#]+)"/g)].map((m) => m[1]);
  for (const r of refs) assert.ok(!r.startsWith('/') && !r.startsWith('http'), r);
});
