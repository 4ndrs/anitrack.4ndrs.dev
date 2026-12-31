import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { webkit } from 'playwright';

const url = new URL('../public/index.html', import.meta.url).href;
let browser;
before(async () => { browser = await webkit.launch(); });
after(async () => { await browser?.close(); });

async function openPage(t, options) {
  const page = await browser.newPage({ offline: true, ...options });
  t.after(() => page.close());
  page.setDefaultTimeout(8000);
  await page.goto(url);
  return page;
}

test('the guide, installation paths and screenshots work without JavaScript', async t => {
  const page = await openPage(t, { javaScriptEnabled: false });
  const app = 'https://github.com/4ndrs/anitrack';
  const links = await page.getByRole('link').evaluateAll(nodes => nodes.map(a => a.href));
  for (const target of ['', '/releases', '#macos-with-homebrew', '#appimage-on-x86_64',
                        '#gentoo-overlay', '#build-from-source', '#connect-to-anilist']) {
    assert.ok(links.includes(app + target), target || 'repository');
  }
  assert.match(await page.getByRole('main').innerText(), /offline/i);
  for (const name of ['Library', 'Details', 'Editor', 'Find anime']) {
    const link = page.getByRole('link', { name, exact: true });
    const thumbnail = link.locator('img');
    assert.ok(await thumbnail.evaluate(img => img.naturalWidth > 0 && img.src === img.closest('a').href));
  }
  assert.equal(await page.getByRole('button').count(), 0);
});

test('keyboard controls select the same screenshot, caption and full-size link', async t => {
  const page = await openPage(t);
  const next = page.getByRole('button', { name: 'Next screenshot' });
  const preview = page.getByRole('link', { name: 'Enlarge screenshot' });
  await next.press('Enter');
  assert.match(await preview.getAttribute('href'), /details\.png$/);
  assert.match(await preview.locator('img').getAttribute('alt'), /Frieren/);
  assert.match(await page.locator('figcaption').innerText(), /02 \/ 04/);
  await page.getByRole('button', { name: 'Editor' }).press('Space');
  assert.match(await preview.getAttribute('href'), /editor\.png$/);
  await next.click();
  await next.click();
  assert.match(await preview.getAttribute('href'), /library\.png$/);
  await page.getByRole('button', { name: 'Previous screenshot' }).click();
  assert.match(await preview.getAttribute('href'), /catalog\.png$/);
  assert.equal(await page.getByRole('button', { pressed: true }).innerText(), 'Find anime');
});

test('Escape closes the enlarged view and returns focus to the selected screenshot', async t => {
  const page = await openPage(t);
  await page.getByRole('button', { name: 'Editor' }).click();
  const preview = page.getByRole('link', { name: 'Enlarge screenshot' });
  await preview.press('Enter');
  const dialog = page.getByRole('dialog');
  assert.match(await dialog.locator('img').getAttribute('src'), /editor\.png$/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await preview.evaluate(link => link === document.activeElement));
});

test('the page fits narrow and wide screens with the chosen screenshot in view', async t => {
  const page = await openPage(t);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'horizontal overflow at ' + width);
    const preview = await page.getByRole('link', { name: 'Enlarge screenshot' }).boundingBox();
    assert.ok(preview.width >= width * 0.6 && preview.height <= preview.width, 'preview at ' + width);
  }
});

test('the privacy notice and contact are accessible from the footer without scripts', async t => {
  const page = await openPage(t, { javaScriptEnabled: false, viewport: { width: 320, height: 640 } });
  const footer = page.getByRole('contentinfo');
  await footer.getByRole('link', { name: 'Privacy' }).press('Enter');
  await page.getByRole('heading', { name: 'Privacy', level: 1 }).waitFor();
  const email = page.getByRole('link', { name: 'me@4ndrs.dev' });
  assert.equal(await email.getAttribute('href'), 'mailto:me@4ndrs.dev');
  const removal = page.getByRole('link', { name: 'Remove your data' });
  await removal.press('Enter');
  assert.equal(new URL(page.url()).hash, '#remove');
  const instructions = page.locator('#remove');
  assert.ok(await instructions.isVisible());
  for (const action of ['Disconnect', 'Remove profile', 'Clear local data']) {
    assert.ok(await instructions.getByText(action, { exact: true }).isVisible());
  }
  assert.equal(await instructions.getByRole('link', { name: /Apps settings/ }).getAttribute('href'),
               'https://anilist.co/settings/apps');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole('link', { name: 'Back to AniTrack' }).press('Enter');
  await page.getByRole('heading', { name: /My AniList client/ }).waitFor();
});

test('browser sign-in privacy and revocation work without scripts', async t => {
  const page = await openPage(t, { javaScriptEnabled: false });
  await page.getByRole('link', { name: 'Privacy' }).press('Enter');
  const section = page.locator('#browser-sign-in');
  const notice = await section.innerText();
  assert.match(notice, /Sign in with AniList/);
  assert.match(notice, /Vercel’s request logs/);
  assert.match(notice, /six digits/);
  assert.match(await page.locator('#remove').innerText(), /name AniList showed/);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await page.getByRole('link', { name: 'Browser sign-in', exact: true }).press('Enter');
    assert.equal(new URL(page.url()).hash, '#browser-sign-in');
    assert.ok(await section.getByRole('heading', { level: 2 }).isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await section.getByRole('link', { name: /Apps settings/ }).getAttribute('href'),
                 'https://anilist.co/settings/apps');
    await page.getByRole('link', { name: 'Back to top' }).press('Enter');
  }
});
