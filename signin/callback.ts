import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { form, page, wake } from './pages.ts';

export const prefix = '/api/signin/';
export const random = () => randomBytes(32).toString('base64url');
export const hash = (value: string) => createHash('sha256').update(value).digest('base64url');
const valid = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
const equal = (a: string, b: string) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));

export interface Provider {
  authorize(state: string, challenge: string): string;
  exchange(code: string, verifier: string): Promise<string>;
}

type Attempt = {
  id: string;
  challenge: string;
  number: string;
  expires: number;
  cookie?: string;
  state: string;
  csrf: string;
  verifier: string;
  grant?: string;
  phase: 'created' | 'authorizing' | 'compare' | 'automatic' | 'manual';
  digest?: string;
  failures: number;
  next: number;
};

export function one(params: URLSearchParams, key: string) {
  const values = params.getAll(key);
  return values.length === 1 ? values[0] : '';
}

const failed = (status = 400) =>
  new Response(page('Sign-in stopped', 'Go back to AniTrack and start a new sign-in.'), { status });
const redirect = (location: string) => new Response(null, { status: 303, headers: { location } });

// One local process owns all transitions. Never deploy this memory store
// across workers. A shared implementation needs atomic claims and expiry.
export function callback(origin: string, provider: Provider, now: () => number) {
  const attempts = new Map<string, Attempt>();
  // The simulated provider and the desktop share a host. Ports do not isolate cookies.
  const secure = origin.startsWith('https:');
  const cookie = secure ? '__Host-anitrack' : 'trial';
  const key = randomBytes(32);
  const mac = (value: string) => createHmac('sha256', key).update(value).digest('base64url');
  const setCookie = (name: string, value: string) =>
    `${name}=${value}; Path=${secure ? '/' : prefix + 'browser/'}; HttpOnly; SameSite=Lax; Max-Age=300${secure ? '; Secure' : ''}`;
  const starts: number[] = [];
  function purge() {
    for (const [id, a] of attempts) if (a.expires <= now()) attempts.delete(id);
  }

  async function desktop(route: string, req: Request) {
    if (req.headers.has('origin') || req.headers.get('content-type') !== 'application/json')
      return failed(403);
    const { id, challenge, verifier, code, state, error } = await req.json();
    purge();
    if (route === 'start') {
      if (!valid(challenge)) return failed();
      while (starts.length && starts[0] <= now() - 60000) starts.shift();
      if (starts.length >= 5) return failed(429);
      starts.push(now());
      const a: Attempt = {
        id: random(),
        challenge,
        number: String(randomInt(100000, 1000000)),
        expires: now() + 300000,
        phase: 'created',
        state: random(),
        csrf: random(),
        verifier: random(),
        failures: 0,
        next: 0
      };
      attempts.set(a.id, a);
      return Response.json({ id: a.id, number: a.number, state: a.state });
    }
    const a = attempts.get(id);
    if (!a) return failed(410);
    const rejectProof = () => {
      if (++a.failures >= 5) attempts.delete(id);
      return failed(403);
    };
    if (!valid(verifier) || !equal(hash(verifier), a.challenge)) return rejectProof();
    if (route === 'cancel') {
      attempts.delete(id);
      return new Response(null, { status: 204 });
    }
    if (route === 'handoff') {
      if (a.phase !== 'authorizing') return failed(409);
      if (!valid(state) || !equal(state, a.state)) return rejectProof();
      if (error === 'access_denied' && code === undefined) {
        attempts.delete(id);
        return new Response(null, { status: 204 });
      }
      if (error !== undefined || typeof code !== 'string' || !code || code.length > 4096)
        return failed();
      a.grant = code;
      a.phase = 'compare';
      a.expires = Math.min(now() + 60000, a.expires);
      return new Response(null, { status: 204 });
    }
    if (!a.grant || (a.phase !== 'automatic' && a.phase !== 'manual')) return failed(409);
    if (now() < a.next) return failed(429);
    a.next = now() + 1000;
    if (a.phase === 'manual') {
      if (typeof code !== 'string' || !code) return failed(409);
      if (!a.digest || !equal(mac(code), a.digest)) return rejectProof();
    } else if (code) return failed(409);
    // Claim before the first await. Even a failed exchange consumes the grant.
    attempts.delete(id);
    const token = await provider.exchange(a.grant, a.verifier);
    return Response.json({ access_token: token });
  }

  async function handle(req: Request): Promise<Response> {
    const { pathname, searchParams: q } = new URL(req.url);
    const route = pathname.slice(prefix.length);
    if (!pathname.startsWith(prefix)) return failed(404);
    if (['start', 'cancel', 'handoff', 'redeem'].includes(route))
      return req.method === 'POST' && !q.size ? desktop(route, req) : failed();
    const post = req.method === 'POST';
    if (
      post &&
      (req.headers.get('origin') !== origin ||
        req.headers.get('content-type') !== 'application/x-www-form-urlencoded')
    )
      return failed(403);
    const body = new URLSearchParams(post ? await req.text() : '');
    purge();
    const cookies = new URLSearchParams((req.headers.get('cookie') || '').replace(/; */g, '&'));
    const session = one(cookies, cookie);
    const current = [...attempts.values()].find(a => a.cookie === hash(session));
    if (route === 'browser/begin' && !post && q.size === 1) {
      const a = attempts.get(one(q, 'id'));
      if (!a || a.phase !== 'created') return failed();
      // Link previews and abandoned pages must not claim an attempt.
      const nonce = random();
      return new Response(
        page(
          'Connect to AniTrack',
          'Try signing in with a sample account. No real account or password is needed.',
          form(prefix + 'browser/begin', mac(a.csrf + nonce), {
            continue: 'Continue',
            cancel: 'Cancel'
          })
        ),
        {
          headers: { 'set-cookie': setCookie(cookie + '-begin', nonce) }
        }
      );
    }
    if (route === 'browser/begin' && post && !q.size && body.size === 2) {
      const nonce = one(cookies, cookie + '-begin');
      if (!valid(nonce)) return failed(403);
      const a = [...attempts.values()].find(
        x => x.phase === 'created' && equal(mac(x.csrf + nonce), one(body, 'csrf'))
      );
      if (!a) return failed(403);
      const choice = one(body, 'choice');
      if (choice === 'cancel') {
        attempts.delete(a.id);
        return redirect(prefix + 'denied');
      }
      if (choice !== 'continue') return failed();
      if (current) attempts.delete(current.id);
      const value = random();
      a.cookie = hash(value);
      a.phase = 'authorizing';
      a.csrf = random();
      const response = redirect(provider.authorize(a.state, hash(a.verifier)));
      response.headers.set('set-cookie', setCookie(cookie, value));
      return response;
    }
    const a = current;
    if (!a || !valid(session)) return failed();
    if (q.size || route !== 'browser/confirm') return failed();
    if (post) {
      if (body.size !== 2 || !equal(one(body, 'csrf'), a.csrf)) return failed(403);
      const choice = one(body, 'choice');
      if (choice === 'cancel') {
        attempts.delete(a.id);
        return redirect(prefix + 'denied');
      }

      if (a.phase === 'compare' && choice === 'open') {
        a.phase = 'automatic';
        a.csrf = random();
        return new Response(
          page(
            'Return to AniTrack',
            'Allow your browser to open the app. If nothing happens, use a code instead.',
            `<a href="${wake}">Open AniTrack again</a>` +
              form(prefix + 'browser/confirm', a.csrf, {
                manual: 'Use a code instead',
                cancel: 'Cancel'
              }),
            true
          )
        );
      }
      if (['compare', 'automatic'].includes(a.phase) && choice === 'manual') {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
        a.phase = 'manual';
        a.digest = mac(code);
        return new Response(
          page(
            'Enter this code in AniTrack',
            'Enter it within ' +
              Math.ceil((a.expires - now()) / 1000) +
              ' seconds in the app where you started. Never share it.',
            `<output>${code}</output>` +
              form(prefix + 'browser/confirm', a.csrf, { cancel: 'Cancel' })
          )
        );
      }
    }
    if (!post && route === 'browser/confirm' && a.phase === 'compare') {
      return new Response(
        page(
          'Does this number match?',
          'Only continue if this matches AniTrack on this computer. A different number could give someone else access. You have ' +
            Math.ceil((a.expires - now()) / 1000) +
            ' seconds.',
          `<output>${a.number}</output>` +
            form(prefix + 'browser/confirm', a.csrf, {
              open: 'Open AniTrack',
              manual: 'Use a code instead',
              cancel: 'Cancel'
            })
        )
      );
    }
    return failed();
  }

  return { purge, handle };
}
