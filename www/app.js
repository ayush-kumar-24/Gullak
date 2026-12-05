/* Gullak — personal monthly money planner. All data stays on the phone. */
(() => {
  'use strict';

  // ---------- Native bridges (fall back to browser APIs when previewing on a laptop) ----------
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const P = (Cap && Cap.Plugins) || {};
  const Notif = isNative ? P.LocalNotifications : null;
  const GN = isNative ? P.GullakNative : null; // our own native plugin (payment app helper)

  const STORE_KEY = 'gullak.v1';
  const AI_KEY = 'gullak.aikey';
  const kv = {
    async get(key) {
      if (isNative && P.Preferences) return (await P.Preferences.get({ key })).value;
      return localStorage.getItem(key);
    },
    async set(key, value) {
      if (isNative && P.Preferences) return P.Preferences.set({ key, value });
      localStorage.setItem(key, value);
    },
    async remove(key) {
      if (isNative && P.Preferences) return P.Preferences.remove({ key });
      localStorage.removeItem(key);
    },
  };

  // ---------- Data ----------
  const DEFAULT_CATS = [
    ['food', '🍛', 'Food & groceries', 'expense'],
    ['rent', '🏠', 'Rent', 'expense'],
    ['travel', '🛵', 'Travel & fuel', 'expense'],
    ['bills', '💡', 'Bills & recharge', 'expense'],
    ['shop', '🛍️', 'Shopping', 'expense'],
    ['fun', '🎬', 'Fun & outings', 'expense'],
    ['health', '💊', 'Health', 'expense'],
    ['emi', '🏦', 'EMI & loans', 'expense'],
    ['save', '🐷', 'Savings', 'expense'],
    ['other', '📦', 'Other', 'expense'],
    ['salary', '💼', 'Salary', 'income'],
    ['side', '💻', 'Freelance / side', 'income'],
    ['oin', '🎁', 'Other income', 'income'],
  ].map(([id, emoji, name, type]) => ({ id, emoji, name, type }));

  const fresh = () => ({
    version: 1,
    categories: DEFAULT_CATS,
    entries: [],
    plans: {},
    settings: { daily: true, time: '21:00', monthEnd: true, budget: true, aiModel: '' },
    alerted: {},
    aiChat: [],
  });

  let S = fresh();
  let aiKey = '';
  const save = () => { pushSummary(); return kv.set(STORE_KEY, JSON.stringify(S)); };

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
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthName = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
  const shiftMonth = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const daysInMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const thisMonth = () => ymd(new Date()).slice(0, 7);
  const cat = (id) => S.categories.find((c) => c.id === id) || { id, emoji: '❔', name: 'Unknown', type: 'expense' };
  const plan = (ym) => S.plans[ym] || { income: 0, budgets: {} };
  const sumBudgets = (p) => Object.values(p.budgets).reduce((a, b) => a + (b || 0), 0);

  let curMonth = thisMonth();
  let historyFilter = 'all';
  let curView = 'home';

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('on'), 2600);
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
    const totalBudget = sumBudgets(pl);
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
    const isNow = curMonth === thisMonth();
    const daysLeft = isNow ? daysInMonth(curMonth) - new Date().getDate() + 1 : 0;
    if (!totalBudget) {
      $('#planCard').innerHTML = `<div class="deal-empty">No plan for ${esc(monthName(curMonth))} yet.<br>Set your income and budgets to see progress here.
        <div class="deal-empty-btns"><button class="btn-glass" data-goto="plan"><svg><use href="#i-target"/></svg>Plan it</button>
        <button class="btn-mint" data-goto="ai"><svg><use href="#i-spark"/></svg>Ask AI</button></div></div>`;
    } else {
      const left = totalBudget - st.spent;
      const pct = (st.spent / totalBudget) * 100;
      const used = Math.min(pct, 100);
      const segs = pct >= 100
        ? `<div class="s over" style="flex:1"></div>`
        : [1, 2, 3].map((k) => `<div class="s f${k}" style="width:${used / 3}%"></div>`).join('') + `<div class="rest"></div>`;
      const sub = isNow ? `${daysLeft} days left • ${monthName(curMonth)}` : monthName(curMonth);
      const foot = isNow && left > 0
        ? `You can spend ~<b>${money(left / daysLeft)}</b>/day`
        : left < 0 ? `<b>${money(-left)}</b> over budget` : `Spent / budget`;
      $('#planCard').innerHTML = `
        <div class="deal-head"><div><h4>Budget vs spent</h4><small>${esc(sub)}</small></div>
          <div class="deal-btns"><span class="round ${pct < 100 ? 'on' : ''}">${pct < 100 ? '✓' : '!'}</span>
          <button class="round" data-goto="plan" aria-label="Edit plan"><svg><use href="#i-out"/></svg></button></div></div>
        <div class="deal-cols">
          <div><small>Budget</small><b>${money(totalBudget)}</b></div>
          <div><small>Spent</small><b>${money(st.spent)}</b></div>
          <div><small>Left</small><b class="${left < 0 ? 'neg' : ''}">${money(left)}</b></div>
        </div>
        <div class="seg-bar">${segs}</div>
        <div class="deal-foot"><span>${foot}</span><span>${Math.round(pct)}%</span></div>`;
    }

    // Budget status rows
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
            <span class="amt"><b>${money(r.spent)}</b>${r.budget ? ' / ' + money(r.budget) : ' · no budget'}</span></div>
            <div class="bar"><div class="fill${cls}" style="width:${Math.min(p, 100)}%"></div></div></div>`;
        }).join('')
      : `<div class="empty"><span class="big">🐷</span>Nothing here yet. Tap "Expense" to add your first entry!</div>`;

    const recent = [...st.list].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts).slice(0, 5);
    $('#recentList').innerHTML = recent.length ? recent.map(entryRow).join('') : `<div class="empty">No entries yet</div>`;
  }

  function renderHistory() {
    let list = monthStats(curMonth).list;
    if (historyFilter !== 'all') list = list.filter((e) => e.type === historyFilter);
    list.sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
    if (!list.length) {
      $('#historyList').innerHTML = `<div class="empty"><span class="big">📜</span>No entries for ${esc(monthName(curMonth))}</div>`;
      return;
    }
    const groups = {};
    list.forEach((e) => (groups[e.date] = groups[e.date] || []).push(e));
    $('#historyList').innerHTML = Object.entries(groups).map(([date, items]) => {
      const d = new Date(date + 'T00:00');
      const net = items.reduce((a, e) => a + (e.type === 'income' ? e.amount : -e.amount), 0);
      return `<div class="day-group"><div class="day-head"><span>${d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span><span>${net >= 0 ? '+' : '−'}${money(Math.abs(net))}</span></div>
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
      <button class="cat-item" data-cat="${c.id}">${esc(c.emoji)} ${esc(c.name)}<span class="tag">${c.type === 'income' ? 'Income' : 'Expense'}</span></button>`).join('');
  }

  function renderPlanTotal() {
    const pl = plan(curMonth);
    const total = sumBudgets(pl);
    const free = (pl.income || 0) - total;
    $('#planTotal').innerHTML = `
      <div><span>Total budget</span><b>${money(total)}</b></div>
      <div><span>Expected income</span><b>${money(pl.income)}</b></div>
      <div><span>${free >= 0 ? 'Unplanned money' : 'Planned more than income!'}</span><span class="${free >= 0 ? 'pos' : 'neg'}">${money(Math.abs(free))}</span></div>`;
  }

  function render() {
    $('#monthLabel').textContent = monthName(curMonth);
    const h = new Date().getHours();
    $('#greet').textContent = h < 12 ? 'Good morning! ☀️' : h < 17 ? 'Good afternoon! 👋' : 'Good evening! 🌙';
    renderHome();
    renderHistory();
    if (curView === 'plan') renderPlan();
    if (curView === 'ai') renderAI();
  }

  // ---------- Navigation ----------
  function go(view) {
    curView = view;
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    $('#fab').classList.toggle('show', view === 'history');
    $('#aiForm').hidden = !(view === 'ai' && aiKey);
    document.body.classList.toggle('ai-mode', view === 'ai');
    if (view === 'plan') renderPlan();
    if (view === 'settings') renderSettings();
    if (view === 'ai') renderAI();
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
  function openEntry(entry, type = 'expense', catId = null, prefill = null) {
    draft = entry ? { ...entry } : {
      id: null, type, amount: '', catId, note: '',
      date: curMonth === thisMonth() ? ymd(new Date()) : `${curMonth}-01`,
    };
    if (prefill) {
      draft.amount = prefill.amount || '';
      draft.note = prefill.note || '';
      draft.capId = prefill.capId || null;
      draft.date = ymd(new Date());
      // Guess the category from the last entry with the same note (e.g. same shop)
      if (!draft.catId && draft.note) {
        const prev = [...S.entries].reverse().find((e) => e.type === type && e.note && e.note.toLowerCase() === draft.note.toLowerCase());
        if (prev) draft.catId = prev.catId;
      }
    }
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
    if (!(amount > 0)) return toast('Enter an amount');
    if (!draft.catId) return toast('Pick a category');
    const date = $('#entryDate').value || ymd(new Date());
    const rec = { id: draft.id || uid(), type: draft.type, amount, catId: draft.catId, note: $('#entryNote').value.trim(), date, ts: draft.ts || Date.now() };
    const i = S.entries.findIndex((x) => x.id === rec.id);
    if (i >= 0) S.entries[i] = rec; else S.entries.push(rec);
    await save();
    if (draft.capId) await dropCaptured(draft.capId);
    closeSheet();
    curMonth = ymOf(date);
    render();
    toast(i >= 0 ? 'Updated ✓' : 'Added ✓');
    if (rec.type === 'expense') checkBudget(rec.catId, ymOf(date));
  });
  $('#deleteEntry').addEventListener('click', async () => {
    if (!confirm('Delete this entry?')) return;
    S.entries = S.entries.filter((x) => x.id !== draft.id);
    await save(); closeSheet(); render(); toast('Deleted');
  });

  // Plan inputs
  function ensurePlan(ym = curMonth) { return (S.plans[ym] = S.plans[ym] || { income: 0, budgets: {} }); }
  $('#planIncome').addEventListener('input', (e) => { ensurePlan().income = parseFloat(e.target.value) || 0; save(); renderPlanTotal(); });
  $('#budgetList').addEventListener('input', (e) => {
    const id = e.target.dataset.budget; if (!id) return;
    const v = parseFloat(e.target.value) || 0;
    const p = ensurePlan();
    if (v) p.budgets[id] = v; else delete p.budgets[id];
    save(); renderPlanTotal();
  });
  $('#copyLastPlan').addEventListener('click', async () => {
    let ym = curMonth;
    for (let i = 0; i < 24; i++) {
      ym = shiftMonth(ym, -1);
      if (S.plans[ym]) {
        S.plans[curMonth] = JSON.parse(JSON.stringify(S.plans[ym]));
        await save(); renderPlan(); renderHome();
        return toast(`Copied plan from ${monthName(ym)}`);
      }
    }
    toast('No earlier plan found');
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
    if (!name) return toast('Enter a name');
    const rec = { id: catDraft.id || uid(), emoji: $('#catEmoji').value.trim() || '🏷️', name, type: catDraft.type };
    const i = S.categories.findIndex((x) => x.id === rec.id);
    if (i >= 0) S.categories[i] = rec; else S.categories.push(rec);
    await save(); closeSheet(); renderPlan(); render();
  });
  $('#deleteCat').addEventListener('click', async () => {
    if (S.entries.some((e) => e.catId === catDraft.id)) return toast('This category has entries. Move them first.');
    if (!confirm('Delete this category?')) return;
    S.categories = S.categories.filter((c) => c.id !== catDraft.id);
    Object.values(S.plans).forEach((p) => delete p.budgets[catDraft.id]);
    await save(); closeSheet(); renderPlan(); render();
  });

  // ---------- Gullak AI (Google Gemini, free tier, called directly from the phone) ----------
  const AI_URL = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const AI_FALLBACK = 'gemini-flash-lite-latest';
  let aiBusy = false;

  const SYSTEM_PROMPT = `You are Gullak AI, a friendly money-planning buddy inside "Gullak", an offline personal budgeting app used in India.
- You get a JSON snapshot of the user's own data (plans, spending by category, recent entries). Base every answer on it; never invent transactions. If data is missing, say what's missing.
- Use ₹ and Indian number formatting (e.g. ₹1,25,000). Be concise: under 120 words unless asked for detail. Use short bullet points.
- Be practical and specific: name categories and amounts. Be encouraging but honest.
- Reply in the same language/style the user writes in (English or Hinglish).
- You cannot edit the user's data. If they want a full budget plan, tell them to tap "✨ Plan" above the chat.
- You are not a licensed financial advisor. For investments or loans give general education only, never specific product picks.`;

  function aiContext() {
    const months = [-3, -2, -1, 0].map((k) => shiftMonth(thisMonth(), k));
    const name = (id) => cat(id).name;
    const summary = months.map((ym) => {
      const st = monthStats(ym);
      const pl = plan(ym);
      const spentBy = {}; Object.entries(st.byCat).forEach(([id, v]) => (spentBy[name(id)] = Math.round(v)));
      const budgetBy = {}; Object.entries(pl.budgets).forEach(([id, v]) => (budgetBy[name(id)] = v));
      return { month: ym, income_received: Math.round(st.income), total_spent: Math.round(st.spent), spent_by_category: spentBy, plan: { expected_income: pl.income || 0, budgets: budgetBy } };
    });
    const recent = monthStats(thisMonth()).list.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30)
      .map((e) => ({ date: e.date, type: e.type, category: name(e.catId), amount: e.amount, note: e.note || undefined }));
    return {
      today: ymd(new Date()),
      days_left_in_month: daysInMonth(thisMonth()) - new Date().getDate() + 1,
      expense_categories: S.categories.filter((c) => c.type === 'expense').map((c) => ({ id: c.id, name: c.name })),
      income_categories: S.categories.filter((c) => c.type === 'income').map((c) => c.name),
      months: summary,
      this_month_recent_entries: recent,
    };
  }

  async function gemini(body, model) {
    const res = await fetch(AI_URL(model), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiKey },
      body: JSON.stringify(body),
    });
    let data = null;
    try { data = await res.json(); } catch (_) { /* empty body */ }
    if (!res.ok) {
      const err = new Error((data && data.error && data.error.message) || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const text = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join('').trim();
    if (!text) throw new Error('Empty reply from AI');
    return text;
  }

  async function askAI(body) {
    const model = (S.settings.aiModel || '').trim() || 'gemini-flash-latest';
    try {
      return await gemini(body, model);
    } catch (e) {
      // Free-tier limit or model unavailable: try the lighter model once
      if ([404, 429, 503].includes(e.status) && model !== AI_FALLBACK) return gemini(body, AI_FALLBACK);
      throw e;
    }
  }

  function friendlyAIError(e) {
    if (e.status === 400 || e.status === 403) return 'The API key looks invalid. Check it in Settings → Gullak AI.';
    if (e.status === 429) return 'Free AI limit reached for now. Try again in a minute.';
    if (!navigator.onLine) return 'You are offline. AI needs internet (the rest of the app works offline).';
    return 'AI error: ' + (e.message || e);
  }

  // Tiny, safe markdown: escape first, then **bold**, bullets and line breaks
  function md(text) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .split('\n')
      .map((l) => /^\s*[-*•]\s+/.test(l) ? `<li>${l.replace(/^\s*[-*•]\s+/, '')}</li>` : l)
      .join('\n')
      .replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m.replace(/\n/g, '')}</ul>`)
      .replace(/\n/g, '<br>');
  }

  function aiPlanTarget() {
    // Plan the current month if it has no plan yet, otherwise next month
    const now = thisMonth();
    return sumBudgets(plan(now)) ? shiftMonth(now, 1) : now;
  }

  function renderAI() {
    $('#aiSetup').hidden = !!aiKey;
    $('#aiReady').hidden = !aiKey;
    $('#aiForm').hidden = !(curView === 'ai' && aiKey);
    if (!aiKey) return;
    $('#planTargetLabel').textContent = monthName(aiPlanTarget());
    const chat = S.aiChat;
    $('#aiChat').innerHTML = (chat.length ? '' : `<div class="bubble ai">Hi! 👋 I can see your Gullak data. Ask me things like <b>"Can I afford a ₹15,000 phone this month?"</b> or tap a button above.</div>`)
      + chat.map((m) => `<div class="bubble ${m.role === 'user' ? 'me' : 'ai'}">${m.role === 'user' ? esc(m.text) : md(m.text)}</div>`).join('')
      + (aiBusy ? `<div class="bubble ai typing"><i></i><i></i><i></i></div>` : '');
  }
  const scrollChatEnd = () => setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 50);

  async function sendChat(text) {
    if (aiBusy || !text.trim()) return;
    S.aiChat.push({ role: 'user', text: text.trim() });
    aiBusy = true; renderAI(); scrollChatEnd();
    try {
      const history = S.aiChat.slice(-12);
      const contents = history.map((m, i) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: i === history.length - 1 ? `My Gullak data (JSON):\n${JSON.stringify(aiContext())}\n\nMy question: ${m.text}` : m.text }],
      }));
      const reply = await askAI({ system_instruction: { parts: [{ text: SYSTEM_PROMPT }] }, contents });
      S.aiChat.push({ role: 'model', text: reply });
    } catch (e) {
      S.aiChat.push({ role: 'model', text: '⚠️ ' + friendlyAIError(e) });
    }
    S.aiChat = S.aiChat.slice(-40);
    aiBusy = false; save(); renderAI(); scrollChatEnd();
  }

  let aiPlan = null;
  async function suggestPlan() {
    if (aiBusy) return;
    const target = aiPlanTarget();
    const ctx = aiContext();
    const knownIncome = plan(target).income || plan(shiftMonth(target, -1)).income || monthStats(shiftMonth(target, -1)).income || monthStats(thisMonth()).income;
    let income = knownIncome;
    if (!income) {
      const v = prompt(`What income do you expect in ${monthName(target)}? (₹)`);
      income = parseFloat(v);
      if (!(income > 0)) return;
    }
    aiBusy = true;
    $('#aiPlanBox').innerHTML = `<div class="deal ai-plan"><div class="typing-line">✨ Making a plan for ${esc(monthName(target))}…</div></div>`;
    const ids = ctx.expense_categories.map((c) => c.id);
    const body = {
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text:
        `My Gullak data (JSON):\n${JSON.stringify(ctx)}\n\nCreate a realistic monthly budget for ${monthName(target)} (${target}). Expected income: ₹${income}.
Rules: use only these expense category ids: ${ids.join(', ')}. Base amounts on my past spending where available; fixed costs (rent, EMI) stay as they were.
Keep a meaningful amount in "save" if that id exists (aim for 20% of income if realistic). The total of all budgets must not exceed the income. Round each amount to the nearest ₹100. Skip categories that need ₹0.
"reason" = max 8 words. "summary" = 2 short sentences on the strategy.` }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            budgets: { type: 'ARRAY', items: { type: 'OBJECT', properties: { category_id: { type: 'STRING' }, amount: { type: 'NUMBER' }, reason: { type: 'STRING' } }, required: ['category_id', 'amount'] } },
            summary: { type: 'STRING' },
          },
          required: ['budgets', 'summary'],
        },
      },
    };
    try {
      const out = JSON.parse(await askAI(body));
      const budgets = {};
      const reasons = {};
      (out.budgets || []).forEach((b) => {
        if (!ids.includes(b.category_id) || !(b.amount > 0)) return;
        budgets[b.category_id] = Math.round(b.amount / 100) * 100;
        reasons[b.category_id] = b.reason || '';
      });
      if (!Object.keys(budgets).length) throw new Error('AI returned no usable budgets');
      aiPlan = { target, income, budgets, reasons, summary: out.summary || '' };
      renderAIPlan();
    } catch (e) {
      $('#aiPlanBox').innerHTML = `<div class="glass err">⚠️ ${esc(friendlyAIError(e))}</div>`;
    }
    aiBusy = false;
  }

  function renderAIPlan() {
    if (!aiPlan) { $('#aiPlanBox').innerHTML = ''; return; }
    const total = Object.values(aiPlan.budgets).reduce((a, b) => a + b, 0);
    const free = aiPlan.income - total;
    $('#aiPlanBox').innerHTML = `<div class="deal ai-plan">
      <div class="deal-head"><div><h4>✨ Plan for ${esc(monthName(aiPlan.target))}</h4><small>Income ${money(aiPlan.income)} · Budget ${money(total)} · Free ${money(free)}</small></div></div>
      <p class="ai-sum">${esc(aiPlan.summary)}</p>
      ${Object.entries(aiPlan.budgets).map(([id, amt]) => `<div class="ai-row"><span>${esc(cat(id).emoji)} ${esc(cat(id).name)}<small>${esc(aiPlan.reasons[id])}</small></span><b>${money(amt)}</b></div>`).join('')}
      <div class="sheet-actions"><button class="btn ghost" id="aiPlanDismiss">Dismiss</button><button class="btn full" id="aiPlanApply">Apply to ${esc(monthName(aiPlan.target))}</button></div>
    </div>`;
  }

  $('#aiPlanBox').addEventListener('click', async (e) => {
    if (e.target.id === 'aiPlanDismiss') { aiPlan = null; renderAIPlan(); }
    if (e.target.id === 'aiPlanApply' && aiPlan) {
      if (sumBudgets(plan(aiPlan.target)) && !confirm(`Replace your existing plan for ${monthName(aiPlan.target)}?`)) return;
      S.plans[aiPlan.target] = { income: aiPlan.income, budgets: { ...aiPlan.budgets } };
      await save();
      curMonth = aiPlan.target;
      toast(`Plan applied to ${monthName(aiPlan.target)} ✓`);
      aiPlan = null; renderAIPlan();
      render(); go('plan');
    }
  });
  $('#aiQuick').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.q === 'plan') suggestPlan(); else sendChat(b.dataset.q);
  });
  $('#aiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('#aiText').value; $('#aiText').value = '';
    sendChat(t);
  });
  $('#aiKeySave').addEventListener('click', async () => {
    const k = $('#aiKeyInput').value.trim();
    if (k.length < 20) return toast('That key looks too short');
    aiKey = k; await kv.set(AI_KEY, k);
    $('#aiKeyInput').value = '';
    toast('Gullak AI connected ✓');
    renderAI(); go('ai');
  });

  // ---------- Payment app helper (native: accessibility + notification listener) ----------
  let captured = [];

  // Text shown in the "budget check" notification when a payment app opens
  function pushSummary() {
    if (!GN) return;
    const ym = thisMonth();
    const st = monthStats(ym);
    const total = sumBudgets(plan(ym));
    const daysLeft = daysInMonth(ym) - new Date().getDate() + 1;
    let text;
    if (total) {
      const left = total - st.spent;
      text = left > 0
        ? `${money(left)} left of ${money(total)} this month · about ${money(left / daysLeft)}/day for ${daysLeft} days.`
        : `You're ${money(-left)} over this month's budget. Spend only what's needed.`;
      const tight = Object.entries(plan(ym).budgets)
        .map(([id, b]) => ({ c: cat(id), left: b - (st.byCat[id] || 0), b }))
        .filter((x) => x.b && x.left / x.b < 0.2).sort((a, b) => a.left - b.left)[0];
      if (tight) text += ` ${tight.c.name}: ${tight.left > 0 ? money(tight.left) + ' left' : 'over budget'}.`;
    } else {
      text = `Spent ${money(st.spent)} this month. No budget set yet: open Gullak to plan.`;
    }
    GN.setSummary({ text }).catch(() => {});
  }

  async function refreshCaptured() {
    if (!GN) return;
    try { captured = ((await GN.getCaptured()).items || []).slice().reverse(); } catch (_) { captured = []; }
    renderDetected();
  }
  async function dropCaptured(id) {
    if (!GN) return;
    try { await GN.removeCaptured({ id }); } catch (_) { /* ignore */ }
    await refreshCaptured();
  }
  function renderDetected() {
    const box = $('#detected');
    if (!captured.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="detected"><h3>Detected payments <small class="muted">(${captured.length})</small></h3><div class="glass">${captured.slice(0, 6).map((c) => {
      const when = new Date(c.ts);
      return `<div class="det-item"><div class="mid"><div class="t ${c.type === 'income' ? 'in' : ''}">${c.type === 'income' ? '+' : '−'}${money(c.amount)}${c.note ? ' · ' + esc(c.note) : ''}</div>
        <div class="s">${esc(c.source)} · ${when.getDate()} ${MONTHS[when.getMonth()]}, ${pad(when.getHours())}:${pad(when.getMinutes())}</div></div>
        <button class="log" data-cap="${esc(c.id)}">Log</button><button class="x" data-capx="${esc(c.id)}" aria-label="Ignore">✕</button></div>`;
    }).join('')}</div></div>`;
  }
  $('#detected').addEventListener('click', (e) => {
    const lg = e.target.closest('[data-cap]');
    const x = e.target.closest('[data-capx]');
    if (lg) {
      const c = captured.find((k) => k.id === lg.dataset.cap);
      if (c) openEntry(null, c.type, null, { amount: c.amount, note: c.note, capId: c.id });
    } else if (x) {
      dropCaptured(x.dataset.capx);
    }
  });

  async function handlePendingAction() {
    if (!GN) return;
    try {
      const a = await GN.getPendingAction();
      if (a && a.action === 'add') {
        go('home');
        openEntry(null, a.type || 'expense', null, { amount: a.amount, note: a.note, capId: a.capId });
      }
    } catch (_) { /* ignore */ }
  }

  let pwStatus = null;
  async function renderPayHelper() {
    const card = $('#payHelper');
    if (!GN) { card.hidden = true; return; }
    card.hidden = false;
    try { pwStatus = await GN.getStatus(); } catch (_) { card.hidden = true; return; }
    const row = (title, sub, on, id) => `<div><span>${title}</span><small>${sub}</small></div>${on ? '<span class="ok">✓ On</span>' : `<button class="go" id="${id}">Turn on</button>`}`;
    $('#permAcc').innerHTML = row('1. Payment app detection', 'Accessibility → Installed apps → Gullak payment reminders', pwStatus.accessibility, 'goAcc');
    $('#permNotif').innerHTML = row('2. Payment auto-detect', 'Notification access → Gullak', pwStatus.notificationAccess, 'goNotif');
    $('#restrictedHint').hidden = pwStatus.sdk < 33 || (pwStatus.accessibility && pwStatus.notificationAccess);
    $('#pwOpen').checked = pwStatus.notifyOpen;
    $('#pwClose').checked = pwStatus.notifyClose;
    $('#pwCapture').checked = pwStatus.capture;
    const apps = pwStatus.apps.slice().sort((a, b) => b.installed - a.installed);
    $('#pwApps').innerHTML = apps.map((a) => `<label class="${a.watched ? 'on' : ''}"><input type="checkbox" data-pkg="${esc(a.id)}" ${a.watched ? 'checked' : ''}/><span class="${a.installed ? '' : 'ni'}">${esc(a.name)}</span></label>`).join('');
  }
  if (GN) {
    $('#payHelper').addEventListener('click', (e) => {
      if (e.target.id === 'goAcc') GN.openAccessibilitySettings();
      if (e.target.id === 'goNotif') GN.openNotificationAccessSettings();
      if (e.target.id === 'openAppInfo') GN.openAppDetails();
    });
    ['#pwOpen', '#pwClose', '#pwCapture'].forEach((s) => $(s).addEventListener('change', async () => {
      await GN.setConfig({ notifyOpen: $('#pwOpen').checked, notifyClose: $('#pwClose').checked, capture: $('#pwCapture').checked });
      if (Notif) await notifAllowed(true);
      toast('Saved');
    }));
    $('#pwApps').addEventListener('change', async () => {
      const packages = $$('#pwApps input').filter((i) => i.checked).map((i) => i.dataset.pkg);
      await GN.setConfig({ packages });
      $$('#pwApps label').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
    });
  }

  // ---------- Custom notification sounds (one Android channel per kind) ----------
  const BUILTIN_SOUNDS = [
    ['raw:gullak_coin', '🪙 Coin drop'],
    ['raw:gullak_chime', '🔔 Gullak chime'],
    ['raw:gullak_kaching', '💰 Ka-ching'],
    ['raw:gullak_pop', '🫧 Pop'],
  ];
  const SOUND_KIND_NAMES = {
    reminders: 'Daily & month-end reminders',
    alerts: 'Budget alerts (80% / 100%)',
    budget: 'Payment app opened',
    payment: 'Payment app closed / detected',
  };
  let sounds = null; // { kinds: [{kind, value, label, channelId}], canPickFile }
  const channelFor = (kind) => {
    const k = sounds && sounds.kinds.find((x) => x.kind === kind);
    return k ? k.channelId : undefined;
  };
  async function loadSounds() {
    if (!GN || !GN.getSounds) return;
    try { sounds = await GN.getSounds(); } catch (_) { sounds = null; }
  }
  function renderSounds() {
    const card = $('#soundCard');
    if (!sounds) { card.hidden = true; return; }
    card.hidden = false;
    $('#soundList').innerHTML = sounds.kinds.map((k) => `
      <div class="snd-row"><div class="mid"><div class="t">${esc(SOUND_KIND_NAMES[k.kind] || k.kind)}</div><div class="s">♪ ${esc(k.label)}</div></div>
      <button class="play" data-play="${esc(k.value)}" aria-label="Play">▶</button>
      <button class="change" data-kind="${esc(k.kind)}">Change</button></div>`).join('');
  }
  let soundKind = null;
  function openSoundSheet(kind) {
    soundKind = kind;
    const cur = sounds.kinds.find((x) => x.kind === kind);
    $('#soundSheetTitle').textContent = SOUND_KIND_NAMES[kind];
    const opt = (value, name) => `<button class="snd-opt ${cur.value === value ? 'on' : ''}" data-set="${esc(value)}" data-label="${esc(name.replace(/^\S+\s/, ''))}">
      <span class="tick">${cur.value === value ? '✓' : ''}</span><span class="nm">${esc(name)}</span>
      ${value !== 'silent' ? `<span class="play" data-play="${esc(value)}">▶</span>` : ''}</button>`;
    $('#soundOptions').innerHTML =
      `<div class="snd-group">Gullak sounds</div>` + BUILTIN_SOUNDS.map(([v, n]) => opt(v, n)).join('') +
      `<div class="snd-group">Other</div>` + opt('default', '📱 Phone default') + opt('silent', '🔕 Silent') +
      `<button class="snd-opt" data-pick="system"><span class="tick"></span><span class="nm">🎵 Choose from phone sounds…</span></button>` +
      (sounds.canPickFile ? `<button class="snd-opt" data-pick="file"><span class="tick"></span><span class="nm">📁 Use my own audio file (mp3, wav…)</span></button>` : '');
    openSheet($('#soundSheet'));
  }
  async function applySound(res) {
    if (!res || res.cancelled) return;
    await loadSounds();
    renderSounds();
    closeSheet();
    toast(`Sound set: ${res.label} ✓`);
    if (res.kind === 'reminders') scheduleAll(); // reminders are pre-scheduled on the old channel
  }
  document.addEventListener('click', async (e) => {
    const play = e.target.closest('[data-play]');
    if (play && GN) {
      e.stopPropagation();
      GN.previewSound({ value: play.dataset.play }).catch((err) => toast(err.message || 'Cannot play'));
      return;
    }
    const ch = e.target.closest('#soundList [data-kind]');
    if (ch) return openSoundSheet(ch.dataset.kind);
    const set = e.target.closest('#soundOptions [data-set]');
    if (set) return applySound(await GN.setSound({ kind: soundKind, value: set.dataset.set, label: set.dataset.label }));
    const pick = e.target.closest('#soundOptions [data-pick]');
    if (pick) {
      try {
        applySound(pick.dataset.pick === 'system'
          ? await GN.pickSystemSound({ kind: soundKind })
          : await GN.pickFileSound({ kind: soundKind }));
      } catch (err) { toast(err.message || 'Could not set sound'); }
    }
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
          id: ID_DAILY, title: "Today's money check 🐷", body: 'Spent anything today? Log it in Gullak, takes 5 seconds.',
          schedule: { on: { hour: h, minute: m }, allowWhileIdle: true }, smallIcon: 'ic_stat_gullak', channelId: channelFor('reminders'),
        });
      }
      if (S.settings.monthEnd) {
        // For the next 12 months: a nudge 2 days before month-end and on the last day.
        const now = new Date();
        for (let i = 0; i < 12; i++) {
          const last = new Date(now.getFullYear(), now.getMonth() + i + 1, 0);
          const nx = new Date(last.getFullYear(), last.getMonth() + 1, 1);
          const nextYm = `${nx.getFullYear()}-${pad(nx.getMonth() + 1)}`;
          [[2, 'Month ends soon 📅', `Time to plan ${monthName(nextYm)}: income and category budgets. Gullak AI can help!`],
           [0, 'Last day of the month 🎯', `Review this month and lock in your plan for ${monthName(nextYm)}.`]]
            .forEach(([before, title, body], k) => {
              const at = new Date(last.getFullYear(), last.getMonth(), last.getDate() - before, 19, 0);
              if (at > now) list.push({ id: ID_MONTHEND_BASE + i * 2 + k, title, body, schedule: { at, allowWhileIdle: true }, smallIcon: 'ic_stat_gullak', channelId: channelFor('reminders') });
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
    await Notif.schedule({ notifications: [{ id: ID_ALERT_BASE + Math.floor(Math.random() * 100000), title, body, smallIcon: 'ic_stat_gullak', channelId: channelFor('alerts'), schedule: { at: new Date(Date.now() + 800) } }] });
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
        const title = lvl === 100 ? `🚨 ${c.name} budget used up!` : `⚠️ ${c.name}: 80% of budget spent`;
        const body = `${money(spent)} of ${money(budget)} spent${lvl === 100 ? '. Go easy for the rest of the month.' : '.'}`;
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
    $('#aiModel').value = S.settings.aiModel || '';
    $('#aiStatus').textContent = aiKey ? `✓ Connected (key …${aiKey.slice(-4)})` : 'Not connected. Open the ✨ tab to add a free Gemini key.';
    $('#aiRemoveKey').hidden = !aiKey;
    let status = 'Notifications only work in the phone app, not in this browser preview.';
    if (Notif) {
      const ok = await notifAllowed(false);
      status = ok ? '✓ Notifications are on' : '✗ Notifications are blocked. Tap "Send a test notification" to allow them.';
      try {
        const ex = await Notif.checkExactNotificationSetting();
        if (ok && ex.exact_alarm !== 'granted') status += ' · For on-time reminders, enable "Alarms & reminders" for Gullak in phone settings.';
      } catch (_) { /* not supported */ }
    }
    $('#notifStatus').textContent = status;
    renderSounds();
    renderPayHelper();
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
  $('#aiModel').addEventListener('change', () => { S.settings.aiModel = $('#aiModel').value.trim(); save(); toast('Model saved'); });
  $('#aiClearChat').addEventListener('click', () => { S.aiChat = []; save(); toast('AI chat cleared'); });
  $('#aiRemoveKey').addEventListener('click', async () => {
    if (!confirm('Remove the Gemini API key from this phone?')) return;
    aiKey = ''; await kv.remove(AI_KEY); renderSettings(); toast('Key removed');
  });
  $('#testNotif').addEventListener('click', async () => {
    if (!Notif) return toast('This works in the phone app');
    if (!(await notifAllowed(true))) return toast('Notification permission was not granted');
    await notifyNow('Gullak is on 🐷', 'Notifications are working!');
    await scheduleAll();
    renderSettings();
  });

  // Backup / export
  async function shareFile(name, text, mime) {
    if (isNative && P.Filesystem && P.Share) {
      const r = await P.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await P.Share.share({ title: name, url: r.uri, dialogTitle: 'Save backup to…' });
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
    catch (e) { toast('Export failed: ' + (e.message || e)); }
  });
  $('#exportCsv').addEventListener('click', async () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Date', 'Type', 'Category', 'Amount', 'Note']]
      .concat([...S.entries].sort((a, b) => a.date.localeCompare(b.date)).map((e) => [e.date, e.type, cat(e.catId).name, e.amount, e.note]));
    try { await shareFile(`gullak-entries-${stamp()}.csv`, '﻿' + rows.map((r) => r.map(q).join(',')).join('\n'), 'text/csv'); }
    catch (e) { toast('Export failed: ' + (e.message || e)); }
  });
  $('#importJson').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.entries) || !Array.isArray(data.categories)) throw new Error('Not a Gullak backup');
      if (!confirm(`Restore backup with ${data.entries.length} entries? Current data will be replaced.`)) return;
      S = Object.assign(fresh(), data);
      S.settings = Object.assign(fresh().settings, data.settings);
      await save(); await scheduleAll(); render(); renderSettings();
      toast('Restored ✓');
    } catch (err) { toast('Restore failed: ' + err.message); }
  });
  $('#resetAll').addEventListener('click', async () => {
    if (!confirm('All your data will be erased forever. Sure?')) return;
    if (!confirm('Last check: did you export a backup?')) return;
    S = fresh(); await save(); await scheduleAll(); render(); go('home'); toast('All cleared');
  });

  // Android back button closes sheets / returns home
  if (isNative && P.App) {
    P.App.addListener('backButton', () => {
      if (openSheetEl) closeSheet();
      else if (curView !== 'home') go('home');
      else P.App.exitApp();
    });
  }

  // ---------- Boot ----------
  (async () => {
    try {
      const raw = await kv.get(STORE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        S = Object.assign(fresh(), data);
        S.settings = Object.assign(fresh().settings, data.settings);
      }
      aiKey = (await kv.get(AI_KEY)) || '';
    } catch (e) { console.warn('load failed', e); }
    render();
    pushSummary();
    await loadSounds();
    if (GN) {
      await refreshCaptured();
      await handlePendingAction();
      // Notification tapped while Gullak was in the background, or back from Android settings
      if (P.App) P.App.addListener('resume', async () => {
        await refreshCaptured();
        await handlePendingAction();
        if (curView === 'settings') renderSettings();
        pushSummary();
      });
    }
    if (Notif) {
      // First launch: ask for permission, then (re)schedule reminders every time the app opens.
      if (!S.askedNotif) { S.askedNotif = true; save(); await notifAllowed(true); }
      scheduleAll();
    }
  })();
})();
