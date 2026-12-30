// Local integration harness only. There is deliberately no production provider.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { callback, prefix, hash, one, random } from './callback.ts';
import { page, form, wake } from './pages.ts';

const users = new Map([
  ['7', 'Evening Post'],
  ['8', 'Summer Letters']
]);
const deny = () => new Response(null, { status: 400 });

function samples(now: () => number, loopback: string) {
  type Grant = { state: string; challenge: string; expires: number; user?: string };
  const grants = new Map<string, Grant>();
  const viewers = new Map<string, { user: string; expires: number }>();
  function purge() {
    for (const [k, v] of grants) if (v.expires <= now()) grants.delete(k);
    for (const [k, v] of viewers) if (v.expires <= now()) viewers.delete(k);
  }
  return {
    purge,
    authorize(state: string, challenge: string) {
      grants.set(state, { state, challenge, expires: now() + 300000 });
      return '/sample/authorize?state=' + state;
    },
    async exchange(code: string, verifier: string) {
      purge();
      const grant = grants.get(code);
      grants.delete(code);
      if (!grant?.user || grant.challenge !== hash(verifier)) throw Error('Invalid grant');
      const token = random();
      viewers.set(hash(token), { user: grant.user, expires: now() + 60000 });
      return token;
    },
    async handle(req: Request) {
      const url = new URL(req.url);
      const post = req.method === 'POST';
      if (post && url.pathname === '/sample/graphql' && !req.headers.has('origin')) {
        const auth = req.headers.get('authorization');
        if (!auth?.startsWith('Bearer ')) return deny();
        const key = hash(auth.slice(7));
        const viewer = viewers.get(key);
        viewers.delete(key);
        if (!viewer || viewer.expires <= now()) return deny();
        return Response.json({
          data: { Viewer: { id: Number(viewer.user), name: users.get(viewer.user) } }
        });
      }
      if (url.pathname !== '/sample/authorize') return deny();
      if (post && req.headers.get('origin') !== url.origin) return deny();
      const body = new URLSearchParams(post ? await req.text() : '');
      const state = post ? one(body, 'csrf') : one(url.searchParams, 'state');
      const g = grants.get(state);
      if (!g || g.user || g.expires <= now()) return deny();
      if (!post)
        return new Response(
          page(
            'Choose a sample account',
            'This page simulates AniList approval. It only uses fictional profiles.',
            form('/sample/authorize', state, {
              '7': 'Approve as Evening Post',
              '8': 'Approve as Summer Letters',
              deny: 'Deny'
            })
          )
        );
      grants.delete(state);
      const choice = one(body, 'choice');
      let result = 'error=access_denied';
      if (users.has(choice)) {
        const code = random();
        grants.set(code, { ...g, user: choice, expires: now() + 60000 });
        result = 'code=' + code;
      }
      return new Response(null, {
        status: 303,
        headers: { location: loopback + prefix + 'callback?state=' + state + '&' + result }
      });
    }
  };
}

export async function startTrial(now = Date.now, callbackPort = 49187) {
  if (!Number.isInteger(callbackPort) || callbackPort < 1024 || callbackPort > 65535)
    throw Error('Invalid loopback port');
  const loopback = 'http://127.0.0.1:' + callbackPort;
  const provider = samples(now, loopback);
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('No local port');
  const origin = 'http://127.0.0.1:' + address.port;
  const auth = callback(origin, provider, now);
  const timer = setInterval(() => {
    auth.purge();
    provider.purge();
  }, 1000);
  server.on('close', () => clearInterval(timer));
  server.on('request', async (incoming, out) => {
    try {
      if (
        incoming.headers.host !== address.address + ':' + address.port ||
        !incoming.url?.startsWith('/') ||
        !['GET', 'POST'].includes(incoming.method || '')
      ) {
        out.writeHead(400).end();
        return;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of incoming) {
        size += chunk.length;
        if (size > 8192) {
          out.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const req = new Request(origin + incoming.url, {
        method: incoming.method,
        headers: incoming.headers as Record<string, string>,
        body: chunks.length ? Buffer.concat(chunks) : undefined
      });
      const path = new URL(req.url).pathname;
      let res: Response;
      if (path === '/wake.js')
        res = new Response(`location.href = '${wake}'`, {
          headers: { 'content-type': 'application/javascript' }
        });
      else if (path === prefix + 'denied')
        res = new Response(
          page(
            'Sign-in canceled',
            'No profile was changed. You can close this tab and return to AniTrack.',
            `<a href="${wake}">Return to AniTrack</a>`
          )
        );
      else if (path.startsWith('/sample/')) res = await provider.handle(req);
      else res = await auth.handle(req);
      if (res.headers.get('content-type')?.startsWith('text/plain'))
        res.headers.set('content-type', 'text/html; charset=utf-8');
      out.writeHead(res.status, {
        ...Object.fromEntries(res.headers),
        'cache-control': 'no-store',
        'referrer-policy':
          path === '/sample/authorize' && res.status === 303 ? 'no-referrer' : 'strict-origin',
        'x-content-type-options': 'nosniff',
        'content-security-policy':
          "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" +
          (path === '/sample/authorize' ? ' ' + loopback : '')
      });
      out.end(await res.text());
    } catch {
      out.writeHead(400, { 'cache-control': 'no-store' }).end();
    }
  });
  return {
    origin,
    close() {
      server.close();
      server.closeAllConnections();
    }
  };
}

if (import.meta.main) {
  const trial = await startTrial();
  console.log(new URL(trial.origin).port);
}
