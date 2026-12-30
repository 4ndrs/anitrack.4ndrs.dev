import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { webkit } from 'playwright';
import { startTrial } from '../signin/trial.ts';

const random = () => randomBytes(32).toString('base64url');
const hash = v => createHash('sha256').update(v).digest('base64url');

async function trial(t) {
  let now = Date.now();
  const desktop = createServer();
  desktop.listen(0, '127.0.0.1');
  await once(desktop, 'listening');
  const port = desktop.address().port;
  const local = 'http://127.0.0.1:' + port;
  const pending = new Map();
  const server = await startTrial(() => now, port);
  const browser = await webkit.launch();
  t.after(async () => {
    await browser.close();
    server.close();
    desktop.close();
    desktop.closeAllConnections();
  });
  const base = server.origin + '/api/signin/';
  const post = (route, body, headers = {}) =>
    fetch(base + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body)
    });
  // Model only AniTrack's HTTP boundary. The Rust contract test runs the real listener.
  desktop.on('request', async (req, res) => {
    const url = new URL(req.url, local);
    const state = url.searchParams.get('state');
    const attempt = pending.get(state);
    if (!attempt || url.pathname !== '/api/signin/callback' || req.headers.cookie) {
      return res.writeHead(400).end();
    }
    pending.delete(state);
    const result = await post('handoff', { ...attempt, ...Object.fromEntries(url.searchParams) });
    if (!result.ok) return res.writeHead(400).end();
    res
      .writeHead(303, {
        location: base + (url.searchParams.has('error') ? 'denied' : 'browser/confirm'),
        'referrer-policy': 'no-referrer'
      })
      .end();
  });
  async function begin() {
    const verifier = random();
    const res = await post('start', { challenge: hash(verifier) });
    assert.equal(res.status, 200);
    const { id, number, state } = await res.json();
    pending.set(state, { id, verifier });
    const page = await browser.newPage({ viewport: { width: 360, height: 720 } });
    page.setDefaultTimeout(8000);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === local || (url.origin === server.origin && !url.searchParams.has('code')))
        return route.continue();
      return route.abort();
    });
    // Stop the OS handoff at the browser boundary during WebKit tests.
    await page.route('**/wake.js', route =>
      route.fulfill({
        contentType: 'application/javascript',
        body: 'document.body.dataset.wake = 1'
      })
    );
    await page.goto(base + 'browser/begin?id=' + id);
    const press = async name => {
      await page.getByRole('button', { name, exact: true }).click();
      await page.waitForLoadState('domcontentloaded');
    };
    await press('Continue');
    const redeem = code => post('redeem', { id, verifier, code });
    return { page, id, number, verifier, press, redeem };
  }
  return { base, post, begin, advance: ms => (now += ms) };
}

test('return requires browser approval and desktop proof, and can only be claimed once', async t => {
  const { begin, post, advance } = await trial(t);
  const { page, number, press, id, redeem } = await begin();
  assert.equal((await redeem()).status, 409);
  await press('Approve as Evening Post');
  assert.match(await page.locator('main').innerText(), new RegExp(number));
  assert.equal(new URL(page.url()).search, '');
  assert.equal((await post('redeem', { id, verifier: random() })).status, 403);
  advance(1100);
  await press('Open AniTrack');
  await page.getByRole('link', { name: 'Open AniTrack again' }).waitFor();
  assert.equal(await page.locator('body').getAttribute('data-wake'), '1');
  assert.equal(await page.locator('a').getAttribute('href'), 'dev.4ndrs.anitrack.trial:/signin');
  advance(1100);
  const replies = await Promise.all([redeem(), redeem()]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 410]);
  const result = await replies.find(r => r.ok).json();
  assert.ok(result.access_token);
  assert.equal((await redeem()).status, 410);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('manual code disables automatic return and rejects wrong codes', async t => {
  const { begin, advance } = await trial(t);
  const { page, press, redeem } = await begin();
  await press('Approve as Summer Letters');
  await press('Use a code instead');
  const code = await page.locator('output').innerText();
  assert.equal(code.length, 8);
  assert.equal((await redeem()).status, 409);
  advance(1100);
  assert.equal((await redeem('00000000')).status, 403);
  advance(1100);
  assert.ok((await redeem(code)).ok);
});

test('browser binding, wrong state, denial, cancel and expiry', async t => {
  const { begin, base, post, advance } = await trial(t);
  const a = await begin();
  const b = await begin();
  const state = new URL(a.page.url()).searchParams.get('state');
  assert.ok(state);
  const callback = base + 'callback?error=access_denied&state=' + state;
  assert.equal((await fetch(callback)).status, 400);
  assert.equal((await b.page.request.get(callback)).status(), 400);
  assert.equal((await a.page.request.get(callback + '&state=' + state)).status(), 400);
  assert.equal((await a.page.request.get(callback + 'x')).status(), 400);
  assert.equal(
    (await post('cancel', { id: b.id, verifier: b.verifier }, { Origin: 'https://example.org' }))
      .status,
    403
  );
  await a.press('Deny');
  assert.equal((await a.redeem()).status, 410);
  assert.equal((await post('cancel', { id: b.id, verifier: b.verifier })).status, 204);
  assert.equal((await b.redeem()).status, 410);
  const c = await begin();
  advance(300001);
  assert.equal((await c.redeem()).status, 410);
});

test('opening a link alone does not bind or cancel an existing approval', async t => {
  const { begin, base, post } = await trial(t);
  const a = await begin();
  await a.press('Approve as Evening Post');
  const { id } = await (await post('start', { challenge: hash(random()) })).json();
  const url = base + 'browser/begin?id=' + id;
  assert.ok((await a.page.request.get(url)).ok());
  assert.equal((await fetch(url)).status, 200);
  await a.press('Open AniTrack');
  assert.equal((await a.redeem()).status, 200);
});

test('approval expires in a minute and guessing a code consumes the attempt', async t => {
  const { begin, advance } = await trial(t);
  const a = await begin();
  await a.press('Approve as Evening Post');
  await a.press('Open AniTrack');
  advance(60001);
  assert.equal((await a.redeem()).status, 410);
  const b = await begin();
  await b.press('Approve as Summer Letters');
  await b.press('Open AniTrack');
  await b.press('Use a code instead');
  for (let i = 0; i < 5; i++) {
    assert.equal((await b.redeem('00000000')).status, 403);
    advance(1100);
  }
  assert.equal((await b.redeem(await b.page.locator('output').innerText())).status, 410);
});

test('only the waiting desktop can forward the result for this authorization', async t => {
  const { begin, post, base } = await trial(t);
  const a = await begin();
  const state = new URL(a.page.url()).searchParams.get('state');
  assert.ok(state);
  const body = { id: a.id, verifier: a.verifier, state, code: random() };
  assert.equal((await post('handoff', { ...body, verifier: random() })).status, 403);
  assert.equal((await post('handoff', { ...body, state: random() })).status, 403);
  assert.equal((await post('handoff', body, { Origin: new URL(base).origin })).status, 403);
  assert.equal(
    (await a.page.request.get(base + 'callback?state=' + state + '&code=' + random())).status(),
    400
  );
  assert.equal((await post('handoff', body)).status, 204);
  assert.equal((await post('handoff', body)).status, 409);
  assert.equal((await fetch(base + 'browser/confirm')).status, 400);
  assert.equal((await a.page.request.get(base + 'browser/confirm')).status(), 200);
});

test('repeated invalid desktop proofs close only that attempt', async t => {
  const { begin, post } = await trial(t);
  const a = await begin();
  const b = await begin();
  for (let i = 0; i < 5; i++) {
    assert.equal((await post('handoff', { id: a.id, verifier: random() })).status, 403);
  }
  assert.equal((await a.redeem()).status, 410);
  assert.equal((await b.redeem()).status, 409);
});

test('the sample provider rejects a grant from another attempt even after desktop proof', async t => {
  const { begin, base, post } = await trial(t);
  const a = await begin();
  const b = await begin();
  // Collect a synthetic approval without following the redirect.
  const source = new URL(a.page.url());
  const approval = await a.page.request.post(source.origin + '/sample/authorize', {
    headers: { origin: source.origin },
    form: { csrf: source.searchParams.get('state'), choice: '7' },
    maxRedirects: 0
  });
  assert.equal(approval.status(), 303);
  const code = new URL(approval.headers().location).searchParams.get('code');
  assert.ok(code);
  const state = new URL(b.page.url()).searchParams.get('state');
  // The broker can verify the desktop session, but only the provider can bind this grant.
  assert.equal(
    (await post('handoff', { id: b.id, verifier: b.verifier, state, code })).status,
    204
  );
  await b.page.goto(base + 'browser/confirm');
  await b.press('Open AniTrack');
  assert.equal((await b.redeem()).status, 400);
  assert.equal((await b.redeem()).status, 410);
});
