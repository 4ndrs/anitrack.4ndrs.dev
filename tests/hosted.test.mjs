import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import sodium from 'libsodium-wrappers';
import { hosted } from '../signin/hosted.ts';
import { webkit } from 'playwright';

await sodium.ready;
const origin = 'https://anitrack.4ndrs.dev';
const base = origin + '/api/signin/';
const encode = (bytes) => Buffer.from(bytes).toString('base64url');
const decode = (value) => Buffer.from(value, 'base64url');
const random = () => encode(randomBytes(32));
const config = () => ({
  VERCEL_ENV: 'production',
  VERCEL_TARGET_ENV: 'production',
  ANITRACK_BROWSER_SIGNIN: 'enabled',
  ANILIST_CLIENT_ID: '123',
  ANILIST_CLIENT_SECRET: random(),
  ANITRACK_SESSION_KEY: random(),
  ANITRACK_SIGNING_SEED: random()
});

test('production opt-in serves the five Vercel routes with a simulated AniList exchange', async (t) => {
  const env = config();
  const a = await prepare(env);
  t.mock.property(process, 'env', env);
  const send = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ access_token: random(), token_type: 'Bearer' }));
  async function request(route, req = new Request(base + route)) {
    const { default: handler } = await import('../api/signin/' + route + '.ts');
    const res = await handler.fetch(req);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    return res;
  }
  assert.equal((await request('start', attempt().start())).status, 200);
  assert.equal((await request('browser/begin')).status, 200);
  const reply = await request('callback', a.request());
  assert.equal(reply.status, 200);
  assert.ok((await reply.text()).includes('<output>' + a.number + '</output>'));
  assert.equal((await request('finish')).status, 410);
  assert.equal((await request('canceled')).status, 200);
  assert.equal(send.mock.callCount(), 1);
});

function attempt() {
  const keys = sodium.crypto_box_keypair();
  const id = random();
  const key = encode(keys.publicKey);
  const start = () => new Request(base + 'start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, key })
  });
  return { id, key, keys, start };
}

test('production rejects previews, wrong origins and incomplete configuration', async () => {
  const env = config();
  const { start } = attempt();
  const send = async () => assert.fail();
  const handle = hosted(env, send);
  const res = await handle(start());
  assert.equal(res.status, 200);
  const { number, ticket, signingKey } = await res.json();
  assert.match(number, /^\d{6}$/);
  assert.match(ticket, /^[A-Za-z0-9_-]{1,1024}$/);
  const pin = sodium.crypto_sign_seed_keypair(decode(env.ANITRACK_SIGNING_SEED)).publicKey;
  assert.ok(signingKey === encode(pin));
  for (const change of [
    ...Object.keys(env).map((name) => ({ [name]: '' })),
    { VERCEL_ENV: 'preview' },
    { VERCEL_TARGET_ENV: 'staging' },
    { ANITRACK_BROWSER_SIGNIN: 'true' },
    { ANITRACK_SESSION_KEY: env.ANITRACK_SIGNING_SEED },
    { ANITRACK_SIGNING_SEED: random() + '=' },
    { ANILIST_CLIENT_ID: 'not-numeric' }
  ]) {
    const disabled = hosted({ ...env, ...change }, send);
    assert.equal((await disabled(start())).status, 404);
    assert.equal((await disabled(new Request(base + 'browser/begin'))).status, 404);
  }
  for (const other of ['http://anitrack.4ndrs.dev', 'https://preview.example.org'])
    assert.equal((await handle(new Request(other + '/api/signin/browser/begin'))).status, 404);
});

function sessionCookie(res, name) {
  const cookie = res.headers.get('set-cookie');
  assert.ok(cookie.startsWith('__Host-anitrack' + name + '='));
  for (const attr of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=300'])
    assert.ok(cookie.split('; ').includes(attr));
  assert.ok(!cookie.includes('Domain'));
  return cookie.split(';')[0];
}

async function prepare(env, now = Date.now) {
  const desktop = attempt();
  const noExchange = async () => assert.fail();
  const start = await hosted(env, noExchange, now)(desktop.start());
  const { ticket, number, signingKey } = await start.json();
  const url = base + 'browser/begin';
  const begin = await hosted(env, noExchange, now)(new Request(url));
  const nonce = sessionCookie(begin, '-begin');
  const csrf = (await begin.text()).match(/name="csrf" value="([^"]+)"/)[1];
  const submit = (headers = {}, choice = 'continue') => hosted(env, noExchange, now)(
    new Request(url, {
      method: 'POST',
      headers: { cookie: nonce, origin, 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams({ choice, csrf, ticket })
    })
  );
  const res = await submit();
  const cookie = sessionCookie(res, '');
  const html = await res.text();
  const link = new URL(html.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&'));
  assert.ok(link.origin + link.pathname === 'https://anilist.co/api/v2/oauth/authorize');
  const params = link.searchParams;
  assert.ok(params.get('client_id') === env.ANILIST_CLIENT_ID);
  assert.equal(params.get('redirect_uri'), base + 'callback');
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('code_challenge_method'), 'S256');
  const state = params.get('state');
  const challenge = params.get('code_challenge');
  assert.match(state, /^[A-Za-z0-9_-]{43}$/);
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  const code = random() + random();
  const query = 'state=' + state + '&code=' + code;
  const request = (q = query, jar = cookie) => new Request(base + 'callback?' + q, {
    headers: { cookie: jar }
  });
  return { ...desktop, submit, request, ticket, number, signingKey, challenge, state, code, cookie, html, query };
}

test('independent function instances return the signed and sealed desktop reply', async () => {
  const env = config();
  const time = Date.now();
  const now = () => time;
  const a = await prepare(env, now);
  const token = random();
  let exchange;
  const res = await hosted(env, async (url, init) => {
    exchange = { url, ...init };
    return Response.json({ access_token: token, token_type: 'Bearer' });
  }, now)(a.request());
  assert.equal(res.status, 200);
  assert.equal(exchange.url, 'https://anilist.co/api/v2/oauth/token');
  assert.equal(exchange.method, 'POST');
  assert.equal(exchange.redirect, 'error');
  assert.ok(exchange.signal instanceof AbortSignal);
  const body = JSON.parse(exchange.body);
  assert.equal(body.grant_type, 'authorization_code');
  assert.ok(body.client_id === env.ANILIST_CLIENT_ID && body.client_secret === env.ANILIST_CLIENT_SECRET);
  assert.ok(body.code === a.code && body.redirect_uri === base + 'callback');
  const verifier = body.code_verifier;
  assert.ok(createHash('sha256').update(verifier).digest('base64url') === a.challenge);
  assert.ok(res.headers.get('set-cookie').includes('Max-Age=0'));
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const html = await res.text();
  assert.ok(html.includes('dev.4ndrs.anitrack:/signin?reply='));
  assert.ok(html.includes('<output>' + a.number + '</output>'));
  const visible = [a.ticket, a.cookie, a.html, html, ...res.headers.values()].join(' ');
  for (const value of [token, verifier, env.ANILIST_CLIENT_SECRET, env.ANITRACK_SESSION_KEY, env.ANITRACK_SIGNING_SEED, a.code, 'LOCAL DEMO'])
    assert.ok(!visible.includes(value));
  const sealed = decode(html.match(/reply = '([\w-]+)'/)[1]);
  const signed = sodium.crypto_box_seal_open(sealed, a.keys.publicKey, a.keys.privateKey);
  const claims = sodium.crypto_sign_open(signed, decode(a.signingKey));
  const { token: received, ...data } = JSON.parse(new TextDecoder().decode(claims));
  assert.ok(received === token);
  assert.deepEqual(data, {
    iss: origin, aud: 'anitrack-desktop', id: a.id, key: a.key, exp: Math.floor(time / 1000) + 60
  });
});

test('exchange failures never retry, print diagnostics or return provider data', async (t) => {
  const env = config();
  const a = await prepare(env);
  const marker = random();
  const token = { access_token: marker, token_type: 'Bearer' };
  const writes = ['log', 'error', 'warn', 'info', 'debug'].map((name) =>
    t.mock.method(console, name, () => {})
  );
  for (const result of [
    () => { throw Error(marker); },
    () => Response.redirect('https://example.org/' + marker),
    () => Response.json(token, { status: 429 }),
    () => Response.json(token, { status: 500 }),
    () => new Response(marker),
    () => Response.json({ error: marker }),
    () => Response.json({ ...token, token_type: 'other' }),
    () => Response.json({ ...token, access_token: marker + '\n' }),
    () => Response.json({ ...token, access_token: marker.repeat(500) }),
    () => Response.json({ ...token, padding: marker.repeat(2048) })
  ]) {
    let calls = 0;
    const run = hosted(env, async () => {
      calls++;
      return result();
    });
    const res = await run(a.request());
    assert.equal(calls, 1);
    assert.equal(res.status, 400);
    assert.ok(res.headers.get('set-cookie').includes('Max-Age=0'));
    const output = await res.text();
    assert.ok(!output.includes(marker) && !output.includes('reply='));
  }
  assert.ok(writes.every((write) => write.mock.callCount() === 0));
});

test('malformed starts, unsafe forms and invalid callbacks never reach the provider', async () => {
  const env = config();
  const a = await prepare(env);
  const b = await prepare(env);
  let exchanges = 0;
  const send = async () => {
    exchanges++;
    throw Error();
  };
  const handle = hosted(env, send);
  for (const body of ['{', 'null', JSON.stringify({ id: a.id, key: a.key }) + ' '.repeat(8192)]) {
    const res = await handle(new Request(base + 'start', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body
    }));
    assert.equal(res.status, 400);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  for (const headers of [{ cookie: '' }, { origin: 'null' }, { origin: 'https://other.example.org' }])
    assert.equal((await a.submit(headers)).status, 403);
  const cancel = await a.submit({}, 'cancel');
  assert.equal(cancel.status, 200);
  assert.ok(cancel.headers.get('set-cookie').includes('Max-Age=0'));
  assert.ok(!(await cancel.text()).includes('anilist.co'));
  for (const req of [
    a.request(a.query, ''),
    a.request(a.query, b.cookie),
    a.request(a.query, a.cookie + '; ' + a.cookie),
    a.request(a.query.replace(a.state, b.state)),
    a.request(a.query + '&error=access_denied'),
    a.request(a.query + '&state=' + a.state),
    a.request(a.query + '&code=' + a.code),
    a.request(a.query + 'x'.repeat(4096)),
    new Request(a.request(), { method: 'OPTIONS' }),
    new Request(a.request(), { method: 'HEAD' })
  ]) {
    const res = await handle(req);
    assert.equal(res.status, 400);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.ok(!(await res.text()).includes('reply='));
  }
  const denied = await handle(a.request('state=' + a.state + '&error=access_denied'));
  assert.equal(denied.status, 200);
  assert.ok(denied.headers.get('set-cookie').includes('Max-Age=0'));
  const rotated = hosted({ ...env, ANITRACK_SESSION_KEY: random() }, send);
  assert.equal((await rotated(a.request())).status, 400);
  const expired = hosted(env, send, () => Date.now() + 300000);
  assert.equal((await expired(a.request())).status, 400);
  assert.equal(exchanges, 0);
});

test('AniList denial can contain unique detail fields without reflecting them', async () => {
  const env = config();
  const a = await prepare(env);
  const marker = random();
  const denial = 'state=' + a.state + '&error=access_denied';
  const details = new URLSearchParams({
    error_description: marker,
    hint: marker,
    message: marker,
    error_uri: 'https://example.org/' + marker
  });
  const full = denial + '&' + details;
  const run = hosted(env, async () => assert.fail());
  const res = await run(a.request(full));
  assert.equal(res.status, 200);
  assert.ok(res.headers.get('set-cookie').includes('Max-Age=0'));
  assert.ok(!(await res.text()).includes(marker));
  for (const suffix of ['&error=access_denied', '&message=', '&other=1', '&code=' + a.code])
    assert.equal((await run(a.request(full + suffix))).status, 400);
});

test('single use and code substitution protection depend on the provider', async () => {
  const env = config();
  const a = await prepare(env);
  const b = await prepare(env);
  assert.ok(a.challenge !== b.challenge);
  const token = () => Response.json({ access_token: random(), token_type: 'Bearer' });
  let spent = false;
  const enforcing = async (_, { body }) => {
    const { code, code_verifier } = JSON.parse(body);
    const challenge = createHash('sha256').update(code_verifier).digest('base64url');
    if (spent || code !== a.code || challenge !== a.challenge)
      return new Response(null, { status: 400 });
    spent = true;
    return token();
  };
  const swapped = () => b.request(b.query.replace(b.code, a.code));
  assert.equal((await hosted(env, enforcing)(swapped())).status, 400);
  const replay = async (send) => {
    const requests = [hosted(env, send)(a.request()), hosted(env, send)(a.request())];
    return (await Promise.all(requests)).map((res) => res.status).sort();
  };
  assert.deepEqual(await replay(enforcing), [200, 400]);
  // The function cannot compensate for a provider that ignores PKCE or reuses grants.
  assert.equal((await hosted(env, token)(swapped())).status, 200);
  assert.deepEqual(await replay(token), [200, 200]);
});

test('a late token response cannot extend the attempt or allow retrieval on reload', async () => {
  const env = config();
  let time = Date.now();
  const now = () => time;
  const a = await prepare(env, now);
  const run = hosted(env, async () => {
    time += 300000;
    return Response.json({ access_token: random(), token_type: 'bearer' });
  }, now);
  const res = await run(a.request());
  assert.equal(res.status, 400);
  assert.ok(!(await res.text()).includes('reply='));
  const reload = await run(new Request(base + 'finish'));
  assert.equal(reload.status, 410);
  assert.ok(!(await reload.text()).includes('reply='));
});

test('offline WebKit stores secure cookies and gates both delivery methods', async (t) => {
  const browser = await webkit.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(4000);
  const env = config();
  const token = random();
  const send = async () => Response.json({ access_token: token, token_type: 'Bearer' });
  const start = await hosted(env, send)(attempt().start());
  const { ticket, number } = await start.json();
  let leakedReferrer = false;
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = await request.allHeaders();
    if (url.origin === 'https://anilist.co') {
      leakedReferrer = !!headers.referer;
      const state = url.searchParams.get('state');
      const reply = base + 'callback?state=' + state + '&amp;code=' + random();
      return route.fulfill({ contentType: 'text/html', body: '<a href="' + reply + '">Approve</a>' });
    }
    if (url.origin !== origin) return route.abort();
    // WebKit intercepts before attaching cookies. Use the browser's jar for this URL.
    const jar = await page.context().cookies(url.href);
    headers.cookie = jar.map(({ name, value }) => name + '=' + value).join('; ');
    const res = await hosted(env, send)(new Request(url, {
      method: request.method(), headers, body: request.postData()
    }));
    return route.fulfill({
      status: res.status, headers: Object.fromEntries(res.headers), body: await res.text()
    });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => { throw Error(); } }
    });
  });
  await page.clock.install();
  await page.goto(base + 'browser/begin#' + ticket);
  assert.ok(page.url() === base + 'browser/begin');
  assert.match(await page.locator('main').innerText(), /briefly receives your access token/);
  await page.getByRole('button', { name: 'Continue' }).press('Enter');
  await page.getByRole('link', { name: 'Open AniList' }).press('Enter');
  await page.getByRole('link', { name: 'Approve' }).press('Enter');
  assert.equal(await page.locator('output').innerText(), number);
  assert.ok(!leakedReferrer && page.url() === base + 'finish');
  assert.ok(!(await page.content()).includes(token));
  const copy = page.getByRole('button', { name: 'Copy sign-in response' });
  assert.ok(await copy.isDisabled());
  assert.equal(await page.locator('a[href]').count(), 0);
  await page.getByRole('checkbox').press('Space');
  const link = page.getByRole('link', { name: 'Open AniTrack' });
  const href = await link.getAttribute('href');
  await copy.press('Enter');
  const pasted = await page.getByRole('textbox').inputValue();
  assert.ok(pasted && href === 'dev.4ndrs.anitrack:/signin?reply=' + pasted);
  // The host may be unavailable by the time the tab expires.
  let navigated = false;
  page.on('request', request => { if (request.isNavigationRequest()) navigated = true; });
  await page.clock.fastForward(61000);
  await page.getByRole('heading', { name: 'This response has expired' }).waitFor();
  assert.equal(navigated, false);
  assert.equal(await page.locator('#actions').count(), 0);
  assert.ok(!(await page.content()).includes(pasted));
  await page.reload();
  await page.getByRole('heading', { name: 'This response has expired' }).waitFor();
  assert.equal(await page.locator('a[href]').count(), 0);
});
