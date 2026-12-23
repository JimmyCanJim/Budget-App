// Headless-Chrome steps for wave W1 (run with the external cdp.mjs harness, see the plan).
// Each logged value has its expectation in the label. Date-dependent expectations assume a run
// between 2026-12-01 and 2026-12-24 (the W1 verification date is 2026-12-21).
// Updated in W2 where the UI changed on purpose: a fresh install opens the setup wizard, the
// totals moved into the hero card, "New budget" runs the wizard, "1 transaction" is singular,
// the cache is budget-v2.2, and with no budgets left the unreadable-data notice is on the wizard.
// W2 correction pass: a wizard budget that cannot be saved is not kept (the wizard stays open on
// the notice), and the Home section is "Category limits".
// Mobile redesign: the cache is budget-v2.3 (network first).
// Credit tracker and rings: the cache is budget-v2.4 with 36 files, and Home always shows the
// "Left to spend" section (with Customise) under the hero.
// Account balances: the cache is budget-v2.5 with 37 files, Home shows "Accounts" after Left to
// spend, and the transaction dialog's account field ([data-account]) is shown for both types.
// Spent this period: the cache is budget-v2.8 with 37 files.
import { readFileSync } from 'node:fs';

const compact = (name) => JSON.stringify(JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')));
const V1 = compact('v1-state.json'); // what the v1 app wrote to localStorage
const V1_MIN = compact('v1-backup-minimal.json');

// Page helpers (prefixed to every step).
const H = `
  const $ = (s) => document.querySelector(s);
  const f = $('#dlg-form');
  const text = (s) => ($(s)?.innerText || '').replace(/\\s+/g, ' ').trim();
  const root = () => JSON.parse(localStorage.getItem('budget-app') || 'null');
  const byName = (n) => root().budgets.find((b) => b.name === n);
  const pick = (n) => [...f.querySelectorAll('[data-switch]')].find((x) => x.querySelector('.budget-item').innerText.trim() === n);
  const go = (hash) => { location.hash = hash; };
  const w = $('#wiz-form');
  const type = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
`;
const js = (body) => `(() => { ${H} ${body} })()`;
const setStartDay = (d) => [
  { js: js(`go('#plan');`), wait: 400 },
  { js: js(`$('[data-budget="edit"]').click(); f.startDay.value = '${d}'; f.startDay.dispatchEvent(new Event('input')); return text('[data-preview]');`), log: `start day ${d} preview:`, wait: 300 },
  { js: js(`f.requestSubmit(); return byName('Household').settings.startDay;`), log: `saved start day (expect ${d}):`, wait: 300 },
  { js: js(`go('#overview');`), wait: 400 },
];
const OFFLINE = { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };

export default [
  // 1. Fresh profile: the setup wizard, nothing stored yet (W2; W1 started with a Household budget).
  { js: js(`return [$('#wiz').open, w.dataset.step, localStorage.getItem('budget-app')];`), log: 'fresh (expect [true,"welcome",null]):', shot: '01-fresh-wizard' },

  // 2. Seed the v1 key with the fixture and reload: migration.
  { js: `localStorage.clear(); localStorage.setItem('budget-app-v1', ${JSON.stringify(V1)}); location.reload();`, wait: 2000 },
  {
    js: js(`const r = root(); const b = r.budgets[0];
      return { names: r.budgets.map((x) => x.name), tx: b.transactions.length, v1Unchanged: localStorage.getItem('budget-app-v1') === ${JSON.stringify(V1)},
        startDay: b.settings.startDay, split: b.settings.split, emoji: b.categories.map((c) => c.emoji).join(''), lastBackup: r.lastBackup, chip: text('#budget-name'), label: text('#period-label'), wizard: $('#wiz').open };`),
    log: 'migrated (expect names ["Household"], tx 24, v1Unchanged true, startDay 1, split true, 13 emoji, lastBackup "2026-11-30", chip "Household", label "December 2026", wizard false):',
  },
  { js: js(`scrollTo(0, 0); return text('#view').slice(0, 420);`), log: 'home text (expect hero Left this period -R 11 349,00, Income R 0,00, Spent R 11 349,00, then Left to spend with the default rings Rent / Bond, Groceries, Medical Aid, Fuel, then Accounts with Move money and Credit, Debit, Savings all "Not set", then the "Netflix price increase" banner):', shot: '02-migrated-home' },
  { js: `scrollTo(0, document.body.scrollHeight)`, wait: 400, shot: '02b-migrated-home-bottom' },

  // 3. Activity, Insights, Plan with the migrated data.
  { js: js(`go('#transactions');`), wait: 500, shot: '03-activity' },
  { js: js(`return [text('#period-label'), document.querySelectorAll('.tx').length];`), log: 'activity Dec (expect ["December 2026",6]):' },
  { js: js(`$('#prev-period').click(); return [text('#period-label'), document.querySelectorAll('.tx').length, text('#view').includes('Pizza, "extra cheese"')];`), log: 'activity Nov (expect ["November 2026",10,true]):', wait: 400 },
  { js: js(`$('#next-period').click(); go('#charts');`), wait: 800, shot: '04-insights' },
  { js: js(`return text('#view').slice(0, 200);`), log: 'insights text (expect Spending by category December 2026 · R 11 349,00 total, Rent / Bond first):' },
  { js: js(`go('#plan');`), wait: 500, shot: '05-plan' },
  { js: js(`return text('#plan-budget') + ' | ' + $('#plan-budget').nextElementSibling.innerText.replace(/\\s+/g, ' ');`), log: 'plan budget section (expect Name Household, Period Calendar months · December 2026, Income split On):' },

  // 4. Period start day 25, then 31 (clamping), then back to 25.
  ...setStartDay(25),
  { js: js(`return [text('#period-label'), text('.hero')];`), log: 'home start 25 (expect ["25 Nov – 24 Dec", "Left this period 4 days left R 12 732,00 Income R 25 000,00 Spent R 12 268,00"]):', shot: '06-home-start25' },
  { js: js(`$('#next-period').click(); const a = text('#period-label'); $('#prev-period').click(); return [a, text('#period-label')];`), log: 'strip next/prev (expect ["25 Dec – 24 Jan","25 Nov – 24 Dec"]):', wait: 300 },
  { js: js(`go('#charts');`), wait: 800 },
  { js: js(`scrollTo(0, document.body.scrollHeight); return [text('.chart-sub'), [...document.querySelectorAll('.colchart text')].slice(-6).map((t) => t.textContent)];`), log: 'insights start 25 (expect ["25 Nov – 24 Dec · R 12 268,00 total",["25 Jun","25 Jul","25 Aug","25 Sept","25 Oct","25 Nov"]], en-ZA writes "Sept"):', wait: 400, shot: '06b-insights-start25' },
  ...setStartDay(31),
  {
    js: js(`const out = [text('#period-label')]; for (let i = 0; i < 3; i++) { $('#next-period').click(); out.push(text('#period-label')); } for (let i = 0; i < 3; i++) $('#prev-period').click(); return out;`),
    log: 'start 31 periods (expect ["30 Nov – 30 Dec","31 Dec – 30 Jan","31 Jan – 27 Feb","28 Feb – 30 Mar"]):',
    wait: 300,
  },
  ...setStartDay(25),

  // 5. Split off: split card and shares hidden, "Paid from" still shown (3 accounts). Then on again.
  { js: js(`go('#plan');`), wait: 400 },
  { js: js(`$('[data-budget="edit"]').click(); $('#split-off').click(); f.requestSubmit(); return byName('Household').settings.split;`), log: 'split saved (expect false):', wait: 400 },
  { js: js(`return [text('#view').includes('% of rest'), text('#view').includes('Shares of the rest')];`), log: 'plan shares shown (expect [false,false]):', shot: '07-plan-split-off' },
  { js: js(`go('#overview');`), wait: 400 },
  { js: js(`return [!!$('[data-card="split"]'), [...document.querySelectorAll('#view h2')].map((h) => h.innerText)];`), log: 'home split card (expect [false,["Left to spend","Accounts","Category limits"]]):', shot: '08-home-split-off' },
  { js: js(`$('#add-tx').click(); const shown = !f.querySelector('[data-account]').hidden; $('#dlg').close(); return shown;`), log: 'paid-from shown with 3 accounts (expect true):', wait: 300 },
  { js: js(`go('#plan');`), wait: 400 },
  { js: js(`$('[data-budget="edit"]').click(); $('#split-on').click(); f.requestSubmit(); go('#overview');`), wait: 500 },
  { js: js(`return !!$('[data-card="split"]');`), log: 'home split card after on (expect true):' },

  // 6. Switcher: create Trip (W2: through the wizard, Household template, start 1, split on), add a transaction, switch back.
  { js: js(`$('#switcher-btn').click(); return [...f.querySelectorAll('.budget-item')].map((x) => x.innerText.trim());`), log: 'switcher list (expect ["Household"]):', wait: 400, shot: '09-switcher' },
  { js: js(`f.querySelector('[data-switcher="new"]').click(); w.wname.value = 'Trip'; w.wname.dispatchEvent(new Event('input', { bubbles: true })); return [$('#wiz').open, w.dataset.step];`), log: 'new budget wizard (expect [true,"template"]):', wait: 400, shot: '10-new-budget' },
  { js: js(`for (let i = 0; i < 5; i++) w.requestSubmit(); return [root().budgets.map((b) => b.name), text('#budget-name'), text('#period-label'), $('#wiz').open];`), log: 'after create (expect [["Household","Trip"],"Trip","December 2026",false]):', wait: 600 },
  {
    js: js(`$('#add-tx').click(); f.amount.value = '250'; const s = f.categoryId; s.value = [...s.options].find((o) => o.text === 'Groceries').value; s.dispatchEvent(new Event('change')); f.requestSubmit();
      return [byName('Trip').transactions.length, byName('Household').transactions.length];`),
    log: 'tx counts Trip/Household (expect [1,24]):',
    wait: 500,
    shot: '11-trip-home',
  },
  { js: js(`$('#switcher-btn').click();`), wait: 300 },
  { js: js(`pick('Household').click(); return [text('#budget-name'), text('#period-label'), byName('Household').transactions.length, root().activeBudgetId === byName('Household').id];`), log: 'switched back (expect ["Household","25 Nov – 24 Dec",24,true]):', wait: 400 },

  // 7. Delete Trip; the last budget cannot be deleted.
  { js: js(`$('#switcher-btn').click();`), wait: 300 },
  { js: js(`pick('Trip').click(); go('#plan');`), wait: 500 },
  { js: js(`window.confirm = (m) => { window.__confirm = m; return true; }; $('[data-budget="delete"]').click(); return [window.__confirm, root().budgets.map((b) => b.name), text('#budget-name'), text('#toast')];`), log: `delete Trip (expect ["Delete 'Trip' and its 1 transaction? Export a backup first if you might want it.",["Household"],"Household","Deleted 'Trip'."]):`, wait: 400 },
  { js: js(`window.__confirm = null; $('[data-budget="delete"]').click(); return [window.__confirm, root().budgets.map((b) => b.name), text('#toast')];`), log: 'delete last (expect [null,["Household"],"You need at least one budget."]):', wait: 400, shot: '12-delete-last-refused' },

  // 8. Restore a v1 backup: added as a new budget, nothing wiped.
  {
    js: js(`window.confirm = (m) => { window.__confirm = m; return true; };
      const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(V1_MIN)}], 'v1-backup.json', { type: 'application/json' }));
      const inp = $('#import-file'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));`),
    wait: 800,
  },
  {
    js: js(`return [window.__confirm, root().budgets.map((b) => b.name), text('#budget-name'), byName('Household (restored)').transactions.length, byName('Household').transactions.length, text('#toast')];`),
    log: `v1 restore (expect ["Add this backup as a new budget 'Household (restored)'? Your other budgets stay.",["Household","Household (restored)"],"Household (restored)",2,24,"Added 'Household (restored)'."]):`,
    shot: '13-restored-plan',
  },

  // 9. Reload: everything persisted.
  { js: `location.reload()`, wait: 2000 },
  {
    js: js(`const h = byName('Household'); return [root().budgets.map((b) => b.name), text('#budget-name'), h.settings.startDay, h.settings.split, h.transactions.length];`),
    log: 'after reload (expect [["Household","Household (restored)"],"Household (restored)",25,true,24]):',
  },

  // 10. Offline (page and service worker) reload: served from the service worker cache.
  { cdp: 'Network.enable' },
  { cdp: 'Network.emulateNetworkConditions', params: OFFLINE, workers: true, log: 'offline on (expect page {} and serviceWorkers all "ok"):' },
  { js: `location.reload()`, wait: 2500 },
  {
    js: js(`return caches.keys().then((keys) => caches.open('budget-v2.8').then((c) => c.keys()).then((reqs) => [navigator.onLine, !!navigator.serviceWorker.controller, keys, reqs.length, text('#budget-name'), text('#view').slice(0, 39)]));`),
    log: 'offline reload on #plan (expect [false,true,["budget-v2.8"],37,"Household (restored)","Budget Name Household (restored) Colour"]):',
    shot: '14-offline-home',
  },
  { js: js(`go('#transactions');`), wait: 500 },
  { js: js(`$('#prev-period').click(); return [text('#period-label'), document.querySelectorAll('.tx').length];`), log: 'offline activity, restored budget (expect ["November 2026",2]):', wait: 400, shot: '15-offline-activity' },

  // 11. Unreadable saved data: copied aside exactly once, the user is told once.
  { js: `localStorage.setItem('budget-app', '{"version":2,"budgets":'); location.reload();`, wait: 2000 },
  {
    js: js(`const copies = Object.keys(localStorage).filter((k) => k.startsWith('budget-app-corrupt-'));
      return [copies.length, copies.map((k) => localStorage.getItem(k)), localStorage.getItem('budget-app'), $('#wiz').open, document.querySelectorAll('.notice').length, text('.notice')];`),
    log: `unreadable 1st load (expect [1,["{\\"version\\":2,\\"budgets\\":"],null,true,1,"⚠ Saved data couldn't be read, so the app started fresh. A copy was kept on this phone. Export the copy OK"]):`,
    shot: '16-unreadable-notice',
  },
  { js: `location.reload()`, wait: 2000 },
  { js: js(`return [Object.keys(localStorage).filter((k) => k.startsWith('budget-app-corrupt-')).length, !!$('.notice'), $('#wiz').open];`), log: 'unreadable 2nd load (expect [1,false,true]):' },

  // 12. Unreadable data and a full phone: never saved over; the user exports or erases it.
  {
    js: `(() => { localStorage.clear(); localStorage.setItem('budget-app', '{"version":2,"budgets":' + 'x'.repeat(200000));
      let i = 0; for (let size = 1 << 20; size >= 1; size >>= 1) { try { for (;;) localStorage.setItem('fill-' + i++, 'y'.repeat(size)); } catch { /* full at this size */ } }
      location.reload(); })()`,
    wait: 2500,
  },
  {
    js: js(`return [localStorage.getItem('budget-app').length, Object.keys(localStorage).filter((k) => k.startsWith('budget-app-corrupt-')).length, text('.notice')];`),
    log: `full phone, load (expect [200023,0,"⚠ Saved data couldn't be read, and the phone is too full to keep a copy. Nothing is saved until you export it or erase it. Export it Erase it"]):`,
    shot: '17-unreadable-full',
  },
  {
    js: js(`w.querySelector('[data-wiz="start"]').click(); type(w.wname, 'Home'); for (let i = 0; i < 5; i++) w.requestSubmit();
      return [localStorage.getItem('budget-app').length, text('#toast'), $('#wiz').open, w.dataset.step, !!w.querySelector('.notice')];`),
    log: `full phone, wizard not saved: stays open on the notice (expect [200023,"Not saved: your earlier data couldn't be read. Export it or erase it first (see the message at the top).",true,"welcome",true]):`,
    wait: 600,
    shot: '17b-unsaved-wizard-kept',
  },
  {
    js: js(`return import('./ui/store.js').then((m) => [m.root.budgets.length, $('#view').innerHTML === '']);`),
    log: 'full phone, nothing kept in memory, no app behind the wizard (expect [0,true]):',
  },
  { js: js(`w.querySelector('[data-load="export"]').click(); return localStorage.getItem('budget-app').length;`), log: 'full phone, export clicked (expect 200023):', wait: 300 },
  {
    js: js(`window.confirm = () => true; w.querySelector('[data-load="erase"]').click(); return [localStorage.getItem('budget-app'), $('#wiz').open, w.dataset.step, !!w.querySelector('.notice'), text('#toast')];`),
    log: 'full phone, erase (expect [null,true,"welcome",false,"Unreadable data erased."]):',
    wait: 500,
  },
  {
    js: js(`w.querySelector('[data-wiz="start"]').click(); const kept = w.wname.value; for (let i = 0; i < 5; i++) w.requestSubmit(); const r = root();
      return [kept, r.budgets.map((b) => b.name), $('#wiz').open, text('#toast')];`),
    log: `full phone, created after the erase, choices kept (expect ["Home",["Home"],false,"Created 'Home'."]):`,
    wait: 600,
  },
  { js: `Object.keys(localStorage).filter((k) => k.startsWith('fill-')).forEach((k) => localStorage.removeItem(k)); 'cleaned'`, log: 'filler keys removed:' },
];
