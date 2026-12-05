/* Gullak — personal monthly money planner. All data stays on the phone. */
(() => {
  'use strict';

  // ---------- Native bridges (fall back to browser APIs when previewing on a laptop) ----------
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const P = (Cap && Cap.Plugins) || {};
  const Notif = isNative ? P.LocalNotifications : null;

  const STORE_KEY = 'gullak.v1';
  const storage = {
    async get() {
      if (isNative && P.Preferences) return (await P.Preferences.get({ key: STORE_KEY })).value;
      return localStorage.getItem(STORE_KEY);
    },
    async set(v) {
      if (isNative && P.Preferences) return P.Preferences.set({ key: STORE_KEY, value: v });
      localStorage.setItem(STORE_KEY, v);
    },
  };

  // ---------- Data ----------
  const DEFAULT_CATS = [
    ['food', '🍛', 'खाना-राशन', 'expense'],
    ['rent', '🏠', 'किराया', 'expense'],
    ['travel', '🛵', 'ट्रैवल-पेट्रोल', 'expense'],
    ['bills', '💡', 'बिल-रिचार्ज', 'expense'],
    ['shop', '🛍️', 'शॉपिंग', 'expense'],
    ['fun', '🎬', 'मौज-मस्ती', 'expense'],
    ['health', '💊', 'हेल्थ', 'expense'],
    ['emi', '🏦', 'EMI-लोन', 'expense'],
    ['save', '🐷', 'बचत-निवेश', 'expense'],
    ['other', '📦', 'अन्य', 'expense'],
    ['salary', '💼', 'सैलरी', 'income'],
    ['side', '💻', 'फ़्रीलांस/साइड', 'income'],
    ['oin', '🎁', 'अन्य कमाई', 'income'],
  ].map(([id, emoji, name, type]) => ({ id, emoji, name, type }));

  const fresh = () => ({
    version: 1,
    categories: DEFAULT_CATS,
    entries: [],
    plans: {},
    settings: { daily: true, time: '21:00', monthEnd: true, budget: true },
    alerted: {},
  });

  let S = fresh();
  const save = () => storage.set(JSON.stringify(S));

  // ---------- Helpers ----------
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ymOf = (s) => s.slice(0, 7);
  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const money = (n) => inr.format(Math.round(n || 0));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['जन', 'फ़र', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'];
  const monthName = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
  const shiftMonth = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const daysInMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const cat = (id) => S.categories.find((c) => c.id === id) || { id, emoji: '❔', name: 'Unknown', type: 'expense' };
  const plan = (ym) => S.plans[ym] || { income: 0, budgets: {} };

  let curMonth = ymd(new Date()).slice(0, 7);
  let historyFilter = 'all';

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('on'), 2400);
  }

  function monthStats(ym) {
    const list = S.entries.filter((e) => ymOf(e.date) === ym);
    const income = list.filter((e) => e.type === 'income').reduce((a, e) => a + e.amount, 0);
    const spent = list.filter((e) => e.type === 'expense').reduce((a, e) => a + e.amount, 0);
    const byCat = {};
    list.filter((e) => e.type === 'expense').forEach((e) => { byCat[e.catId] = (byCat[e.catId] || 0) + e.amount; });
    return { list, income, spent, byCat };
  }

  // ---------- Rendering ----------
  function entryRow(e) {
    const c = cat(e.catId);
    const d = new Date(e.date + 'T00:00');
    return `<button class="entry" data-edit="${e.id}">
      <div class="ico">${esc(c.emoji)}</div>
      <div class="mid"><div class="t">${esc(e.note || c.name)}</div><div class="s">${esc(c.name)} · ${d.getDate()} ${MONTHS[d.getMonth()]}</div></div>
      <div class="a ${e.type === 'income' ? 'in' : 'out'}">${e.type === 'income' ? '+' : '−'}${money(e.amount)}</div>
    </button>`;
  }

  function renderHome() {
    const st = monthStats(curMonth);
    const pl = plan(curMonth);
    const totalBudget = Object.values(pl.budgets).reduce((a, b) => a + (b || 0), 0);
    const bal = st.income - st.spent;

    $('#heroIncome').textContent = money(st.income);
    $('#heroSpent').textContent = money(st.spent);
    const hb = $('#heroBalance');
    hb.innerHTML = `${esc(money(bal))}<span class="dec">.00</span>`;
    hb.classList.toggle('neg', bal < 0);

    // Category tiles: top 8 expense categories (most spent first), tap = quick add
    const tiles = S.categories.filter((c) => c.type === 'expense')
      .map((c) => ({ c, spent: st.byCat[c.id] || 0 }))
      .sort((a, b) => b.spent - a.spent).slice(0, 8);
    $('#catTiles').innerHTML = tiles.map(({ c, spent }) => `
      <button class="tile" data-quick="${c.id}"><span class="em">${esc(c.emoji)}</span>
      <span class="nm">${esc(c.name)}</span><span class="am">${spent ? money(spent) : '—'}</span></button>`).join('');

    // "Deal" style plan card
    const todayYm = ymd(new Date()).slice(0, 7);
    const daysLeft = curMonth === todayYm ? daysInMonth(curMonth) - new Date().getDate() + 1 : 0;
    if (!totalBudget) {
      $('#planCard').innerHTML = `<div class="deal-empty">${esc(monthName(curMonth))} का अभी कोई प्लान नहीं है।<br>कमाई और बजट सेट करो, फिर यहाँ हिसाब दिखेगा।
        <button class="btn-mint" data-goto="plan"><svg><use href="#i-target"/></svg>प्लान बनाओ</button></div>`;
    } else {
      const left = totalBudget - st.spent;
      const pct = (st.spent / totalBudget) * 100;
      // Split the spent part into 3 lime segments, like a progress meter; rest is hatched
      const used = Math.min(pct, 100);
      const segs = pct >= 100
        ? `<div class="s over" style="flex:1"></div>`
        : [1, 2, 3].map((k) => `<div class="s f${k}" style="width:${used / 3}%"></div>`).join('') + `<div class="rest"></div>`;
      const sub = curMonth === todayYm ? `${daysLeft} दिन बाकी • ${monthName(curMonth)}` : monthName(curMonth);
      const foot = curMonth === todayYm && left > 0
        ? `रोज़ ~<b>${money(left / daysLeft)}</b> खर्च कर सकते हो`
        : left < 0 ? `बजट से <b>${money(-left)}</b> ज़्यादा खर्च` : `खर्च / बजट`;
      $('#planCard').innerHTML = `
        <div class="deal-head"><div><h4>बजट vs खर्च</h4><small>${esc(sub)}</small></div>
          <div class="deal-btns"><span class="round ${pct < 100 ? 'on' : ''}">${pct < 100 ? '✓' : '!'}</span>
          <button class="round" data-goto="plan" aria-label="Edit plan"><svg><use href="#i-out"/></svg></button></div></div>
        <div class="deal-cols">
          <div><small>बजट</small><b>${money(totalBudget)}</b></div>
          <div><small>खर्च</small><b>${money(st.spent)}</b></div>
          <div><small>बचा</small><b class="${left < 0 ? 'neg' : ''}">${money(left)}</b></div>
        </div>
        <div class="seg-bar">${segs}</div>
        <div class="deal-foot"><span>${foot}</span><span>${Math.round(pct)}%</span></div>`;
    }

    // Category breakdown: every category with a budget or spending
    const ids = new Set([...Object.keys(pl.budgets).filter((k) => pl.budgets[k] > 0), ...Object.keys(st.byCat)]);
    const rows = [...ids]
      .map((id) => ({ c: cat(id), spent: st.byCat[id] || 0, budget: pl.budgets[id] || 0 }))
      .filter((r) => r.c.type === 'expense')
      .sort((a, b) => b.spent - a.spent || b.budget - a.budget);
    $('#catBreakdown').innerHTML = rows.length
      ? rows.map((r) => {
          const p = r.budget ? (r.spent / r.budget) * 100 : 100;
          const cls = r.budget ? (p >= 100 ? ' over' : p >= 80 ? ' warn' : '') : ' warn';
          return `<div class="cat-row">
            <div class="cat-head"><span>${esc(r.c.emoji)} ${esc(r.c.name)}</span>
            <span class="amt"><b>${money(r.spent)}</b>${r.budget ? ' / ' + money(r.budget) : ' · बिना बजट'}</span></div>
            <div class="bar"><div class="fill${cls}" style="width:${Math.min(p, 100)}%"></div></div></div>`;
        }).join('')
      : `<div class="empty"><span class="big">🐷</span>इस महीने अभी कुछ नहीं। "खर्च" दबाकर पहली एंट्री डालो!</div>`;

    const recent = [...st.list].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts).slice(0, 5);
    $('#recentList').innerHTML = recent.length ? recent.map(entryRow).join('') : `<div class="empty">कोई एंट्री नहीं</div>`;
  }

  function renderHistory() {
    let list = monthStats(curMonth).list;
    if (historyFilter !== 'all') list = list.filter((e) => e.type === historyFilter);
    list.sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
    if (!list.length) {
      $('#historyList').innerHTML = `<div class="empty"><span class="big">📜</span>इस महीने कोई एंट्री नहीं</div>`;
      return;
    }
    const groups = {};
    list.forEach((e) => (groups[e.date] = groups[e.date] || []).push(e));
    $('#historyList').innerHTML = Object.entries(groups).map(([date, items]) => {
      const d = new Date(date + 'T00:00');
      const net = items.reduce((a, e) => a + (e.type === 'income' ? e.amount : -e.amount), 0);
      return `<div class="day-group"><div class="day-head"><span>${d.getDate()} ${MONTHS[d.getMonth()]} · ${d.toLocaleDateString('hi-IN', { weekday: 'short' })}</span><span>${net >= 0 ? '+' : '−'}${money(Math.abs(net))}</span></div>
        <div class="glass">${items.map(entryRow).join('')}</div></div>`;
    }).join('');
  }

  function renderPlan() {
    const pl = plan(curMonth);
    $('#planIncome').value = pl.income || '';
    const exp = S.categories.filter((c) => c.type === 'expense');
    $('#budgetList').innerHTML = exp.map((c) => `
      <div class="budget-row"><span class="nm">${esc(c.emoji)} ${esc(c.name)}</span>
      <div class="money-input"><span>₹</span><input type="number" inputmode="decimal" data-budget="${c.id}" value="${pl.budgets[c.id] || ''}" placeholder="0" /></div></div>`).join('');
    renderPlanTotal();
    $('#categoryList').innerHTML = S.categories.map((c) => `
      <button class="cat-item" data-cat="${c.id}">${esc(c.emoji)} ${esc(c.name)}<span class="tag">${c.type === 'income' ? 'कमाई' : 'खर्च'}</span></button>`).join('');
  }

  function renderPlanTotal() {
    const pl = plan(curMonth);
    const total = Object.values(pl.budgets).reduce((a, b) => a + (b || 0), 0);
    const free = (pl.income || 0) - total;
    $('#planTotal').innerHTML = `
      <div><span>कुल बजट</span><b>${money(total)}</b></div>
      <div><span>अनुमानित कमाई</span><b>${money(pl.income)}</b></div>
      <div><span>${free >= 0 ? 'बिना प्लान का पैसा' : 'कमाई से ज़्यादा प्लान!'}</span><span class="${free >= 0 ? 'pos' : 'neg'}">${money(Math.abs(free))}</span></div>`;
  }

  function render() {
    $('#monthLabel').textContent = monthName(curMonth);
    const h = new Date().getHours();
    $('#greet').textContent = h < 12 ? 'सुप्रभात! ☀️' : h < 17 ? 'नमस्ते! 👋' : 'शुभ संध्या! 🌙';
    renderHome();
    renderHistory();
    if ($('#view-plan').classList.contains('active')) renderPlan();
  }

  // ---------- Navigation ----------
  function go(view) {
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    $('#fab').classList.toggle('show', view === 'history');
    if (view === 'plan') renderPlan();
    if (view === 'settings') renderSettings();
    window.scrollTo(0, 0);
  }
  $$('.tabbar button').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
  document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) go(g.dataset.goto); });
  $('#prevMonth').addEventListener('click', () => { curMonth = shiftMonth(curMonth, -1); render(); });
  $('#nextMonth').addEventListener('click', () => { curMonth = shiftMonth(curMonth, 1); render(); });
  $('#historyFilter').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    historyFilter = b.dataset.f;
    $$('#historyFilter button').forEach((x) => x.classList.toggle('on', x === b));
    renderHistory();
  });

  // ---------- Sheets ----------
  const backdrop = $('#sheetBackdrop');
  let openSheetEl = null;
  function openSheet(el) { openSheetEl = el; el.classList.add('on'); backdrop.classList.add('on'); }
  function closeSheet() { if (openSheetEl) openSheetEl.classList.remove('on'); backdrop.classList.remove('on'); openSheetEl = null; }
  backdrop.addEventListener('click', closeSheet);

  // Entry sheet
  let draft = null;
  function openEntry(entry, type = 'expense', catId = null) {
    const todayYm = ymd(new Date()).slice(0, 7);
    draft = entry ? { ...entry } : {
      id: null, type, amount: '', catId, note: '',
      date: curMonth === todayYm ? ymd(new Date()) : `${curMonth}-01`,
    };
    $('#entryAmount').value = draft.amount || '';
    $('#entryNote').value = draft.note || '';
    $('#entryDate').value = draft.date;
    $('#deleteEntry').hidden = !draft.id;
    setEntryType(draft.type);
    openSheet($('#entrySheet'));
    if (!entry) setTimeout(() => $('#entryAmount').focus(), 250);
  }
  function setEntryType(t) {
    draft.type = t;
    $$('#typeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    const cats = S.categories.filter((c) => c.type === t);
    if (!cats.some((c) => c.id === draft.catId)) draft.catId = cats[0] && cats[0].id;
    $('#catChips').innerHTML = cats.map((c) => `<button class="chip${c.id === draft.catId ? ' on' : ''}" data-c="${c.id}">${esc(c.emoji)} ${esc(c.name)}</button>`).join('');
  }
  $('#typeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setEntryType(b.dataset.t); });
  $('#catChips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    draft.catId = b.dataset.c;
    $$('#catChips .chip').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#fab').addEventListener('click', () => openEntry(null));
  $('#addExpense').addEventListener('click', () => openEntry(null, 'expense'));
  $('#addIncome').addEventListener('click', () => openEntry(null, 'income'));
  $('#catTiles').addEventListener('click', (e) => { const t = e.target.closest('[data-quick]'); if (t) openEntry(null, 'expense', t.dataset.quick); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-edit]'); if (!b) return;
    const en = S.entries.find((x) => x.id === b.dataset.edit);
    if (en) openEntry(en);
  });
  $('#saveEntry').addEventListener('click', async () => {
    const amount = parseFloat($('#entryAmount').value);
    if (!(amount > 0)) return toast('रकम डालो');
    if (!draft.catId) return toast('कैटेगरी चुनो');
    const date = $('#entryDate').value || ymd(new Date());
    const rec = { id: draft.id || uid(), type: draft.type, amount, catId: draft.catId, note: $('#entryNote').value.trim(), date, ts: draft.ts || Date.now() };
    const i = S.entries.findIndex((x) => x.id === rec.id);
    if (i >= 0) S.entries[i] = rec; else S.entries.push(rec);
    await save();
    closeSheet();
    curMonth = ymOf(date);
    render();
    toast(i >= 0 ? 'अपडेट हो गया ✓' : 'जुड़ गया ✓');
    if (rec.type === 'expense') checkBudget(rec.catId, ymOf(date));
  });
  $('#deleteEntry').addEventListener('click', async () => {
    if (!confirm('यह एंट्री डिलीट करें?')) return;
    S.entries = S.entries.filter((x) => x.id !== draft.id);
    await save(); closeSheet(); render(); toast('डिलीट हो गया');
  });

  // Plan inputs
  function ensurePlan() { return (S.plans[curMonth] = S.plans[curMonth] || { income: 0, budgets: {} }); }
  $('#planIncome').addEventListener('input', (e) => { ensurePlan().income = parseFloat(e.target.value) || 0; save(); renderPlanTotal(); });
  $('#budgetList').addEventListener('input', (e) => {
    const id = e.target.dataset.budget; if (!id) return;
    const v = parseFloat(e.target.value) || 0;
    const p = ensurePlan();
    if (v) p.budgets[id] = v; else delete p.budgets[id];
    save(); renderPlanTotal();
  });
  $('#copyLastPlan').addEventListener('click', async () => {
    // Find the nearest earlier month that has a plan
    let ym = curMonth;
    for (let i = 0; i < 24; i++) {
      ym = shiftMonth(ym, -1);
      if (S.plans[ym]) {
        S.plans[curMonth] = JSON.parse(JSON.stringify(S.plans[ym]));
        await save(); renderPlan(); renderHome();
        return toast(`${monthName(ym)} का प्लान कॉपी हुआ`);
      }
    }
    toast('पिछले महीनों में कोई प्लान नहीं मिला');
  });

  // Category sheet
  let catDraft = null;
  function openCat(c) {
    catDraft = c ? { ...c } : { id: null, emoji: '', name: '', type: 'expense' };
    $('#catEmoji').value = catDraft.emoji;
    $('#catName').value = catDraft.name;
    $('#deleteCat').hidden = !catDraft.id;
    $$('#catTypeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.t === catDraft.type));
    openSheet($('#catSheet'));
  }
  $('#catTypeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    catDraft.type = b.dataset.t;
    $$('#catTypeSeg button').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#addCategory').addEventListener('click', () => openCat(null));
  $('#categoryList').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) openCat(cat(b.dataset.cat)); });
  $('#saveCat').addEventListener('click', async () => {
    const name = $('#catName').value.trim();
    if (!name) return toast('नाम डालो');
    const rec = { id: catDraft.id || uid(), emoji: $('#catEmoji').value.trim() || '🏷️', name, type: catDraft.type };
    const i = S.categories.findIndex((x) => x.id === rec.id);
    if (i >= 0) S.categories[i] = rec; else S.categories.push(rec);
    await save(); closeSheet(); renderPlan(); render();
  });
  $('#deleteCat').addEventListener('click', async () => {
    const used = S.entries.some((e) => e.catId === catDraft.id);
    if (used) return toast('इस कैटेगरी में एंट्रीज़ हैं, पहले उन्हें बदलो');
    if (!confirm('कैटेगरी डिलीट करें?')) return;
    S.categories = S.categories.filter((c) => c.id !== catDraft.id);
    Object.values(S.plans).forEach((p) => delete p.budgets[catDraft.id]);
    await save(); closeSheet(); renderPlan(); render();
  });

  // ---------- Notifications ----------
  const ID_DAILY = 1, ID_MONTHEND_BASE = 100, ID_ALERT_BASE = 1000;

  async function notifAllowed(ask) {
    if (!Notif) return false;
    let p = await Notif.checkPermissions();
    if (p.display !== 'granted' && ask) p = await Notif.requestPermissions();
    return p.display === 'granted';
  }

  async function scheduleAll() {
    if (!Notif) return;
    try {
      const pending = await Notif.getPending();
      const ours = pending.notifications.filter((n) => n.id < ID_ALERT_BASE);
      if (ours.length) await Notif.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
      if (!(await notifAllowed(false))) return;

      const list = [];
      if (S.settings.daily) {
        const [h, m] = S.settings.time.split(':').map(Number);
        list.push({
          id: ID_DAILY, title: 'आज का हिसाब 🐷', body: 'आज कुछ खर्च किया? Gullak में एंट्री डाल दो, बस 5 सेकंड लगेंगे।',
          schedule: { on: { hour: h, minute: m }, allowWhileIdle: true }, smallIcon: 'ic_stat_gullak',
        });
      }
      if (S.settings.monthEnd) {
        // For the next 12 months: a nudge 2 days before month-end and on the last day.
        const now = new Date();
        for (let i = 0; i < 12; i++) {
          const last = new Date(now.getFullYear(), now.getMonth() + i + 1, 0);
          const nextYm = `${new Date(last.getFullYear(), last.getMonth() + 1, 1).getFullYear()}-${pad(new Date(last.getFullYear(), last.getMonth() + 1, 1).getMonth() + 1)}`;
          [[2, 'महीना खत्म होने वाला है 📅', `${monthName(nextYm)} का प्लान बना लो: कमाई और हर कैटेगरी का बजट।`],
           [0, 'आज महीने का आखिरी दिन 🎯', `इस महीने का हिसाब देखो और ${monthName(nextYm)} का प्लान फ़ाइनल करो।`]]
            .forEach(([before, title, body], k) => {
              const at = new Date(last.getFullYear(), last.getMonth(), last.getDate() - before, 19, 0);
              if (at > now) list.push({ id: ID_MONTHEND_BASE + i * 2 + k, title, body, schedule: { at, allowWhileIdle: true }, smallIcon: 'ic_stat_gullak' });
            });
        }
      }
      if (list.length) await Notif.schedule({ notifications: list });
    } catch (err) {
      console.warn('schedule failed', err);
    }
  }

  async function notifyNow(title, body) {
    if (!(await notifAllowed(false))) return false;
    await Notif.schedule({ notifications: [{ id: ID_ALERT_BASE + Math.floor(Math.random() * 100000), title, body, smallIcon: 'ic_stat_gullak', schedule: { at: new Date(Date.now() + 800) } }] });
    return true;
  }

  async function checkBudget(catId, ym) {
    if (!S.settings.budget) return;
    const budget = plan(ym).budgets[catId];
    if (!budget) return;
    const spent = monthStats(ym).byCat[catId] || 0;
    const c = cat(catId);
    for (const lvl of [100, 80]) {
      if (spent >= budget * lvl / 100) {
        const key = `${ym}:${catId}:${lvl}`;
        if (S.alerted[key]) return;
        S.alerted[key] = true; save();
        const title = lvl === 100 ? `🚨 ${c.name} का बजट खत्म!` : `⚠️ ${c.name}: 80% बजट खर्च`;
        const body = `${money(spent)} / ${money(budget)} खर्च हो चुका है${lvl === 100 ? '। आगे सोच-समझ कर खर्च करना।' : '।'}`;
        if (!(await notifyNow(title, body))) toast(title);
        return;
      }
    }
  }

  // ---------- Settings ----------
  async function renderSettings() {
    $('#setDaily').checked = S.settings.daily;
    $('#setTime').value = S.settings.time;
    $('#setMonthEnd').checked = S.settings.monthEnd;
    $('#setBudget').checked = S.settings.budget;
    let status = 'ब्राउज़र प्रीव्यू में नोटिफ़िकेशन नहीं चलते, ये फ़ोन ऐप में चलेंगे।';
    if (Notif) {
      const ok = await notifAllowed(false);
      status = ok ? '✓ नोटिफ़िकेशन चालू हैं' : '✗ नोटिफ़िकेशन की इजाज़त नहीं है। "टेस्ट" दबाकर इजाज़त दें।';
      try {
        const ex = await Notif.checkExactNotificationSetting();
        if (ok && ex.exact_alarm !== 'granted') status += ' · टाइम पर रिमाइंडर के लिए फ़ोन की सेटिंग में "Alarms & reminders" चालू करें।';
      } catch (_) { /* not supported */ }
    }
    $('#notifStatus').textContent = status;
  }
  const onSetting = async () => {
    S.settings.daily = $('#setDaily').checked;
    S.settings.time = $('#setTime').value || '21:00';
    S.settings.monthEnd = $('#setMonthEnd').checked;
    S.settings.budget = $('#setBudget').checked;
    await save();
    if ((S.settings.daily || S.settings.monthEnd || S.settings.budget) && Notif) await notifAllowed(true);
    await scheduleAll();
    renderSettings();
  };
  ['#setDaily', '#setTime', '#setMonthEnd', '#setBudget'].forEach((s) => $(s).addEventListener('change', onSetting));
  $('#testNotif').addEventListener('click', async () => {
    if (!Notif) return toast('यह फ़ोन ऐप में काम करेगा');
    if (!(await notifAllowed(true))) return toast('नोटिफ़िकेशन की इजाज़त नहीं मिली');
    await notifyNow('Gullak चालू है 🐷', 'नोटिफ़िकेशन बढ़िया काम कर रहे हैं!');
    await scheduleAll();
    renderSettings();
  });

  // Backup / export
  async function shareFile(name, text, mime) {
    if (isNative && P.Filesystem && P.Share) {
      const r = await P.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await P.Share.share({ title: name, url: r.uri, dialogTitle: 'बैकअप कहाँ रखें?' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: mime }));
      a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
  }
  const stamp = () => ymd(new Date());
  $('#exportJson').addEventListener('click', async () => {
    try { await shareFile(`gullak-backup-${stamp()}.json`, JSON.stringify(S, null, 1), 'application/json'); }
    catch (e) { toast('एक्सपोर्ट नहीं हुआ: ' + (e.message || e)); }
  });
  $('#exportCsv').addEventListener('click', async () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Date', 'Type', 'Category', 'Amount', 'Note']]
      .concat([...S.entries].sort((a, b) => a.date.localeCompare(b.date)).map((e) => [e.date, e.type, cat(e.catId).name, e.amount, e.note]));
    try { await shareFile(`gullak-entries-${stamp()}.csv`, '﻿' + rows.map((r) => r.map(q).join(',')).join('\n'), 'text/csv'); }
    catch (e) { toast('एक्सपोर्ट नहीं हुआ: ' + (e.message || e)); }
  });
  $('#importJson').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.entries) || !Array.isArray(data.categories)) throw new Error('गलत फ़ाइल');
      if (!confirm(`${data.entries.length} एंट्रीज़ वाला बैकअप रीस्टोर करें? अभी का डेटा बदल जाएगा।`)) return;
      S = Object.assign(fresh(), data);
      await save(); await scheduleAll(); render(); renderSettings();
      toast('रीस्टोर हो गया ✓');
    } catch (err) { toast('रीस्टोर नहीं हुआ: ' + err.message); }
  });
  $('#resetAll').addEventListener('click', async () => {
    if (!confirm('सारा डेटा हमेशा के लिए मिट जाएगा। पक्का?')) return;
    if (!confirm('आखिरी बार पूछ रहा हूँ, बैकअप ले लिया है?')) return;
    S = fresh(); await save(); await scheduleAll(); render(); go('home'); toast('सब साफ़');
  });

  // Android back button closes sheets / returns home
  if (isNative && P.App) {
    P.App.addListener('backButton', () => {
      if (openSheetEl) closeSheet();
      else if (!$('#view-home').classList.contains('active')) go('home');
      else P.App.exitApp();
    });
  }

  // ---------- Boot ----------
  (async () => {
    try {
      const raw = await storage.get();
      if (raw) S = Object.assign(fresh(), JSON.parse(raw));
    } catch (e) { console.warn('load failed', e); }
    render();
    if (Notif) {
      // First launch: ask for permission, then (re)schedule reminders every time the app opens.
      if (!S.askedNotif) { S.askedNotif = true; save(); await notifAllowed(true); }
      scheduleAll();
    }
  })();
})();
