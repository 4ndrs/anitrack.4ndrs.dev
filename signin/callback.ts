import { createHash, randomBytes, randomInt } from 'node:crypto';
import { begin, compare, expired, stopped } from './pages.ts';
import sodium from 'libsodium-wrappers';

export const prefix = '/api/signin/';
export const random = () => randomBytes(32).toString('base64url');
export const hash = (value: string) => createHash('sha256').update(value).digest('base64url');
const encode = (value: Uint8Array) => Buffer.from(value).toString('base64url');
const decode = (value: string) => Buffer.from(value, 'base64url');
export const valid = (v: unknown): v is string =>
  typeof v === 'string' && v.length === 43 && encode(decode(v)) === v;

export async function boundedText(message: Request | Response, limit: number) {
  const reader = message.body?.getReader();
  if (!reader) throw Error();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw Error();
    }
    chunks.push(value);
  }
}

export function one(params: URLSearchParams, key: string) {
  const values = params.getAll(key);
  return values.length === 1 ? values[0] : '';
}

export function protect(res: Response) {
  res.headers.set('cache-control', 'no-store');
  res.headers.set('x-content-type-options', 'nosniff');
  if (!res.headers.has('referrer-policy')) res.headers.set('referrer-policy', 'no-referrer');
  if (!res.headers.has('content-security-policy'))
    res.headers.set(
      'content-security-policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
  return res;
}

interface Provider {
  authorize(state: string): Response;
  exchange(code: string, state: string): string | Promise<string>;
}

type Ticket = { id: string; key: string; number: string; exp: number };
type Session = Ticket & { state: string };

function readCookie(req: Request, name: string) {
  const values = (req.headers.get('cookie') || '')
    .split(/; */)
    .filter((v) => v.startsWith(name + '='));
  return values.length === 1 ? values[0].slice(name.length + 1) : '';
}

export async function callback(
  origin: string,
  provider: Provider,
  now: () => number,
  keys?: { signingSeed: Uint8Array; sessionKey: Uint8Array }
) {
  await sodium.ready;
  const signing = keys
    ? sodium.crypto_sign_seed_keypair(keys.signingSeed)
    : sodium.crypto_sign_keypair();
  const signingKey = encode(signing.publicKey);
  const authKey = keys?.sessionKey ?? sodium.crypto_auth_keygen();
  const seconds = () => Math.floor(now() / 1000);

  const hosted = keys !== undefined;
  const sessionName = hosted ? '__Host-anitrack' : 'trial';
  const beginName = sessionName + '-begin';
  const stop = (status = 400) => stopped(status, hosted);

  function cookie(res: Response, value: string, name = sessionName) {
    const scope = hosted ? 'Path=/; Secure' : 'Path=' + prefix;
    res.headers.set(
      'set-cookie',
      `${name}=${value}; ${scope}; HttpOnly; SameSite=Lax; Max-Age=${value ? 300 : 0}`
    );
    return res;
  }

  function pack(purpose: string, fields: object) {
    const data = Buffer.from(JSON.stringify(fields));
    const tag = sodium.crypto_auth(Buffer.concat([Buffer.from(purpose), data]), authKey);
    return encode(Buffer.concat([tag, data]));
  }

  function unpack<T extends Ticket>(purpose: string, value: string): T | undefined {
    if (value.length > 1024) return;
    const bytes = decode(value);
    if (bytes.length <= sodium.crypto_auth_BYTES || encode(bytes) !== value) return;
    const tag = bytes.subarray(0, sodium.crypto_auth_BYTES);
    const data = bytes.subarray(sodium.crypto_auth_BYTES);
    if (!sodium.crypto_auth_verify(tag, Buffer.concat([Buffer.from(purpose), data]), authKey))
      return;
    const fields: T = JSON.parse(data.toString('utf8'));
    if (fields.exp > seconds()) return fields;
  }

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const post = req.method === 'POST';
    if (url.origin !== origin || !url.pathname.startsWith(prefix))
      return new Response(null, { status: 404 });
    if (req.url.length > 16384 || (!post && req.method !== 'GET')) return stop();
    const route = url.pathname.slice(prefix.length);
    if (route === 'start' && post && !url.search) {
      if (req.headers.has('origin') || req.headers.get('content-type') !== 'application/json')
        return new Response(null, { status: 403 });
      const { id, key } = JSON.parse(await boundedText(req, 8192));
      if (!valid(id) || !valid(key)) return new Response(null, { status: 400 });
      const number = String(randomInt(100000, 1000000));
      const ticket = pack('ticket', { id, key, number, exp: seconds() + 300 });
      return Response.json({ ticket, number, signingKey });
    }
    if (route === 'browser/begin' && !url.search) {
      if (!post) {
        const nonce = random();
        return cookie(begin(hash(nonce), hosted), nonce, beginName);
      }
      if (
        req.headers.get('origin') !== origin ||
        req.headers.get('content-type') !== 'application/x-www-form-urlencoded'
      )
        return stop(403);
      const body = new URLSearchParams(await boundedText(req, 8192));
      const nonce = readCookie(req, beginName);
      if (body.size !== 3 || !valid(nonce) || one(body, 'csrf') !== hash(nonce))
        return stop(403);
      const ticket = unpack<Ticket>('ticket', one(body, 'ticket'));
      if (!ticket) return stop();
      if (one(body, 'choice') === 'cancel') return cookie(stop(200), '', beginName);
      if (one(body, 'choice') !== 'continue') return stop();
      const state = random();
      return cookie(provider.authorize(state), pack('session', { ...ticket, state }));
    }
    if (route === 'callback') {
      const session = unpack<Session>('session', readCookie(req, sessionName));
      const q = url.searchParams;
      if (post || !session || one(q, 'state') !== session.state) return stop();
      if (one(q, 'error') === 'access_denied') {
        const allowed = ['state', 'error', 'error_description', 'hint', 'message', 'error_uri'];
        const unique = [...q.keys()].every((k) => allowed.includes(k) && q.getAll(k).length === 1);
        return cookie(stop(unique ? 200 : 400), '');
      }
      if (q.size !== 2) return cookie(stop(), '');
      const code = one(q, 'code');
      if (hosted ? !/^[!-~]{1,4096}$/.test(code) : !valid(code)) return cookie(stop(), '');
      try {
        const { id, key, number } = session;
        const token = await provider.exchange(code, session.state);
        const exp = Math.min(session.exp, seconds() + 60);
        if (exp <= seconds()) return cookie(stop(), '');
        const claims = { iss: hosted ? origin : 'anitrack-trial', aud: 'anitrack-desktop', id, key, exp, token };
        const signed = sodium.crypto_sign(JSON.stringify(claims), signing.privateKey);
        const reply = encode(sodium.crypto_box_seal(signed, decode(key)));
        if (reply.length > 32768) return cookie(stop(), '');
        return cookie(compare(number, reply, exp, hosted), '');
      } catch {
        return cookie(stop(), '');
      }
    }
    if (route === 'canceled') return stop(200);
    if (route === 'finish') return expired(hosted);
    return new Response(null, { status: 404 });
  };
}
