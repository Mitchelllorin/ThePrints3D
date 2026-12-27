/**
 * The page people see when they open the browser version without a code.
 *
 * Plain DOM, no React, so it shows before any of the app loads. Styled in the
 * app's own colours with the family wordmark colours on the wordmark only.
 * No card, no pill buttons: text on the app's background, square-cornered
 * fields and buttons with 48px targets, tested at 360x640.
 */
import { codeIsActive, rememberCode } from './accessCore';
import type { AccessList } from './accessCore';

export type GateColors = {
  background: string
  ink: string
  inkDim: string
  accent: string
  accentInk: string
  line: string
  bad: string
}

export type GateConfig = {
  name: string
  wordmark: string[]
  line: string
  colors: GateColors
  storeHeading: string
  storeLine: string
  stores: { label: string; url: string }[]
  family: { home: string; others: { name: string; site: string }[] }
  storage: Storage | null
}

const WORDMARK = ['#88ccff', '#ff9966', '#00ff88'];

function el(tag: string, attrs: Record<string, string | boolean | null | undefined> = {}, children: (Node | string | null | undefined)[] | Node = []): HTMLElement {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'text') node.textContent = String(value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of ([] as (Node | string | null | undefined)[]).concat(children)) if (child) node.append(child);
  return node;
}

function styles(c: GateColors): string {
  return `
.lf-gate{position:fixed;inset:0;z-index:30;overflow-y:auto;background:${c.background};color:${c.ink};
  font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;-webkit-font-smoothing:antialiased;
  padding:max(24px,env(safe-area-inset-top)) 20px max(24px,env(safe-area-inset-bottom));box-sizing:border-box}
.lf-gate *,.lf-gate *::before,.lf-gate *::after{box-sizing:border-box}
.lf-gate__col{max-width:420px;margin:0 auto;min-height:100%;display:flex;flex-direction:column;gap:28px;justify-content:center}
.lf-gate__mark{margin:0;font-size:34px;font-weight:700;letter-spacing:.01em;line-height:1.1}
.lf-gate__mark span:nth-child(1){color:${WORDMARK[0]}}
.lf-gate__mark span:nth-child(2){color:${WORDMARK[1]};font-style:italic}
.lf-gate__mark span:nth-child(3){color:${WORDMARK[2]};letter-spacing:.12em}
.lf-gate__line{margin:8px 0 0;color:${c.inkDim};font-size:15px;line-height:1.45}
.lf-gate__h{margin:0 0 6px;font-size:15px;font-weight:600}
.lf-gate__p{margin:0;color:${c.inkDim};font-size:14px;line-height:1.5}
.lf-gate__form{display:flex;gap:8px;margin-top:12px}
.lf-gate__input{flex:1;min-width:0;height:48px;padding:0 12px;border-radius:4px;border:1px solid ${c.line};
  background:rgba(255,255,255,.04);color:${c.ink};font:inherit;font-size:17px;letter-spacing:.08em;text-transform:uppercase}
.lf-gate__input::placeholder{color:${c.inkDim};letter-spacing:.02em;text-transform:none}
.lf-gate__input:focus{outline:2px solid ${c.accent};outline-offset:1px;border-color:transparent}
.lf-gate__btn{height:48px;min-width:88px;padding:0 18px;border-radius:4px;border:1px solid ${c.accent};
  background:${c.accent};color:${c.accentInk};font:inherit;font-size:15px;font-weight:600;cursor:pointer}
.lf-gate__btn:disabled{opacity:.6;cursor:default}
.lf-gate__btn:focus-visible,.lf-gate__store:focus-visible,.lf-gate__foot a:focus-visible{outline:2px solid ${c.ink};outline-offset:2px}
.lf-gate__msg{min-height:20px;margin:8px 0 0;font-size:14px;color:${c.bad}}
.lf-gate__rule{height:1px;background:${c.line};border:0;margin:0}
.lf-gate__stores{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.lf-gate__store{display:inline-flex;align-items:center;min-height:48px;padding:0 16px;border-radius:4px;
  border:1px solid ${c.line};color:${c.ink};text-decoration:none;font-size:15px;font-weight:600}
.lf-gate__store:hover{border-color:${c.accent}}
.lf-gate__foot{text-align:center;padding-top:8px}
.lf-gate__foot a{color:${c.inkDim};text-decoration:none;display:inline-block;padding:12px 6px}
.lf-gate__foot a:hover{color:${c.ink}}
.lf-gate__family{font-size:16px;font-weight:600}
.lf-gate__apps{font-size:13px;display:flex;justify-content:center;flex-wrap:wrap;column-gap:10px}
@media (prefers-reduced-motion:no-preference){.lf-gate{animation:lf-gate-in .2s ease-out}}
@keyframes lf-gate-in{from{opacity:0}to{opacity:1}}
`;
}

/**
 * Shows the page. `onOpen` runs once a code is accepted, after the page is gone.
 * Returns the page element.
 */
export function showGatePage(config: GateConfig, list: AccessList, onOpen: () => void): HTMLElement {
  const c = config.colors;
  const style = el('style', { text: styles(c) });

  const input = el('input', {
    class: 'lf-gate__input',
    id: 'lf-gate-code',
    type: 'text',
    inputmode: 'text',
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
    placeholder: 'Access code',
    'aria-describedby': 'lf-gate-msg',
    maxlength: '24',
  });
  const inputEl = input as HTMLInputElement
  const button = el('button', { class: 'lf-gate__btn', type: 'submit', text: 'Open' }) as HTMLButtonElement;
  const msg = el('p', { class: 'lf-gate__msg', id: 'lf-gate-msg', role: 'status', 'aria-live': 'polite' });
  const form = el('form', { class: 'lf-gate__form', novalidate: true }, [
    el('label', { for: 'lf-gate-code', class: 'lf-visually-hidden', style: 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)', text: 'Access code' }),
    input,
    button,
  ]);

  const stores = el('div', { class: 'lf-gate__stores' });
  for (const s of config.stores) {
    stores.append(el('a', { class: 'lf-gate__store', href: s.url, rel: 'noopener', text: s.label }));
  }

  const [a, b, d] = config.wordmark;
  const page = el('main', { class: 'lf-gate', 'aria-labelledby': 'lf-gate-title' }, [
    style,
    el('div', { class: 'lf-gate__col' }, [
      el('header', {}, [
        el('h1', { class: 'lf-gate__mark', id: 'lf-gate-title', 'aria-label': config.name }, [
          el('span', { text: a }),
          el('span', { text: b }),
          el('span', { text: d }),
        ]),
        el('p', { class: 'lf-gate__line', text: config.line }),
      ]),
      el('section', { 'aria-label': 'Access code' }, [
        el('h2', { class: 'lf-gate__h', text: 'Browser version' }),
        el('p', { class: 'lf-gate__p', text: 'The browser version is for testers and schools. Enter the access code you were given.' }),
        form,
        msg,
      ]),
      el('hr', { class: 'lf-gate__rule' }),
      el('section', { 'aria-label': 'Get the app' }, [
        el('h2', { class: 'lf-gate__h', text: config.storeHeading }),
        el('p', { class: 'lf-gate__p', text: config.storeLine }),
        stores,
      ]),
      el('footer', { class: 'lf-gate__foot' }, [
        el('a', { class: 'lf-gate__family', href: config.family.home, rel: 'noopener', text: '3D Learning Family' }),
        el('div', { class: 'lf-gate__apps' },
          config.family.others.map((o) => el('a', { href: o.site, rel: 'noopener', text: o.name }))),
      ]),
    ]),
  ]);

  let busy = false;
  form.addEventListener('submit', async (event: Event) => {
    event.preventDefault();
    if (busy) return;
    const value = inputEl.value;
    if (!value.trim()) {
      msg.textContent = 'Enter your access code.';
      input.focus();
      return;
    }
    busy = true;
    button.disabled = true;
    msg.textContent = '';
    let ok: boolean;
    try {
      ok = await codeIsActive(value, list);
    } catch {
      ok = false;
    }
    if (ok) {
      rememberCode(value, config.storage);
      page.remove();
      onOpen();
      return;
    }
    busy = false;
    button.disabled = false;
    msg.textContent = 'That code is not active. Check it and try again.';
    inputEl.select();
  });

  document.body.append(page);
  // Focus the field on a computer only: on a phone the keyboard would cover the store links.
  if (window.matchMedia?.('(pointer: fine)').matches) input.focus({ preventScroll: true });
  return page;
}
