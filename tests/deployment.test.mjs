import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { accessSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const routes = ['start', 'browser/begin', 'callback', 'finish', 'canceled'];

test('the upload allows only reviewed assets, build inputs and hosted functions', (t) => {
  const inputs = [
    // The Vercel CLI checks each directory without a trailing slash before descending.
    'public', 'public/media', 'public/privacy', 'signin', 'api', 'api/signin', 'api/signin/browser',
    'vercel.json', 'tsconfig.json', 'package.json', 'package-lock.json',
    'public/index.html', 'public/style.css', 'public/gallery.js', 'public/privacy/index.html',
    'public/media/anitrack.svg', 'public/media/library.png', 'public/media/editor.png',
    'public/media/details.png', 'public/media/catalog.png',
    'signin/deployment.ts', 'signin/hosted.ts', 'signin/callback.ts', 'signin/pages.ts',
    ...routes.map(route => 'api/signin/' + route + '.ts')
  ];
  for (const input of inputs) accessSync(input);
  const excluded = [
    '.env', '.vercel/project.json', 'prototype/index.html', 'tests/site.test.mjs',
    'docs/hosted-sign-in.md', 'node_modules/playwright/index.js', 'signin/trial.ts',
    'signin/.env.local', 'api/debug.ts', 'api/signin/browser/test.ts',
    'public/privacy/.env', 'public/media/private.png', 'public/index.html.bak'
  ];

  // Exercise the ignore rules in isolation from the checkout's own .gitignore.
  const cwd = mkdtempSync('.upload-test-');
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd });
  copyFileSync('.vercelignore', join(cwd, '.gitignore'));
  const ignored = execFileSync('git', ['-c', 'core.excludesFile=/dev/null', 'check-ignore', '--stdin'], {
    cwd, input: [...inputs, ...excluded].join('\n'), encoding: 'utf8'
  });
  assert.deepEqual(ignored.trim().split('\n'), excluded);
});

test('static response policies cover pages and assets and leave API policies to the handlers', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.equal(config.outputDirectory, 'public');
  const headers = path => config.headers
    .filter(rule => new RegExp('^' + rule.source + '$', 'i').test(path))
    .flatMap(rule => rule.headers);

  for (const path of ['/', '/privacy', '/privacy/', '/media/catalog.png', '/style.css', '/gallery.js']) {
    const policy = new Headers(headers(path).map(({ key, value }) => [key, value]));
    assert.equal(policy.get('Content-Security-Policy'),
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    assert.equal(policy.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(policy.get('Referrer-Policy'), 'no-referrer');
    assert.equal(policy.get('Permissions-Policy'), 'camera=(), microphone=(), geolocation=()');
  }
  for (const route of routes)
    assert.deepEqual(headers('/api/signin/' + route), []);
});

test('all Vercel routes return empty 404s by default', async (t) => {
  t.mock.property(process, 'env', {});
  const base = 'https://anitrack.4ndrs.dev/api/signin/';
  for (const route of routes) {
    const { default: handler } = await import('../api/signin/' + route + '.ts');
    const req = new Request(base + route, { method: route === 'start' ? 'POST' : 'GET' });
    const res = await handler.fetch(req);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(await res.text(), '');
  }
});
