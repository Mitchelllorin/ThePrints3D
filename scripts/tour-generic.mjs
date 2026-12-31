#!/usr/bin/env node
// Temporary (not for main): every screen reachable from the app's own chrome, at
// one window size, with a picture of each and a check of every control: cut off,
// covered, or sitting over the middle of the model.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BASE = flag('--url', 'http://127.0.0.1:4173/');
const SIZE = flag('--size', '1366x768');
const PHONE = args.includes('--phone');
const OUT = flag('--out', 'shots');
const [W, H] = SIZE.split('x').map(Number);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const UA = PHONE
  ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
  : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const ctx = await browser.newContext({ viewport: { width: W, height: H }, userAgent: UA, isMobile: PHONE, hasTouch: PHONE, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const report = { size: SIZE, phone: PHONE, screens: [], errors: [] };
page.on('pageerror', (e) => report.errors.push(String(e).slice(0, 200)));
const audit = () => page.evaluate(() => {
  const vw = innerWidth, vh = innerHeight;
  const out = { offscreen: [], covered: [], middle: [] };
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.className || e.tagName).toString().replace(/\s+/g, ' ').trim().slice(0, 50);
  const shown = (e) => { let p = e; while (p) { const s = getComputedStyle(p); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.05) return false; p = p.parentElement; } const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
  const scroller = (e) => { let p = e.parentElement; while (p && p !== document.body) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX + s.overflowY) && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)) return p; p = p.parentElement; } return null; };
  for (const e of [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, [role=button], [role=tab]')].filter(shown)) {
    const r = e.getBoundingClientRect();
    const whole = r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh;
    const part = !whole && (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1);
    if ((part || whole) && !scroller(e)) out.offscreen.push({ n: name(e), r: [r.left, r.top, r.right, r.bottom].map(Math.round), whole });
    if (!whole) {
      const cx = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
      const hit = document.elementFromPoint(cx, cy);
      if (hit && hit !== e && !e.contains(hit) && !hit.contains(e)) out.covered.push({ n: name(e), by: name(hit) + ' <' + hit.tagName.toLowerCase() + '.' + String(hit.className).split(' ')[0] + '>' });
    }
  }
  const seen = new Set();
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    const hit = document.elementFromPoint(vw * (0.35 + 0.075 * i), vh * (0.35 + 0.075 * j)); if (!hit) continue;
    if (/^(CANVAS|IFRAME|HTML|BODY|MAIN)$/.test(hit.tagName)) continue;
    const s = getComputedStyle(hit); if (s.backgroundColor === 'rgba(0, 0, 0, 0)' && !hit.textContent.trim()) continue;
    const k = hit.tagName.toLowerCase() + '.' + String(hit.className).split(' ')[0]; if (!seen.has(k)) { seen.add(k); out.middle.push(k + ' "' + name(hit) + '"'); }
  }
  return out;
});
let n = 0;
async function shot(id, wait = 3000) {
  await page.waitForTimeout(wait);
  const file = `${String(++n).padStart(2, '0')}-${id}.png`;
  await page.screenshot({ path: join(OUT, file), timeout: 120000 }).catch((e) => report.errors.push(id + ': ' + e));
  let a; try { a = await audit(); } catch (e) { a = { error: String(e).slice(0, 200) }; }
  report.screens.push({ id, file, ...a });
}
const into = async () => {
  await page.goto('about:blank');
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForTimeout(12000);
  // The launch button: the first of these words on a button nothing covers.
  for (const word of ['Launch', 'Get started', 'Start', 'Begin', 'Enter', 'Continue']) {
    const list = page.locator('button:visible, a:visible', { hasText: new RegExp('^\\s*(🚀\\s*)?' + word + '\\b', 'i') });
    const n = await list.count();
    for (let i = 0; i < n; i++) {
      const el = list.nth(i);
      const free = await el.evaluate((e) => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (h === e || e.contains(h)); }).catch(() => false);
      if (!free) continue;
      await el.click({ timeout: 8000, force: true }).catch((e) => report.errors.push('cta: ' + String(e).split('\n')[0]));
      await page.waitForTimeout(12000);
      return;
    }
  }
  report.errors.push('cta: none found');
};
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 180000 });
await shot('start', 12000);
await into();
await shot('workspace', 2000);
// Every control in the chrome: the top band, the two side bands and the bottom band.
const chrome = await page.evaluate(() => {
  const vw = innerWidth, vh = innerHeight, list = [];
  document.querySelectorAll('button, [role=button], [role=tab]').forEach((e, i) => {
    const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return;
    if (!(r.top < 110 || r.left < 120 || r.right > vw - 120 || r.bottom > vh - 110)) return;
    const s = getComputedStyle(e); if (s.visibility === 'hidden' || +s.opacity < 0.05) return;
    const label = (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!label || /close|dismiss|delete|reset|clear|sign|log ?out|remove/i.test(label)) return;
    list.push(label);
  });
  return [...new Set(list)].slice(0, 22);
});
report.chrome = chrome;
for (const label of chrome) {
  await into();
  const b = page.locator(`button:visible, [role=button]:visible, [role=tab]:visible`).filter({ has: page.locator(':scope') }).filter({ hasText: label }).first();
  let target = (await b.count()) ? b : page.getByRole('button', { name: label, exact: true }).first();
  try { await target.click({ timeout: 8000 }).catch(async () => { report.errors.push('needed force: ' + label); await target.click({ timeout: 8000, force: true }); }); await shot('tap-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30), 4000); }
  catch (e) { report.errors.push('tap ' + label + ': ' + String(e).split('\n')[0]); }
}
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
await browser.close();
