// Local integration harness. Both the provider and all credentials are synthetic.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { callback, prefix, protect, hash, one, random } from './callback.ts';
import { page, form } from './pages.ts';

const users = new Map([
  ['7', 'Evening Post'],
  ['8', 'Summer Letters']
]);
const deny = () => new Response(null, { status: 400 });

function samples(now: () => number) {
  type Grant = { state: string; expires: number; user?: string };
  const grants = new Map<string, Grant>();
  const viewers = new Map<string, { user: string; expires: number }>();
  function purge() {
    for (const [k, v] of grants) if (v.expires <= now()) grants.delete(k);
    for (const [k, v] of viewers) if (v.expires <= now()) viewers.delete(k);
  }
  return {
    purge,
    authorize(state: string) {
      grants.set(state, { state, expires: now() + 300000 });
      return page(
        'Choose a sample account',
        'This page simulates AniList approval. Both profiles are fictional.',
        form('/sample/authorize', state, {
          '7': 'Approve as Evening Post',
          '8': 'Approve as Summer Letters',
          deny: 'Deny'
        }),
        { form: true }
      );
    },
    exchange(code: string, state: string) {
      purge();
      const grant = grants.get(code);
      grants.delete(code);
      if (!grant?.user || grant.state !== state) throw Error('Invalid grant');
      const token = Array.from({ length: 26 }, () => random()).join('');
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
      if (
        !post ||
        url.pathname !== '/sample/authorize' ||
        url.search ||
        req.headers.get('origin') !== url.origin ||
        req.headers.get('content-type') !== 'application/x-www-form-urlencoded'
      )
        return deny();
      const body = new URLSearchParams(await req.text());
      const state = one(body, 'csrf');
      const g = grants.get(state);
      if (body.size !== 2 || !g || g.user || g.expires <= now()) return deny();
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
        headers: { location: url.origin + prefix + 'callback?state=' + state + '&' + result }
      });
    }
  };
}

export async function startTrial(now = Date.now) {
  const provider = samples(now);
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('No local port');
  const origin = 'http://127.0.0.1:' + address.port;
  const auth = await callback(origin, provider, now);
  const timer = setInterval(provider.purge, 1000);
  server.on('close', () => clearInterval(timer));
  server.on('request', async (incoming, out) => {
    const reject = (status: number) => {
      const response = protect(new Response(null, { status }));
      out.writeHead(status, Object.fromEntries(response.headers)).end();
    };
    try {
      if (
        incoming.headers.host !== address.address + ':' + address.port ||
        !incoming.url?.startsWith('/') ||
        !['GET', 'POST'].includes(incoming.method || '')
      ) {
        reject(400);
        return;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of incoming) {
        size += chunk.length;
        if (size > 8192) {
          reject(413);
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
      const res = protect(await (path.startsWith('/sample/') ? provider.handle(req) : auth(req)));
      out.writeHead(res.status, Object.fromEntries(res.headers));
      out.end(await res.text());
    } catch {
      reject(400);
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
