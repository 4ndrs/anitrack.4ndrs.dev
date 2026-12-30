import { createHmac } from 'node:crypto';
import { boundedText, callback, hash, prefix, protect, valid } from './callback.ts';
import { page } from './pages.ts';

const origin = 'https://anitrack.4ndrs.dev';
const redirect = origin + prefix + 'callback';

export const disabled = () => protect(new Response(null, { status: 404 }));

export function hosted(env: NodeJS.ProcessEnv, send: typeof fetch, now = Date.now) {
  const {
    ANILIST_CLIENT_ID: client,
    ANILIST_CLIENT_SECRET: secret,
    ANITRACK_SESSION_KEY: session,
    ANITRACK_SIGNING_SEED: seed
  } = env;
  if (
    env.VERCEL_ENV !== 'production' ||
    env.VERCEL_TARGET_ENV !== 'production' ||
    env.ANITRACK_BROWSER_SIGNIN !== 'enabled' ||
    !client || !/^[1-9][0-9]{0,15}$/.test(client) ||
    !secret || !/^[!-~]{1,256}$/.test(secret) ||
    !valid(session) || !valid(seed) || session === seed
  ) return disabled;

  const sessionKey = Buffer.from(session, 'base64url');
  // Reconstruct the verifier from authenticated state without sending it to the browser.
  const verifier = (state: string) =>
    createHmac('sha256', sessionKey).update('anitrack-pkce:' + state).digest('base64url');

  const provider = {
    authorize(state: string) {
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: client,
        redirect_uri: redirect,
        state,
        code_challenge_method: 'S256',
        code_challenge: hash(verifier(state))
      });
      const link = 'https://anilist.co/api/v2/oauth/authorize?' + params.toString().replaceAll('&', '&amp;');
      return page(
        'Approve on AniList',
        'Only enter your login details on anilist.co. Return here to compare the number with AniTrack before sending your response.',
        `<a href="${link}" rel="noreferrer">Open AniList</a>`,
        { hosted: true }
      );
    },

    async exchange(code: string, state: string) {
      const res = await send('https://anilist.co/api/v2/oauth/token', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: client,
          client_secret: secret,
          redirect_uri: redirect,
          code,
          code_verifier: verifier(state)
        })
      });
      if (res.status !== 200 || res.headers.get('content-type')?.split(';')[0] !== 'application/json') {
        await res.body?.cancel();
        throw Error();
      }
      const { access_token, token_type } = JSON.parse(await boundedText(res, 65536));
      if (
        typeof access_token !== 'string' ||
        access_token.length > 16384 ||
        !/^[A-Za-z0-9._~+/-]+=*$/.test(access_token) ||
        typeof token_type !== 'string' ||
        token_type.toLowerCase() !== 'bearer'
      ) throw Error();
      return access_token;
    }
  };
  const handle = callback(origin, provider, now, {
    sessionKey,
    signingSeed: Buffer.from(seed, 'base64url')
  });
  return async (req: Request) => {
    try {
      const processRequest = await handle;
      return protect(await processRequest(req));
    } catch {
      return protect(new Response(null, { status: 400 }));
    }
  };
}
