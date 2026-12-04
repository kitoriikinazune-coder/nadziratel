'use strict';
/* =====================================================================
   Надзиратель — этап 1: планировщик-очередь.
   Данные хранятся в браузере (localStorage) под ключом nadz.v1.
   Резервная копия — Настройки → «Скачать копию данных».
   ===================================================================== */

const KEY = 'nadz.v1';
const DAY_START_HOUR = 5; // день начинается в 5:00 — ночь до 5 утра ещё «вчера»

/* ---------- утилиты ---------- */
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayKey = (t = Date.now()) => keyOf(new Date(t - DAY_START_HOUR * 3600e3));
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
const diffDays = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 864e5);
const weekKey = k => addDays(k, -((parseKey(k).getDay() + 6) % 7));
const monthKey = k => k.slice(0, 7);
const round5 = x => Math.round(x / 5) * 5;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const uid = () => Math.random().toString(36).slice(2, 9);
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Ссылки «pc:папка/путь» открываются в своей программе через сервер на ПК.
const md = s => esc(s).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, t, u) => {
  if (u.startsWith('pc:')) { const [root, ...rest] = u.slice(3).split('/'); return `<a href="#" class="pclink" data-act="openpc" data-root="${root}" data-path="${rest.join('/')}">${t} ⧉</a>`; }
  return `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
});
const ON_PC = ['localhost', '127.0.0.1'].includes(location.hostname);
const fmtMin = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
const fmtClock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600); const m = Math.floor(s % 3600 / 60); return (h ? h + ':' + pad(m) : pad(m)) + ':' + pad(s % 60); };
const nowMin = () => { const d = new Date(); let m = d.getHours() * 60 + d.getMinutes(); if (d.getHours() < DAY_START_HOUR) m += 1440; return m; };
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const dateRu = k => { const d = parseKey(k); return `${d.getDate()}.${pad(d.getMonth() + 1)}`; };

/* ---------- состояние ---------- */
function freshState() {
  return {
    v: 1, start: dayKey(), lastActive: null,
    settings: { tone: 'friend', block: 25, threshold: 70, theme: 'glacier', bedStart: 1530, bedGoal: 1395, shiftEvery: 4, adultOptIn: false, subEn: 0, subJa: 0 },
    dirs: { en: { goal: 60, cur: 30 }, ja: { goal: 40, cur: 20 }, draw: { goal: 90, cur: 45 }, sport: { goal: 40, cur: 20 }, soroban: { goal: 5, cur: 5 }, base: { goal: 7, cur: 7 }, home: { goal: 0, cur: 0 }, life: { goal: 15, cur: 15 } },
    xp: { en: 0, ja: 0, draw: 0, sport: 0, soroban: 0, base: 0, home: 0, life: 0 },
    kana: { h: 0, k: 0 },
    counters: { copies: 0, sport: 0, pocket: 0, recipes: 0, notes: 0, reflections: 0, watch: 0 },
    frost: 0, frostTotal: 0,
    wish: [], ach: {}, themes: ['glacier'],
    days: {}, tests: { comp: [], sport: [] }, reflections: [], dayOffs: {},
    lastDrawTest: null, lastAdhd: null, run: null,
  };
}
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return Object.assign(freshState(), JSON.parse(raw)); } catch (e) { /* приватный режим и т.п. */ }
  return freshState();
}
let S = load();
/* Старые сохранения: добавляем направления, появившиеся позже. */
S.dirs.life = S.dirs.life || { goal: 15, cur: 15 };
if (S.xp.life === undefined) S.xp.life = 0;
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); backupSoon(); } catch (e) { /* без хранилища — работаем в памяти */ } }
// Копія прогресу у файл на ПК (E:\Nadziratel\backup) — не частіше ніж раз на 10 хв. Її забирає щоденний бекап.
let backupAt = 0;
function backupSoon() {
  if (!['localhost', '127.0.0.1'].includes(location.hostname) || inTrial() || Date.now() - backupAt < 10 * 60e3) return;
  backupAt = Date.now();
  setTimeout(() => { try { fetch('/backup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nadz': '1' }, body: localStorage.getItem(KEY) || '{}' }).catch(() => {}); } catch (e) { /* нет */ } }, 3000);
}

/* Новые настройки (у старых сохранений их нет — подставляем значения по умолчанию). */
const calmCfg = () => (S.settings.calm = S.settings.calm || { en: true, ja: true, draw: false, min: 15 });
const zoneCfg = () => (S.settings.zones = S.settings.zones || { mEnd: 12 * 60, eStart: 18 * 60 });
const rainVol = () => S.settings.rainVol ?? 0.25;

/* Пробный режим: настоящие данные откладываются в сторону и возвращаются при выходе. */
const TRIAL_KEY = 'nadz.trial.backup';
const inTrial = () => { try { return localStorage.getItem(TRIAL_KEY) !== null; } catch (e) { return false; } };

/* Мягкие зоны дня: 0 — утро, 1 — день, 2 — вечер. Без дедлайнов: пропущенное утро не сгорает. */
const ZONES_RU = ['Утро', 'День', 'Вечер'];
const DIR_ZONE = { en: 0, soroban: 0, ja: 1, sport: 1, base: 1, life: 1, draw: 2 };
const HOME_ZONE = { skinAM: 0, machines: 1, cook: 1, recipe: 1, job: 1, tidy: 2, zone: 2, skinPM: 2 };
function zoneOf(t) {
  if (t.dir === 'home') return HOME_ZONE[t.home] ?? 1;
  if (t.tpl === 'return' || t.tpl === 'calm') return 0;
  return DIR_ZONE[t.dir] ?? 1;
}
function zoneNow() { const z = zoneCfg(); const m = nowMin(); return m < z.mEnd ? 0 : m < z.eStart ? 1 : 2; }

let tab = 'now';
let showPlan = false;
let planOpenedAt = 0;
let lastInteract = Date.now();
let idleShown = false;
let checkinShown = false;

/* ---------- день ---------- */
function today() {
  const k = dayKey();
  if (!S.days[k]) {
    const prevKeys = Object.keys(S.days).filter(x => x < k).sort();
    const prev = prevKeys.length ? prevKeys[prevKeys.length - 1] : null;
    // Пропущенное вчера тихо уменьшает нагрузку (−20%), но нигде не показывается как «долг».
    if (prev && diffDays(prev, k) === 1) {
      const pd = S.days[prev];
      if (pd.checked && !pd.special) {
        for (const dir of ACTIVE_STUDY.concat('sport')) {
          const ts = pd.tasks.filter(t => t.dir === dir);
          if (ts.length && ts.every(t => !t.st)) adapt(dir, -0.2);
        }
      }
    }
    const gap = S.lastActive ? diffDays(S.lastActive, k) : 0;
    S.days[k] = { checked: false, energy: null, mode: 'medium', special: null, tasks: [], pocket: [], watch: [], note: null, variant: {}, gap, thinkSec: 0, quests: {} };
    save();
  }
  return S.days[k];
}
const dayN = (k = dayKey()) => Math.max(0, diffDays(S.start, k));

function adapt(dir, f) {
  const D = S.dirs[dir]; if (!DIRS[dir].adaptive) return;
  D.cur = clamp(round5(D.cur * (1 + f)), 10, D.goal);
}

function minutesFor(dir, day) {
  const D = S.dirs[dir];
  if (!DIRS[dir].adaptive) return D.cur;
  if (day.special === 'hard') return 10;
  if (day.mode === 'light') return Math.max(10, round5(D.cur * 0.5));
  if (day.mode === 'heavy') return Math.max(D.cur, D.goal);
  return D.cur;
}

function genTask(dir, day, key, extra = {}) {
  const d = parseKey(key);
  const ctx = {
    n: dayN(key), wd: d.getDay(), min: minutesFor(dir, day), kana: S.kana, variant: day.variant[dir] || 0,
    subEn: S.settings.subEn, subJa: S.settings.subJa, sportTested: S.tests.sport.length > 0,
    monthTest: S.lastDrawTest !== monthKey(key), kneeLight: !!extra.kneeLight, lifeDone: S.counters.life || 0,
    dmvTest: S.lastDmvTest !== weekKey(key), enTest: S.lastEnTest !== monthKey(key), jaIntro: S.counters.jaIntro || 0,
  };
  const g = GEN[dir](ctx);
  return {
    id: uid(), dir, tpl: g.tpl, title: g.title, micro: g.micro, steps: g.steps, why: g.why, japan: g.japan || null,
    min: g.tpl === 'sport-test' ? 20 : g.tpl === 'draw-test' ? 30 : g.tpl === 'en-test' ? 10 : ctx.min, w: DIRS[dir].weight, st: null, rate: null, spent: 0, step: 0,
    kanaNext: g.kanaNext || 0, kanaType: g.kanaType || null,
  };
}

function homeTask(h) {
  return { id: uid(), dir: 'home', tpl: 'home-' + h.key, title: h.title, micro: h.micro, steps: [`Привязка: ${h.anchor}`].concat(h.hint ? [h.hint] : []),
    why: 'Ты сам решил: дела назначены заранее, чтобы не ждать просьбы.', min: h.min, w: h.w || 0.5, st: null, rate: null, spent: 0, step: 0, home: h.key };
}

function buildTasks(key) {
  const day = S.days[key];
  const d = parseKey(key); const wd = d.getDay(); const week = Math.floor(dayN(key) / 7);
  const keep = day.tasks.filter(t => t.st || t.spent > 0);
  // Утренний уход не ставим, если день начали уже после 14:00.
  const late = nowMin() >= 14 * 60 && key === dayKey();
  const homes = homeTasks(wd, week).filter(x => !(late && x.key === 'skinAM')).map(homeTask);
  const posOf = {}; homeTasks(wd, week).forEach(x => { posOf['home-' + x.key] = x.pos; });
  const H = pos => homes.filter(h => posOf[h.tpl] === pos);
  let list = [];
  if (day.special === 'talk') {
    list = [
      { id: uid(), dir: 'draw', tpl: 'calm', title: 'Спокойное дело: рисуй что хочешь', micro: 'Открой Clip Studio или возьми бумагу.',
        steps: ['Рисуй что хочешь, без цели и без оценки', 'Или любое тихое дело: прогулка, душ, музыка'], why: 'После тяжёлого разговора ты приходишь в себя через рисование. Сегодня этого достаточно.',
        min: 15, w: 3, st: null, rate: null, spent: 0, step: 0 },
      ...H('end'),
    ];
  } else {
    if (day.gap >= 3) {
      list.push({ id: uid(), dir: 'draw', tpl: 'return', title: 'Возвращение: одно маленькое дело', micro: 'Выбери любое: один набросок, 5 слов или 5 минут растяжки.',
        steps: ['Только одно дело на 5 минут. Больше — по желанию'], why: 'Пропал на пару дней — это нормально. Возвращаемся с маленького шага.', min: 5, w: 1, st: null, rate: null, spent: 0, step: 0 });
    }
    list.push(...H('start'), genTask('en', day, key), genTask('soroban', day, key), genTask('ja', day, key), ...H('mid'), genTask('sport', day, key));
    if (wd >= 1 && wd <= 5) list.push(genTask('base', day, key));
    if (LIFE_DAYS.includes(wd)) list.push(genTask('life', day, key));
    list.push(...H('late'), genTask('draw', day, key), ...H('end'));
  }
  // уже начатые/сделанные задания сохраняем
  for (const k of keep) {
    const i = list.findIndex(t => t.tpl === k.tpl || (t.dir === k.dir && t.dir !== 'home'));
    if (i >= 0) list[i] = k; else list.push(k);
  }
  day.tasks = list;
  save();
}

/* ---------- процент, цепочка, порог ---------- */
const doneMin = day => Math.round(day.tasks.reduce((a, t) => a + t.spent, 0) / 60 + day.pocket.reduce((a, p) => a + p.min, 0) + day.watch.reduce((a, w) => a + w.min, 0) + (day.calm || []).reduce((a, c) => a + c.min, 0));
function pct(day) {
  if (!day || !day.tasks.length) return 0;
  let tot = 0, got = 0;
  for (const t of day.tasks) { tot += t.w; got += t.w * (t.st === 'done' ? 1 : t.st === 'partial' ? 0.5 : 0); }
  return clamp(Math.round(got / tot * 100 + Math.min(10, day.pocket.length * 2)), 0, 100);
}
function counted(day) {
  if (!day) return false;
  if (day.special === 'off') return true;
  if (day.special === 'hard' || day.special === 'talk') return doneMin(day) >= 10 || day.tasks.some(t => t.st);
  return pct(day) >= 40;
}
function streak() {
  let k = dayKey(); let n = 0;
  if (!counted(S.days[k])) k = addDays(k, -1);
  while (counted(S.days[k])) { n++; k = addDays(k, -1); }
  return n;
}
function threshold(day) { return day.special === 'hard' ? 40 : day.special === 'talk' ? 30 : S.settings.threshold; }
function unlockState(day) {
  if (day.special === 'off') return { cls: 'open', text: 'Выходной: без блокировок' };
  const p = pct(day); const thr = threshold(day);
  if (p >= thr) return { cls: 'open', text: 'Развлечения открыты до отбоя' };
  if (p >= Math.min(40, Math.round(thr * 0.6))) return { cls: 'limited', text: `Открыто на 30 мин · до свободы ${thr - p}%` };
  return { cls: 'closed', text: `Развлечения пока закрыты · порог ${thr}%` };
}
function bedtime(key = dayKey()) { const s = S.settings; return Math.max(s.bedGoal, s.bedStart - 15 * Math.floor(dayN(key) / s.shiftEvery)); }
// Следующее дело: сперва то, что подходит к текущей зоне (или осталось с прошлой),
// потом можно «заранее» из следующих зон, а отложенное «Потом» — в самом конце.
function nextTask(day) {
  const open = day.tasks.filter(t => !t.st); const z = zoneNow();
  return open.find(t => !t.later && zoneOf(t) <= z) || open.find(t => !t.later) || open[0];
}
const tone = () => TONES[S.settings.tone] || TONES.friend;
const dirMin = (day, dir) => day ? Math.round(day.tasks.filter(t => t.dir === dir).reduce((a, t) => a + t.spent, 0) / 60 + day.watch.filter(w => w.dir === dir).reduce((a, w) => a + w.min, 0)) : 0;

/* ---------- награды ---------- */
function giveFrost(n) { n = Math.round(n); S.frost += n; S.frostTotal += n; }
function unlock(id) {
  if (S.ach[id]) return;
  S.ach[id] = dayKey();
  const a = ACH.find(x => x.id === id);
  if (a) setTimeout(() => toast(`${a.icon} Новое достижение: <b>${esc(a.name)}</b>`), 900);
}
function checkAch() {
  const st = streak();
  if (st >= 3) unlock('streak3'); if (st >= 7) unlock('streak7'); if (st >= 14) unlock('streak14'); if (st >= 30) unlock('streak30');
  if (S.kana.h >= HIRA.length) unlock('hira'); if (S.kana.k >= KATA.length) unlock('kata');
  if (S.xp.en >= 60) unlock('en60'); if (S.xp.en >= 600) unlock('en600'); if (S.xp.ja >= 600) unlock('ja600'); if (S.xp.draw >= 600) unlock('draw600');
  if (S.counters.copies >= 1) unlock('copy1'); if (S.counters.copies >= 10) unlock('copy10');
  if (S.tests.sport.length) unlock('sport-test'); if (S.counters.sport >= 10) unlock('sport10');
  if (S.counters.pocket >= 10) unlock('pocket10'); if (S.counters.watch >= 1) unlock('watch');
  if (S.counters.reflections >= 1) unlock('reflect1'); if (S.counters.reflections >= 4) unlock('reflect4');
  if (S.counters.notes >= 7) unlock('note7'); if (S.counters.recipes >= 4) unlock('recipe4');
  if (S.tests.comp.length) unlock('comp1');
}
function quests(day) {
  const wk = weekKey(dayKey());
  const weekDays = Array.from({ length: 7 }, (_, i) => S.days[addDays(wk, i)]).filter(Boolean);
  const reflectedThisWeek = S.reflections.some(r => weekKey(r.date) === wk);
  return [
    { id: 'd-start', kind: 'день', name: 'Запуск: начать любое дело', reward: 5, ok: day.tasks.some(t => t.spent > 0 || t.st) },
    { id: 'd-three', kind: 'день', name: '3 дела из очереди', reward: 10, ok: day.tasks.filter(t => t.st).length >= 3 },
    { id: 'd-note', kind: 'день', name: 'Вечерняя отметка', reward: 5, ok: !!day.note },
    { id: 'w-five', kind: 'неделя', name: '5 засчитанных дней', reward: 30, ok: weekDays.filter(counted).length >= 5, week: true },
    { id: 'w-reflect', kind: 'неделя', name: 'Рефлексия недели', reward: 20, ok: reflectedThisWeek, week: true },
  ];
}
function payQuests() {
  const day = today(); const wk = weekKey(dayKey());
  S.weekQuests = S.weekQuests || {};
  for (const q of quests(day)) {
    if (!q.ok) continue;
    const bag = q.week ? (S.weekQuests[wk] = S.weekQuests[wk] || {}) : day.quests;
    if (!bag[q.id]) { bag[q.id] = 1; giveFrost(q.reward); setTimeout(() => toast(`Задание «${esc(q.name)}» · +${q.reward} ❄`), 1600); }
  }
}

/* ---------- звук и эффекты ---------- */
let actx = null;
function chime(times = 1) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    for (let r = 0; r < times; r++) {
      [880, 1318.5, 1760].forEach((f, i) => {
        const o = actx.createOscillator(); const g = actx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        const t0 = actx.currentTime + r * 1.2 + i * 0.18;
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.18, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.1);
        o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 1.2);
      });
    }
  } catch (e) { /* без звука */ }
}
/* Приятные звуки интерфейса: синтез прямо в браузере, без файлов.
   Звучат только на осмысленные действия; во время тишины — молчат. */
const sfxCfg = () => (S.settings.sfx = S.settings.sfx || { on: true, vol: 0.5 });
function tone_(f, t0, dur, { type = 'sine', gain = 0.2, to = null, attack = 0.005 } = {}) {
  const o = actx.createOscillator(); const g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0); if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const v = gain * sfxCfg().vol;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.05);
}
const SFX = {
  ok() { if (!sfxCfg().on || (S.run && S.run.kind === 'calm')) return false; try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); return true; } catch (e) { return false; } },
  click() { if (!this.ok()) return; const t = actx.currentTime; tone_(1900, t, 0.035, { type: 'triangle', gain: 0.09, to: 1200, attack: 0.002 }); },
  start() { if (!this.ok()) return; const t = actx.currentTime; [523, 659, 784].forEach((f, i) => tone_(f, t + i * 0.07, 0.22, { type: 'triangle', gain: 0.12 })); },
  done() { // льдинка о стекло
    if (!this.ok()) return; const t = actx.currentTime;
    [[1568, 0], [2093, 0.09], [2637, 0.18], [3136, 0.3]].forEach(([f, d]) => tone_(f, t + d, 0.9, { gain: 0.11 }));
    tone_(4186, t + 0.3, 0.5, { gain: 0.04 });
  },
  tick() { if (!this.ok()) return; tone_(2600 + Math.random() * 500, actx.currentTime, 0.03, { type: 'sine', gain: 0.05, attack: 0.001 }); },
  level() {
    if (!this.ok()) return; const t = actx.currentTime;
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone_(f, t + i * 0.09, 1.2, { type: 'triangle', gain: 0.1 }));
    [1047, 1319, 1568].forEach(f => tone_(f, t + 0.6, 1.6, { gain: 0.07 }));
  },
};
// Вибрация на телефоне (Android); на ПК просто ничего не делает.
const buzz = p => { try { if (sfxCfg().on && navigator.vibrate) navigator.vibrate(p); } catch (e) { /* нет */ } };
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Иней набегает по числу, с тихим «тик-тик». */
let shownFrost = null;
function frostChip() {
  const el = document.getElementById('chip-frost'); if (!el) return;
  if (shownFrost === null || calmMotion() || S.frost < shownFrost) { shownFrost = S.frost; el.textContent = '❄ ' + S.frost; return; }
  if (shownFrost === S.frost || frostChip.busy) return;
  frostChip.busy = true; el.classList.add('gain');
  const from = shownFrost, to = S.frost, steps = Math.min(12, to - from); let i = 0;
  const iv = setInterval(() => {
    i++; shownFrost = i >= steps ? to : Math.round(from + (to - from) * i / steps); el.textContent = '❄ ' + shownFrost; SFX.tick();
    if (i >= steps) { clearInterval(iv); frostChip.busy = false; el.classList.remove('gain'); if (shownFrost !== S.frost) frostChip(); }
  }, 70);
}

/* Новый уровень кристалла — отдельное окно с ожившей эмблемой. */
function levelUp(dir, L) {
  SFX.level(); buzz([30, 60, 30, 60, 80]);
  const tierUp = tierOf(L) !== tierOf(L - 1);
  setTimeout(() => (document.getElementById('toast').hidden = true, sheet(`<div class="lvup"><div class="lvup-em">${emblemSvg(dir, L)}</div>
    <h2>${DIRS[dir].name}: уровень ${L}</h2>
    <p class="small">${tierUp ? `Новая ступень — <b>${TIERS[tierOf(L)]}</b>. Эмблема выросла.` : 'Кристалл стал крепче. Это всё — твои минуты.'}</p>
    <button class="btn primary big" data-act="close">Дальше</button></div>`)), 2000);
}

function burst() {
  const c = document.getElementById('fx'); const ctx = c.getContext('2d');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio; ctx.scale(devicePixelRatio, devicePixelRatio);
  const cx = innerWidth / 2, cy = innerHeight * 0.4;
  const ps = Array.from({ length: 70 }, () => { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 6; return { x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, r: 2 + Math.random() * 4, rot: Math.random() * 6, life: 1 }; });
  const col = getComputedStyle(document.documentElement).getPropertyValue('--ice-lite').trim() || '#5fd6d2';
  clearTimeout(burst.t); burst.t = setTimeout(() => { for (const p of ps) p.life = 0; ctx.clearRect(0, 0, innerWidth, innerHeight); }, 2500);
  (function frame() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    let alive = false;
    for (const p of ps) {
      if (p.life <= 0) continue; alive = true;
      p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.vx *= 0.98; p.life -= 0.014; p.rot += 0.1;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = Math.max(0, p.life);
      ctx.lineWidth = 2; ctx.strokeStyle = '#111214'; ctx.beginPath();
      if (p.r > 4) { // искра
        const r = p.r * 2.4;
        ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * .15, -r * .15, r, 0); ctx.quadraticCurveTo(r * .15, r * .15, 0, r);
        ctx.quadraticCurveTo(-r * .15, r * .15, -r, 0); ctx.quadraticCurveTo(-r * .15, -r * .15, 0, -r);
        ctx.fillStyle = '#ece5d3';
      } else { // осколок льда
        const r = p.r * 2.2; ctx.moveTo(0, -r); ctx.lineTo(r * .45, 0); ctx.lineTo(0, r * .7); ctx.lineTo(-r * .45, 0); ctx.closePath();
        ctx.fillStyle = col;
      }
      ctx.fill(); ctx.stroke(); ctx.restore();
    }
    if (alive) requestAnimationFrame(frame); else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })();
}
// Один спокойный звук: остальные шипели. Громкость — ползунок рядом с кнопкой.
const RAIN_SRC = 'sounds/rain-window.ogg';
let rainOn = false;
function toggleRain() {
  const a = document.getElementById('rain');
  rainOn = !rainOn;
  if (!rainOn) { a.pause(); }
  else {
    a.src = RAIN_SRC; a.volume = rainVol();
    a.onerror = () => { rainOn = false; toast('Звуки дождя есть только в версии на ПК'); render(); };
    a.play().catch(() => {});
  }
  render();
}
const rainCtl = () => rainOn ? `<label class="rainvol"><span>☂ Громкость</span><input type="range" id="rain-vol" min="0.02" max="0.8" step="0.02" value="${rainVol()}"></label>` : '';

/* ---------- свой фон (в IndexedDB: файл может быть большим) ---------- */
const IDB = {
  open() { return new Promise((res, rej) => { const r = indexedDB.open('nadz', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async get(k) { try { const db = await this.open(); return await new Promise(res => { const q = db.transaction('files').objectStore('files').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; } },
  async set(k, v) { const db = await this.open(); return new Promise((res, rej) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); },
  async del(k) { try { const db = await this.open(); await new Promise(res => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').delete(k); tx.oncomplete = res; tx.onerror = res; }); } catch (e) { /* нет хранилища */ } },
};
const bgCfg = () => (S.settings.bg = S.settings.bg || { has: false, tint: 0.55, blur: 0 });
let bgUrl = null, bgIsVideo = false;
function bgVars() { const b = bgCfg(); document.body.style.setProperty('--bg-tint', b.tint); document.body.style.setProperty('--bg-blur', b.blur + 'px'); }
async function applyBg() {
  const b = bgCfg(); const el = document.getElementById('user-bg'); bgVars();
  const blob = b.has ? await IDB.get('bg') : null;
  if (bgUrl) { URL.revokeObjectURL(bgUrl); bgUrl = null; }
  if (!blob) { document.body.classList.remove('has-bg'); el.innerHTML = ''; el.style.backgroundImage = ''; if (tab === 'settings') render(); return; }
  bgUrl = URL.createObjectURL(blob); bgIsVideo = (blob.type || '').startsWith('video');
  if (bgIsVideo) { el.style.backgroundImage = ''; el.innerHTML = `<video src="${bgUrl}" autoplay muted loop playsinline></video>`; }
  else { el.innerHTML = ''; el.style.backgroundImage = `url("${bgUrl}")`; }
  document.body.classList.add('has-bg');
  if (tab === 'settings') render();
}
function bgCard() {
  const b = bgCfg();
  const prev = !b.has || !bgUrl ? 'Фон не выбран' : bgIsVideo ? `<video src="${bgUrl}" autoplay muted loop playsinline></video>` : '';
  return `<div class="card"><h3>Свой фон</h3>
    <p class="small muted">Картинка или видео (mp4/webm). Хранится только на этом устройстве. Видео из Wallpaper Engine обычно лежат в папке Steam\\steamapps\\workshop\\content\\431960.</p>
    <div class="bg-preview" style="${b.has && bgUrl && !bgIsVideo ? `background-image:url('${bgUrl}')` : ''}">${prev}</div>
    <div class="row" style="margin-top:10px"><label class="btn">Выбрать файл<input type="file" id="bg-file" accept="image/*,video/mp4,video/webm" hidden></label>
      ${b.has ? '<button class="btn ghost" data-act="bgdel">Убрать фон</button>' : ''}</div>
    ${b.has ? `<label class="field"><span>Тонировка цветом темы (чтобы текст читался)</span><input type="range" id="bg-tint" min="0" max="0.9" step="0.05" value="${b.tint}"></label>
      <label class="field"><span>Размытие</span><input type="range" id="bg-blur" min="0" max="12" step="1" value="${b.blur}"></label>` : ''}</div>`;
}

/* ---------- окна ---------- */
function sheet(html) { document.getElementById('sheet').innerHTML = html; document.getElementById('sheet-wrap').hidden = false; }
function closeSheet() { document.getElementById('sheet-wrap').hidden = true; document.getElementById('sheet').innerHTML = ''; }
let toastTimer = null;
function toast(html, ms = 3800) {
  const t = document.getElementById('toast'); t.innerHTML = html; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- таймер ---------- */
const elapsed = () => !S.run ? 0 : S.run.acc + (S.run.paused ? 0 : (Date.now() - S.run.start) / 1000);
function startRun(kind, opts) {
  if (S.run) return toast('Сначала заверши текущий таймер');
  S.run = { kind, start: Date.now(), acc: 0, paused: false, five: false, over: false, lastRemind: 0, ...opts };
  const day = today(); S.lastActive = dayKey();
  if (kind === 'task') { unlock('first-start'); SFX.start(); buzz(15); }
  save(); tab = 'now'; render();
}
function startTask(t) {
  const planned = Math.max(60, Math.min(t.min, t.dir === 'home' || t.min <= S.settings.block + 10 ? t.min : S.settings.block) * 60);
  startRun('task', { id: t.id, planned });
}
// Тишина 15 минут до и после — только для выбранных направлений; в мягком режиме не мешаем.
const needsCalm = (t, day) => !!calmCfg()[t.dir] && day.special !== 'talk' && day.special !== 'off';
// До задания — коротко войти в работу; после — ~10 мин тихого отдыха (по исследованиям это помогает памяти).
const calmMin = (day, phase = 'after') => phase === 'before' ? (day.special === 'hard' ? 2 : 3) : (day.special === 'hard' ? 5 : 10);

/* Волны: несколько учебных заданий подряд, потом перерыв — чтобы выученное улеглось. */
const WAVE_DIRS = ['en', 'ja', 'draw'];
const waveCfg = () => (S.settings.wave = S.settings.wave || { on: true, n: 2, min: 60 });
const waveOn = day => waveCfg().on && day.special !== 'off';
const breakMin = day => day.special === 'hard' || day.special === 'talk' ? Math.min(30, waveCfg().min) : waveCfg().min;
const onBreak = day => !!day.breakUntil && Date.now() < day.breakUntil;
function startBreak(day) {
  day.breakPending = false;
  if (!day.tasks.some(t => !t.st && WAVE_DIRS.includes(t.dir))) return; // учёба на сегодня кончилась — перерыв не нужен
  day.breakUntil = Date.now() + breakMin(day) * 60000; save();
}
function breakTick() {
  const day = S.days[dayKey()]; if (!day || !day.breakUntil) return;
  const left = day.breakUntil - Date.now();
  if (left > 0) { const el = document.getElementById('brk-left'); if (el) el.textContent = fmtClock(Math.ceil(left / 1000)); return; }
  day.breakUntil = null; save();
  chime(1); buzz([20, 40, 20]); toast('Перерыв закончился. Следующая волна — когда будешь готов.', 8000);
  if (!S.run && tab === 'now') render();
}
setInterval(breakTick, 1000);

/* ---------- Моноліт (этап 2): связь с блокировщиком на ПК ---------- */
let G = null;            // состояние блокировщика (null — не установлен или не на ПК)
let gSig = '', gSent = '', gSentAt = 0;
async function guardReq(body) {
  if (!ON_PC) return false;
  try { const r = await fetch('/guard', { method: 'POST', headers: { 'X-Nadz': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok; }
  catch (e) { return false; }
}
function guardStatus() {
  if (!ON_PC || inTrial()) return; // в пробном режиме порог не считается
  const day = S.days[dayKey()]; if (!day) return;
  const msg = { type: 'status', day: dayKey(), cls: unlockState(day).cls, pct: pct(day) };
  const sig = JSON.stringify(msg);
  if (sig === gSent && Date.now() - gSentAt < 60e3) return;
  gSent = sig; gSentAt = Date.now(); guardReq(msg);
}
async function guardPoll() {
  if (!ON_PC) return;
  guardStatus();
  let g = null;
  try { const r = await fetch('/guard', { cache: 'no-store' }); if (r.ok) g = await r.json(); } catch (e) { /* сервер не отвечает */ }
  if (g && Date.now() / 1000 - g.at > 30) g = { ...g, stale: true }; // блокировщик давно молчит
  const sig = g ? JSON.stringify({ ...g, at: 0 }) : '';
  G = g;
  if (sig !== gSig) { gSig = sig; if (!S.run && (tab === 'now' || tab === 'settings') && document.getElementById('sheet-wrap').hidden) render(); }
}
if (ON_PC) { setInterval(guardPoll, 5000); setTimeout(guardPoll, 300); }
const hhmm = sec => { const d = new Date(sec * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const G_MODE = { dry: 'проба', strict: 'жёсткий', off: 'выключен' };
function guardCard() {
  if (!G || G.mode === 'off') return '';
  const why = { closed: 'Закрыто до порога: открыт только белый список', open: 'Открыто: порог набран', limited: `Открыто на 30 минут, до ${G.limitedUntil ? hhmm(G.limitedUntil) : ''}`, emergency: 'Аварийный день: блоки сняты до конца дня' }[G.why] || '';
  let h = `<div class="card guard ${G.locked ? 'on' : ''}"><div class="row" style="justify-content:space-between;align-items:baseline"><h3 style="margin:0">▣ Моноліт</h3><span class="small muted">режим: ${G_MODE[G.mode]}</span></div>
    <p class="small" style="margin:6px 0">${G.mode === 'dry' ? '<b>Проба:</b> ничего не закрывается, только записывается. ' : ''}${why}</p>`;
  if (G.stale) h += '<p class="small" style="color:var(--soft)">Блокировщик не отвечает — он перезапустится сам в течение 5 минут.</p>';
  for (const c of G.critActive || []) h += `<p class="small">⚠ «Критично»: ${esc(c.target.startsWith('app:') ? (G.apps.find(a => 'app:' + a.id === c.target) || {}).name || c.target : c.target)} — до ${hhmm(c.until)}</p>`;
  if (G.emergencyAt) h += `<p class="small">Аварийный день начнётся в ${hhmm(G.emergencyAt)}. <a href="#" data-act="gemergcancel">Отменить</a></p>`;
  if (G.locked) h += `<div class="row" style="margin-top:6px"><button class="btn tiny" data-act="gcrit" ${G.critLeft ? '' : 'disabled'}>Критично · ${G.critLeft} из 2</button>
    ${!G.emergencyUsed && !G.emergencyAt ? '<button class="btn tiny ghost" data-act="gemerg">Аварийный день</button>' : ''}</div>`;
  return h + '</div>';
}
function guardSettings() {
  if (!ON_PC) return '<div class="card"><h3>Моноліт</h3><p class="small muted">Блокировщик работает только на компьютере.</p></div>';
  if (!G) return '<div class="card"><h3>Моноліт</h3><p class="small muted">Не установлен или не запущен. Установка: <b>E:\\Nadziratel\\guard\\install.ps1</b> (правой кнопкой → «Выполнить с помощью PowerShell»).</p></div>';
  let h = `<div class="card"><h3>Моноліт</h3><p class="small">Режим: <b>${G_MODE[G.mode]}</b>.</p>`;
  if (G.mode === 'dry') h += '<p class="small muted">Сейчас только записывает, что закрыл бы. Когда белый список проверен — включай по-настоящему.</p><button class="btn" data-act="gstrict">Включить жёсткий режим</button>';
  if (G.mode === 'off') h += '<button class="btn" data-act="genable">Включить снова</button>';
  if (G.mode !== 'off') {
    h += G.disableAt
      ? `<p class="small">Выключится ${new Date(G.disableAt * 1000).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.</p><button class="btn" data-act="gdisablecancel">Отменить выключение</button>`
      : '<hr class="sep"><p class="small muted">Выключить можно только с задержкой 48 часов — чтобы решение принимал не импульс.</p><button class="btn ghost" data-act="gdisable">Выключить через 48 часов</button>';
    h += `<hr class="sep"><label class="field"><span>Код восстановления (с бумажки) — выключает сразу</span><input id="g-code" autocomplete="off" placeholder="XXXX-XXXX-XXXX"></label><button class="btn ghost" data-act="gcode">Выключить кодом</button>`;
  }
  return h + '</div>';
}
let gCritTimer = null;
function critHtml() {
  return `<h2>Критично</h2><p class="small muted">Для настоящей срочности: документы, работа, ответить человеку. Откроется <b>одна</b> вещь на ${G.critMin} минут. Осталось сегодня: ${G.critLeft} из 2.</p>
    <div class="grid2" id="c-kind"><button class="btn sel" data-act="rpick" data-g="kind" data-v="site">Сайт</button><button class="btn" data-act="rpick" data-g="kind" data-v="app">Программа</button></div>
    <label class="field"><span>Сайт (например, chase.com)</span><input id="c-site" autocomplete="off"></label>
    <label class="field"><span>Или программа</span><select id="c-app">${G.apps.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
    <label class="field"><span>Зачем — честно, одной строкой</span><textarea id="c-why"></textarea></label>
    <p class="small muted">Сайт откроется в Chrome и Edge сразу. Firefox держит правила до перезапуска — открывай срочное там.</p>
    <button class="btn primary big" id="c-go" data-act="gcritgo" disabled>Подожди 60 с</button>
    <button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Не надо</button>`;
}

function tick() {
  if (!S.run) return;
  const e = elapsed(); const r = S.run;
  const clock = document.getElementById('clock');
  if (clock) {
    const over = e > r.planned;
    clock.textContent = over ? '+' + fmtClock(e - r.planned) : fmtClock(r.planned - e);
    clock.classList.toggle('over', over);
    const bar = document.getElementById('bar'); if (bar) bar.style.width = Math.min(100, e / r.planned * 100) + '%';
  }
  const note = document.getElementById('tnote');
  if (r.kind === 'task' && !r.five && e >= 300 && r.planned > 360) { r.five = true; save(); if (note) note.textContent = tone().five; chime(1); }
  if (!r.over && e >= r.planned) {
    r.over = true; r.lastRemind = e; save();
    if (r.kind === 'nap') { chime(4); sheet(napEndHtml()); return; }
    if (r.kind === 'calm') { chime(1); if (note) note.textContent = '15 минут прошли. Можно дальше.'; return; }
    chime(2); if (note) note.textContent = r.kind === 'task' ? tone().over : 'Время вышло — можно закончить или смотреть дальше.';
  }
  if (r.over && r.kind !== 'calm' && e - r.lastRemind >= 25 * 60) { r.lastRemind = e; save(); chime(1); toast('Ты в потоке уже долго. Вода, туалет, разомни плечи — и обратно, если хочется.'); }
  const bed = bedtime(); const nm = nowMin();
  if (nm >= bed - 60 && !r.bedWarn) { r.bedWarn = true; save(); toast(`До отбоя (${fmtMin(bed)}) меньше часа — пора закругляться.`); }
}
setInterval(tick, 1000);

/* ---------- отрисовка ---------- */
function render() {
  document.documentElement.dataset.theme = S.settings.theme;
  document.documentElement.dataset.font = S.settings.font || 'exo';
  let tb = document.getElementById('trial-bar');
  if (inTrial() && !tb) { tb = document.createElement('div'); tb.id = 'trial-bar'; tb.innerHTML = 'ПРОБА · всё вернётся при выходе <button class="btn tiny" data-act="trialoff">Выйти</button>'; document.body.prepend(tb); }
  if (!inTrial() && tb) tb.remove();
  document.body.classList.toggle('trial', inTrial());
  const day = today();
  frostChip();
  guardStatus();
  document.getElementById('chip-streak').textContent = '⛓ ' + streak();
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const v = document.getElementById('view');
  v.innerHTML = ({ now: viewNow, crystals: viewCrystals, growth: viewGrowth, diary: viewDiary, settings: viewSettings, pc: viewPc }[tab])(day);
  if (render.lastTab !== tab) { v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter'); render.lastTab = tab; }
  else v.querySelectorAll('.card:not(.swap)').forEach(c => { c.style.animation = 'none'; });
  const ms = document.getElementById('mstrip'); const td = ms && ms.querySelector('.today');
  if (td) ms.scrollLeft = td.offsetLeft - ms.clientWidth / 2 + td.clientWidth / 2;
  headerTick();
  if (tab === 'now' && !day.checked && !checkinShown && !S.run) { checkinShown = true; sheet(checkinHtml(day)); }
  tick();
}

function ring(p) {
  const r = 36, c = 2 * Math.PI * r, off = c * (1 - p / 100);
  return `<svg class="ring" viewBox="0 0 86 86"><circle cx="43" cy="43" r="${r + 6}" fill="var(--paper2)" stroke="var(--ink)" stroke-width="2.5"/>
    <circle cx="43" cy="43" r="${r}" fill="none" stroke="var(--ink)" stroke-width="8" stroke-dasharray="3 3" opacity=".25"/>
    <circle cx="43" cy="43" r="${r}" fill="none" stroke="var(--ice)" stroke-width="8" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 43 43)"/>
    <circle cx="43" cy="43" r="${r - 6}" fill="var(--paper)" stroke="var(--ink)" stroke-width="2"/>
    <text x="43" y="50" text-anchor="middle" font-size="19">${p}%</text></svg>`;
}
// Четырёхконечная искра: x, y — центр, r — радиус
const spark = (x, y, r) => `<path d="M${x} ${y - r} C${x + r * .12} ${y - r * .3} ${x + r * .3} ${y - r * .12} ${x + r} ${y} C${x + r * .3} ${y + r * .12} ${x + r * .12} ${y + r * .3} ${x} ${y + r} C${x - r * .12} ${y + r * .3} ${x - r * .3} ${y + r * .12} ${x - r} ${y} C${x - r * .3} ${y - r * .12} ${x - r * .12} ${y - r * .3} ${x} ${y - r}Z"/>`;
const shardSvg = `<svg class="shard" viewBox="0 0 100 100">${spark(58, 38, 36)}${spark(20, 78, 16)}</svg>`;
const sparklesSvg = `<svg class="sparkles" viewBox="0 0 110 110">${spark(70, 34, 30)}${spark(28, 62, 16)}${spark(78, 88, 18)}</svg>`;
const MONTHS = ['янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июня', 'июля', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.'];

function monthStrip() {
  const k = dayKey(); const d = parseKey(k);
  const first = keyOf(new Date(d.getFullYear(), d.getMonth(), 1));
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  let h = '<div class="month" id="mstrip">';
  for (let i = 0; i < days; i++) {
    const x = addDays(first, i); const dd = S.days[x]; const wd = parseKey(x).getDay();
    const cls = [wd === 0 || wd === 6 ? 'we' : '', x > k ? 'fut' : '', x === k ? 'today' : '', counted(dd) ? 'on' : '', dd && dd.special === 'off' ? 'off' : ''].join(' ');
    h += `<div class="mday ${cls}"><i>${WD[wd].toUpperCase()}</i><b>${pad(i + 1)}</b></div>`;
  }
  return h + '</div>';
}
function headerTick() {
  const n = new Date();
  const c = document.getElementById('hclock'); if (c) c.textContent = `${pad(n.getHours())}:${pad(n.getMinutes())}:${pad(n.getSeconds())}`;
  const s = document.getElementById('hsub'); if (s) s.textContent = `Надзиратель — день ${dayN() + 1}`;
}
setInterval(headerTick, 1000);

function viewNow(day) {
  if (S.run) return viewTimer(day);
  const key = dayKey(); const n = dayN(key);
  const T = tone();
  const p = pct(day); const u = unlockState(day); const bed = bedtime(); const nm = nowMin();
  const dd = parseKey(key);
  let h = `<div class="hero">${sparklesSvg}<div class="bigday">${dd.getDate()}<span class="mon">${MONTHS[dd.getMonth()]}</span></div>
    <div><div class="hello">${esc(pick(T.hello, n))}</div>
    <div class="phase">Фаза 1 «${PHASES[0].name}». ${PHASES[0].learn}</div></div></div>`;
  h += monthStrip();
  h += `<div class="card status-strip">${ring(p)}<div>
      <div class="unlock ${u.cls}">${u.text}</div>
      <div class="small muted">Цепочка: ${streak()} дн. · Отбой сегодня ${fmtMin(bed)} · Режим: ${{ light: 'лёгкий', medium: 'средний', heavy: 'тяжёлый' }[day.mode]}${day.special === 'hard' ? ' · тяжёлый день' : day.special === 'talk' ? ' · мягкий режим' : day.special === 'off' ? ' · выходной' : ''}</div>
    </div></div>`;
  h += guardCard();
  if (nm >= bed - 60 && nm < bed + 120) h += `<div class="card banner"><b>Закругляемся.</b> До отбоя ${fmtMin(bed)} меньше часа: приглуши экран, сохрани файлы. Сон ты решил защищать.</div>`;
  if (day.special === 'hard') h += `<div class="card banner">${esc(T.hard)}</div>`;
  if (day.special === 'talk') h += `<div class="card banner">${esc(T.talk)}</div>`;
  if (!day.checked) {
    h += `<div class="card next frost">${shardSvg}<div class="title">Доброе утро</div><p class="muted">Одно нажатие — и очередь на сегодня готова.</p><button class="btn primary big" data-act="checkin">Начать день</button></div>`;
    return h;
  }
  const t = nextTask(day);
  if (t && onBreak(day)) {
    const alt = day.tasks.find(x => !x.st && !x.later && !WAVE_DIRS.includes(x.dir) && zoneOf(x) <= zoneNow()) || day.tasks.find(x => !x.st && !WAVE_DIRS.includes(x.dir));
    const nw = day.tasks.find(x => !x.st && !x.later && WAVE_DIRS.includes(x.dir)) || day.tasks.find(x => !x.st && WAVE_DIRS.includes(x.dir));
    const end = new Date(day.breakUntil);
    viewNow.lastId = null;
    h += `<div class="card next frost brk">${shardSvg}
      <div class="tag">◌ Перерыв · волна позади</div>
      <div class="title">Перерыв до ${pad(end.getHours())}:${pad(end.getMinutes())}</div>
      <div class="brk-clock" id="brk-left">${fmtClock(Math.ceil((day.breakUntil - Date.now()) / 1000))}</div>
      <p class="small">Голова сейчас раскладывает выученное по полкам. Поешь, пройдись, разомнись, полежи. Только не лента: она перебивает усвоение.</p>
      ${alt ? `<div class="micro"><small>Можно сейчас — это не учёба</small>${esc(alt.title)} · ${alt.min} мин</div>
        <button class="btn" data-act="start" data-id="${alt.id}">Сделать это</button>` : ''}
      <div style="margin-top:10px"><button class="btn ghost" data-act="breakend">Начать следующую волну раньше</button></div>
      ${nw ? `<div class="small muted" style="margin-top:8px">Следующая волна: ${DIRS[nw.dir].name} — ${esc(nw.title)}</div>` : ''}
    </div>`;
  } else if (t) {
    const idx = day.tasks.indexOf(t); const total = day.tasks.length;
    const swap = viewNow.lastId !== t.id; viewNow.lastId = t.id;
    h += `<div class="card next frost ${swap ? 'swap' : ''}">${shardSvg}
      <div class="tag">◆ ${DIRS[t.dir].name} · ${t.min} мин · ${ZONES_RU[zoneOf(t)].toLowerCase()} · ${idx + 1}/${total}</div>
      ${zoneOf(t) > zoneNow() ? `<div class="small" style="margin-top:6px;color:var(--ice-lite)">На ${ZONES_RU[zoneNow()].toLowerCase()} дел больше нет — это можно заранее.</div>` : ''}
      <div class="title">${esc(t.title)}</div>
      <div class="micro"><small>Старт на 1–2 минуты</small>${esc(t.micro)}</div>
      <div class="small muted">Шаг 1 из ${t.steps.length}: ${md(t.steps[0])}</div>
      ${needsCalm(t, day) && !t.calmB ? `<div class="small" style="margin-top:6px">◌ Перед заданием — ${calmMin(day, 'before')} мин тишины, после — ${calmMin(day)}.</div>` : ''}
      ${t.dir === 'draw' && ON_PC ? '<button class="btn tiny ghost" style="margin-top:8px" data-act="openpc" data-app="csp">⧉ Открыть Clip Studio</button>' : ''}
      <div style="margin-top:14px"><button class="btn primary big" data-act="start" data-id="${t.id}">Начать</button>
      ${t.min > 6 ? `<div class="small" style="margin-top:8px;color:var(--ice-lite)">${esc(T.start)}</div>` : ''}</div>
      <div class="row" style="margin-top:10px">
        ${t.dir === 'home' ? '' : `<button class="btn tiny ghost" data-act="harder" data-id="${t.id}">Слишком легко</button>
        <button class="btn tiny ghost" data-act="easier" data-id="${t.id}">Слишком сложно</button>
        <button class="btn tiny ghost" data-act="replace" data-id="${t.id}">Заменить</button>`}
        <button class="btn tiny ghost" data-act="later" data-id="${t.id}">Потом</button>
        ${t.dir === 'sport' ? `<button class="btn tiny ghost" data-act="knee" data-id="${t.id}">Колено беспокоит</button>` : ''}
      </div>
      <div class="why">Зачем: ${esc(t.why)}</div>
      ${t.japan && n % 3 === 0 ? `<div class="japan">🗾 ${esc(t.japan)}</div>` : ''}
    </div>`;
  } else {
    h += `<div class="card next frost">${shardSvg}<div class="title">Очередь на сегодня пройдена</div>
      <p>Сегодня: ${doneMin(day)} мин дела. ${praiseDay(day)}</p><p class="muted">Свободное время — твоё, до отбоя в ${fmtMin(bed)}.</p></div>`;
  }
  h += `<div class="quick">
    <button class="btn" data-act="pocket"><span>◧</span>Карманный</button>
    <button class="btn" data-act="watch"><span>▶</span>Смотрю для учёбы</button>
    <button class="btn ${rainOn ? 'sel' : ''}" data-act="rain"><span>☂</span>${rainOn ? 'Дождь вкл' : 'Дождь'}</button>
    <button class="btn" data-act="hard"><span>☁</span>Тяжёлый день</button>
    <button class="btn" data-act="talk"><span>◌</span>Тяжёлый разговор</button>
    <button class="btn" data-act="mood"><span>≈</span>Накрыло</button>
  </div>${rainCtl()}
  <div class="row"><button class="btn ghost" data-act="plan" style="flex:1">${showPlan ? 'Скрыть план' : 'Весь план на сегодня'}</button><button class="btn ghost" data-act="nap">Хочу спать</button></div>`;
  if (showPlan) {
    h += `<div class="card" style="margin-top:12px"><h3>Очередь</h3>${day.tasks.map(x => `
      <div class="queue-item ${x.st || ''} ${x === t ? 'current' : ''}">
        <div class="dot">${x.st === 'done' ? '✓' : x.st === 'partial' ? '½' : ''}</div>
        <div><div>${esc(x.title)}</div><div class="meta">${DIRS[x.dir].name} · ${x.min} мин · ${ZONES_RU[zoneOf(x)].toLowerCase()}${x.later ? ' · потом' : ''}</div>
          ${x === t ? `<ol class="steps">${x.steps.map(s => `<li>${md(s)}</li>`).join('')}</ol>` : ''}</div>
        <div class="meta">${x.st ? Math.round(x.spent / 60) + ' мин' : ''}</div>
      </div>`).join('')}
      <p class="small muted">План — максимум 10 минут, потом в действие. Неделю перестраиваем только в день рефлексии.</p></div>`;
  }
  if (nm >= 20 * 60 || !t) h += noteCard(day);
  return h;
}

function noteCard(day) {
  if (day.note) return `<div class="card"><h3>Вечерняя отметка</h3><p class="small">✓ Сделал: ${esc(day.note.did)}<br>Мешало: ${esc(day.note.hindered)}<br>Завтра попробую: ${esc(day.note.tryNext)}</p></div>`;
  return `<div class="card"><h3>Вечерняя отметка · 1 минута</h3>
    <label class="field"><span>Что сделал</span><input type="text" id="n-did"></label>
    <label class="field"><span>Что мешало</span><input type="text" id="n-hin"></label>
    <label class="field"><span>Что завтра попробую иначе</span><input type="text" id="n-try"></label>
    <button class="btn primary" data-act="note">Сохранить</button></div>`;
}

function viewCalm(day) {
  const r = S.run; const t = day.tasks.find(x => x.id === r.id);
  const name = t ? DIRS[t.dir].name.toLowerCase() : 'учёбой';
  const before = r.phase === 'before';
  return `<div class="card timer next calm">
    <div class="tag">◌ Тишина ${before ? 'перед' : 'после'} · ${name}</div>
    <h2 style="margin:10px 0 4px">${before ? 'Ничего не делай' : 'Дай информации улечься'}</h2>
    <p class="small" style="opacity:.8">${before ? 'Без телефона. Пара глубоких вдохов, вспомни, что сейчас будешь делать. Коротко — и вперёд.' : 'Без телефона и без нового. Ляг или пройдись, глаза можно закрыть. Не заставляй себя «думать» — просто отдыхай. Мозг сейчас сам раскладывает то, что ты узнал.'}</p>
    <div class="clock" id="clock">--:--</div>
    <div class="bar"><i id="bar" style="width:0"></i></div>
    <div class="note" id="tnote">${r.over ? 'Время вышло. Можно дальше.' : ''}</div>
    <div class="grid2" style="margin-top:16px">
      <button class="btn ghost" data-act="calmskip">Не сегодня</button>
      <button class="btn primary" data-act="calmdone">${before ? 'Дальше: задание' : 'Готово'}</button>
    </div></div>
    <p class="small" style="text-align:center;font-weight:600">Тишина засчитывается в день. Пропуск — без штрафа.</p>`;
}

function viewTimer(day) {
  const r = S.run;
  if (r.kind === 'calm') return viewCalm(day);
  let title = '', steps = '', sub = '';
  if (r.kind === 'task') {
    const t = day.tasks.find(x => x.id === r.id);
    if (!t) { S.run = null; save(); return viewNow(day); }
    title = t.title; sub = DIRS[t.dir].name;
    steps = `<ol class="steps" style="text-align:left">${t.steps.map((s, i) => `<li class="${i === t.step ? 'cur' : ''}">${md(s)}</li>`).join('')}</ol>
      ${t.step < t.steps.length - 1 ? `<button class="btn tiny" data-act="nextstep" data-id="${t.id}">Следующий шаг →</button>` : ''}
      ${t.dir === 'draw' && ON_PC ? '<button class="btn tiny ghost" data-act="openpc" data-app="csp">⧉ Clip Studio</button>' : ''}`;
  } else if (r.kind === 'watch') { title = 'Учебный просмотр'; sub = r.dirName; steps = '<p class="small muted">Shorts и рекомендации — мимо. В конце — одна строка «что понял».</p>'; }
  else if (r.kind === 'nap') { title = 'Короткий сон'; sub = 'будильник через 30 минут'; }
  return `<div class="card timer next">
    <div class="tag small muted">${esc(sub)}</div>
    <h2 style="margin:6px 0">${esc(title)}</h2>
    <div class="clock" id="clock">--:--</div>
    <div class="bar"><i id="bar" style="width:0"></i></div>
    <div class="note" id="tnote">${r.over ? esc(r.kind === 'task' ? tone().over : '') : r.five ? esc(tone().five) : r.kind === 'task' && r.planned > 360 ? esc(tone().start) : ''}</div>
    ${steps}
    <div class="grid2" style="margin-top:16px">
      <button class="btn" data-act="pause">${r.paused ? 'Продолжить' : 'Пауза'}</button>
      <button class="btn primary" data-act="finish">${r.kind === 'nap' ? 'Проснулся' : 'Закончить'}</button>
    </div>
    <div class="row" style="justify-content:center;margin-top:10px">
      ${r.kind === 'calm' ? '' : `<button class="btn tiny ghost" data-act="rain">${rainOn ? '☂ Выключить дождь' : '☂ Включить дождь'}</button>`}
      ${r.kind === 'task' ? '<button class="btn tiny ghost" data-act="abort">Отменить без отметки</button>' : ''}
    </div>${r.kind === 'calm' ? '' : rainCtl()}</div>
    <p class="small" style="text-align:center;font-weight:600">В потоке таймер не обрывает работу — только мягко напоминает про воду и перерыв.</p>`;
}

function praiseDay(day) {
  const y = S.days[addDays(dayKey(), -1)];
  const parts = [];
  for (const dir of ['en', 'ja', 'draw', 'sport']) {
    const a = dirMin(day, dir), b = dirMin(y, dir);
    if (a > 0 && b > 0 && a > b) parts.push(`${DIRS[dir].name.toLowerCase()} — ${a} мин, вчера было ${b}`);
  }
  return parts.length ? 'Лучше, чем вчера: ' + parts.join('; ') + '.' : '';
}

/* ---------- кристаллы ---------- */
function level(xp) { let L = 1, need = 60; while (xp >= need) { xp -= need; L++; need = Math.round(need * 1.25); } return { L, cur: Math.round(xp), need }; }
/* Ледяные эмблемы: у каждого направления своя форма.
   Ступени роста: 1–2 Осколок, 3–5 Кристалл (иней-кольцо), 6–9 Огранка (снежинка), 10+ Сияние (лучи). */
const TIERS = ['Осколок', 'Кристалл', 'Огранка', 'Сияние'];
const tierOf = L => L < 3 ? 0 : L < 6 ? 1 : L < 10 ? 2 : 3;
const EMBLEM = {
  en: { shape: 'M22 28 h56 a10 10 0 0 1 10 10 v36 a10 10 0 0 1 -10 10 h-24 l-16 15 v-15 h-16 a10 10 0 0 1 -10 -10 v-36 a10 10 0 0 1 10 -10z',
    detail: '<text x="50" y="68" text-anchor="middle" font-family="Oswald,sans-serif" font-weight="700" font-size="28" fill="#111214">Aa</text>' },
  ja: { shape: 'M50 24 a34 34 0 1 1 -0.01 0z',
    detail: '<circle cx="50" cy="58" r="25" fill="none" stroke="#111214" stroke-width="1.5" stroke-dasharray="3 3"/><text x="50" y="71" text-anchor="middle" font-size="36" font-weight="700" fill="#111214">あ</text><circle cx="74" cy="34" r="5" fill="#c8432f" stroke="#111214" stroke-width="2"/>' },
  draw: { shape: 'M34 20 h32 l12 36 l-28 50 l-28 -50 z',
    detail: '<line x1="31" y1="32" x2="69" y2="32" stroke="#111214" stroke-width="2.5"/><circle cx="50" cy="60" r="6" fill="var(--paper)" stroke="#111214" stroke-width="2.5"/><line x1="50" y1="66" x2="50" y2="104" stroke="#111214" stroke-width="2.5"/>' },
  sport: { shape: 'M14 36 h14 v16 h44 v-16 h14 a2 2 0 0 1 2 2 v44 a2 2 0 0 1 -2 2 h-14 v-16 h-44 v16 h-14 a2 2 0 0 1 -2 -2 v-44 a2 2 0 0 1 2 -2z',
    detail: '<line x1="21" y1="36" x2="21" y2="84" stroke="#111214" stroke-width="1.5" opacity=".6"/><line x1="79" y1="36" x2="79" y2="84" stroke="#111214" stroke-width="1.5" opacity=".6"/>' },
  soroban: { shape: 'M14 30 h72 v58 h-72 z',
    detail: (() => { let s = '<line x1="14" y1="48" x2="86" y2="48" stroke="#111214" stroke-width="3"/>';
      for (const x of [30, 50, 70]) {
        s += `<line x1="${x}" y1="30" x2="${x}" y2="88" stroke="#111214" stroke-width="1.8"/>`;
        for (const y of [39, 58, 67, 80]) s += `<polygon points="${x - 8},${y} ${x},${y - 4} ${x + 8},${y} ${x},${y + 4}" fill="var(--paper)" stroke="#111214" stroke-width="1.8"/>`;
      } return s; })() },
  base: { shape: 'M50 18 L86 88 H14 Z',
    detail: '<line x1="2" y1="52" x2="36" y2="58" stroke="#111214" stroke-width="3"/><g stroke="#111214" stroke-width="2.5" stroke-dasharray="5 3"><line x1="62" y1="58" x2="98" y2="46"/><line x1="63" y1="61" x2="99" y2="60"/><line x1="62" y1="64" x2="97" y2="74"/></g><circle cx="50" cy="66" r="5" fill="#111214"/>' },
  life: { shape: 'M50 18 L84 30 V62 C84 84 66 98 50 104 C34 98 16 84 16 62 V30 Z',
    detail: '<text x="50" y="76" text-anchor="middle" font-family="Oswald,sans-serif" font-weight="700" font-size="34" fill="#111214">§$</text><line x1="30" y1="84" x2="70" y2="84" stroke="#111214" stroke-width="2.5"/>' },
  home: { shape: 'M50 20 L86 50 V92 H14 V50 Z',
    detail: '<rect x="42" y="68" width="16" height="24" fill="var(--paper)" stroke="#111214" stroke-width="2.5"/><rect x="22" y="58" width="13" height="13" fill="var(--paper)" stroke="#111214" stroke-width="2"/><polyline points="11,53 50,21 89,53" fill="none" stroke="var(--paper)" stroke-width="7" stroke-linejoin="round"/><polyline points="11,53 50,21 89,53" fill="none" stroke="#111214" stroke-width="2.5" stroke-linejoin="round"/>' },
};
function emblemSvg(dir, L) {
  const e = EMBLEM[dir]; const hue = DIRS[dir].hue; const t = tierOf(L);
  let back = '';
  if (t >= 3) back += Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; const x1 = 50 + Math.cos(a - .1) * 60, y1 = 60 + Math.sin(a - .1) * 60, x2 = 50 + Math.cos(a + .1) * 60, y2 = 60 + Math.sin(a + .1) * 60; return `<polygon points="50,60 ${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" fill="${i % 2 ? 'var(--ice-lite)' : 'var(--paper)'}" stroke="#111214" stroke-width="1" opacity=".95"/>`; }).join('');
  if (t >= 2) back += `<g stroke="#111214" stroke-width="2" opacity=".35" fill="none">${Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3; const x = 50 + Math.cos(a) * 50, y = 60 + Math.sin(a) * 50; const xm = 50 + Math.cos(a) * 38, ym = 60 + Math.sin(a) * 38; const p = a + Math.PI / 2; return `<line x1="50" y1="60" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><polyline points="${(xm + Math.cos(p) * 7 + Math.cos(a) * 6).toFixed(1)},${(ym + Math.sin(p) * 7 + Math.sin(a) * 6).toFixed(1)} ${xm.toFixed(1)},${ym.toFixed(1)} ${(xm - Math.cos(p) * 7 + Math.cos(a) * 6).toFixed(1)},${(ym - Math.sin(p) * 7 + Math.sin(a) * 6).toFixed(1)}"/>`; }).join('')}</g>`;
  if (t >= 1) back += `<circle cx="50" cy="60" r="44" fill="hsl(${hue} 70% 88%)" opacity=".55" stroke="#111214" stroke-width="2" stroke-dasharray="6 4"/>`;
  const orbit = Array.from({ length: Math.min(L - 1, 6) }, (_, i) => { const a = -Math.PI / 2 + i / 6 * Math.PI * 2; return spark(50 + Math.cos(a) * 46, 60 + Math.sin(a) * 52, 5); }).join('');
  const crown = t >= 3 ? `<g fill="var(--paper)" stroke="#111214" stroke-width="2">${spark(50, 6, 9)}</g>` : '';
  return `<svg viewBox="-10 -6 120 132"><defs>
      <pattern id="ht-${dir}" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.1" fill="#111214" opacity=".55"/></pattern>
      <clipPath id="lh-${dir}"><path d="M-10 -6 H50 L40 126 H-10 Z"/></clipPath></defs>
    ${back}<g fill="var(--paper)" stroke="#111214" stroke-width="1.5">${orbit}</g>
    <path d="${e.shape}" fill="hsl(${hue} 60% 80%)"/>
    <path d="${e.shape}" fill="url(#ht-${dir})" clip-path="url(#lh-${dir})"/>
    <path d="${e.shape}" fill="none" stroke="#fff" stroke-width="3" opacity=".7" transform="translate(2.5 2.5) scale(.95)" transform-origin="50 60"/>
    ${e.detail}
    <path d="${e.shape}" fill="none" stroke="#111214" stroke-width="3.5" stroke-linejoin="round"/>${crown}</svg>`;
}

function viewCrystals(day) {
  const dirs = ['en', 'ja', 'draw', 'sport', 'soroban', 'base', 'life', 'home'];
  let h = `<h2>Ледяные эмблемы</h2><p class="small" style="margin:-6px 0 12px;font-weight:600">Растут с уровнем: Осколок → Кристалл (ур. 3) → Огранка (ур. 6) → Сияние (ур. 10).</p><div class="crystal-grid">${dirs.map(d => {
    const lv = level(S.xp[d]);
    return `<div class="card crystal" data-code="${DIRS[d].short}">${emblemSvg(d, lv.L)}<div class="lvl">${DIRS[d].name}</div><div class="lvnum">УР. ${lv.L} · ${TIERS[tierOf(lv.L)].toUpperCase()}</div><div class="small muted" style="margin-top:4px">${Math.round(S.xp[d])} мин всего</div><div class="xpbar"><i style="width:${lv.cur / lv.need * 100}%"></i></div></div>`;
  }).join('')}</div>`;
  h += `<div class="card"><h3>Броня — что у тебя уже есть и никто не отнимет</h3><ul class="small">
    <li>Кана: хирагана ${S.kana.h}/${HIRA.length}, катакана ${S.kana.k}/${KATA.length}</li>
    <li>Копий мастеров: ${S.counters.copies}</li>
    <li>Тренировок: ${S.counters.sport}</li>
    <li>Житейская база: ${S.counters.life || 0}/${LIFE_TOPICS.length} тем</li>
    <li>Засчитанных дней: ${Object.values(S.days).filter(counted).length}</li>
    <li>Часов дела всего: ${Math.round(Object.values(S.xp).reduce((a, b) => a + b, 0) / 60 * 10) / 10}</li></ul></div>`;
  const qs = quests(day); const wkBag = (S.weekQuests || {})[weekKey(dayKey())] || {};
  h += `<div class="card"><h3>Ежедневки и еженедельки</h3>${qs.map(q => `<div class="quest ${q.ok ? 'done' : ''}"><span>${q.ok ? '✓' : '○'} ${esc(q.name)} <span class="muted small">· ${q.kind}</span></span><span>+${q.reward} ❄</span></div>`).join('')}</div>`;
  const got = ACH.filter(a => S.ach[a.id]).length;
  h += `<div class="card"><div class="spread"><h3>Коллекция достижений</h3><b>${got} из ${ACH.length}</b></div><div class="xpbar" style="margin-bottom:12px"><i style="width:${got / ACH.length * 100}%"></i></div>
    <div class="ach">${ACH.map(a => `<div class="${S.ach[a.id] ? '' : 'locked'}"><b>${a.icon}</b>${esc(a.name)}</div>`).join('')}</div></div>`;
  h += `<div class="card"><h3>Список желаний</h3><p class="small muted">Иней копится как прогресс к реальной вещи. Купишь, когда будут деньги с работы — система сама ничего не тратит. 1 $ = 20 ❄.</p>
    ${S.wish.map(w => { const need = w.price * 20; const p = clamp(S.frost / need * 100, 0, 100); return `<div class="wish"><div class="spread"><b>${esc(w.name)}</b><span class="small">${w.bought ? 'куплено ✓' : `${Math.min(S.frost, need)} / ${need} ❄ · $${w.price}`}</span></div>
      ${w.bought ? '' : `<div class="xpbar"><i style="width:${p}%"></i></div><div class="row" style="margin-top:6px">${p >= 100 ? `<button class="btn tiny" data-act="wishbuy" data-id="${w.id}">Я купил это</button>` : ''}<button class="btn tiny ghost" data-act="wishdel" data-id="${w.id}">Убрать</button></div>`}</div>`; }).join('') || '<p class="small muted">Пока пусто.</p>'}
    <div class="grid2" style="margin-top:10px"><input type="text" id="w-name" placeholder="Что хочу (карандаши…)"><input type="number" id="w-price" placeholder="Цена, $" min="1"></div>
    <button class="btn" style="margin-top:8px" data-act="wishadd">Добавить</button></div>`;
  h += `<div class="card"><h3>Оформление</h3><div class="grid2">${THEMES.map(t => {
    const own = S.themes.includes(t.id); const on = S.settings.theme === t.id;
    return `<button class="btn ${on ? 'sel' : ''}" data-act="theme" data-id="${t.id}">${esc(t.name)}<br><span class="small muted">${own ? (on ? 'включено' : 'открыто') : t.cost + ' ❄'}</span></button>`;
  }).join('')}</div></div>`;
  h += `<div class="card"><h3>Библиотека направлений · на потом</h3><p class="small muted">Новое направление откроется, когда текущие будут стабильны 3–4 недели. Активных учебных — не больше 3–4.</p>
    <ul class="small">${LIBRARY.map(l => `<li>${esc(l.name)}${l.note ? ` <span class="muted">— ${esc(l.note)}</span>` : ''}</li>`).join('')}</ul></div>`;
  return h;
}

/* ---------- рост ---------- */
function chart(points, maxY, unit = '') {
  if (points.length < 1) return '<p class="small muted">Пока нет данных — появятся после первого замера.</p>';
  const W = 320, H = 140, pl = 26, pb = 18, pt = 10;
  const xs = i => pl + (points.length === 1 ? (W - pl) / 2 : i * (W - pl - 10) / (points.length - 1));
  const ys = v => pt + (H - pt - pb) * (1 - v / maxY);
  const line = points.map((p, i) => `${xs(i)},${ys(p.y)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <line class="ax" x1="${pl}" y1="${H - pb}" x2="${W}" y2="${H - pb}"/>
    <text x="0" y="${pt + 4}">${maxY}${unit}</text><text x="0" y="${H - pb}">0</text>
    ${points.length > 1 ? `<polygon class="ar" points="${xs(0)},${H - pb} ${line} ${xs(points.length - 1)},${H - pb}"/><polyline class="ln" points="${line}"/>` : ''}
    ${points.map((p, i) => `<circle cx="${xs(i)}" cy="${ys(p.y)}" r="3.5"/><text x="${xs(i) - 10}" y="${H - 4}">${esc(p.x)}</text>`).join('')}</svg>`;
}
function viewGrowth(day) {
  const k = dayKey();
  const first30 = Array.from({ length: 30 }, (_, i) => addDays(S.start, i));
  const cnt = first30.filter(x => x <= k && counted(S.days[x])).length;
  let h = `<h2>Рост</h2>`;
  if (dayN() < 30) h += `<div class="card frost"><h3>Цель первого месяца — втянуться</h3>
    <div class="spread"><div><div class="stat">${cnt} / 15</div><div class="stat-label">дней с минимумом (из первых 30)</div></div><div class="small muted" style="max-width:55%">Выходные и тяжёлые дни тоже засчитываются. 15 дней — это успех, даже если цифры скромные.</div></div>
    <div class="xpbar"><i style="width:${Math.min(100, cnt / 15 * 100)}%"></i></div></div>`;
  // календарь цепочки: последние 35 дней; пропуски — просто пустые клетки
  const startCal = addDays(weekKey(k), -28);
  h += `<div class="card"><h3>Цепочка</h3><div class="cal">${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map(d => `<div style="border:0">${d}</div>`).join('')}
    ${Array.from({ length: 35 }, (_, i) => { const x = addDays(startCal, i); const dd = S.days[x];
      const cls = dd && dd.special === 'off' ? 'off' : counted(dd) ? 'on' : ''; return `<div class="${cls} ${x === k ? 'today' : ''}">${x > k ? '' : parseKey(x).getDate()}</div>`; }).join('')}</div>
    <p class="small muted">Видно только то, что сделано. Каждый день — с чистого листа.</p></div>`;
  // замеры
  const compEn = S.tests.comp.filter(c => c.lang === 'en').map(c => ({ x: dateRu(c.date), y: c.pct }));
  const compJa = S.tests.comp.filter(c => c.lang === 'ja').map(c => ({ x: dateRu(c.date), y: c.pct }));
  h += `<div class="card"><div class="spread"><h3>Понимание на слух</h3><button class="btn tiny" data-act="comptest">+ Замер</button></div>
    <p class="small muted">Главный показатель в языках. Раз в 2–4 недели: ролик на 3–5 минут без субтитров.</p>
    <div class="small">Английский</div>${chart(compEn, 100, '%')}<div class="small">Японский</div>${chart(compJa, 100, '%')}</div>`;
  const sp = S.tests.sport;
  h += `<div class="card"><div class="spread"><h3>Спорт-тест</h3><button class="btn tiny" data-act="sporttest">+ Тест</button></div>
    ${sp.length ? `<table class="small" style="width:100%"><tr class="muted"><td>Дата</td><td>Отж.</td><td>Подт.</td><td>Планка</td><td>Ходьба</td></tr>${sp.map(s => `<tr><td>${dateRu(s.date)}</td><td>${s.push}</td><td>${s.pull}</td><td>${s.plank} с</td><td>${s.walk} мин</td></tr>`).join('')}</table>` : '<p class="small muted">Стартовый тест ещё впереди — он стоит первым спортивным делом.</p>'}</div>`;
  // баланс 70/30 за 7 дней
  const last7 = Array.from({ length: 7 }, (_, i) => S.days[addDays(k, -i)]).filter(Boolean);
  const bal = ['en', 'ja', 'draw', 'sport'].map(d => ({ d, m: last7.reduce((a, dd) => a + dirMin(dd, d), 0) }));
  const totalBal = bal.reduce((a, b) => a + b.m, 0) || 1;
  h += `<div class="card"><h3>Баланс за 7 дней</h3>${bal.map(b => `<div class="spread small"><span>${DIRS[b.d].name}</span><span>${b.m} мин</span></div><div class="xpbar" style="margin:4px 0 10px"><i style="width:${b.m / totalBal * 100}%"></i></div>`).join('')}
    <p class="small muted">Правило 70/30: больше времени тому, что идёт хорошо и затягивает; слабое — на минимуме, чтобы не откатилось.</p></div>`;
  // думал / делал
  const think = Math.round(Object.values(S.days).reduce((a, d) => a + (d.thinkSec || 0), 0) / 60);
  const doing = Math.round(Object.values(S.days).reduce((a, d) => a + doneMin(d), 0));
  h += `<div class="card"><h3>Думал / делал</h3><div class="grid2"><div><div class="stat">${think} мин</div><div class="stat-label">на планирование</div></div><div><div class="stat">${doing} мин</div><div class="stat-label">на дело</div></div></div>
    <p class="small muted">${doing >= think * 3 ? 'Дела больше, чем планов — так и задумано.' : 'Пока планов многовато. План — максимум 10 минут, потом таймер.'}</p></div>`;
  // энергия
  const en = Object.entries(S.days).filter(([, d]) => d.energy).sort();
  if (en.length >= 14) {
    const after = { big: [], small: [] };
    for (const [kk, d] of en) { const prev = S.days[addDays(kk, -1)]; if (!prev) continue; (dirMin(prev, 'draw') >= 60 || doneMin(prev) >= 150 ? after.big : after.small).push(d.energy); }
    const avg = a => a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '—';
    h += `<div class="card"><h3>Закономерности энергии</h3><p class="small">После насыщенных дней (долгое погружение) энергия утром в среднем: <b>${avg(after.big)}</b> из 3. После обычных: <b>${avg(after.small)}</b>.</p></div>`;
  } else h += `<div class="card"><h3>Закономерности энергии</h3><p class="small muted">Через 2–3 недели утренних отметок здесь появится, после каких дней ты выжат, а после каких заряжен. Отмечено: ${en.length}/14.</p></div>`;
  return h;
}


/* ---------- ПК: статистика з трекера E:\Автоматика (тільки на цьому комп'ютері) ---------- */
const IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
if (IS_LOCAL) document.getElementById('tab-pc').hidden = false;
const PC_COL = { 'Ігри': '#c8432f', 'Навчання': '#1f7f6a', 'Творчість': '#6a4fa8', 'Відео і стрічки': '#d08a2e', 'Спілкування': '#2b86a8',
  'Робота і документи': '#3c6e2f', 'Інструменти': '#5f5a4e', 'Система': '#9aa3a6', 'Інше': '#c9c2b0' };
let pcDays = 7, pcData = null, pcAt = 0, pcLoading = false;
const hm = sec => { const m = Math.round(sec / 60); return m < 60 ? `${m} хв` : `${Math.floor(m / 60)} год ${String(m % 60).padStart(2, '0')} хв`; };
const pcBar = (sec, max, col) => `<div class="pcbar"><i style="width:${max ? Math.max(1.5, sec / max * 100) : 0}%;background:${col || 'var(--ice)'}"></i></div>`;
function pcLoad() {
  if (pcLoading) return; pcLoading = true;
  fetch(`/stats?days=${pcDays}`, { cache: 'no-store' }).then(r => r.json()).then(d => { pcData = d; pcAt = Date.now(); })
    .catch(() => { pcData = { ok: false }; pcAt = Date.now(); })
    .finally(() => { pcLoading = false; if (tab === 'pc') render(); });
}
function viewPc() {
  let h = `<h2>ПК</h2><div class="row pcrange">${[[1, 'Сьогодні'], [7, 'Тиждень'], [30, 'Місяць']].map(([n, t]) => `<button class="btn tiny ${pcDays === n ? 'primary' : 'ghost'}" data-act="pcdays" data-n="${n}">${t}</button>`).join('')}</div>`;
  if (!IS_LOCAL) return h + '<div class="card"><p class="small">Статистика ПК живе тільки на комп\'ютері: відкрий Надзиратель через «Запустить Надзиратель».</p></div>';
  if (!pcData || pcData.days !== pcDays || Date.now() - pcAt > 60e3) { pcLoad(); if (!pcData || pcData.days !== pcDays) return h + '<div class="card"><p class="small muted">Рахую…</p></div>'; }
  const d = pcData;
  if (!d.ok) return h + '<div class="card"><p class="small">Сервер не відповів. Перезапусти Надзиратель (закрий pythonw у диспетчері або перезавантаж ПК).</p></div>';
  if (!d.tracking || !d.total) h += `<div class="card"><p class="small">Трекер ${d.tracking ? 'ще збирає перші хвилини' : 'не запущений'}. Він стартує сам разом з Windows (ярлик «Облік часу» в автозапуску).</p></div>`;
  if (d.total) {
    const cats = d.byCat.filter(c => c.sec); const maxC = Math.max(...cats.map(c => c.sec));
    const g = d.byCat.find(c => c.cat === 'Ігри') || { sec: 0, prev: 0 }; const st = d.byCat.find(c => c.cat === 'Навчання') || { sec: 0, prev: 0 };
    const cr = d.byCat.find(c => c.cat === 'Творчість') || { sec: 0 };
    const diff = (a, b) => !b ? '' : `<span class="small ${a > b ? 'up' : 'down'}">${a > b ? '▲' : '▼'} ${Math.round(Math.abs(a - b) / b * 100)}%</span>`;
    h += `<div class="card"><h3>Разом за ПК</h3><div class="grid2" style="margin-top:8px">
      <div><div class="stat">${hm(d.total)}</div><div class="stat-label">активно за ${pcDays === 1 ? 'сьогодні' : pcDays + ' дн.'}${pcDays > 1 ? ` · ~${hm(d.total / pcDays)} на день` : ''}</div></div>
      <div><div class="stat">${hm(g.sec)}</div><div class="stat-label">ігри ${diff(g.sec, g.prev)}</div></div>
      <div><div class="stat">${hm(st.sec + cr.sec)}</div><div class="stat-label">навчання + творчість ${diff(st.sec + cr.sec, (st.prev || 0) + (cr.prev || 0))}</div></div>
      <div><div class="stat">${g.sec ? ((st.sec + cr.sec) / g.sec).toFixed(1) : '∞'}</div><div class="stat-label">годин справи на 1 годину ігор</div></div></div>
      <p class="small muted">Час без миші й клавіатури довше 3 хв не рахується (для ігор і відео — 30 хв). Стрілки — порівняння з попереднім таким самим періодом.</p></div>`;
    h += `<div class="card"><h3>По категоріях</h3>${cats.map(c => `<div class="spread small" style="margin-top:8px"><span><b style="color:${PC_COL[c.cat]}">■</b> ${c.cat}</span><span>${hm(c.sec)}</span></div>${pcBar(c.sec, maxC, PC_COL[c.cat])}`).join('')}</div>`;
    if (pcDays > 1) {
      const tot = x => Object.values(x.cats).reduce((a, b) => a + b, 0); const maxD = Math.max(1, ...d.daily.map(tot));
      h += `<div class="card"><h3>По днях</h3><div class="pcdays">${d.daily.map(x => `<div class="pcday" title="${x.day}: ${hm(tot(x))}"><div class="pcstack" style="height:${tot(x) / maxD * 100}%">${d.cats.filter(c => x.cats[c]).map(c => `<i style="flex:${x.cats[c]};background:${PC_COL[c]}"></i>`).join('')}</div><span>${parseKey(x.day).getDate()}</span></div>`).join('')}</div></div>`;
    }
    const maxT = d.top.length ? d.top[0].sec : 0;
    h += `<div class="card"><h3>Топ програм</h3>${d.top.map(t => `<div class="spread small" style="margin-top:8px"><span>${esc(t.name)} <span class="muted">· ${t.cat}</span></span><span>${hm(t.sec)}</span></div>${pcBar(t.sec, maxT, PC_COL[t.cat])}`).join('')}</div>`;
    if (d.sites.length) { const maxS = d.sites[0].sec; h += `<div class="card"><h3>Сайти</h3>${d.sites.map(t => `<div class="spread small" style="margin-top:8px"><span>${esc(t.name)}</span><span>${hm(t.sec)}</span></div>${pcBar(t.sec, maxS)}`).join('')}</div>`; }
    if (d.games.length) h += `<div class="card"><h3>Ігри за період</h3>${d.games.map(t => `<div class="spread small" style="margin-top:6px"><span>${esc(t.name)}</span><b>${hm(t.sec)}</b></div>`).join('')}</div>`;
    const maxH = Math.max(1, ...d.hours);
    h += `<div class="card"><h3>Коли ти за ПК</h3><div class="pchours">${d.hours.map((v, i) => `<div title="${i}:00 — ~${hm(v)}"><i style="height:${v / maxH * 100}%"></i><span>${i % 3 ? '' : i}</span></div>`).join('')}</div>
      <p class="small muted">Середньо за день по годинах.</p>
      ${d.sleep.length ? `<table class="small" style="width:100%;margin-top:6px"><tr class="muted"><td>День</td><td>Сів за ПК</td><td>Відійшов</td></tr>${d.sleep.slice(-7).reverse().map(x => `<tr><td>${dateRu(x.day)}</td><td>${hhmm(x.first)}</td><td>${hhmm(x.last)}</td></tr>`).join('')}</table>` : ''}</div>`;
  }
  if (d.steam && d.steam.length) {
    const games = d.steam.filter(x => x.game); const sum = games.reduce((a, b) => a + b.hours, 0);
    h += `<div class="card"><h3>Steam за весь час</h3><p class="small"><b>${Math.round(sum)} год</b> в іграх — це приблизно ${Math.round(sum / 8)} робочих днів по 8 годин.</p>
      ${games.slice(0, 12).map(x => `<div class="spread small" style="margin-top:6px"><span>${esc(x.name)}${x.installed ? '' : ' <span class="muted">· видалена</span>'}</span><b>${x.hours} год</b></div>`).join('')}
      <p class="small muted">Тільки ігри зі Steam. ZZZ і WuWa теж у Steam, тож вони тут.</p></div>`;
  }
  return h;
}

/* ---------- дневник ---------- */
function weekSummary() {
  const wk = weekKey(dayKey()); const prevWk = addDays(wk, -7);
  const sum = (w, dir) => Array.from({ length: 7 }, (_, i) => S.days[addDays(w, i)]).reduce((a, d) => a + dirMin(d, dir), 0);
  return ['en', 'ja', 'draw', 'sport'].map(d => { const a = sum(wk, d), b = sum(prevWk, d); return a ? `${DIRS[d].name}: ${a} мин${b ? (a > b ? ` — больше, чем на прошлой неделе (${b})` : ` (на прошлой: ${b})`) : ''}` : null; }).filter(Boolean);
}
function viewDiary(day) {
  const k = dayKey(); const wk = weekKey(k);
  const isReflectDay = day.special === 'off' || parseKey(k).getDay() === 0;
  const done = S.reflections.find(r => weekKey(r.date) === wk);
  let h = `<h2>Дневник</h2>` + noteCard(day);
  const ws = weekSummary();
  h += `<div class="card"><h3>Что ты сделал на этой неделе</h3>${ws.length ? `<ul class="small">${ws.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="small muted">Неделя только началась.</p>'}
    ${S.kana.h ? `<p class="small">Кана: ${S.kana.h + S.kana.k} знаков. Это твоё — никто не отнимет.</p>` : ''}</div>`;
  if (done) h += `<div class="card"><h3>Рефлексия недели ✓</h3><p class="small muted">Сделана ${dateRu(done.date)}. Следующая — в выходной или в воскресенье.</p></div>`;
  else if (isReflectDay) {
    const needWorth = !S.reflections.some(r => monthKey(r.date) === monthKey(k) && r.worth);
    h += `<div class="card frost"><h3>Рефлексия недели · 10–15 минут</h3><p class="small muted">Вопросы, а не оценки. Можно коротко.</p>
      ${REFLECT_Q.map((q, i) => `<label class="field"><span>${esc(q)}</span><textarea id="rq${i}"></textarea></label>`).join('')}
      <label class="field"><span>Насколько ты чувствуешь, что втянулся? (1–10)</span><input type="range" id="r-hooked" min="1" max="10" value="5" oninput="this.nextElementSibling.textContent=this.value"><b>5</b></label>
      ${needWorth ? `<label class="field"><span>Раз в месяц: насколько ты сейчас чувствуешь, что чего-то стоишь? (1–10)</span><input type="range" id="r-worth" min="1" max="10" value="5" oninput="this.nextElementSibling.textContent=this.value"><b>5</b></label>` : ''}
      ${(S.counters.life || 0) >= 2 ? `<div class="note small">Повтор: расскажи вслух своими словами, без подсказок, 2 прошлые темы житейской базы — «${esc(LIFE_TOPICS[(dayN() * 7) % Math.min(S.counters.life, LIFE_TOPICS.length)].t)}» и «${esc(LIFE_TOPICS[(dayN() * 7 + 1) % Math.min(S.counters.life, LIFE_TOPICS.length)].t)}». Что забыл — перечитай.</div>` : ''}
      <button class="btn primary" data-act="reflect">Сохранить</button></div>`;
  } else h += `<div class="card"><h3>Рефлексия недели</h3><p class="small muted">Откроется в твой выходной или в воскресенье.</p></div>`;
  const hooked = S.reflections.filter(r => r.hooked).map(r => ({ x: dateRu(r.date), y: r.hooked }));
  const worth = S.reflections.filter(r => r.worth).map(r => ({ x: dateRu(r.date), y: r.worth }));
  h += `<div class="card"><h3>«Втянулся» по неделям</h3>${chart(hooked, 10)}</div>`;
  h += `<div class="card"><h3>«Я чего-то стою» по месяцам</h3><p class="small muted">Это важнее любых минут.</p>${chart(worth, 10)}</div>`;
  if (S.reflections.length) h += `<div class="card"><h3>Прошлые рефлексии</h3>${S.reflections.slice(-4).reverse().map(r => `<details><summary class="small">${dateRu(r.date)}</summary><ul class="small">${r.answers.map((a, i) => a ? `<li><span class="muted">${esc(REFLECT_Q[i])}</span><br>${esc(a)}</li>` : '').join('')}</ul></details>`).join('')}</div>`;
  if (dayN() >= 30 && (!S.lastAdhd || diffDays(S.lastAdhd, k) >= 60)) h += `<div class="card"><h3>Мягкое напоминание</h3><p class="small">Когда появится страховка — можно провериться у специалиста по поводу внимания (СДВГ). Это не диагноз, просто чтобы знать, как тебе удобнее учиться.</p><button class="btn tiny ghost" data-act="adhdok">Понял</button></div>`;
  return h;
}

/* ---------- настройки ---------- */
function viewSettings(day) {
  const s = S.settings; const k = dayKey();
  const canEditGoals = day.special === 'off' || parseKey(k).getDay() === 0;
  const offThisWeek = S.dayOffs[weekKey(k)];
  let h = `<h2>Настройки</h2>
  <div class="card"><h3>Тон системы</h3><div class="grid3">${Object.entries(TONES).map(([id, t]) => `<button class="btn ${s.tone === id ? 'sel' : ''}" data-act="tone" data-id="${id}">${esc(t.name)}</button>`).join('')}</div></div>
  <div class="card"><h3>Шрифт заголовков</h3><div class="grid3">${[['exo', 'Exo 2', "'Exo 2'"], ['rubik', 'Rubik', 'Rubik'], ['oswald', 'Oswald', 'Oswald']].map(([id, n, f]) => `<button class="btn ${(s.font || 'exo') === id ? 'sel' : ''}" style="font-family:${f}" data-act="font" data-id="${id}">${n}</button>`).join('')}</div></div>
  <div class="card"><h3>Звуки и вибрация</h3><label class="row small"><input type="checkbox" id="sfx-on" ${sfxCfg().on ? 'checked' : ''}> Тихие щелчки, звон за «Готово», вибрация на телефоне</label>
    <label class="field"><span>Громкость</span><input type="range" id="sfx-vol" min="0.1" max="1" step="0.05" value="${sfxCfg().vol}"></label></div>
  ${bgCard()}
  <div class="card"><h3>Тишина до и после учёбы</h3><p class="small muted">3 минуты перед заданием — войти в работу. 10 минут после — лёжа или гуляя, с закрытыми глазами, без экрана: так выученное лучше закрепляется. Засчитывается в день, пропуск без штрафа.</p>
    ${['en', 'ja', 'draw'].map(d => `<label class="row small"><input type="checkbox" id="calm-${d}" data-act="calmset" data-id="${d}" ${calmCfg()[d] ? 'checked' : ''}> ${DIRS[d].name}</label>`).join('')}</div>
  <div class="card"><h3>Волны и перерывы</h3><p class="small muted">После нескольких учебных заданий (английский, японский, рисование) — перерыв, чтобы всё улеглось. В перерыв предлагаю дом или спорт. В тяжёлый день перерыв не дольше 30 минут. Начать раньше можно всегда, без штрафа.</p>
    <label class="row small"><input type="checkbox" data-wave="on" ${waveCfg().on ? 'checked' : ''}> Включено</label>
    <div class="grid2"><label class="field"><span>Заданий в волне</span><select data-wave="n">${[2, 3].map(v => `<option value="${v}" ${waveCfg().n === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>Перерыв</span><select data-wave="min">${[45, 60, 90].map(v => `<option value="${v}" ${waveCfg().min === v ? 'selected' : ''}>${v} мин</option>`).join('')}</select></label></div></div>
  <div class="card"><h3>Зоны дня</h3><p class="small muted">Мягко: сначала предлагаю то, что подходит ко времени. Пропущенное утро не сгорает — просто идёт следующим.</p>
    <div class="grid2"><label class="field"><span>Утро до</span><input type="time" id="z-m" value="${fmtMin(zoneCfg().mEnd)}"></label><label class="field"><span>Вечер с</span><input type="time" id="z-e" value="${fmtMin(zoneCfg().eStart)}"></label></div>
    <button class="btn" data-act="savezones">Сохранить зоны</button></div>
  ${guardSettings()}
  <div class="card"><h3>Пробный режим</h3>${inTrial() ? '<p class="small">Сейчас включён. Всё, что нажимаешь, временно.</p><button class="btn" data-act="trialoff">Выйти и вернуть как было</button>' :
    '<p class="small muted">Жми что угодно — «Готово», оценки, режимы. При выходе всё вернётся как было до включения. Настоящие дела в пробе тоже исчезнут.</p><button class="btn" data-act="trialon">Включить пробу</button>'}</div>
  <div class="card"><h3>Выходной на этой неделе</h3>${offThisWeek ? `<p class="small">Выбран: ${dateRu(offThisWeek)} (${WD[parseKey(offThisWeek).getDay()]}).</p>` :
    `<p class="small muted">Плавающий: выбираешь сам. Без блокировок, цепочка не рвётся.</p><button class="btn" data-act="dayoff">Сделать сегодня выходным</button>`}</div>
  <div class="card"><h3>Блоки и порог</h3>
    <label class="field"><span>Длина блока фокуса</span><select id="s-block">${[25, 40, 50].map(m => `<option ${s.block === m ? 'selected' : ''} value="${m}">${m} мин</option>`).join('')}</select></label>
    <label class="field"><span>Порог свободного времени: ${s.threshold}%</span><input type="range" id="s-thr" min="50" max="90" step="5" value="${s.threshold}"></label>
    <label class="field"><span>Субтитры — английский</span><select id="s-suben">${SUB_STAGES.map((x, i) => `<option value="${i}" ${s.subEn === i ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label class="field"><span>Субтитры — японский</span><select id="s-subja">${SUB_STAGES.map((x, i) => `<option value="${i}" ${s.subJa === i ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <button class="btn" data-act="savesettings">Сохранить</button></div>
  <div class="card"><h3>Цели по минутам</h3>${canEditGoals ? '' : '<p class="small muted">Ты сам решил: перестраивать план — только раз в неделю, в день рефлексии (выходной или воскресенье). Зачем: чтобы планирование не съедало дело.</p>'}
    ${ACTIVE_STUDY.concat('sport').map(d => `<label class="field"><span>${DIRS[d].name}: сейчас ${S.dirs[d].cur} мин, цель</span><input type="number" id="g-${d}" value="${S.dirs[d].goal}" min="10" max="240" ${canEditGoals ? '' : 'disabled'}></label>`).join('')}
    ${canEditGoals ? '<button class="btn" data-act="savegoals">Сохранить цели</button>' : ''}</div>
  <div class="card"><h3>Сон</h3><p class="small">Отбой сегодня: <b>${fmtMin(bedtime())}</b>. Сдвиг на 15 минут раньше каждые ${s.shiftEvery} дня, до цели ${fmtMin(s.bedGoal)}. Подъём — в одно время, даже в выходной (±1 час).</p>
    <p class="small muted">Выключение компьютера в отбой — этап 2. Телефон — этап 3.</p></div>
  <div class="card"><h3>Дополнительные блокировки</h3><label class="row small"><input type="checkbox" id="s-adult" ${s.adultOptIn ? 'checked' : ''} data-act="adult"> Добавить сайты для взрослых в дневной список блокировки (до порога)</label>
    <p class="small muted">По твоему желанию. Никаких отчётов и подсчётов по этой теме. Заработает в этапе 2.</p></div>
  <div class="card"><h3>Данные</h3><p class="small muted">Всё хранится только на этом устройстве. Никаких отчётов кому-либо.</p>
    <div class="row"><button class="btn" data-act="export">Скачать копию данных</button><label class="btn">Загрузить копию<input type="file" id="imp" accept=".json" hidden></label></div>
    ${inTrial() ? '' : '<hr class="sep"><button class="btn ghost" data-act="reset">Начать с нуля</button>'}</div>
  <div class="card"><h3>Этапы системы</h3><ol class="small"><li>Планировщик (сейчас) ✓</li><li>Режим «Учёба» на Windows — белый список, отбой</li><li>Приложение для Android</li><li>Уровни строгости, фазы, итоговая оценка</li></ol></div>`;
  return h;
}

/* ---------- окна: тексты ---------- */
function checkinHtml(day) {
  const k = dayKey();
  const back = day.gap >= 3 ? `<p class="small" style="color:var(--soft)">${esc(tone().back)}</p>` : '';
  return `<h2>Как энергия?</h2>${back}<p class="small muted">Одно нажатие. Через 2–3 недели покажу закономерности.</p>
    <div class="grid3"><button class="btn" data-act="energy" data-v="1">Низкая</button><button class="btn" data-act="energy" data-v="2">Нормальная</button><button class="btn" data-act="energy" data-v="3">Высокая</button></div>
    ${!S.dayOffs[weekKey(k)] ? `<hr class="sep"><button class="btn ghost" data-act="dayoff" style="width:100%">Сделать сегодня выходным</button>` : ''}`;
}
function modeHtml(e) {
  const sug = e === 1 ? 'light' : e === 3 ? 'heavy' : 'medium';
  const m = [['light', 'Лёгкий', 'половина минут'], ['medium', 'Средний', 'обычная очередь'], ['heavy', 'Тяжёлый', 'полные цели']];
  return `<h2>Режим дня</h2><p class="small muted">По энергии предлагаю «${m.find(x => x[0] === sug)[1].toLowerCase()}». Выбор за тобой.</p>
    <div class="opts">${m.map(([id, n, d]) => `<button class="btn ${id === sug ? 'sel' : ''}" data-act="mode" data-id="${id}"><b>${n}</b> <span class="muted small">· ${d}</span></button>`).join('')}</div>`;
}
function rateHtml(t, e) {
  const mins = Math.max(1, Math.round(e / 60));
  return `<h2>${esc(t.title)}</h2><p class="small muted">${mins} мин. Частичный результат тоже засчитывается.</p>
    <h3>Как прошло?</h3><div class="grid2" id="r-st"><button class="btn sel" data-act="rpick" data-g="st" data-v="done">Сделал</button><button class="btn" data-act="rpick" data-g="st" data-v="partial">Частично</button></div>
    <h3 style="margin-top:14px">Ощущение</h3><div class="grid3" id="r-feel"><button class="btn" data-act="rpick" data-g="feel" data-v="easy">Легко</button><button class="btn sel" data-act="rpick" data-g="feel" data-v="normal">Нормально</button><button class="btn" data-act="rpick" data-g="feel" data-v="hard">Тяжело</button></div>
    ${t.tpl === 'ja-kana' ? `<label class="field"><span>Сколько новых знаков запомнил?</span><input type="number" id="r-kana" value="${t.kanaNext}" min="0" max="10"></label>` : ''}
    <button class="btn primary big" style="margin-top:16px" data-act="rate" data-id="${t.id}">Готово</button>`;
}
function napEndHtml() {
  return `<h2>Подъём ☀</h2><p>Сразу одно лёгкое дело на 2 минуты — чтобы проснуться и включиться:</p>
    <div class="opts">${TWO_MIN.slice(0, 3).map(x => `<button class="btn" data-act="closenap">${esc(x)}</button>`).join('')}</div>`;
}

/* ---------- действия ---------- */
const A = {
  pcdays(el) { pcDays = +el.dataset.n; render(); },
  checkin() { sheet(checkinHtml(today())); },
  energy(el) { const d = today(); d.energy = +el.dataset.v; save(); sheet(modeHtml(d.energy)); },
  mode(el) {
    const d = today(); d.mode = el.dataset.id; d.checked = true; S.lastActive = dayKey();
    buildTasks(dayKey()); closeSheet(); render(); burst();
  },
  dayoff() {
    const k = dayKey(); const d = today(); S.dayOffs[weekKey(k)] = k; d.special = 'off'; d.checked = true; d.mode = 'light';
    buildTasks(k); closeSheet(); toast('Сегодня выходной. Блокировок нет, цепочка цела. Вечером — рефлексия недели.'); render();
  },
  start(el) {
    const day = today(); const t = day.tasks.find(x => x.id === el.dataset.id); if (!t) return;
    if (needsCalm(t, day) && !t.calmB) { t.calmB = true; startRun('calm', { id: t.id, phase: 'before', planned: calmMin(day, 'before') * 60 }); return; }
    startTask(t);
  },
  calmdone() {
    const r = S.run; if (!r || r.kind !== 'calm') return;
    const mins = Math.round(elapsed() / 60); const day = today(); const t = day.tasks.find(x => x.id === r.id);
    if (mins >= 1) { (day.calm = day.calm || []).push({ dir: t ? t.dir : null, min: mins, phase: r.phase }); giveFrost(mins * 0.5); }
    S.run = null; S.lastActive = dayKey(); save();
    if (r.phase === 'before' && t) startTask(t);
    else { if (day.breakPending) startBreak(day); render(); toast(mins >= 1 ? `Тишина: ${mins} мин. Информация улеглась.` : 'Хорошо.'); }
  },
  calmskip() {
    const r = S.run; if (!r || r.kind !== 'calm') return;
    const day = today(); const t = day.tasks.find(x => x.id === r.id); S.run = null; save();
    if (r.phase === 'before' && t) startTask(t); else { if (day.breakPending) startBreak(day); render(); }
  },
  breakend() { const d = today(); d.breakUntil = null; save(); render(); },
  gcrit() {
    if (!G || !G.critLeft) return;
    sheet(critHtml()); const t0 = Date.now(); clearInterval(gCritTimer);
    gCritTimer = setInterval(() => {
      const b = document.getElementById('c-go'); if (!b) { clearInterval(gCritTimer); return; }
      const left = 60 - Math.floor((Date.now() - t0) / 1000);
      if (left > 0) b.textContent = `Подожди ${left} с`; else { b.disabled = false; b.textContent = `Открыть на ${G.critMin} минут`; clearInterval(gCritTimer); }
    }, 500);
  },
  async gcritgo() {
    const kind = document.querySelector('#c-kind .sel').dataset.v;
    const why = document.getElementById('c-why').value.trim();
    const site = document.getElementById('c-site').value.trim().toLowerCase();
    const target = kind === 'app' ? 'app:' + document.getElementById('c-app').value : site.replace(/^https?:\/\//, '').split('/')[0];
    if (why.length < 3) { toast('Напиши, зачем — хотя бы пару слов.'); return; }
    if (kind === 'site' && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(target)) { toast('Впиши адрес сайта, например chase.com'); return; }
    if (!await guardReq({ type: 'critical', target, reason: why })) { toast('Блокировщик не ответил.'); return; }
    (today().guardLog = today().guardLog || []).push({ t: Date.now(), target, why }); save();
    closeSheet(); toast(kind === 'app' ? 'Открыто на 15 минут.' : 'Открыто на 15 минут в Chrome и Edge.'); setTimeout(guardPoll, 4000);
  },
  gemerg() {
    sheet(`<h2>Аварийный день</h2><p>Для настоящего форс-мажора: больница, срочная работа, документы. Один раз в неделю.</p>
      <p class="small muted">Блоки снимутся через ${G.emergencyWait} минут и до конца дня. Эти минуты — чтобы решение было не импульсом. Отменить можно.</p>
      <button class="btn primary big" data-act="gemerggo">Да, сегодня форс-мажор</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Не надо</button>`);
  },
  async gemerggo() { closeSheet(); if (await guardReq({ type: 'emergency' })) { (today().guardLog = today().guardLog || []).push({ t: Date.now(), target: 'аварийный день' }); save(); toast(`Аварийный день — через ${G.emergencyWait} минут.`); } setTimeout(guardPoll, 4000); },
  async gemergcancel() { await guardReq({ type: 'emergency_cancel' }); setTimeout(guardPoll, 4000); toast('Отменено.'); },
  gstrict() {
    sheet(`<h2>Жёсткий режим</h2><p>С этого момента до порога дня: только белый список сайтов, игры и развлечения закрываются.</p>
      <p class="small muted">Firefox перезапустится (вкладки вернутся). Выключить — только через 48 часов или кодом с бумажки.</p>
      <button class="btn primary big" data-act="gstrictgo">Включить</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Пока нет</button>`);
  },
  async gstrictgo() { closeSheet(); await guardReq({ type: 'strict' }); toast('Моноліт включён.'); setTimeout(guardPoll, 4000); },
  gdisable() {
    sheet(`<h2>Выключить Моноліт?</h2><p>Через 48 часов. Всё это время он работает как обычно, и выключение можно отменить.</p>
      <button class="btn big" data-act="gdisablego">Запустить отсчёт 48 часов</button><button class="btn primary big" style="margin-top:8px" data-act="close">Нет, оставить</button>`);
  },
  async gdisablego() { closeSheet(); await guardReq({ type: 'disable' }); toast('Отсчёт пошёл. Передумаешь — отмени в настройках.'); setTimeout(guardPoll, 4000); },
  async gdisablecancel() { await guardReq({ type: 'disable_cancel' }); toast('Выключение отменено. Держимся.'); setTimeout(guardPoll, 4000); },
  async gcode() {
    const code = (document.getElementById('g-code') || {}).value || '';
    if (code.replace(/[^a-z0-9]/gi, '').length !== 12) { toast('Код — 12 знаков, как на бумажке.'); return; }
    await guardReq({ type: 'code', code }); toast('Проверяю…');
    setTimeout(async () => { await guardPoll(); toast(G && G.mode === 'off' ? 'Моноліт выключен.' : 'Код не подошёл.'); }, 4500);
  },
  async genable() { await guardReq({ type: 'enable' }); toast('Моноліт снова включён.'); setTimeout(guardPoll, 4000); },
  waveset(el) {
    const w = waveCfg();
    if (el.dataset.wave === 'on') w.on = el.checked; else w[el.dataset.wave] = +el.value;
    if (!w.on) today().breakUntil = null;
    save();
  },
  nextstep(el) { const t = today().tasks.find(x => x.id === el.dataset.id); if (t && t.step < t.steps.length - 1) { t.step++; save(); render(); } },
  pause() { const r = S.run; if (!r) return; if (r.paused) { r.start = Date.now(); r.paused = false; } else { r.acc = elapsed(); r.paused = true; } save(); render(); },
  abort() { S.run = null; save(); render(); },
  finish() {
    const r = S.run; if (!r) return; const e = elapsed();
    if (r.kind === 'nap') { S.run = null; save(); sheet(napEndHtml()); render(); return; }
    if (r.kind === 'watch') {
      sheet(`<h2>Что понял?</h2><p class="small muted">Одна строка или 3 новых слова. 20 секунд.</p><textarea id="w-note"></textarea>
        <button class="btn primary big" style="margin-top:12px" data-act="watchdone">Сохранить (${Math.max(1, Math.round(e / 60))} мин)</button>`);
      return;
    }
    const t = today().tasks.find(x => x.id === r.id); if (!t) { S.run = null; save(); render(); return; }
    sheet(rateHtml(t, e));
  },
  rpick(el) { el.parentElement.querySelectorAll('.btn').forEach(b => b.classList.remove('sel')); el.classList.add('sel'); },
  rate(el) {
    const day = today(); const t = day.tasks.find(x => x.id === el.dataset.id); if (!t) return;
    const st = document.querySelector('#r-st .sel').dataset.v; const feel = document.querySelector('#r-feel .sel').dataset.v;
    const e = elapsed(); const mins = Math.max(1, Math.round(e / 60));
    if (e > (S.run?.planned || 1e9) + 60) unlock('flow');
    t.spent += e; t.st = st; t.rate = feel; S.run = null;
    const L0 = level(S.xp[t.dir]).L; S.xp[t.dir] += mins; const L1 = level(S.xp[t.dir]).L;
    if (DIRS[t.dir].adaptive && !day.special && t.tpl !== 'sport-test' && t.tpl !== 'draw-test' && t.tpl !== 'en-test' && t.tpl !== 'en-dmvtest') {
      adapt(t.dir, st === 'partial' ? -0.10 : feel === 'easy' ? 0.15 : feel === 'normal' ? 0.07 : 0);
    }
    if (t.tpl === 'ja-kana') { const n = clamp(+(document.getElementById('r-kana')?.value || 0), 0, 10); S.kana[t.kanaType] = Math.min(t.kanaType === 'h' ? HIRA.length : KATA.length, S.kana[t.kanaType] + n); }
    if (t.tpl === 'draw-copy' && st === 'done') S.counters.copies++;
    if (t.tpl === 'draw-test') S.lastDrawTest = monthKey(dayKey());
    if (t.tpl === 'en-test') S.lastEnTest = monthKey(dayKey());
    if (t.tpl === 'en-dmvtest') S.lastDmvTest = weekKey(dayKey());
    if (t.tpl === 'ja-intro' && st === 'done') S.counters.jaIntro = (S.counters.jaIntro || 0) + 1;
    if (t.dir === 'sport' && t.tpl !== 'sport-test') S.counters.sport++;
    if (t.dir === 'life' && st === 'done') S.counters.life = (S.counters.life || 0) + 1;
    if (t.home === 'recipe' && st === 'done') S.counters.recipes++;
    if (t.tpl === 'return') unlock('comeback');
    if (day.special === 'hard') unlock('hard-day');
    unlock('first-done');
    if (waveOn(day) && WAVE_DIRS.includes(t.dir)) {
      day.waveDone = (day.waveDone || 0) + 1;
      if (day.waveDone % waveCfg().n === 0) { if (needsCalm(t, day) && !t.calmA) day.breakPending = true; else startBreak(day); }
    }
    giveFrost(mins * (st === 'done' ? 1 : 0.5) + 5);
    S.lastActive = dayKey();
    checkAch(); payQuests(); save(); closeSheet(); render(); burst(); SFX.done(); buzz([20, 40, 20]);
    if (L1 > L0) levelUp(t.dir, L1);
    const y = S.days[addDays(dayKey(), -1)]; const a = dirMin(day, t.dir), b = dirMin(y, t.dir);
    let msg = `${tone().done} +${Math.round(mins * (st === 'done' ? 1 : 0.5) + 5)} ❄`;
    if (t.tpl === 'ja-kana') msg += ` · Кана: уже ${S.kana.h + S.kana.k} знаков`;
    else if (b && a > b) msg += ` · ${DIRS[t.dir].name}: сегодня ${a} мин, вчера было ${b}`;
    toast(msg);
    if (t.tpl === 'sport-test') setTimeout(() => A.sporttest(), 600);
    else if (needsCalm(t, day) && !t.calmA) { t.calmA = true; startRun('calm', { id: t.id, phase: 'after', planned: calmMin(day) * 60 }); }
  },
  harder(el) { const t = today().tasks.find(x => x.id === el.dataset.id); if (!t) return; adapt(t.dir, 0.15); if (DIRS[t.dir].adaptive) t.min = minutesFor(t.dir, today()); save(); toast('Запомнил: в следующий раз чуть больше.'); render(); },
  easier(el) {
    const t = today().tasks.find(x => x.id === el.dataset.id); if (!t) return; adapt(t.dir, -0.2);
    if (DIRS[t.dir].adaptive) t.min = Math.max(10, round5(t.min * 0.7)); save(); toast('Сделал полегче. Начать — важнее, чем объём.'); render();
  },
  replace(el) {
    const day = today(); const i = day.tasks.findIndex(x => x.id === el.dataset.id); const t = day.tasks[i]; if (!t || t.dir === 'home') { toast('Это дело не заменяется — но можно нажать «Потом».'); return; }
    day.variant[t.dir] = (day.variant[t.dir] || 0) + 1; day.tasks[i] = genTask(t.dir, day, dayKey()); save(); render();
  },
  knee(el) {
    const day = today(); const i = day.tasks.findIndex(x => x.id === el.dataset.id); if (i < 0) return;
    day.tasks[i] = genTask('sport', day, dayKey(), { kneeLight: true }); save(); render();
    toast('Колено важнее цифр. Если боль, отёк или нестабильность держатся — свяжись с врачом или физиотерапевтом.', 7000);
  },
  later(el) { const day = today(); const i = day.tasks.findIndex(x => x.id === el.dataset.id); if (i < 0) return; const [t] = day.tasks.splice(i, 1); t.later = true; day.tasks.push(t); save(); render(); },
  async openpc(el) {
    if (!ON_PC) { toast('Это открывается только в версии на ПК.'); return; }
    const body = el.dataset.app ? { app: el.dataset.app } : { root: el.dataset.root, path: decodeURIComponent(el.dataset.path || '') };
    try {
      const r = await fetch('/open', { method: 'POST', headers: { 'X-Nadz': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      toast(r.ok ? 'Открываю…' : r.status === 404 ? 'Не нашёл этот файл или папку.' : 'Не получилось открыть.');
    } catch (e) { toast('Сервер не отвечает. Запусти Надзиратель через ярлык.'); }
  },
  trialon() {
    if (S.run) { toast('Сначала заверши таймер.'); return; }
    try { localStorage.setItem(TRIAL_KEY, localStorage.getItem(KEY) || ''); } catch (e) { toast('Браузер не дал сохранить копию.'); return; }
    render(); toast('Пробный режим включён. Жми что угодно — при выходе всё вернётся.', 6000);
  },
  trialoff() {
    sheet(`<h2>Выйти из пробного режима?</h2><p class="small">Всё, что ты нажимал в пробе, исчезнет. Вернётся состояние, которое было до включения.</p>
      <button class="btn primary big" data-act="trialoffgo">Выйти и вернуть как было</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Остаться в пробе</button>`);
  },
  trialoffgo() {
    try {
      const raw = localStorage.getItem(TRIAL_KEY);
      if (raw) localStorage.setItem(KEY, raw); else localStorage.removeItem(KEY);
      localStorage.removeItem(TRIAL_KEY);
    } catch (e) { /* ничего */ }
    location.reload();
  },
  reset() {
    sheet(`<h2>Начать с нуля?</h2><p class="small">Сотрутся дни, иней, уровни, достижения и настройки. Фон останется. Перед сбросом скачаю копию данных — на случай, если передумаешь.</p>
      <button class="btn big" data-act="reset2">Да, дальше</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Нет</button>`);
  },
  reset2() {
    sheet(`<h2>Точно?</h2><p class="small">Это последнее подтверждение. Копия скачается автоматически.</p>
      <button class="btn primary big" data-act="resetgo">Стереть и начать с нуля</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Передумал</button>`);
  },
  resetgo() {
    A.export();
    const bg = S.settings.bg; S = freshState(); if (bg) S.settings.bg = bg; save();
    setTimeout(() => location.reload(), 800);
  },
  savezones() {
    const toMin = id => { const [h, m] = (document.getElementById(id).value || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
    const z = zoneCfg(); const a = toMin('z-m'), b = toMin('z-e');
    if (!(a > DAY_START_HOUR * 60 && b > a)) { toast('Утро должно закончиться раньше, чем начнётся вечер.'); return; }
    z.mEnd = a; z.eStart = b; save(); render(); toast('Зоны сохранены.');
  },
  calmset(el) { const c = calmCfg(); c[el.dataset.id] = el.checked; save(); },
  font(el) { S.settings.font = el.dataset.id; save(); render(); },
  plan() {
    showPlan = !showPlan;
    if (showPlan) planOpenedAt = Date.now(); else { const d = today(); d.thinkSec = (d.thinkSec || 0) + (Date.now() - planOpenedAt) / 1000; save(); }
    render();
  },
  hard() {
    sheet(`<h2>Тяжёлый день</h2><p>${esc(tone().hard)}</p><p class="small muted">Задания станут по 10 минут, рост нагрузки сегодня не считается.</p>
      <button class="btn primary big" data-act="hardgo">Включить</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Не сейчас</button>`);
  },
  hardgo() { const d = today(); d.special = 'hard'; d.checked = true; buildTasks(dayKey()); closeSheet(); render(); },
  talk() {
    sheet(`<h2>Тяжёлый разговор</h2><p>${esc(tone().talk)}</p><p class="small muted">Порог снижен, день засчитывается в цепочку.</p>
      <button class="btn primary big" data-act="talkgo">Включить мягкий режим</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Не сейчас</button>`);
  },
  talkgo() { const d = today(); d.special = 'talk'; d.checked = true; buildTasks(dayKey()); closeSheet(); render(); },
  mood() {
    const opts = [...CALM].sort(() => Math.random() - 0.5).slice(0, 3);
    sheet(`<h2>Накрыло</h2><p class="small muted">Без оценок. Выбери, что сейчас подойдёт — или ничего.</p>
      <div class="opts">${opts.map(o => `<button class="btn" data-act="moodpick">${esc(o)}</button>`).join('')}</div>
      <button class="btn ghost" style="width:100%" data-act="close">Закрыть</button>`);
  },
  moodpick() { closeSheet(); toast('Хорошо. Возвращайся, когда захочешь — очередь подождёт.'); },
  pocket() {
    const p = POCKET[Math.floor(Math.random() * POCKET.length)];
    sheet(`<h2>🎒 Карманный режим</h2><p class="small muted">1–5 минут, без подготовки. Можно бросить на середине.</p>
      <div class="card"><b>${esc(p.t)}</b><div class="small muted">~${p.min} мин</div></div>
      <div class="grid2"><button class="btn primary" data-act="pocketdone" data-t="${esc(p.t)}" data-m="${p.min}">Сделал</button><button class="btn" data-act="pocket">Другое</button></div>`);
  },
  pocketdone(el) {
    const d = today(); d.pocket.push({ t: el.dataset.t, min: +el.dataset.m }); S.counters.pocket++; giveFrost(3); S.lastActive = dayKey();
    checkAch(); payQuests(); save(); closeSheet(); render(); toast('+3 ❄ · Маленькое дело — тоже дело.');
  },
  watch() {
    sheet(`<h2>🎬 Смотрю для учёбы</h2><p class="small muted">Время засчитается в задание направления. Shorts и рекомендации — мимо. В конце — одна строка «что понял».</p>
      <div class="opts">${[['en', 'Английский'], ['ja', 'Японский'], ['draw', 'Рисование'], ['3d', '3D-печать']].map(([id, n]) => `<button class="btn" data-act="watchgo" data-id="${id}">${n}</button>`).join('')}</div>`);
  },
  watchgo(el) { closeSheet(); const id = el.dataset.id; startRun('watch', { dir: id, dirName: id === '3d' ? '3D-печать' : DIRS[id].name, planned: 30 * 60 }); },
  watchdone() {
    const r = S.run; if (!r) return; const e = elapsed(); const mins = Math.max(1, Math.round(e / 60)); const note = document.getElementById('w-note').value.trim();
    const d = today(); d.watch.push({ dir: r.dir, min: mins, note });
    const t = d.tasks.find(x => x.dir === r.dir && !x.st);
    if (t) { t.spent += e; if (t.spent >= t.min * 60) { t.st = 'done'; t.rate = 'normal'; } }
    if (S.xp[r.dir] !== undefined) S.xp[r.dir] += mins;
    S.counters.watch++; giveFrost(mins * 0.5 + 2); S.run = null; S.lastActive = dayKey();
    checkAch(); payQuests(); save(); closeSheet(); render(); toast(`Засчитано: ${mins} мин. ${note ? 'И записано, что понял.' : ''}`);
  },
  rain() { toggleRain(); },
  nap() {
    const bed = bedtime(); const nm = nowMin();
    if (nm > bed - 420) { sheet(`<h2>Поздновато для дневного сна</h2><p class="small">До отбоя меньше 7 часов — сон ночью сломается. Вот дело на 2 минуты, чтобы взбодриться:</p><div class="opts">${TWO_MIN.slice(0, 3).map(x => `<button class="btn" data-act="close">${esc(x)}</button>`).join('')}</div>`); return; }
    sheet(`<h2>Короткий сон</h2><p class="small">Максимум 30 минут с будильником. Потом сразу одно лёгкое дело на 2 минуты.</p><p class="small muted">Не закрывай эту вкладку — будильник звучит, пока она открыта.</p>
      <button class="btn primary big" data-act="napgo">Поставить будильник на 30 мин</button>`);
  },
  napgo() { closeSheet(); startRun('nap', { planned: 30 * 60 }); },
  closenap() { S.run = null; save(); closeSheet(); render(); },
  close() { closeSheet(); },
  note() {
    const d = today(); const did = document.getElementById('n-did').value.trim();
    if (!did) { toast('Хотя бы одну строку — что сделал.'); return; }
    d.note = { did, hindered: document.getElementById('n-hin').value.trim(), tryNext: document.getElementById('n-try').value.trim() };
    S.counters.notes++; checkAch(); payQuests(); save(); render(); toast('Записал. Раз в неделю это пойдёт в рефлексию.');
  },
  reflect() {
    const answers = REFLECT_Q.map((_, i) => document.getElementById('rq' + i).value.trim());
    const worthEl = document.getElementById('r-worth');
    S.reflections.push({ date: dayKey(), answers, hooked: +document.getElementById('r-hooked').value, worth: worthEl ? +worthEl.value : null });
    S.counters.reflections++; giveFrost(20); checkAch(); payQuests(); save(); render(); burst(); toast('Сохранил. Ты учишься анализировать себя сам — это главное.');
  },
  adhdok() { S.lastAdhd = dayKey(); save(); render(); },
  comptest() {
    sheet(`<h2>Замер понимания</h2><p class="small muted">Один и тот же тип ролика, 3–5 минут, без субтитров. Отметь примерно, сколько понял, и ответь себе на 3–5 простых вопросов по смыслу.</p>
      <label class="field"><span>Язык</span><select id="c-lang"><option value="en">Английский</option><option value="ja">Японский</option></select></label>
      <label class="field"><span>Что смотрел (чтобы повторить такой же тип)</span><input type="text" id="c-what"></label>
      <label class="field"><span>Понял примерно: <b id="c-v">30</b>%</span><input type="range" id="c-pct" min="0" max="100" step="5" value="30" oninput="document.getElementById('c-v').textContent=this.value"></label>
      <label class="field"><span>Вопросов по смыслу: верно из 5</span><input type="number" id="c-q" min="0" max="5" value="3"></label>
      <button class="btn primary big" data-act="compsave">Сохранить</button>`);
  },
  compsave() {
    S.tests.comp.push({ date: dayKey(), lang: document.getElementById('c-lang').value, what: document.getElementById('c-what').value, pct: +document.getElementById('c-pct').value, q: +document.getElementById('c-q').value });
    giveFrost(15); checkAch(); save(); closeSheet(); render(); toast('Замер записан. Сравниваем только с собой.');
  },
  sporttest() {
    sheet(`<h2>Спорт-тест</h2><p class="small muted">Бережно к колену: без прыжков и глубоких приседаний. Вниз с турника — медленно или на стул.</p>
      <div class="grid2"><label class="field"><span>Отжимания от кровати</span><input type="number" id="t-push" min="0"></label><label class="field"><span>Подтягивания</span><input type="number" id="t-pull" min="0"></label>
      <label class="field"><span>Планка, сек</span><input type="number" id="t-plank" min="0"></label><label class="field"><span>Ходьба без боли, мин</span><input type="number" id="t-walk" min="0"></label></div>
      <button class="btn primary big" data-act="sportsave">Сохранить</button>`);
  },
  sportsave() {
    const v = id => +(document.getElementById(id).value || 0);
    S.tests.sport.push({ date: dayKey(), push: v('t-push'), pull: v('t-pull'), plank: v('t-plank'), walk: v('t-walk') });
    giveFrost(15); checkAch(); save(); closeSheet(); render(); toast('Точка «было» записана. Дальше — только сравнение с собой.');
  },
  wishadd() {
    const name = document.getElementById('w-name').value.trim(); const price = +document.getElementById('w-price').value;
    if (!name || !(price > 0)) { toast('Нужно название и цена.'); return; }
    S.wish.push({ id: uid(), name, price, bought: false }); save(); render();
  },
  wishbuy(el) { const w = S.wish.find(x => x.id === el.dataset.id); if (!w) return; const need = w.price * 20; if (S.frost < need) return; S.frost -= need; w.bought = true; save(); render(); burst(); toast(`Поздравляю с покупкой: ${esc(w.name)}. Заработано делом.`); },
  wishdel(el) { S.wish = S.wish.filter(x => x.id !== el.dataset.id); save(); render(); },
  theme(el) {
    const t = THEMES.find(x => x.id === el.dataset.id);
    if (!S.themes.includes(t.id)) { if (S.frost < t.cost) { toast(`Нужно ${t.cost} ❄ — у тебя ${S.frost}.`); return; } S.frost -= t.cost; S.themes.push(t.id); burst(); }
    S.settings.theme = t.id; save(); render();
  },
  tone(el) { S.settings.tone = el.dataset.id; save(); render(); toast(`Тон: ${esc(TONES[el.dataset.id].name)}`); },
  savesettings() {
    const s = S.settings; s.block = +document.getElementById('s-block').value; s.threshold = +document.getElementById('s-thr').value;
    s.subEn = +document.getElementById('s-suben').value; s.subJa = +document.getElementById('s-subja').value; save(); render(); toast('Сохранено.');
  },
  savegoals() {
    for (const d of ACTIVE_STUDY.concat('sport')) { const g = clamp(+document.getElementById('g-' + d).value || 10, 10, 240); S.dirs[d].goal = g; S.dirs[d].cur = Math.min(S.dirs[d].cur, g); }
    save(); render(); toast('Цели обновлены.');
  },
  adult(el) { S.settings.adultOptIn = el.checked; save(); },
  async bgdel() { await IDB.del('bg'); bgCfg().has = false; save(); await applyBg(); render(); toast('Фон убран.'); },
  export() {
    const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `nadziratel-${dayKey()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
};

/* ---------- события ---------- */
document.addEventListener('click', e => {
  lastInteract = Date.now(); idleShown = false;
  const tb = e.target.closest('#tabs button');
  if (tb) {
    if (showPlan && tab === 'now') A.plan();
    SFX.click(); tab = tb.dataset.tab; window.scrollTo(0, 0); render(); return;
  }
  if (e.target.id === 'sheet-wrap' && !(S.run && S.run.kind === 'nap')) { closeSheet(); return; }
  const el = e.target.closest('[data-act]');
  if (el && A[el.dataset.act] && el.tagName !== 'INPUT') {
    e.preventDefault();
    if (!['start', 'rate', 'calmdone'].includes(el.dataset.act)) SFX.click();
    A[el.dataset.act](el);
  } else if (e.target.closest('.btn, #tabs button')) SFX.click();
});
document.addEventListener('input', e => {
  const b = bgCfg();
  if (e.target.id === 'bg-tint') { b.tint = +e.target.value; bgVars(); save(); }
  if (e.target.id === 'bg-blur') { b.blur = +e.target.value; bgVars(); save(); }
  if (e.target.id === 'sfx-vol') { sfxCfg().vol = +e.target.value; save(); SFX.tick(); }
  if (e.target.id === 'rain-vol') { S.settings.rainVol = +e.target.value; document.getElementById('rain').volume = rainVol(); save(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 's-adult') A.adult(e.target);
  if (e.target.dataset.act === 'calmset') A.calmset(e.target);
  if (e.target.dataset.wave) A.waveset(e.target);
  if (e.target.id === 'sfx-on') { sfxCfg().on = e.target.checked; save(); SFX.done(); }
  if (e.target.id === 'bg-file' && e.target.files[0]) {
    const f = e.target.files[0];
    if (!/^(image|video)\//.test(f.type)) { toast('Нужна картинка или видео.'); return; }
    if (f.size > 300 * 1024 * 1024) { toast('Файл больше 300 МБ — возьми полегче.'); return; }
    toast('Сохраняю фон…');
    IDB.set('bg', f).then(() => { bgCfg().has = true; save(); return applyBg(); }).then(() => { render(); toast('Фон поставлен. Тонировку и размытие можно подкрутить ниже.'); })
      .catch(() => toast('Не получилось сохранить файл в браузере.'));
  }
  if (e.target.id === 'imp' && e.target.files[0]) {
    e.target.files[0].text().then(txt => { try { const d = JSON.parse(txt); if (!d.days || !d.settings) throw 0; S = Object.assign(freshState(), d); save(); render(); toast('Данные загружены.'); } catch (_) { toast('Это не похоже на копию данных Надзирателя.'); } });
  }
});
document.addEventListener('keydown', () => { lastInteract = Date.now(); idleShown = false; });

// Простой: 15 минут без дела, когда очередь не пуста — мягкое предложение на 2 минуты.
setInterval(() => {
  const d = today();
  if (document.hidden || S.run || idleShown || !d.checked || !nextTask(d) || onBreak(d)) return;
  if (nowMin() >= bedtime() - 60) return;
  // план открыт дольше 10 минут — пора в действие
  if (showPlan && Date.now() - planOpenedAt > 10 * 60e3) { idleShown = true; toast('10 минут на план вышли. Пора в действие — первый шаг на 1–2 минуты.', 8000); return; }
  if (Date.now() - lastInteract > 15 * 60e3) {
    idleShown = true;
    toast(`Есть дело на 2 минуты: <b>${esc(pick(TWO_MIN, Math.floor(Date.now() / 6e4)))}</b>. Или «${esc(nextTask(d).title)}» — старт за 1 минуту.`, 12000);
  }
}, 30e3);

// Смена дня, пока приложение открыто
let lastKey = dayKey();
setInterval(() => { if (dayKey() !== lastKey) { lastKey = dayKey(); checkinShown = false; showPlan = false; if (!S.run) render(); } }, 60e3);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
applyBg();
