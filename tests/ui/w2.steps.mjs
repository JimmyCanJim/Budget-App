// Headless-Chrome steps for wave W2: setup wizard, templates and rules, customisation, hero
// contrast, the singular delete text and the toast width (run with the external cdp.mjs harness).
// Each logged value has its expectation in the label. Date-dependent expectations assume a run
// between 2026-12-15 and 2026-12-24 (the W2 verification date is 2026-12-21).
// Colours are read from lib/palette.js for the scheme of the run (SCHEME=light|dark).
// Mobile redesign: the Home hero runs top to bottom (180deg) from the header colour, a category
// row shows the limit as "of R x" under the bar, and the cache is budget-v2.3.
// Credit tracker and rings: stored settings carry rings (null until customised), and the cache is
// budget-v2.4 with 36 files.
// Account balances: stored settings carry periodStarts ({} until a period is moved), and the cache
// is budget-v2.5 with 37 files.
// Spent this period: the cache is budget-v2.8 with 37 files.
import { readFileSync } from 'node:fs';
import { ACCENTS, ACCENT_KEYS } from '../../lib/palette.js';

const SCHEME = process.env.SCHEME === 'dark' ? 'dark' : 'light';
const REDUCED = process.env.MOTION === 'reduce';
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
const stops = (key) => [rgb(ACCENTS[key][SCHEME].from), rgb(ACCENTS[key][SCHEME].to)];
// The Home hero (main > .hero) runs top to bottom (180deg); Chrome leaves that default direction out
// of the computed value. The wizard's colour preview keeps the 135deg card.
const gradient = (key) => `linear-gradient(${stops(key).join(', ')})`;

const compact = (name) => JSON.stringify(JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')));
const V1 = compact('v1-state.json');
const V1_MIN = compact('v1-backup-minimal.json');

// Page helpers (prefixed to every step).
const H = `
  const $ = (s) => document.querySelector(s);
  const f = $('#dlg-form');
  const w = $('#wiz-form');
  const text = (s) => ($(s)?.innerText || '').replace(/\\s+/g, ' ').trim();
  const root = () => JSON.parse(localStorage.getItem('budget-app') || 'null');
  const byName = (n) => root().budgets.find((b) => b.name === n);
  const pick = (n) => [...f.querySelectorAll('[data-switch]')].find((x) => x.querySelector('.budget-item').innerText.trim() === n);
  const go = (hash) => { location.hash = hash; };
  const type = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const newBudget = () => { $('#switcher-btn').click(); f.querySelector('[data-switcher="new"]').click(); };
  // [parent, shown, on top at its centre, focusable (inert content is neither hit nor focusable)]
  const toastState = () => {
    const t = $('#toast'); const r = t.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === t;
    t.tabIndex = -1; t.focus(); const live = document.activeElement === t; t.blur(); t.removeAttribute('tabindex');
    return [t.parentElement.id || t.parentElement.tagName, t.matches(':popover-open') && t.checkVisibility(), top, live];
  };
`;
const js = (body) => `(() => { ${H} ${body} })()`;

// WCAG contrast in the page, from computed colours (what the browser actually paints).
const CONTRAST = `
  const parse = (s) => {
    s = String(s).trim();
    if (s.startsWith('#')) return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)).concat(1);
    const p = s.slice(s.indexOf('(') + 1, s.indexOf(')')).split(',').map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const ch = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (fg, bg) => [0, 1, 2].map((i) => Math.round(fg[i] * fg[3] + bg[i] * (1 - fg[3]))).concat(1);
`;
const ESC = [
  { cdp: 'Input.dispatchKeyEvent', params: { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 } },
  { cdp: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }, wait: 300 },
];
const OFFLINE = { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };

export default [
  { cdp: 'Emulation.setFocusEmulationEnabled', params: { enabled: true } },

  // A. Fresh install: the wizard, which Esc cannot close. Trip, payday 25, one pot, Rose, 80/20.
  { js: js(`return [$('#wiz').open, w.dataset.step, localStorage.getItem('budget-app'), text('#wiz-title'), !!w.querySelector('[data-wiz="close"]')];`), log: 'A1 fresh install (expect [true,"welcome",null,"Set up your budget",false]):', shot: 'w2-01-welcome' },
  ...ESC,
  ...ESC,
  { js: js(`return [$('#wiz').open, w.dataset.step];`), log: 'A2 after Esc twice (expect [true,"welcome"]):' },
  { js: js(`w.querySelector('[data-wiz="start"]').click(); return [w.dataset.step, w.wname.value, w.wtemplate.value];`), log: 'A3 template step (expect ["template","Household","household"]):', wait: 400, shot: 'w2-02-template' },
  { js: js(`type(w.wname, ''); w.requestSubmit(); return [w.dataset.step, text('[data-err="wname"]')];`), log: 'A3 empty name refused (expect ["template","Give the budget a name."]):', wait: 200, shot: 'w2-02b-template-error' },
  {
    js: js(`const p = (k) => { w.querySelector('#wtpl-' + k).click(); return w.wname.value; };
      const out = [p('side'), p('blank'), p('trip')]; type(w.wname, 'Cape Town trip'); out.push(p('blank')); type(w.wname, 'Trip'); out.push(p('trip')); return out;`),
    log: 'A4 name follows the template until edited (expect ["Side business","My budget","Trip","Cape Town trip","Trip"]):',
    wait: 200,
  },
  { js: js(`w.requestSubmit(); return [w.dataset.step, w.wday.value, text('[data-preview]')];`), log: 'A5 payday step (expect ["payday","1","Periods are calendar months. This period: December 2026."]):', wait: 400 },
  { js: js(`w.querySelector('#wday-25').click(); return text('[data-preview]');`), log: 'A5 payday 25 (expect "This period: 25 Nov – 24 Dec."):', wait: 300, shot: 'w2-03-payday' },
  {
    js: js(`w.requestSubmit(); return [w.dataset.step, w.wsplit.value, [...w.querySelectorAll('[data-acc-name]')].map((i) => i.value), w.querySelectorAll('[data-acc-share]').length];`),
    log: 'A6 split step, Trip defaults (expect ["split","off",["Main"],0]):',
    wait: 400,
    shot: 'w2-04-split-off',
  },
  { js: js(`w.querySelector('#wsplit-on').click(); return [w.querySelectorAll('[data-acc-share]').length, text('[data-share-total]')];`), log: 'A6 split on shows shares (expect [1,"Shares of what is left add up to 100%."]):', wait: 300 },
  {
    js: js(`w.querySelector('[data-wiz="add-account"]').click(); w.querySelectorAll('[data-acc-name]')[1].value = 'Card'; type(w.querySelectorAll('[data-acc-share]')[0], '60');
      w.requestSubmit(); return [w.dataset.step, $('[data-share-total]').checkVisibility(), text('[data-err="accounts"]')];`),
    log: 'A6 shares 60 + 0 refused, one message: the error replaces the running total (expect ["split",false,"Shares add up to 60%. Make them 100%."]):',
    wait: 300,
    shot: 'w2-04b-split-on-error',
  },
  {
    js: js(`type(w.querySelectorAll('[data-acc-share]')[0], '70'); return [text('[data-err="accounts"]'), $('[data-share-total]').checkVisibility(), text('[data-share-total]')];`),
    log: 'A6 editing a share clears the error and shows the total again (expect ["",true,"Shares of what is left add up to 70% (they need to make 100%)."]):',
    wait: 200,
    shot: 'w2-04c-split-on-editing',
  },
  {
    js: js(`type(w.querySelectorAll('[data-acc-share]')[0], '100'); w.querySelector('[data-wiz-remove="1"]').click(); w.querySelector('#wsplit-off').click();
      return [[...w.querySelectorAll('[data-acc-name]')].map((i) => i.value), w.wsplit.value];`),
    log: 'A6 Card removed, one pot again (expect [["Main"],"off"]):',
    wait: 300,
  },
  { js: js(`w.requestSubmit(); return [w.dataset.step, w.waccent.value];`), log: 'A7 colour step (expect ["accent","ocean"]):', wait: 400 },
  {
    js: js(`w.querySelector('input[name="waccent"][value="rose"]').click(); const p = $('[data-preview-hero]'); return [p.dataset.accent, getComputedStyle(p).getPropertyValue('--hero-from').trim()];`),
    log: `A7 preview in Rose (expect ["rose","${stops('rose')[0]}"]):`,
    wait: 300,
    shot: 'w2-05-accent',
  },
  { js: js(`w.requestSubmit(); return [w.dataset.step, w.rulePreset.value];`), log: 'A8 rule step (expect ["rule","50/30/20"]):', wait: 400 },
  {
    js: js(`w.querySelector('input[name="rulePreset"][value="80/20"]').click(); return [w['rule-need'].value, w['rule-want'].value, w['rule-saving'].value, w['rule-combined'].checked];`),
    log: 'A8 80/20 fills the numbers (expect ["80","0","20",true]):',
    wait: 200,
    shot: 'w2-06-rule',
  },
  { js: js(`w.requestSubmit(); return [$('#wiz').open, text('#toast')];`), log: `A9 created (expect [false,"Created 'Trip'."]):`, wait: 800 },
  {
    js: js(`const r = root(); const b = r.budgets[0]; const hero = getComputedStyle($('.hero'));
      return { names: r.budgets.map((x) => x.name), settings: b.settings, accounts: b.accounts.map((a) => [a.name, a.share, a.extra]),
        expense: b.categories.filter((c) => c.kind === 'expense').map((c) => c.emoji + ' ' + c.name), label: text('#period-label'),
        accent: document.documentElement.dataset.accent, heroBg: hero.backgroundImage, heroText: text('.hero') };`),
    log: `A9 Trip budget (expect names ["Trip"], settings {"accent":"rose","startDay":25,"split":false,"rule":{"need":80,"want":0,"saving":20,"combined":true},"rings":null,"periodStarts":{}}, accounts [["Main",100,0]], 7 trip categories with emoji, label "25 Nov – 24 Dec", accent "rose", heroBg "${gradient('rose')}", heroText "Left this period 4 days left R 0,00 Income R 0,00 Spent R 0,00"):`,
    shot: 'w2-07-home-trip-rose',
  },

  // B. Hero contrast measured in the page for every accent (this scheme), then a hero per accent.
  {
    js: js(`${CONTRAST}
      const html = document.documentElement; const per = {}; const wrong = [];
      for (const k of ${JSON.stringify(ACCENT_KEYS)}) {
        html.dataset.accent = k;
        const hs = getComputedStyle($('.hero'));
        const ink = parse(hs.color), muted = parse(getComputedStyle($('.hero-label')).color), tile = parse(getComputedStyle($('.hero-tile')).backgroundColor);
        let hero = 99;
        for (const stop of ['--hero-from', '--hero-to']) {
          const bg = parse(hs.getPropertyValue(stop)); const tb = over(tile, bg);
          hero = Math.min(hero, ratio(ink, bg), ratio(over(muted, bg), bg), ratio(ink, tb), ratio(over(muted, tb), tb));
        }
        const rs = getComputedStyle(html); const atext = parse(rs.getPropertyValue('--accent-text'));
        const page = parse(getComputedStyle(document.body).backgroundColor), surface = parse(getComputedStyle($('.card')).backgroundColor);
        const ui = Math.min(ratio([255, 255, 255, 1], parse(rs.getPropertyValue('--accent'))), ratio(atext, page), ratio(atext, surface));
        per[k] = [Math.round(hero * 100) / 100, Math.round(ui * 100) / 100];
        if (hs.getPropertyValue('--hero-from').trim() !== ${JSON.stringify(Object.fromEntries(ACCENT_KEYS.map((k) => [k, stops(k)[0]])))}[k]) wrong.push(k);
      }
      html.dataset.accent = 'rose';
      const all = Object.values(per).flat();
      return { scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', min: Math.min(...all), allAA: all.every((r) => r >= 4.5), wrongStops: wrong, per };`),
    log: `B1 computed contrast [hero text, accent UI] per accent (expect scheme "${SCHEME}", allAA true, min >= 4.5, wrongStops []):`,
  },
  ...ACCENT_KEYS.map((k) => ({ js: js(`scrollTo(0, 0); document.documentElement.dataset.accent = '${k}';`), wait: 250, shot: `w2-08-hero-${k}` })),
  { js: js(`document.documentElement.dataset.accent = 'rose'; go('#overview');`), wait: 300 },

  // C. "New budget" runs the wizard (closable), one budget per other template and rule preset.
  { js: js(`$('#switcher-btn').click();`), wait: 400, shot: 'w2-09-switcher' },
  { js: js(`f.querySelector('[data-switcher="new"]').click(); return [$('#wiz').open, w.dataset.step, !!w.querySelector('[data-wiz="close"]'), $('#dlg').open];`), log: 'C1 new budget: wizard at step 1, closable (expect [true,"template",true,false]):', wait: 400 },
  ...ESC,
  { js: js(`return [$('#wiz').open, root().budgets.length];`), log: 'C1 Esc closes it, nothing added (expect [false,1]):' },
  { js: js(`newBudget(); return [w.dataset.step, w.wtemplate.value, w.wname.value];`), log: 'C2 (expect ["template","household","Household"]):', wait: 500 },
  {
    js: js(`w.requestSubmit(); w.requestSubmit(); return [w.dataset.step, w.wsplit.value, [...w.querySelectorAll('[data-acc-name]')].map((i) => i.value), [...w.querySelectorAll('[data-acc-share]')].map((i) => i.value), text('[data-share-total]')];`),
    log: 'C2 Household split defaults (expect ["split","on",["Credit","Debit","Savings"],["0","0","100"],"Shares of what is left add up to 100%."]):',
    wait: 400,
    shot: 'w2-10-split-on',
  },
  { js: js(`w.requestSubmit(); w.requestSubmit(); return [w.dataset.step, w.rulePreset.value];`), log: 'C2 rule default (expect ["rule","50/30/20"]):', wait: 400 },
  {
    js: js(`w.requestSubmit(); const b = byName('Household');
      return [root().budgets.map((x) => x.name), b.settings, b.accounts.map((a) => [a.name, a.share]), b.categories.length, b.categories.filter((c) => c.kind === 'expense').every((c) => c.accountId === b.accounts[1].id), text('#budget-name')];`),
    log: 'C2 Household (expect [["Trip","Household"],{"accent":"ocean","startDay":1,"split":true,"rule":{"need":50,"want":30,"saving":20,"combined":false},"rings":null,"periodStarts":{}},[["Credit",0],["Debit",0],["Savings",100]],12,true,"Household"]):',
    wait: 800,
  },
  {
    js: js(`newBudget(); w.querySelector('#wtpl-side').click(); w.requestSubmit(); w.querySelector('#wday-15').click(); w.requestSubmit(); w.requestSubmit();
      w.querySelector('input[name="waccent"][value="emerald"]').click(); w.requestSubmit(); w.querySelector('input[name="rulePreset"][value="70/20/10"]').click(); w.requestSubmit();
      const b = byName('Side business'); return [b.settings, b.accounts.map((a) => [a.name, a.share]), b.categories.filter((c) => c.kind === 'income').map((c) => c.name), text('#period-label'), document.documentElement.dataset.accent];`),
    log: 'C3 Side business (expect [{"accent":"emerald","startDay":15,"split":false,"rule":{"need":70,"want":10,"saving":20,"combined":false},"rings":null,"periodStarts":{}},[["Main",100]],["Sales","Services","Other Income"],"15 Dec – 14 Jan","emerald"]):',
    wait: 800,
    shot: 'w2-11-home-side-emerald',
  },
  {
    js: js(`newBudget(); w.querySelector('#wtpl-blank').click(); type(w.wname, 'Savings jar'); w.requestSubmit(); w.requestSubmit(); w.querySelector('#wsplit-on').click(); w.requestSubmit();
      w.querySelector('input[name="waccent"][value="graphite"]').click(); w.requestSubmit(); return w.dataset.step;`),
    log: 'C4 Blank at the rule step (expect "rule"):',
    wait: 500,
  },
  {
    js: js(`const set = (k, v) => { type(w['rule-' + k], v); return w.rulePreset.value; };
      return [set('need', '60'), set('want', '25'), set('saving', '15'), set('need', '50'), set('want', '30'), set('saving', '20'), set('need', '60'), set('want', '25'), set('saving', '5')];`),
    log: 'C4 editing the numbers selects the matching preset (expect ["Custom","Custom","Custom","Custom","Custom","50/30/20","Custom","Custom","Custom"]):',
    wait: 200,
  },
  { js: js(`w.requestSubmit(); return [w.dataset.step, text('[data-err="rule"]'), $('#wiz').open];`), log: 'C4 total 90 refused (expect ["rule","These add up to 90%. Make them 100%.",true]):', wait: 200, shot: 'w2-12-rule-custom-error' },
  {
    js: js(`type(w['rule-saving'], '15'); w.requestSubmit(); const b = byName('Savings jar'); return [b.settings, b.accounts.map((a) => [a.name, a.share]), b.categories.map((c) => [c.kind, c.name, c.emoji])];`),
    log: 'C4 Savings jar (expect [{"accent":"graphite","startDay":1,"split":true,"rule":{"need":60,"want":25,"saving":15,"combined":false},"rings":null,"periodStarts":{}},[["Main",100]],[["expense","Other","📦"],["income","Income","💰"]]]):',
    wait: 800,
  },

  // D. Category look: emoji (grid and typed, one grapheme), colour, Need/Want/Saving tag.
  { js: js(`$('#switcher-btn').click(); pick('Household').click(); go('#plan');`), wait: 600 },
  {
    js: js(`[...document.querySelectorAll('[data-cat]')].find((x) => x.innerText.includes('Groceries')).click();
      return [text('#dlg h3'), f.emoji.value, $('[data-emoji-preview]').dataset.color, f.color.value, f.tag.value, f.querySelectorAll('.emoji-opt').length, f.querySelector('.emoji-opt[aria-pressed="true"]')?.dataset.emoji];`),
    log: 'D1 Groceries dialog (expect ["Edit category","🛒","green","green","need",40,"🛒"]):',
    wait: 400,
    shot: 'w2-13-category-dialog',
  },
  {
    js: js(`f.querySelector('.emoji-opt[data-emoji="🍕"]').click(); const a = [f.emoji.value, text('[data-emoji-preview]')];
      type(f.emoji, '🥦🥕 veg'); a.push(text('[data-emoji-preview]')); f.emoji.dispatchEvent(new Event('change', { bubbles: true })); a.push(f.emoji.value);
      f.querySelector('input[name="color"][value="magenta"]').click(); a.push($('[data-emoji-preview]').dataset.color); f.querySelector('#tag-want').click(); f.budget.value = '3000'; return a;`),
    log: 'D2 grid pick, then typed text kept to one emoji (expect ["🍕","🍕","🥦","🥦","magenta"]):',
    wait: 300,
    shot: 'w2-13b-category-edited',
  },
  {
    js: js(`f.requestSubmit(); const c = byName('Household').categories.find((x) => x.name === 'Groceries');
      const dot = [...document.querySelectorAll('[data-cat]')].find((x) => x.innerText.includes('Groceries')).querySelector('.emoji-dot'); return [c.emoji, c.color, c.tag, c.budget, dot.textContent, dot.dataset.color];`),
    log: 'D2 saved (expect ["🥦","magenta","want",300000,"🥦","magenta"]):',
    wait: 400,
  },
  {
    js: js(`[...document.querySelectorAll('[data-cat]')].find((x) => x.innerText.includes('Salary')).click(); const tagHidden = f.querySelector('[data-only="expense"]').hidden;
      f.querySelector('.emoji-opt[data-emoji="💵"]').click(); f.querySelector('input[name="color"][value="aqua"]').click(); f.requestSubmit();
      const c = byName('Household').categories.find((x) => x.name === 'Salary'); return [tagHidden, c.emoji, c.color, c.tag];`),
    log: 'D3 income category: no tag, emoji and colour saved (expect [true,"💵","aqua",null]):',
    wait: 400,
  },
  {
    js: js(`$('[data-add="category-expense"]').click(); const a = [f.emoji.value]; type(f.name, 'Fuel'); a.push(f.emoji.value, f.color.value, f.tag.value);
      type(f.name, 'Fuel for the boat'); a.push(f.emoji.value); f.querySelector('.emoji-opt[data-emoji="🧳"]').click(); type(f.name, 'Groceries'); a.push(f.emoji.value);
      f.name.value = 'Boat'; f.requestSubmit(); const c = byName('Household').categories.find((x) => x.name === 'Boat'); a.push(c.emoji, c.tag); return a;`),
    log: 'D4 new category: the icon follows the name until one is picked (expect ["🏷️","⛽","orange","need","🏷️","🧳","🧳","need"]):',
    wait: 400,
  },
  { js: js(`go('#overview');`), wait: 400 },
  {
    js: js(`$('#add-tx').click(); f.amount.value = '420'; const s = f.categoryId; s.value = [...s.options].find((o) => o.text === 'Groceries').value; s.dispatchEvent(new Event('change')); f.requestSubmit(); return text('.cat-row');`),
    log: 'D5 Home row with the new icon (expect "🥦 Groceries R 420,00 R 2 580,00 left of R 3 000,00"):',
    wait: 500,
    shot: 'w2-14-home-household',
  },

  // E. Accent and saving rule in Budget settings; the hero follows the accent.
  { js: js(`go('#plan');`), wait: 400 },
  { js: js(`$('[data-budget="edit"]').click(); return [f.accent.value, f.rulePreset.value, f.querySelectorAll('.accent-opt').length];`), log: 'E1 settings show colour and rule (expect ["ocean","50/30/20",7]):', wait: 400, shot: 'w2-15-budget-settings' },
  {
    js: js(`f.querySelector('input[name="accent"][value="amber"]').click(); f.querySelector('input[name="rulePreset"][value="70/20/10"]').click(); f.requestSubmit();
      const b = byName('Household'); return [b.settings.accent, b.settings.rule, document.documentElement.dataset.accent, text('#plan-budget + .card .list')];`),
    log: 'E1 saved Amber and 70/20/10 (expect ["amber",{"need":70,"want":10,"saving":20,"combined":false},"amber","Name Household Colour Amber Period Calendar months · December 2026 Income split On Saving rule 70/20/10"]):',
    wait: 400,
  },
  { js: js(`go('#overview');`), wait: 500 },
  {
    js: js(`scrollTo(0, 0); const hs = getComputedStyle($('.hero')); return [hs.getPropertyValue('--hero-from').trim(), hs.backgroundImage];`),
    log: `E2 hero in Amber (expect ["${stops('amber')[0]}","${gradient('amber')}"]):`,
    shot: 'w2-16-home-amber',
  },

  // G. Toasts: above the wizard and not inert under it (so screen readers get them), and as wide
  // as the text needs (they wrapped at half the screen before).
  {
    js: js(`newBudget(); return import('./ui/dom.js').then((m) => { m.toast('Shown above the wizard.'); return [$('#wiz').open, ...toastState()]; });`),
    log: 'G1 toast over the open wizard [wizard open, parent, shown, on top, not inert] (expect [true,"wiz",true,true,true]):',
    wait: 300,
    shot: 'w2-17-toast-over-wizard',
  },
  { js: js(`w.querySelector('[data-wiz="close"]').click();`), wait: 150 },
  { js: js(`return [$('#wiz').open, text('#toast'), ...toastState()];`), log: 'G1 wizard closed, toast back on the page (expect [false,"Shown above the wizard.","BODY",true,true,true]):' },
  {
    js: js(`return import('./ui/dom.js').then((m) => { const t = $('#toast'); const cs = getComputedStyle(t);
      const lines = (r) => Math.round((r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.lineHeight));
      m.toast('Saved.'); const s = t.getBoundingClientRect();
      m.toast('Could not save. Your phone storage may be full, so free up some space and then try saving this change again.'); const l = t.getBoundingClientRect();
      return { viewport: innerWidth, short: Math.round(s.width), shortLines: lines(s), long: Math.round(l.width), longLines: lines(l), centred: Math.abs(l.left - (innerWidth - l.width) / 2) < 1 }; });`),
    log: 'G2 toast width (expect viewport 390, short < 100 on 1 line, long 358 (390 - 32) on 3 lines, centred true):',
    wait: 300,
    shot: 'w2-18-toast-long',
  },

  // H. Motion: transitions and dialog animations only without prefers-reduced-motion.
  {
    js: js(`$('#switcher-btn').click(); const r = [getComputedStyle(f.querySelector('.btn')).transitionDuration, getComputedStyle($('#dlg')).animationName, getComputedStyle($('#add-tx')).transitionDuration]; $('#dlg').close(); return r;`),
    log: REDUCED
      ? 'H motion with MOTION=reduce (expect ["0s","none","0s"]):'
      : 'H motion allowed (expect ["0.12s, 0.18s, 0.18s, 0.18s, 0.18s","rise","0.12s, 0.45s, 0.45s"]):',
    wait: 300,
  },

  // F. Migrated v1 data never shows the wizard. Main screens with real data.
  { js: `localStorage.clear(); localStorage.setItem('budget-app-v1', ${JSON.stringify(V1)}); location.reload();`, wait: 2000 },
  { js: js(`return [$('#wiz').open, root().budgets.map((b) => b.name), text('#budget-name'), document.documentElement.dataset.accent];`), log: 'F1 migrated v1, no wizard (expect [false,["Household"],"Household","ocean"]):', shot: 'w2-20-migrated-home' },
  { js: `location.reload()`, wait: 2000 },
  { js: js(`return [$('#wiz').open, root().budgets.length];`), log: 'F1 next launch, still no wizard (expect [false,1]):' },
  { js: `scrollTo(0, document.body.scrollHeight)`, wait: 300, shot: 'w2-21-migrated-home-bottom' },
  { js: js(`go('#transactions');`), wait: 500, shot: 'w2-22-activity' },
  { js: js(`go('#charts');`), wait: 800, shot: 'w2-23-insights' },
  { js: js(`go('#plan');`), wait: 500, shot: 'w2-24-plan' },
  { js: `scrollTo(0, 640)`, wait: 300, shot: 'w2-25-plan-categories' },
  { js: js(`$('#switcher-btn').click();`), wait: 400, shot: 'w2-26-switcher' },
  { js: js(`$('#dlg').close(); $('[data-budget="edit"]').click();`), wait: 400, shot: 'w2-27-budget-settings' },
  { js: js(`f.closest('dialog').scrollTo(0, 2000); f.scrollTop = 2000;`), wait: 300, shot: 'w2-27b-budget-settings-rule' },
  { js: js(`$('#dlg').close(); go('#overview');`), wait: 400 },
  { js: js(`$('#add-tx').click();`), wait: 400, shot: 'w2-28-add-transaction' },
  { js: js(`$('#dlg').close();`), wait: 200 },

  // G3. Delete-budget confirm: singular for one transaction.
  {
    js: js(`newBudget(); w.querySelector('#wtpl-blank').click(); type(w.wname, 'One tx'); for (let i = 0; i < 5; i++) w.requestSubmit(); return text('#budget-name');`),
    log: 'G3 budget created (expect "One tx"):',
    wait: 800,
  },
  { js: js(`$('#add-tx').click(); f.amount.value = '12'; f.requestSubmit();`), wait: 400 },
  { js: js(`go('#plan');`), wait: 400 },
  {
    js: js(`window.confirm = (m) => { window.__confirm = m; return false; }; $('[data-budget="delete"]').click(); return [window.__confirm, root().budgets.length];`),
    log: `G3 one transaction (expect ["Delete 'One tx' and its 1 transaction? Export a backup first if you might want it.",2]):`,
  },
  { js: js(`go('#overview');`), wait: 300 },
  { js: js(`$('#add-tx').click(); f.amount.value = '15'; f.requestSubmit();`), wait: 400 },
  { js: js(`go('#plan');`), wait: 400 },
  {
    js: js(`window.confirm = (m) => { window.__confirm = m; return true; }; $('[data-budget="delete"]').click(); return [window.__confirm, root().budgets.map((b) => b.name), text('#toast')];`),
    log: `G3 two transactions (expect ["Delete 'One tx' and its 2 transactions? Export a backup first if you might want it.",["Household"],"Deleted 'One tx'."]):`,
    wait: 400,
  },

  // K1. Shares typed as "abc" and "150", then "One pot": the hidden shares are reset, so the
  // budget saves and loads back (it used to store NaN/150 and the next launch set it aside).
  {
    js: js(`newBudget(); type(w.wname, 'Shares test'); w.requestSubmit(); w.requestSubmit(); const s = w.querySelectorAll('[data-acc-share]');
      type(s[0], 'abc'); type(s[1], '150'); w.querySelector('#wsplit-off').click(); w.requestSubmit(); return w.dataset.step;`),
    log: 'K1 shares "abc" and "150", then One pot: the step is accepted (expect "accent"):',
    wait: 400,
  },
  {
    js: js(`w.requestSubmit(); w.requestSubmit(); const b = byName('Shares test'); return [$('#wiz').open, b.settings.split, b.accounts.map((a) => [a.name, a.share])];`),
    log: 'K1 saved with valid shares (expect [false,false,[["Credit",0],["Debit",0],["Savings",100]]]):',
    wait: 800,
  },
  { js: `location.reload()`, wait: 2000 },
  {
    js: js(`return [root().budgets.map((b) => b.name), !!$('.notice'), Object.keys(localStorage).filter((k) => k.startsWith('budget-app-corrupt-')).length, text('#budget-name')];`),
    log: 'K1 next launch reads it (expect [["Household","Shares test"],false,0,"Shares test"]):',
  },

  // K2. Storage full when the wizard creates a budget: not kept, the wizard stays open and says so.
  {
    js: js(`newBudget(); type(w.wname, 'Full phone'); for (let i = 0; i < 4; i++) w.requestSubmit();
      window.__setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === 'budget-app') throw new DOMException('Storage is full', 'QuotaExceededError'); return window.__setItem.call(this, k, v); };
      w.requestSubmit();
      return import('./ui/store.js').then((m) => [$('#wiz').open, w.dataset.step, text('[data-err="rule"]'), text('#toast'), m.root.budgets.map((b) => b.name), root().budgets.length, text('#budget-name')]);`),
    log: 'K2 not saved (expect [true,"rule","Not saved. Free up some space on your phone, then tap Create budget again.","Could not save. Your phone storage may be full.",["Household","Shares test"],2,"Shares test"]):',
    wait: 300,
    shot: 'w2-40-wizard-not-saved',
  },
  {
    js: js(`Storage.prototype.setItem = window.__setItem; w.requestSubmit(); return [$('#wiz').open, root().budgets.map((b) => b.name), text('#budget-name'), text('#toast')];`),
    log: `K2 space again: Create budget works (expect [false,["Household","Shares test","Full phone"],"Full phone","Created 'Full phone'."]):`,
    wait: 800,
  },

  // K3. A restore that cannot be saved is not kept and does not say it was restored.
  {
    js: js(`Storage.prototype.setItem = function (k, v) { if (k === 'budget-app') throw new DOMException('Storage is full', 'QuotaExceededError'); return window.__setItem.call(this, k, v); };
      window.confirm = () => true; const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(V1_MIN)}], 'v1-backup.json', { type: 'application/json' }));
      const inp = $('#import-file'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));`),
    wait: 800,
  },
  {
    js: js(`Storage.prototype.setItem = window.__setItem; return import('./ui/store.js').then((m) => [text('#toast'), m.root.budgets.map((b) => b.name), root().budgets.length, text('#budget-name')]);`),
    log: 'K3 v1 restore not saved (expect ["Could not save. Your phone storage may be full.",["Household","Shares test","Full phone"],3,"Full phone"]):',
  },
  { js: js(`go('#plan');`), wait: 500 },

  // I. Erase all opens the wizard; "Restore a backup" on its first step adds the file, no confirm.
  {
    js: js(`window.confirm = () => true; $('[data-backup="erase"]').click(); return [$('#wiz').open, w.dataset.step, localStorage.getItem('budget-app'), localStorage.getItem('budget-app-v1'), text('#toast')];`),
    log: 'I1 Erase all opens the wizard (expect [true,"welcome",null,null,"All data erased."]):',
    wait: 500,
    shot: 'w2-29-after-erase',
  },
  {
    js: js(`const inp = $('#import-file'); let opened = false; inp.addEventListener('click', (e) => { opened = true; e.preventDefault(); }, { once: true });
      w.querySelector('[data-wiz="restore"]').click(); return opened;`),
    log: 'I2 Restore a backup opens the file picker (expect true):',
  },
  {
    js: js(`const dt = new DataTransfer(); dt.items.add(new File(['not json'], 'x.json', { type: 'application/json' })); const inp = $('#import-file'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));`),
    wait: 600,
  },
  { js: js(`return [text('#toast'), $('#wiz').open, ...toastState()];`), log: 'I2 bad file: toast over the wizard, not inert (expect ["That file is not valid JSON.",true,"wiz",true,true,true]):', shot: 'w2-30-restore-bad-file' },
  {
    js: js(`window.__confirm = null; window.confirm = (m) => { window.__confirm = m; return true; };
      const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(V1_MIN)}], 'v1-backup.json', { type: 'application/json' })); const inp = $('#import-file'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));`),
    wait: 800,
  },
  {
    js: js(`return [window.__confirm, $('#wiz').open, root().budgets.map((b) => b.name), byName('Household').transactions.length, text('#toast'), text('#budget-name'), ...toastState()];`),
    log: `I2 restored from the welcome step (expect [null,false,["Household"],2,"Added 'Household'.","Household","BODY",true,true,true]):`,
    shot: 'w2-31-restored',
  },
  { js: js(`go('#overview');`), wait: 400 },

  // J. Offline (page and service worker): the app renders from the budget-v2.8 cache.
  { cdp: 'Network.enable' },
  { cdp: 'Network.emulateNetworkConditions', params: OFFLINE, workers: true, log: 'J offline on (expect page {} and serviceWorkers all "ok"):' },
  { js: `location.reload()`, wait: 2500 },
  {
    js: js(`return caches.keys().then((keys) => caches.open('budget-v2.8').then((c) => c.keys()).then((reqs) => [navigator.onLine, !!navigator.serviceWorker.controller, keys, reqs.length, text('#budget-name'), $('#wiz').open, !!$('.hero')]));`),
    log: 'J offline reload (expect [false,true,["budget-v2.8"],37,"Household",false,true]):',
    shot: 'w2-32-offline-home',
  },

  // K4. Unreadable data on a full phone, with the old v1 copy still there (runs offline).
  {
    js: `(() => { localStorage.clear(); localStorage.setItem('budget-app-v1', ${JSON.stringify(V1)}); localStorage.setItem('budget-app', '{"version":2,"budgets":' + 'x'.repeat(200000));
      let i = 0; for (let size = 1 << 20; size >= 1; size >>= 1) { try { for (;;) localStorage.setItem('fill-' + i++, 'y'.repeat(size)); } catch { /* full at this size */ } }
      location.reload(); })()`,
    wait: 2500,
  },
  {
    js: js(`return [$('#wiz').open, w.dataset.step, text('.notice'), localStorage.getItem('budget-app').length];`),
    log: `K4 launch (expect [true,"welcome","⚠ Saved data couldn't be read, and the phone is too full to keep a copy. Nothing is saved until you export it or erase it. Export it Erase it",200023]):`,
  },
  {
    js: js(`w.querySelector('[data-wiz="start"]').click(); type(w.wname, 'Home'); for (let i = 0; i < 5; i++) w.requestSubmit();
      return import('./ui/store.js').then((m) => [$('#wiz').open, w.dataset.step, !!w.querySelector('.notice'), text('#toast'), m.root.budgets.length, localStorage.getItem('budget-app').length]);`),
    log: `K4 wizard not saved: back on the notice, nothing kept (expect [true,"welcome",true,"Not saved: your earlier data couldn't be read. Export it or erase it first (see the message at the top).",0,200023]):`,
    wait: 600,
    shot: 'w2-41-unsaved-wizard-kept',
  },
  {
    js: js(`window.confirm = () => true; const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(V1_MIN)}], 'v1-backup.json', { type: 'application/json' }));
      const inp = $('#import-file'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));`),
    wait: 800,
  },
  {
    js: js(`return import('./ui/store.js').then((m) => [text('#toast'), $('#wiz').open, w.dataset.step, m.root.budgets.length, localStorage.getItem('budget-app').length]);`),
    log: `K4 restore not saved: no "Added", wizard still up (expect ["Not saved: your earlier data couldn't be read. Export it or erase it first (see the message at the top).",true,"welcome",0,200023]):`,
  },
  {
    js: js(`w.querySelector('[data-load="erase"]').click(); return [localStorage.getItem('budget-app'), localStorage.getItem('budget-app-v1'), $('#wiz').open, w.dataset.step, !!w.querySelector('.notice'), text('#toast')];`),
    log: 'K4 Erase it (expect [null,null,true,"welcome",false,"Unreadable data erased."]):',
    wait: 500,
  },
  { js: `location.reload()`, wait: 2500 },
  {
    js: js(`return [$('#wiz').open, w.dataset.step, !!w.querySelector('.notice'), localStorage.getItem('budget-app'), localStorage.getItem('budget-app-v1')];`),
    log: 'K4 next launch: fresh wizard, the old v1 data does not come back (expect [true,"welcome",false,null,null]):',
    shot: 'w2-42-after-erase-relaunch',
  },
  { js: `Object.keys(localStorage).filter((k) => k.startsWith('fill-')).forEach((k) => localStorage.removeItem(k)); 'cleaned'`, log: 'filler keys removed:' },
];
