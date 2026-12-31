import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import sodium from 'libsodium-wrappers';
import { webkit } from 'playwright';
import { startTrial } from '../signin/trial.ts';

await sodium.ready;
const encode = (bytes) => Buffer.from(bytes).toString('base64url');
const decode = (value) => Buffer.from(value, 'base64url');
const random = () => encode(randomBytes(32));

async function trial(t) {
  let now = Date.now();
  const server = await startTrial(() => now);
  t.after(() => server.close());
  const base = server.origin + '/api/signin/';
  const post = (route, body, headers = {}) =>
    fetch(base + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body)
    });
  async function start() {
    const keys = sodium.crypto_box_keypair();
    const id = random();
    const key = encode(keys.publicKey);
    const res = await post('start', { id, key });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const data = await res.json();
    assert.deepEqual(Object.keys(data).sort(), ['number', 'signingKey', 'ticket']);
    assert.match(data.ticket, /^[A-Za-z0-9_-]+$/);
    assert.match(data.number, /^\d{6}$/);
    assert.match(data.signingKey, /^[A-Za-z0-9_-]{43}$/);
    return { ...data, id, key, keys };
  }
  return { base, post, start, now: () => now, advance: (ms) => (now += ms) };
}

test('only a desktop start with an attempt ID and recipient key gets a ticket', async (t) => {
  const { post, start } = await trial(t);
  const a = await start();
  const b = await start();
  assert.ok(a.ticket !== b.ticket && a.signingKey === b.signingKey);
  for (const body of [{ key: a.key }, { id: a.id }, { id: a.id, key: a.key + '=' }])
    assert.equal((await post('start', body)).status, 400);
  const body = { id: a.id, key: a.key };
  assert.equal((await post('start', body, { origin: 'null' })).status, 403);
  for (const route of ['redeem', 'cancel', 'handoff'])
    assert.equal((await post(route, body)).status, 404);
});

async function openBrowser(t, base, ticket) {
  const browser = await webkit.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 720 } });
  page.setDefaultTimeout(3000);
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === new URL(base).origin
      ? route.continue()
      : route.abort()
  );
  const begin = await page.goto(base + 'browser/begin#' + ticket);
  assert.ok(page.url() === base + 'browser/begin');
  const press = async (name) => {
    await page.getByRole('button', { name, exact: true }).click();
    await page.waitForLoadState('domcontentloaded');
  };
  return { page, press, begin };
}

test('the browser returns a sealed, signed sample login to the waiting desktop', async (t) => {
  const { base, start, now } = await trial(t);
  const a = await start();
  const { page, press } = await openBrowser(t, base, a.ticket);
  await press('Continue');
  await press('Approve as Evening Post');
  assert.ok(page.url() === base + 'finish');
  assert.equal(await page.locator('output').innerText(), a.number);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.locator('a[href]').count(), 0);
  const match = page.getByRole('checkbox', { name: 'The numbers match' });
  assert.ok(!(await match.isChecked()));
  await match.press('Space');
  const link = page.getByRole('link', { name: 'Open AniTrack' });
  // Stop before crossing the OS boundary.
  await link.evaluate((el) => el.addEventListener('click', (event) => event.preventDefault()));
  await link.press('Enter');
  assert.match(await page.locator('#status').innerText(), /Check AniTrack/);
  const href = await link.getAttribute('href');
  const prefix = 'dev.4ndrs.anitrack.sealedtrial:/signin?reply=';
  assert.ok(href.startsWith(prefix));
  const reply = href.slice(prefix.length);
  assert.ok(/^[A-Za-z0-9_-]{1,32768}$/.test(reply));
  const open = (keys) =>
    sodium.crypto_box_seal_open(decode(reply), keys.publicKey, keys.privateKey);
  assert.throws(() => open(sodium.crypto_box_keypair()));
  const signed = open(a.keys);
  const message = signed.slice(64);
  const verify = (key) => sodium.crypto_sign_verify_detached(signed.slice(0, 64), message, key);
  assert.ok(verify(decode(a.signingKey)));
  assert.ok(!verify(sodium.crypto_sign_keypair().publicKey));
  const { token, ...claims } = JSON.parse(new TextDecoder().decode(message));
  assert.deepEqual(claims, {
    iss: 'anitrack-trial',
    aud: 'anitrack-desktop',
    id: a.id,
    key: a.key,
    exp: Math.floor(now() / 1000) + 60
  });
  assert.ok(token.length >= 1000 && !(await page.content()).includes(token));
  const viewer = () =>
    fetch(new URL('/sample/graphql', base), {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token }
    });
  assert.deepEqual((await (await viewer()).json()).data.Viewer, { id: 7, name: 'Evening Post' });
  assert.equal((await viewer()).status, 400);
});

test('copy is explicit and offers selectable text if the clipboard is blocked', async (t) => {
  const { base, start } = await trial(t);
  const a = await start();
  const { page, press } = await openBrowser(t, base, a.ticket);
  await page.addInitScript(() => {
    window.writes = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(value) {
          if (window.writes.length) throw Error();
          window.writes.push(value);
        }
      }
    });
  });
  await press('Continue');
  await press('Approve as Summer Letters');
  assert.match(await page.locator('main').innerText(), /Only the AniTrack window/);
  const copy = page.getByRole('button', { name: 'Copy sign-in response' });
  assert.ok(await copy.isDisabled());
  await copy.dispatchEvent('click');
  const match = page.getByRole('checkbox', { name: 'The numbers match' });
  await match.check();
  const link = await page.getByRole('link', { name: 'Open AniTrack' }).getAttribute('href');
  const reply = new URL(link).searchParams.get('reply');
  assert.equal(await page.evaluate(() => window.writes.length), 0);
  await press('Copy sign-in response');
  assert.ok(await page.evaluate((value) => window.writes[0] === value, reply));
  const field = page.getByRole('textbox', { name: 'Sign-in response' });
  assert.ok(!(await field.isVisible()));
  await press('Copy sign-in response');
  assert.ok((await field.inputValue()) === reply);
  assert.ok(
    await field.evaluate(
      (e) =>
        e.readOnly &&
        document.activeElement === e &&
        e.selectionStart === 0 &&
        e.selectionEnd === e.value.length
    )
  );
  await match.uncheck();
  assert.ok(await copy.isDisabled());
  assert.equal(await page.locator('a[href]').count(), 0);
  assert.ok(!(await field.isVisible()));
  await page.context().setOffline(true);
  await press('Cancel');
  assert.equal(await page.locator('h1').innerText(), 'Sign-in stopped in this tab');
  assert.match(await page.locator('main').innerText(), /choose Cancel there too/);
  assert.equal(await page.getByRole('link').count(), 0);
});

function checkHeaders(res, form = false) {
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('referrer-policy'), form ? 'same-origin' : 'no-referrer');
  assert.equal(res.headers.get('access-control-allow-origin'), null);
  const csp = res.headers.get('content-security-policy');
  for (const directive of [
    "default-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    form ? "form-action 'self'" : "form-action 'none'"
  ])
    assert.ok(csp.includes(directive));
  assert.ok(!csp.includes('unsafe-inline'));
  return csp;
}

async function prepare(base, ticket) {
  const url = base + 'browser/begin';
  const origin = new URL(base).origin;
  const begin = await fetch(url);
  const nonce = checkHeaders(begin, true);
  const cookie = begin.headers.get('set-cookie').split(';')[0];
  const csrf = (await begin.text()).match(/name="csrf" value="([^"]+)"/)[1];
  async function submit(overrides = {}, source = origin) {
    return fetch(url, {
      method: 'POST',
      headers: {
        cookie,
        'content-type': 'application/x-www-form-urlencoded',
        ...(source ? { origin: source } : {})
      },
      body: new URLSearchParams({ choice: 'continue', csrf, ticket, ...overrides }).toString()
    });
  }
  async function approve() {
    const sample = await submit();
    assert.equal(sample.status, 200);
    assert.ok(checkHeaders(sample, true) !== nonce);
    const session = sample.headers.get('set-cookie');
    assert.ok(session.includes('HttpOnly; SameSite=Lax'));
    const state = (await sample.text()).match(/name="csrf" value="([^"]+)"/)[1];
    const res = await fetch(origin + '/sample/authorize', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: state, choice: '7' }).toString(),
      redirect: 'manual'
    });
    assert.equal(res.status, 303);
    const callback = res.headers.get('location');
    return { callback, cookie: session.split(';')[0], state };
  }
  return { submit, approve };
}

test('begin requires same-origin form proof and an authentic, live ticket', async (t) => {
  const { base, start, advance } = await trial(t);
  const { ticket } = await start();
  const { submit } = await prepare(base, ticket);
  for (const source of ['', 'null', 'https://example.org'])
    assert.equal((await submit({}, source)).status, 403);
  assert.equal((await submit({ csrf: random() })).status, 403);
  const tampered = decode(ticket);
  tampered[0] ^= 1;
  assert.equal((await submit({ ticket: encode(tampered) })).status, 400);
  advance(300000);
  assert.equal((await submit()).status, 400);
});

test('callback checks state, cookie and code, and the sample provider exchanges a code once', async (t) => {
  const { base, start } = await trial(t);
  const a = await (await prepare(base, (await start()).ticket)).approve();
  const b = await (await prepare(base, (await start()).ticket)).approve();
  const send = (url, cookie = a.cookie) => fetch(url, { headers: { cookie } });
  for (const [url, cookie] of [
    [a.callback, ''],
    [a.callback, b.cookie],
    [a.callback, a.cookie + '; ' + a.cookie],
    [a.callback.replace(a.state, b.state)],
    [a.callback + '&state=' + a.state],
    [a.callback + '&code=' + random()],
    [a.callback + '&error=access_denied'],
    [base + 'callback?state=' + a.state],
    [b.callback.replace(b.state, a.state)]
  ]) {
    const res = await send(url, cookie);
    assert.equal(res.status, 400);
    checkHeaders(res);
    assert.ok(!(await res.text()).includes('sealedtrial'));
  }
  const callbacks = await Promise.all([send(a.callback), send(a.callback)]);
  assert.deepEqual(callbacks.map((r) => r.status).sort(), [200, 400]);
  for (const res of callbacks) {
    checkHeaders(res);
    assert.ok(res.headers.get('set-cookie').includes('Max-Age=0'));
  }
  assert.equal((await send(b.callback, b.cookie)).status, 400);
});

test('denial and malformed callback both clear the URL and offer no return', async (t) => {
  const { base, start } = await trial(t);
  const { page, press } = await openBrowser(t, base, (await start()).ticket);
  await press('Continue');
  await press('Deny');
  assert.ok(page.url() === base + 'finish');
  assert.equal(await page.locator('h1').innerText(), 'Sign-in stopped in this tab');
  assert.match(await page.locator('main').innerText(), /choose Cancel there too/);
  assert.equal(await page.getByRole('link').count(), 0);
  const error = await page.goto(base + 'callback?code=' + random());
  assert.equal(error.status(), 400);
  assert.ok(page.url() === base + 'finish');
  assert.equal(await page.getByRole('link').count(), 0);
});

test('even a rejected callback method cannot leak a referrer', async (t) => {
  const { base } = await trial(t);
  const res = await fetch(base + 'callback?state=' + random(), { method: 'OPTIONS' });
  assert.equal(res.status, 400);
  checkHeaders(res);
});

test('opening another begin link alone leaves the active approval intact', async (t) => {
  const { base, start } = await trial(t);
  const a = await start();
  const { page, press } = await openBrowser(t, base, a.ticket);
  await press('Continue');
  await page.request.get(base + 'browser/begin');
  await press('Approve as Evening Post');
  assert.equal(await page.locator('h1').innerText(), 'Does this number match?');
});

test('the comparison page stops offering delivery when the original attempt expires', async (t) => {
  const { base, start, now, advance } = await trial(t);
  const a = await start();
  const { page, press } = await openBrowser(t, base, a.ticket);
  advance(290000);
  await page.clock.install({ time: now() });
  await press('Continue');
  await press('Approve as Evening Post');
  const remaining = parseInt(await page.locator('#timer').innerText(), 10);
  assert.ok(remaining > 0 && remaining <= 10);
  await page.clock.fastForward(11000);
  await page.getByRole('heading', { name: 'This response has expired' }).waitFor();
  assert.match(await page.locator('main').innerText(), /already connected/);
  assert.equal(await page.getByRole('link').count(), 0);
});

test('blocked scripts never expose a usable form or delivery control', async (t) => {
  const { base, start } = await trial(t);
  const a = await start();
  const browser = await webkit.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto(base + 'browser/begin#' + a.ticket);
  assert.equal(await page.getByRole('button').count(), 0);
  const { callback, cookie } = await (await prepare(base, a.ticket)).approve();
  await page.context().addCookies([
    {
      name: 'trial',
      value: cookie.split('=')[1],
      url: base,
      httpOnly: true
    }
  ]);
  const res = await page.goto(callback);
  assert.equal(res.status(), 200);
  assert.equal(await page.getByRole('button').count(), 0);
  assert.equal(await page.locator('a[href]').count(), 0);
});
