// The trial never asks for an AniList password, developer ID or token.
export const wake = 'dev.4ndrs.anitrack.trial:/signin';

export function page(title: string, detail: string, body = '', open = false) {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} · AniTrack</title>
  <style>
    *{box-sizing:border-box}body{margin:0;background:#0b1622;color:#deebf6;
    font:16px/1.5 system-ui,sans-serif;min-height:100svh;display:grid;place-items:center}
    main{width:min(100%,430px);padding:28px}
    small{color:#7acfff;letter-spacing:.13em;font-weight:700}
    h1{line-height:1.2;font-size:28px;margin:18px 0 10px}
    p{margin:0 0 25px;color:#adbed0}
    output{font:600 32px monospace;letter-spacing:.12em;display:block;
    text-align:center;background:#152334;border-radius:8px;padding:20px;margin:16px 0 24px}
    button,a{display:block;width:100%;border:0;border-radius:6px;padding:12px;
    background:#203247;color:inherit;font:inherit;font-weight:600;cursor:pointer;
    margin:10px 0;text-align:center;text-decoration:none}
    button:first-of-type,a{background:#59bcf4;color:#0b1622}
    button:hover,a:hover{filter:brightness(1.12)}
    :focus-visible{outline:2px solid #fff;outline-offset:3px}
    button[value=cancel],button[value=deny]{background:none;color:#b6cadd}
  </style>
  <main><small>ANITRACK · LOCAL TRIAL</small><h1>${title}</h1><p>${detail}</p>
  ${body}</main>${open ? '<script src="/wake.js"></script>' : ''}</html>`;
}

export function form(action: string, csrf: string, choices: Record<string, string>) {
  return `<form action="${action}" method="post">
    <input type="hidden" name="csrf" value="${csrf}">
    ${Object.entries(choices)
      .map(([v, text]) => `<button name="choice" value="${v}">${text}</button>`)
      .join('')}
  </form>`;
}
