/**
 * Smoke test against a running server:  BASE=http://localhost:4321 npm run qa
 * Checks every route at desktop + phone width (no console errors, no horizontal
 * overflow) and exercises the interactive pieces (nav, filters, lightbox,
 * timeline ruler, video facades, slideshow).
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'http://localhost:4321';
const routes = ['/', '/slideshow', '/oskar-schlemmer', '/triadic-ballet', '/catalogue-raisonne', '/ute-jaina-schlemmer',
  '/c-raman-schlemmer', '/communique', '/authentication', '/friends', '/features', '/features/die-soldaten',
  '/features/mizmorim-kammermusik-festival', '/remember', '/imprint', '/linktree'];

const browser = await chromium.launch();
let failures = 0;
const check = async (name, fn) => {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}: ${e.message}`); }
};

for (const [width, height] of [[1440, 900], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  for (const r of routes) {
    await check(`${r} @${width}`, async () => {
      errors.length = 0;
      await page.goto(BASE + r, { waitUntil: 'load' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.equal(overflow, 0, `horizontal overflow ${overflow}px`);
      assert.deepEqual(errors, []);
    });
  }
  await page.close();
}

const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await check('nav dialog opens, traps focus, Esc returns focus', async () => {
  await p.goto(BASE + '/communique', { waitUntil: 'load' });
  await p.click('#nav-toggle');
  assert.ok(await p.evaluate(() => document.getElementById('nav-overlay').open));
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'nav-toggle');
});
await check('filter chips', async () => {
  await p.click('.chip[data-kind="Exhibition"]');
  assert.match(await p.textContent('[data-status]'), /Showing \d+ of \d+/);
  assert.match(p.url(), /kind=Exhibition/);
});
await check('lightbox gallery', async () => {
  await p.click('.chip[data-kind=""]'); // clear the filter left by the previous check
  // first entry with several images (the lead entry may have just one)
  const gallery = p.locator('[data-gallery]:visible:has(figure:nth-of-type(2) img[data-lightbox])').first();
  const n = await gallery.locator('img[data-lightbox]').count();
  await gallery.locator('img[data-lightbox]').first().click();
  assert.equal(await p.textContent('.lb__count'), `1 / ${n}`);
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.textContent('.lb__count'), `2 / ${n}`);
  await p.keyboard.press('Escape');
});
await check('timeline ruler click jumps to year', async () => {
  await p.goto(BASE + '/triadic-ballet', { waitUntil: 'load' });
  await p.evaluate(() => scrollTo(0, document.querySelector('.chron__grid').getBoundingClientRect().top + scrollY + 50));
  const box = await p.locator('.ruler li.has[data-y="1977"]').boundingBox();
  await p.mouse.click(box.x + 20, box.y + box.height / 2);
  await p.waitForTimeout(900);
  assert.equal(await p.evaluate(() => location.hash), '#y1977');
});
await check('video facade loads iframe on click only', async () => {
  await p.goto(BASE + '/c-raman-schlemmer', { waitUntil: 'load' });
  assert.equal(await p.locator('iframe').count(), 0);
  await p.locator('a[data-embed]').first().click();
  assert.equal(await p.locator('iframe').count(), 1);
});
await check('slideshow pause + arrow keys', async () => {
  await p.goto(BASE + '/slideshow', { waitUntil: 'load' });
  await p.click('#carousel-pause');
  assert.equal(await p.getAttribute('#carousel-pause', 'aria-pressed'), 'true');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.textContent('#carousel-current'), '2');
});

await browser.close();
console.log(failures ? `\n${failures} failing` : '\nall passing');
process.exit(failures ? 1 : 0);
