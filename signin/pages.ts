import { randomBytes } from 'node:crypto';

type Options = { hosted?: boolean; form?: boolean; script?: string; status?: number };

export function page(title: string, detail: string, body = '', options: Options = {}) {
  const nonce = randomBytes(18).toString('base64url');
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} · AniTrack</title>
  <style nonce="${nonce}">
    *{box-sizing:border-box}[hidden]{display:none}
    body{margin:0;background:#0b1622;color:#deebf6;font:16px/1.5 system-ui,sans-serif;
    min-height:100svh;display:grid;place-items:center}
    main{width:min(100%,440px);padding:24px;min-width:0}
    small{color:#7acfff;letter-spacing:.13em;font-weight:700}
    h1{line-height:1.2;font-size:28px;margin:18px 0 10px}
    p{margin:0 0 20px;color:#b6cadd}
    output{font:600 32px monospace;letter-spacing:.12em;display:block;
    text-align:center;background:#152334;border-radius:8px;padding:16px;margin:16px 0}
    button,a{display:block;width:100%;border:0;border-radius:6px;padding:12px;
    background:#203247;color:inherit;font:inherit;font-weight:600;cursor:pointer;
    margin:10px 0;text-align:center;text-decoration:none}
    form button:first-of-type,a{background:#59bcf4;color:#0b1622}
    button:enabled:hover,a[href]:hover{filter:brightness(1.12)}
    button:disabled,a:not([href]){background:#1b2939;color:#91a5ba;cursor:default}
    label{display:flex;align-items:center;gap:10px;cursor:pointer;min-height:44px}
    input[type=checkbox]{width:20px;height:20px;accent-color:#59bcf4;margin:0}
    :focus-visible{outline:2px solid #fff;outline-offset:3px}
    button[value=cancel],button[value=deny]{background:none;color:#b6cadd}
    #timer{margin:0 0 6px;font-size:14px;text-align:center;font-variant-numeric:tabular-nums}
    textarea{width:100%;padding:10px;background:#152334;color:inherit;border:1px solid #7acfff}
  </style>
  <main><small>ANITRACK${options.hosted ? '' : ' · LOCAL DEMO'}</small><h1>${title}</h1><p>${detail}</p>
  ${body}</main>
  ${options.script ? `<script nonce="${nonce}">(() => { ${options.script} })()</script>` : ''}
  </html>`;
  return new Response(html, {
    status: options.status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'referrer-policy': options.form ? 'same-origin' : 'no-referrer',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action '${options.form ? 'self' : 'none'}'`
    }
  });
}

export function form(
  action: string,
  csrf: string,
  choices: Record<string, string>,
  ticket = false
) {
  return `<form action="${action}" method="post" autocomplete="off" ${ticket ? 'hidden' : ''}>
    <input type="hidden" name="csrf" value="${csrf}">
    ${ticket ? '<input type="hidden" name="ticket">' : ''}
    ${Object.entries(choices)
      .map(([v, text]) => `<button name="choice" value="${v}">${text}</button>`)
      .join('')}
  </form>`;
}

export function begin(csrf: string, hosted: boolean) {
  return page(
    'Sign in to AniTrack',
    hosted
      ? 'Continue only if you started sign-in in AniTrack on this computer. Never follow someone else’s sign-in link. ' +
        'If you approve access on AniList, this website briefly receives your access token and encrypts it for AniTrack.'
      : 'Try a sample account on this computer. Your AniList account stays untouched.',
    form('/api/signin/browser/begin', csrf, { continue: 'Continue', cancel: 'Cancel' }, true) +
      '<p id="missing">Start sign-in from AniTrack in a browser with JavaScript enabled.</p>',
    {
      hosted,
      form: true,
      script: `
        const ticket = location.hash.slice(1);
        history.replaceState(null, '', location.pathname);
        if (/^[A-Za-z0-9_-]{1,1024}$/.test(ticket)) {
          document.querySelector('[name=ticket]').value = ticket;
          document.querySelector('form').hidden = false;
          document.querySelector('#missing').hidden = true;
        }`
    }
  );
}

const clean = "history.replaceState(null, '', '/api/signin/finish');";

const canceledMessage = [
  'Sign-in stopped in this tab',
  'If AniTrack is still waiting or showing an account to confirm, choose Cancel there too.'
] as const;
const expiredMessage = [
  'This response has expired',
  'If you already connected in AniTrack, close this tab. Otherwise, start again in the app.'
] as const;

export function stopped(status: number, hosted: boolean) {
  const [title, detail] = status === 200
    ? canceledMessage
    : ['Sign-in stopped', 'Close this tab and return to AniTrack. You can start again there.'];
  return page(title, detail, '', { hosted, status, script: clean });
}

export function expired(hosted: boolean) {
  return page(...expiredMessage, '', { hosted, status: 410, script: clean });
}

export function compare(number: string, reply: string, exp: number, hosted: boolean) {
  return page(
    'Does this number match?',
    'Cancel if you didn’t start sign-in here or if AniTrack shows a different number. Someone else could get access.',
    `<noscript>Enable JavaScript and start again in AniTrack.</noscript>
    <div id="actions" hidden>
      <output>${number}</output>
      <p id="timer"></p>
      <label><input id="match" type="checkbox" autocomplete="off"> The numbers match</label>
      <a id="open" rel="noreferrer" aria-disabled="true">Open AniTrack</a>
      <button id="copy" disabled>Copy sign-in response</button>
      <p role="status" id="status">Only the AniTrack window where you started can open this response.</p>
      <textarea hidden readonly aria-label="Sign-in response" rows="3"></textarea>
      <button value="cancel">Cancel</button>
    </div>`,
    {
      hosted,
      script: `
        ${clean}
        document.currentScript.remove();
        let reply = '${reply}';
        const actions = document.querySelector('#actions');
        const status = document.querySelector('#status');
        const field = document.querySelector('textarea');
        const hint = status.textContent;
        const link = document.querySelector('#open');
        const match = document.querySelector('#match');
        const copy = document.querySelector('#copy');
        // The site can go offline while the comparison tab is still open.
        let timer;
        function stop([title, detail] = ${JSON.stringify(expiredMessage)}) {
          if (!actions.isConnected) return;
          clearInterval(timer);
          reply = '';
          match.checked = false;
          link.removeAttribute('href');
          field.value = '';
          actions.remove();
          document.title = title + ' · AniTrack';
          const heading = document.querySelector('h1');
          heading.textContent = title;
          document.querySelector('main > p').textContent = detail;
          heading.tabIndex = -1;
          heading.focus();
        }
        function checkTime() {
          if (!actions.isConnected) return false;
          const left = Math.ceil((${exp} * 1000 - Date.now()) / 1000);
          if (left <= 0) {
            stop();
            return false;
          }
          document.querySelector('#timer').textContent = left + (left === 1 ? ' second left' : ' seconds left');
          return true;
        }
        if (!checkTime()) return;
        timer = setInterval(checkTime, 1000);
        match.checked = false;
        match.onchange = () => {
          if (!checkTime()) return;
          link.setAttribute('aria-disabled', String(!match.checked));
          copy.disabled = !match.checked;
          if (match.checked) {
            link.href = 'dev.4ndrs.anitrack${hosted ? '' : '.sealedtrial'}:/signin?reply=' + reply;
          } else {
            link.removeAttribute('href');
            field.hidden = true;
            field.value = '';
            status.textContent = hint;
          }
        };
        link.onclick = () => {
          if (!match.checked || !checkTime()) return false;
          status.textContent = 'Check AniTrack. If it didn’t open, copy the response instead.';
        };
        copy.onclick = async () => {
          if (!match.checked || !checkTime()) return;
          try {
            await navigator.clipboard.writeText(reply);
            if (!match.checked || !checkTime()) return;
            field.hidden = true;
            field.value = '';
            status.textContent = 'Copied. Paste the response into AniTrack.';
          } catch {
            if (!match.checked || !checkTime()) return;
            status.textContent = 'Copy the selected response, then paste it into AniTrack.';
            field.value = reply;
            field.hidden = false;
            field.focus();
            field.select();
          }
        };
        document.querySelector('[value=cancel]').onclick = () => stop(${JSON.stringify(canceledMessage)});
        actions.hidden = false;
        addEventListener('pagehide', () => stop(), { once: true });`
    }
  );
}
