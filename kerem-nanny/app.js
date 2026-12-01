// =====================================================================
//  Kerem-nanny — app.js
// =====================================================================
//
//  ▶ איפה מדביקים את מפתחות Firebase?
//  1. כנסו ל-https://console.firebase.google.com ← צרו פרויקט (תוכנית Spark חינמית).
//  2. Authentication ← Sign-in method ← הפעילו Google.
//  3. Firestore Database ← Create database (מצב production).
//  4. Project settings ← Your apps ← Web app (</>) ← העתיקו את אובייקט firebaseConfig
//     והדביקו את הערכים למטה (במקום המחרוזות הריקות).
//  5. Authentication ← Settings ← Authorized domains: ודאו שדומיין האירוח שלכם מופיע.
//  6. עדכנו את האימיילים ב-APP_CONFIG (ובקובץ firestore.rules, בשורה BOOTSTRAP — אותם אימיילים).
//
//  כל עוד apiKey ו-projectId ריקים — האפליקציה רצה ב"מצב הדגמה מקומי":
//  הכל עובד מיד, והנתונים נשמרים ב-localStorage של המכשיר בלבד.
// =====================================================================

const firebaseConfig = {
  apiKey: 'AIzaSyB2zQB5zKycvGP6kMGku6NXQJ_qlR9oBhM',
  authDomain: 'kerem-nanny.firebaseapp.com',
  projectId: 'kerem-nanny',
  storageBucket: 'kerem-nanny.firebasestorage.app',
  messagingSenderId: '967168535642',
  appId: '1:967168535642:web:99f3af6c7a089e89d03c63',
};

// אימיילים (באותיות קטנות). משמשים כברירת מחדל ליצירה ראשונית של config/settings.
// לאחר מכן המקור הקובע הוא המסמך config/settings ב-Firestore (ניתן לעריכה במסך ההגדרות).
const APP_CONFIG = {
  parents: ['hodaya6060@gmail.com', 'shimon.hoter@gmail.com'],
  nanny: '',
};

const FIREBASE_VERSION = '10.14.1';
const USE_FIREBASE = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

import {
  pad, toMin, fmtMin, hoursDecimal, fmtHoursText, fmtMoney, calcDay, calcMonth, round2,
} from './calc.js';

// ---------------------------------------------------------------------
//  קבועים
// ---------------------------------------------------------------------
const STATUS = {
  present: { label: 'נוכחות רגילה', color: 'green' },
  paid_vacation: { label: 'חופשת מטפלת (בתשלום)', color: 'blue' },
  unpaid_vacation: { label: 'חופשת מטפלת (ללא תשלום)', color: 'blue' },
  sick: { label: 'מחלת ילדה', color: 'red' },
  holiday: { label: 'חג / ערב חג', color: 'blue' },
};
const QUICK_TAGS = ['חולה בבית', 'חופש מטפלת', 'איחור באיסוף', 'הבאנו ציוד/אוכל'];
const WEEKDAYS_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

const DEFAULT_SETTINGS = {
  childName: 'כרם',
  nannyName: '',
  nannyPhone: '',
  billingModel: 'global',
  baseRate: 0,
  overtimeRate: 0,
  fixedAddition: 0,
  workDays: [0, 1, 2, 3, 4],
  standardStart: '08:00',
  standardEnd: '16:00',
  graceMinutes: 5,
  roundingInterval: 0,
  sickPaid: true,
  allowedParents: [],
  allowedNanny: '',
};

// ---------------------------------------------------------------------
//  עזרים
// ---------------------------------------------------------------------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const clone = (o) => JSON.parse(JSON.stringify(o));
const lc = (s) => String(s || '').trim().toLowerCase();
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const nowHHMM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDateLong = (s) =>
  new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parseYmd(s));
const fmtMonthLabel = (key) =>
  new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric' }).format(parseYmd(`${key}-01`));
const fmtDM = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const weekdayName = (s) => new Intl.DateTimeFormat('he-IL', { weekday: 'long' }).format(parseYmd(s));
const weekdayShort = (s) => new Intl.DateTimeFormat('he-IL', { weekday: 'short' }).format(parseYmd(s));
const shiftMonth = (key, delta) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

// ---------------------------------------------------------------------
//  מצב גלובלי
// ---------------------------------------------------------------------
const state = {
  user: null,
  role: null, // 'parent' | 'nanny'
  settings: clone(DEFAULT_SETTINGS),
  settingsExists: false,
  attendance: {},
  summaries: {},
  today: ymd(new Date()),
  viewMonth: ymd(new Date()).slice(0, 7),
  tab: 'today',
  online: navigator.onLine,
  pending: false,
};
const canEdit = () => state.role === 'parent';
let store = null;
let settingsDirty = false;

function resolveRole(email, settings, exists) {
  const e = lc(email);
  const parents = (exists ? settings.allowedParents : APP_CONFIG.parents).map(lc);
  const nanny = lc(exists ? settings.allowedNanny : APP_CONFIG.nanny);
  if (parents.includes(e)) return 'parent';
  if (nanny && nanny === e) return 'nanny';
  return null;
}

// ---------------------------------------------------------------------
//  Toast + Undo + Confirm
// ---------------------------------------------------------------------
let toastTimer = null;
function toast(msg, { undo = null, error = false, ms = 3500 } = {}) {
  const el = $('#toast');
  clearTimeout(toastTimer);
  el.className = `toast${error ? ' err' : ''}`;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'ביטול פעולה';
    b.addEventListener('click', () => {
      clearTimeout(toastTimer);
      el.hidden = true;
      undo();
    });
    el.append(b);
  }
  el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 6000 : ms);
}

function confirmDialog(text, yesLabel = 'אישור') {
  return new Promise((resolve) => {
    const dlg = $('#confirmModal');
    $('#confirmText').textContent = text;
    $('#confirmYes').textContent = yesLabel;
    const done = (v) => { dlg.close(); resolve(v); };
    $('#confirmYes').onclick = () => done(true);
    $('#confirmNo').onclick = () => done(false);
    dlg.oncancel = () => resolve(false);
    dlg.showModal();
  });
}

function reportError(err, fallback = 'אירעה שגיאה. נסו שוב.') {
  console.error(err);
  toast(fallback, { error: true });
}

// ---------------------------------------------------------------------
//  שכבת נתונים — מצב מקומי
// ---------------------------------------------------------------------
function createLocalStore() {
  const KEY = 'kerem-nanny-local-v1';
  let data = { settings: null, attendance: {}, summaries: {} };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) data = { ...data, ...JSON.parse(raw) };
  } catch (e) { console.warn('localStorage לא זמין', e); }
  const persist = () => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { toast('לא ניתן לשמור בדפדפן (אחסון חסום או מלא)', { error: true }); }
  };
  const demoRole = () => { try { return localStorage.getItem('kn-demo-nanny') === '1' ? 'nanny' : 'parent'; } catch { return 'parent'; } };

  return {
    kind: 'local',
    async authInit(cb) { cb({ email: 'local@demo', displayName: '' }); },
    async signIn() {},
    async signOut() {},
    async start() {
      state.settings = { ...clone(DEFAULT_SETTINGS), ...(data.settings || {}) };
      state.settingsExists = true;
      state.attendance = { ...data.attendance };
      state.summaries = { ...data.summaries };
      state.role = demoRole();
      return state.role;
    },
    setDemoRole(isNanny) {
      try { localStorage.setItem('kn-demo-nanny', isNanny ? '1' : '0'); } catch { /* noop */ }
      state.role = isNanny ? 'nanny' : 'parent';
    },
    watchMonth() {},
    saveSettings(s) { data.settings = s; state.settings = s; persist(); },
    saveDay(rec) { data.attendance[rec.date] = rec; state.attendance[rec.date] = rec; persist(); },
    deleteDay(date) { delete data.attendance[date]; delete state.attendance[date]; persist(); },
    saveSummary(key, patch) {
      const next = { monthKey: key, manualAdjustment: 0, adjustmentNote: '', isPaid: false, paidAt: null, ...(data.summaries[key] || {}), ...patch };
      data.summaries[key] = next; state.summaries[key] = next; persist();
    },
  };
}

// ---------------------------------------------------------------------
//  שכבת נתונים — Firebase
// ---------------------------------------------------------------------
async function createFirebaseStore(onChange) {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [appM, authM, fsM] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  const app = appM.initializeApp(firebaseConfig);
  const auth = authM.getAuth(app);
  let db;
  try {
    // שמירה מקומית מלאה (IndexedDB) + תמיכה בכמה לשוניות
    db = fsM.initializeFirestore(app, {
      localCache: fsM.persistentLocalCache({ tabManager: fsM.persistentMultipleTabManager() }),
    });
  } catch (e) {
    console.warn('persistentLocalCache לא נתמך, חוזרים להגדרת ברירת מחדל', e);
    db = fsM.getFirestore(app);
  }
  const { doc, collection, query, where, onSnapshot, setDoc, deleteDoc, serverTimestamp } = fsM;

  const unsubs = [];
  const watchedMonths = new Set();
  const pendingByMonth = {};
  let summariesStarted = false;
  const email = () => lc(auth.currentUser?.email);
  const stamp = () => ({ updatedBy: email(), updatedAt: serverTimestamp() });
  const fail = (e) => reportError(e, 'השמירה נכשלה. בדקו הרשאות וחיבור.');

  function watchMonth(key) {
    if (watchedMonths.has(key) || !state.role) return;
    watchedMonths.add(key);
    const q = query(collection(db, 'attendance'), where('monthKey', '==', key));
    unsubs.push(onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      for (const d of Object.keys(state.attendance)) {
        if (d.startsWith(key)) delete state.attendance[d];
      }
      snap.forEach((docSnap) => {
        const v = docSnap.data();
        state.attendance[docSnap.id] = { ...v, date: v.date || docSnap.id, sessions: v.sessions || [], tags: v.tags || [] };
      });
      pendingByMonth[key] = snap.metadata.hasPendingWrites;
      state.pending = Object.values(pendingByMonth).some(Boolean);
      onChange();
    }, (err) => { console.error(err); toast('שגיאת קריאה מהענן', { error: true }); }));
  }

  return {
    kind: 'firebase',
    async authInit(cb) {
      try { await authM.getRedirectResult(auth); }
      catch (e) { console.error(e); showLoginError(e); }
      authM.onAuthStateChanged(auth, (u) => cb(u ? { email: u.email, displayName: u.displayName || '' } : null));
    },
    async signIn() {
      const provider = new authM.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
      if (standalone) return authM.signInWithRedirect(auth, provider);
      try {
        await authM.signInWithPopup(auth, provider);
      } catch (e) {
        if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) {
          return authM.signInWithRedirect(auth, provider);
        }
        throw e;
      }
    },
    async signOut() {
      unsubs.splice(0).forEach((u) => u());
      watchedMonths.clear();
      summariesStarted = false;
      await authM.signOut(auth);
    },
    start() {
      return new Promise((resolve) => {
        let first = true;
        let created = false;
        unsubs.push(onSnapshot(doc(db, 'config', 'settings'), (snap) => {
          const exists = snap.exists();
          const merged = exists
            ? { ...clone(DEFAULT_SETTINGS), ...snap.data() }
            : { ...clone(DEFAULT_SETTINGS), allowedParents: [...APP_CONFIG.parents], allowedNanny: APP_CONFIG.nanny };
          state.settings = merged;
          state.settingsExists = exists;
          state.role = resolveRole(state.user.email, merged, exists);
          if (state.role === 'parent' && !exists && !snap.metadata.fromCache && !created) {
            created = true;
            setDoc(doc(db, 'config', 'settings'), { ...merged, ...stamp() }).catch(fail);
          }
          if (state.role && !summariesStarted) {
            summariesStarted = true;
            unsubs.push(onSnapshot(collection(db, 'monthlySummaries'), (s) => {
              state.summaries = {};
              s.forEach((d) => { state.summaries[d.id] = d.data(); });
              onChange();
            }, (err) => console.error(err)));
          }
          if (state.role) {
            watchMonth(state.today.slice(0, 7));
            watchMonth(state.viewMonth);
          }
          if (first) { first = false; resolve(state.role); } else onChange();
        }, (err) => {
          console.error(err);
          state.role = null;
          if (first) { first = false; resolve(null); } else onChange();
        }));
      });
    },
    watchMonth,
    saveSettings(s) {
      setDoc(doc(db, 'config', 'settings'), { ...s, ...stamp() }).catch(fail);
    },
    saveDay(rec) {
      setDoc(doc(db, 'attendance', rec.date), { ...rec, ...stamp() }).catch(fail);
    },
    deleteDay(date) {
      deleteDoc(doc(db, 'attendance', date)).catch(fail);
    },
    saveSummary(key, patch) {
      setDoc(doc(db, 'monthlySummaries', key), { monthKey: key, ...patch, ...stamp() }, { merge: true }).catch(fail);
    },
  };
}

// ---------------------------------------------------------------------
//  פעולות על רישומי נוכחות
// ---------------------------------------------------------------------
function blankRec(date) {
  return { date, monthKey: date.slice(0, 7), status: 'present', sessions: [], notes: '', tags: [] };
}

/** שומר רישום יום. בצד הלקוח מעדכן state מיד (Optimistic) כדי שהממשק יגיב גם offline. */
function persistDay(rec) {
  if (!canEdit()) { toast('מצב צפייה בלבד', { error: true }); return false; }
  rec.monthKey = rec.date.slice(0, 7);
  rec.updatedBy = lc(state.user?.email);
  state.attendance[rec.date] = rec;
  store.saveDay(rec);
  render();
  return true;
}

function removeDay(date) {
  if (!canEdit()) return;
  delete state.attendance[date];
  store.deleteDay(date);
  render();
}

function restoreDay(date, prev) {
  if (prev) persistDay(clone(prev));
  else removeDay(date);
  toast('הפעולה בוטלה');
}

function checkIn() {
  const date = state.today;
  const prev = state.attendance[date] ? clone(state.attendance[date]) : null;
  const rec = prev ? clone(prev) : blankRec(date);
  if (rec.status !== 'present') { rec.status = 'present'; rec.sessions = []; }
  const t = nowHHMM();
  rec.sessions.push({ checkIn: t, checkOut: null });
  if (persistDay(rec)) toast(`נרשמה כניסה ב-${t}`, { undo: () => restoreDay(date, prev) });
}

function checkOut() {
  const date = state.today;
  const prev = state.attendance[date] ? clone(state.attendance[date]) : null;
  if (!prev) return;
  const rec = clone(prev);
  const open = [...rec.sessions].reverse().find((s) => !s.checkOut);
  if (!open) return;
  const t = nowHHMM();
  if (toMin(t) <= toMin(open.checkIn)) {
    toast('שעת היציאה זהה לשעת הכניסה — נסו שוב בעוד דקה, או השתמשו בעריכה ידנית', { error: true });
    return;
  }
  open.checkOut = t;
  if (persistDay(rec)) toast(`נרשמה יציאה ב-${t}`, { undo: () => restoreDay(date, prev) });
}

function toggleQuickTag(tag) {
  const date = state.today;
  const rec = state.attendance[date] ? clone(state.attendance[date]) : blankRec(date);
  rec.tags = rec.tags || [];
  const i = rec.tags.indexOf(tag);
  if (i >= 0) rec.tags.splice(i, 1); else rec.tags.push(tag);
  persistDay(rec);
}

function saveTodayNote(text) {
  const date = state.today;
  const cur = state.attendance[date];
  if ((cur?.notes || '') === text) return;
  if (!cur && !text) return;
  const rec = cur ? clone(cur) : blankRec(date);
  rec.notes = text;
  if (persistDay(rec)) toast('ההערה נשמרה');
}

// ---------------------------------------------------------------------
//  עיבוד מסכים
// ---------------------------------------------------------------------
function monthRecords(key) {
  return Object.values(state.attendance).filter((r) => r.date.startsWith(key));
}

function renderHeader() {
  const h = new Date().getHours();
  const hello = h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 18 ? 'צהריים טובים' : 'ערב טוב';
  const first = (getGreetName() || state.user?.displayName || '').trim().split(' ')[0];
  $('#greeting').textContent = `${hello}${first ? `, ${first}` : ''}`;
  $('#todayDate').textContent = fmtDateLong(state.today);

  const chip = $('#connChip');
  if (store.kind === 'local') { chip.className = 'chip local'; chip.textContent = 'מצב מקומי'; }
  else if (!state.online) { chip.className = 'chip offline'; chip.textContent = 'אופליין — יסונכרן בהמשך'; }
  else if (state.pending) { chip.className = 'chip syncing'; chip.textContent = 'מסנכרן…'; }
  else { chip.className = 'chip'; chip.textContent = 'מחובר לענן'; }
  $('#roleChip').hidden = canEdit();
  $('#localBanner').hidden = store.kind !== 'local';
  document.body.classList.toggle('readonly', !canEdit());
}

function todayState() {
  const rec = state.attendance[state.today];
  if (!rec) return { rec: null, kind: 'none' };
  if (rec.status !== 'present') return { rec, kind: 'special' };
  const open = rec.sessions.some((s) => s.checkIn && !s.checkOut);
  if (open) return { rec, kind: 'in' };
  if (rec.sessions.length) return { rec, kind: 'done' };
  return { rec, kind: 'none' };
}

function renderToday() {
  const s = state.settings;
  const { rec, kind } = todayState();
  const card = $('#todayCard');
  card.className = 'card status-card';
  let html = '';
  let cta = '';

  if (kind === 'none') {
    html = `<div class="status-label">מצב נוכחי</div><div class="status-main">טרם נרשמה כניסה היום</div>`;
    cta = `<button class="btn cta in" data-action="check-in">הגענו למטפלת (רישום כניסה)</button>`;
  } else if (kind === 'special') {
    html = `<div class="status-label">היום מסומן</div><div class="status-main">${esc(STATUS[rec.status]?.label || '')}</div>`;
    cta = `<button class="btn cta in" data-action="check-in">הגענו למטפלת (רישום כניסה)</button>`;
  } else if (kind === 'in') {
    const open = [...rec.sessions].reverse().find((x) => !x.checkOut);
    const startMs = parseYmd(state.today).getTime() + toMin(open.checkIn) * 60000;
    card.classList.add('in');
    html = `<div class="status-label">${esc(s.childName)} אצל המטפלת</div>
      <div class="status-main">אצל המטפלת מ-${esc(open.checkIn)}</div>
      <div class="timer" id="timer" data-start="${startMs}">00:00:00</div>
      <div class="over-warn" id="overWarn"></div>`;
    cta = `<button class="btn cta out" data-action="check-out">אספנו את ${esc(s.childName)} (רישום יציאה)</button>`;
  } else {
    const c = calcDay(rec, s);
    html = `<div class="status-label">${esc(s.childName)} אצל המטפלת היום</div>
      <div class="status-main">היום הסתיים</div>
      <div class="status-label">סה"כ ${fmtHoursText(c.presenceMin)}${c.overtimeMin ? ` · מתוכן שעות נוספות: ${fmtMin(c.overtimeMin)}` : ''}</div>`;
    cta = `<button class="btn cta again" data-action="check-in">כניסה נוספת (מקטע חדש)</button>`;
  }

  if (rec && (rec.tags?.length || rec.notes)) {
    html += `<div class="mini-tags">${(rec.tags || []).map((t) => `<span class="mini-tag">${esc(t)}</span>`).join('')}</div>`;
    if (rec.notes) html += `<div class="status-notes">${esc(rec.notes)}</div>`;
  }
  card.innerHTML = html;
  $('#ctaWrap').innerHTML = cta;

  const on = new Set(rec?.tags || []);
  $('#quickTags').innerHTML = QUICK_TAGS.map(
    (t) => `<button type="button" class="tag-btn${on.has(t) ? ' on' : ''}" data-action="quick-tag" data-tag="${esc(t)}">${esc(t)}</button>`,
  ).join('');
  const noteEl = $('#todayNote');
  if (document.activeElement !== noteEl) noteEl.value = rec?.notes || '';
  tick();
}

function monthNavHtml() {
  return `<button class="icon-btn" data-action="month-prev" aria-label="חודש קודם">→</button>
    <span class="label">${esc(fmtMonthLabel(state.viewMonth))}</span>
    <button class="icon-btn" data-action="month-next" aria-label="חודש הבא">←</button>`;
}

function dayColor(rec, calc) {
  if (calc.status === 'sick') return 'red';
  if (calc.status !== 'present') return 'blue';
  if (!calc.hasSessions && !calc.open) return 'gray';
  return calc.overtimeMin > 0 ? 'orange' : 'green';
}

function renderCalendar() {
  $$('[data-month-nav]').forEach((el) => { el.innerHTML = monthNavHtml(); });
  const key = state.viewMonth;
  const [y, m] = key.split('-').map(Number);
  $('#calHead').innerHTML = WEEKDAYS_SHORT.map((d) => `<span>${d}</span>`).join('');
  const first = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  let cells = '<span class="cal-blank"></span>'.repeat(first);
  for (let d = 1; d <= count; d++) {
    const date = `${key}-${pad(d)}`;
    const rec = state.attendance[date];
    const dow = new Date(y, m - 1, d).getDay();
    const off = !state.settings.workDays.includes(dow);
    const dot = rec ? `<i class="dot dot-${dayColor(rec, calcDay(rec, state.settings))}"></i>` : '<i class="dot"></i>';
    cells += `<button class="cal-day${off ? ' off' : ''}${date === state.today ? ' today' : ''}" data-action="open-day" data-date="${date}" aria-label="${esc(fmtDateLong(date))}"><span>${d}</span>${dot}</button>`;
  }
  $('#calGrid').innerHTML = cells;

  const days = monthRecords(key).sort((a, b) => a.date.localeCompare(b.date));
  $('#logList').innerHTML = days.length
    ? days.map((rec) => logRowHtml(rec)).join('')
    : '<div class="empty">אין רישומים בחודש זה</div>';
}

function logRowHtml(rec) {
  const c = calcDay(rec, state.settings);
  const col = dayColor(rec, c);
  const sessions = rec.sessions.filter((x) => x.checkIn);
  let main;
  if (rec.status !== 'present') main = `<div class="lr-status">${esc(STATUS[rec.status]?.label)}</div>`;
  else if (sessions.length) main = `<div class="lr-times">${sessions.map((x) => `${esc(x.checkIn)}–${x.checkOut ? esc(x.checkOut) : '…'}`).join(' | ')}</div>`;
  else main = '<div class="lr-status muted">ללא שעות</div>';
  const sub = [...(rec.tags || []), rec.notes].filter(Boolean).join(' · ');
  const total = c.hasSessions ? `${fmtMin(c.presenceMin)}${c.overtimeMin ? `<small>+${fmtMin(c.overtimeMin)}</small>` : ''}` : '';
  return `<button class="log-row c-${col}" data-action="open-day" data-date="${rec.date}">
    <div class="lr-date"><b>${rec.date.slice(8)}</b><span>${esc(weekdayShort(rec.date))}</span></div>
    <div class="lr-main">${main}${sub ? `<div class="lr-sub">${esc(sub)}</div>` : ''}</div>
    <div class="lr-tot">${total}</div></button>`;
}

function getSummary(key) {
  return { manualAdjustment: 0, adjustmentNote: '', isPaid: false, paidAt: null, ...(state.summaries[key] || {}) };
}

function renderSummary() {
  const key = state.viewMonth;
  const summary = getSummary(key);
  const res = calcMonth(key, monthRecords(key), state.settings, summary);
  const k = res.kpis;
  $('#kpis').innerHTML = [
    ['ימי נוכחות בפועל', String(k.attendanceDays), `${k.workDaysInMonth} ימי עבודה בחודש`],
    ['שעות בסיס', fmtMin(k.baseMin), `${hoursDecimal(k.baseMin)} שעות`],
    ['שעות נוספות', fmtMin(k.overtimeMin), `${hoursDecimal(k.overtimeMin)} שעות`],
    ['ימי היעדרות', String(k.absenceDays), `מחלה ${k.sickDays} · חופשה ${k.paidVacationDays + k.unpaidVacationDays} · חג ${k.holidayDays}`],
  ].map(([l, v, s]) => `<div class="kpi"><div class="kpi-label">${l}</div><div class="kpi-value">${esc(v)}</div><div class="kpi-sub">${esc(s)}</div></div>`).join('');

  $('#billLines').innerHTML = res.lines.map((l) => `<div class="bill-line">
      <div>${esc(l.label)}${l.detail ? `<small>${esc(l.detail)}</small>` : ''}</div>
      <div class="bill-amount${l.amount < 0 ? ' neg' : ''}">${l.amount < 0 ? '−' : ''}${fmtMoney(Math.abs(l.amount))}</div></div>`).join('');
  $('#billTotal').innerHTML = `<span>סה"כ לתשלום</span><span dir="ltr">${fmtMoney(res.total)}</span>`;

  const amt = $('#adjAmount'); const note = $('#adjNote');
  if (document.activeElement !== amt) amt.value = summary.manualAdjustment ? String(summary.manualAdjustment) : '';
  if (document.activeElement !== note) note.value = summary.adjustmentNote || '';

  $('#paidToggle').checked = !!summary.isPaid;
  $('#paidToggle').disabled = !canEdit();
  $('#paidLabel').textContent = summary.isPaid ? 'שולם במלואו' : 'טרם שולם';
  $('#paidDateWrap').hidden = !summary.isPaid;
  $('#paidDate').value = summary.paidAt || '';
  $('#paidDate').disabled = !canEdit();
}

function renderSettings() {
  const s = state.settings;
  $('#settingsFields').disabled = !canEdit();
  $('#localDemoCard').hidden = store.kind !== 'local';
  $('#demoNanny').checked = state.role === 'nanny';
  $('#accessCard').hidden = store.kind === 'local';
  $('#accountRow').hidden = store.kind === 'local';
  $('#accountEmail').textContent = state.user?.email || '';
  $('#sTheme').value = getTheme();
  if (document.activeElement !== $('#sGreetName')) $('#sGreetName').value = getGreetName();
  updateBaseRateLabel(s.billingModel);
  if (settingsDirty) return;
  $('#sChild').value = s.childName;
  $('#sNanny').value = s.nannyName;
  $('#sPhone').value = s.nannyPhone;
  $$('input[name=billingModel]').forEach((r) => { r.checked = r.value === s.billingModel; });
  $('#sBase').value = s.baseRate;
  $('#sOT').value = s.overtimeRate;
  $('#sFixed').value = s.fixedAddition;
  $$('#sWorkDays input').forEach((c) => { c.checked = s.workDays.includes(Number(c.value)); });
  $('#sStart').value = s.standardStart;
  $('#sEnd').value = s.standardEnd;
  $('#sGrace').value = s.graceMinutes;
  $('#sRound').value = String(s.roundingInterval);
  $('#sSickPaid').checked = s.sickPaid !== false;
  $('#sParent1').value = s.allowedParents[0] || '';
  $('#sParent2').value = s.allowedParents[1] || '';
  $('#sParent3').value = s.allowedParents[2] || '';
  $('#sParent4').value = s.allowedParents[3] || '';
  $('#sNannyEmail').value = s.allowedNanny || '';
}

function updateBaseRateLabel(model) {
  $('#baseRateLabel').textContent = { global: 'שכר חודשי קבוע', hourly: 'תעריף שעתי', daily: 'תעריף יומי' }[model] || 'תעריף בסיס';
}

function readSettingsForm() {
  const model = ($('input[name=billingModel]:checked') || {}).value || 'global';
  const num = (id) => Number($(id).value);
  const workDays = $$('#sWorkDays input:checked').map((c) => Number(c.value));
  const start = $('#sStart').value; const end = $('#sEnd').value;
  const base = num('#sBase'); const ot = num('#sOT'); const fixed = num('#sFixed') || 0; const grace = num('#sGrace') || 0;
  if (!$('#sChild').value.trim()) return { error: 'יש להזין שם ילדה' };
  if (!(base >= 0) || !(ot >= 0)) return { error: 'התעריפים חייבים להיות מספרים חיוביים' };
  if (!workDays.length) return { error: 'יש לבחור לפחות יום עבודה אחד' };
  if (!(toMin(start) < toMin(end))) return { error: 'שעת הסיום התקנית חייבת להיות אחרי שעת ההתחלה' };
  if (!(grace >= 0)) return { error: 'זמן חסד לא תקין' };

  const settings = {
    childName: $('#sChild').value.trim(),
    nannyName: $('#sNanny').value.trim(),
    nannyPhone: $('#sPhone').value.trim(),
    billingModel: model,
    baseRate: base,
    overtimeRate: ot,
    fixedAddition: fixed,
    workDays,
    standardStart: start,
    standardEnd: end,
    graceMinutes: Math.round(grace),
    roundingInterval: Number($('#sRound').value),
    sickPaid: $('#sSickPaid').checked,
    allowedParents: state.settings.allowedParents,
    allowedNanny: state.settings.allowedNanny,
  };
  if (store.kind === 'firebase') {
    const parents = [...new Set([1, 2, 3, 4].map((i) => lc($(`#sParent${i}`).value)).filter(Boolean))];
    const nanny = lc($('#sNannyEmail').value);
    const emailRe = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
    if ([...parents, nanny].filter(Boolean).some((e) => !emailRe.test(e))) return { error: 'כתובת אימייל לא תקינה' };
    if (!parents.includes(lc(state.user.email))) return { error: 'לא ניתן להסיר את החשבון שלך מרשימת ההורים' };
    settings.allowedParents = parents;
    settings.allowedNanny = nanny;
  }
  return { settings };
}

// ---------------------------------------------------------------------
//  טיימר חי
// ---------------------------------------------------------------------
function tick() {
  const nowDate = ymd(new Date());
  if (nowDate !== state.today) {
    const monthWasToday = state.viewMonth === state.today.slice(0, 7);
    state.today = nowDate;
    if (monthWasToday) state.viewMonth = nowDate.slice(0, 7);
    store?.watchMonth(state.viewMonth);
    render();
    return;
  }
  const t = $('#timer');
  if (!t) return;
  const secs = Math.max(0, Math.floor((Date.now() - Number(t.dataset.start)) / 1000));
  t.textContent = `${pad(Math.floor(secs / 3600))}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}`;
  const s = state.settings;
  const now = new Date();
  const over = now.getHours() * 60 + now.getMinutes() - toMin(s.standardEnd);
  const warn = $('#overWarn');
  const isOver = over > (s.graceMinutes || 0);
  $('#todayCard').classList.toggle('over', isOver);
  warn.textContent = isOver ? `חרגנו משעת הסיום התקנית (${s.standardEnd}) ב-${over} דק׳` : '';
}

// ---------------------------------------------------------------------
//  חלונית עריכת יום
// ---------------------------------------------------------------------
let editing = null;

function openDayModal(date) {
  if (!canEdit()) {
    toast('מצב צפייה בלבד — העריכה זמינה להורים');
    return;
  }
  const s = state.settings;
  const rec = state.attendance[date];
  editing = rec
    ? { date, exists: true, status: rec.status, sessions: clone(rec.sessions), tags: [...(rec.tags || [])], notes: rec.notes || '' }
    : { date, exists: false, status: 'present', sessions: [{ checkIn: s.standardStart, checkOut: s.standardEnd }], tags: [], notes: '' };
  if (rec && rec.status === 'present' && !editing.sessions.length) editing.sessions = [{ checkIn: s.standardStart, checkOut: s.standardEnd }];
  $('#dmTitle').textContent = fmtDateLong(date);
  $('#dmStatus').innerHTML = Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('#dmStatus').value = editing.status;
  $('#dmNotes').value = editing.notes;
  $('#dmDelete').hidden = !editing.exists;
  $('#dmError').textContent = '';
  renderDayModal();
  $('#dayModal').showModal();
}

function renderDayModal() {
  $('#dmSessionsBlock').hidden = editing.status !== 'present';
  $('#dmSessions').innerHTML = editing.sessions.map((s, i) => `<div class="srow">
      <input type="time" value="${esc(s.checkIn || '')}" data-i="${i}" data-f="checkIn" aria-label="שעת כניסה">
      <span class="sep">עד</span>
      <input type="time" value="${esc(s.checkOut || '')}" data-i="${i}" data-f="checkOut" aria-label="שעת יציאה">
      <button type="button" class="rm" data-action="dm-rm" data-i="${i}" aria-label="הסרת מקטע">×</button></div>`).join('');
  const all = [...new Set([...QUICK_TAGS, ...editing.tags])];
  $('#dmTags').innerHTML = all.map((t) => `<button type="button" class="tag-btn${editing.tags.includes(t) ? ' on' : ''}" data-action="dm-tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('');
}

function saveDayModal() {
  const err = (m) => { $('#dmError').textContent = m; };
  const e = editing;
  e.notes = $('#dmNotes').value.trim();
  let sessions = [];
  if (e.status === 'present') {
    sessions = e.sessions.filter((s) => s.checkIn || s.checkOut);
    for (const s of sessions) {
      if (!s.checkIn) return err('חסרה שעת כניסה באחד המקטעים');
      if (!s.checkOut) {
        if (e.date !== state.today) return err('חסרה שעת יציאה (ניתן להשאיר ריק רק להיום)');
        continue;
      }
      if (!(toMin(s.checkOut) > toMin(s.checkIn))) return err('שעת היציאה חייבת להיות אחרי שעת הכניסה');
    }
    const sorted = [...sessions].sort((a, b) => toMin(a.checkIn) - toMin(b.checkIn));
    for (let i = 1; i < sorted.length; i++) {
      if (!sorted[i - 1].checkOut || toMin(sorted[i].checkIn) < toMin(sorted[i - 1].checkOut)) return err('המקטעים חופפים זה לזה');
    }
    sessions = sorted;
  }
  const rec = { date: e.date, monthKey: e.date.slice(0, 7), status: e.status, sessions, notes: e.notes, tags: e.tags };
  if (persistDay(rec)) {
    $('#dayModal').close();
    toast('הרישום נשמר');
  }
}

// ---------------------------------------------------------------------
//  שיתוף וייצוא
// ---------------------------------------------------------------------
function buildWhatsAppText() {
  const s = state.settings;
  const key = state.viewMonth;
  const summary = getSummary(key);
  const res = calcMonth(key, monthRecords(key), s, summary);
  const k = res.kpis;
  const L = [];
  L.push(`שלום${s.nannyName ? ` ${s.nannyName}` : ''} 🌸`);
  L.push(`סיכום חודש ${fmtMonthLabel(key)} — ${s.childName}`);
  L.push('');
  L.push(`📅 ימי נוכחות: ${k.attendanceDays}`);
  L.push(`⏱ סה"כ שעות נוכחות: ${fmtMin(k.presenceMin)} (${hoursDecimal(k.presenceMin)} שעות)`);
  L.push(`⏰ שעות נוספות: ${fmtMin(k.overtimeMin)} (${hoursDecimal(k.overtimeMin)} שעות)`);

  const special = [];
  for (const { rec, calc } of res.days) {
    const extra = [...(rec.tags || []), rec.notes].filter(Boolean).join(', ');
    if (calc.status !== 'present') {
      special.push(`• ${weekdayName(rec.date)} ${fmtDM(rec.date)} — ${STATUS[calc.status].label}${extra ? ` (${extra})` : ''}`);
    } else if (calc.overtimeMin > 0) {
      const times = rec.sessions.filter((x) => x.checkOut).map((x) => `${x.checkIn}–${x.checkOut}`).join(', ');
      special.push(`• ${weekdayName(rec.date)} ${fmtDM(rec.date)} — ${times}, שעות נוספות: ${fmtMin(calc.overtimeMin)}${extra ? ` (${extra})` : ''}`);
    }
  }
  if (special.length) { L.push(''); L.push('ימים חריגים:'); L.push(...special); }

  L.push('');
  L.push('פירוט התשלום:');
  for (const l of res.lines) {
    L.push(`• ${l.label}${l.detail ? ` (${l.detail})` : ''}: ${l.amount < 0 ? '-' : ''}${fmtMoney(Math.abs(l.amount))}`);
  }
  L.push('');
  L.push(`💰 סה"כ לתשלום: ${fmtMoney(res.total)}`);
  if (summary.isPaid) L.push(`✅ שולם${summary.paidAt ? ` בתאריך ${summary.paidAt.split('-').reverse().join('/')}` : ''}`);
  L.push('');
  L.push('תודה רבה על הכל! 🙏');
  return L.join('\n');
}

function normalizePhone(raw) {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d.slice(1).replace(/\D/g, '');
  d = d.replace(/\D/g, '');
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('972')) return d;
  if (d.startsWith('0')) return `972${d.slice(1)}`;
  return d;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function sendWhatsApp() {
  const text = buildWhatsAppText();
  const phone = normalizePhone(state.settings.nannyPhone);
  const url = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  const w = window.open(url, '_blank');
  if (w) {
    try { w.opener = null; } catch { /* noop */ }
  } else {
    copyText(text).then((ok) => toast(ok ? 'לא ניתן לפתוח וואטסאפ — הסיכום הועתק ללוח' : 'לא ניתן לפתוח וואטסאפ', { error: !ok }));
  }
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportCsv() {
  const s = state.settings;
  const key = state.viewMonth;
  const summary = getSummary(key);
  const res = calcMonth(key, monthRecords(key), s, summary);
  const rows = [[
    'תאריך', 'יום', 'סטטוס', 'כניסה', 'יציאה', 'סה"כ שעות (HH:MM)', 'סה"כ שעות (עשרוני)',
    'דקות בסיס', 'דקות נוספות', 'שעות נוספות (HH:MM)', 'תגיות', 'הערות',
  ]];
  for (const { rec, calc } of res.days) {
    const ss = rec.sessions.filter((x) => x.checkIn);
    rows.push([
      rec.date.split('-').reverse().join('/'), weekdayName(rec.date), STATUS[rec.status]?.label || rec.status,
      ss.map((x) => x.checkIn).join(' | '), ss.map((x) => x.checkOut || '').join(' | '),
      calc.hasSessions ? fmtMin(calc.presenceMin) : '', calc.hasSessions ? hoursDecimal(calc.presenceMin) : '',
      calc.baseMin, calc.overtimeMin, fmtMin(calc.overtimeMin), (rec.tags || []).join('; '), rec.notes || '',
    ]);
  }
  rows.push([]);
  rows.push([`סיכום ${fmtMonthLabel(key)}`]);
  rows.push(['ימי נוכחות', res.kpis.attendanceDays]);
  rows.push(['סה"כ שעות נוכחות', hoursDecimal(res.kpis.presenceMin)]);
  rows.push(['שעות נוספות', hoursDecimal(res.kpis.overtimeMin)]);
  rows.push(['ימי מחלה', res.kpis.sickDays]);
  rows.push(['ימי חופשת מטפלת', res.kpis.paidVacationDays + res.kpis.unpaidVacationDays]);
  rows.push([]);
  for (const l of res.lines) rows.push([l.label, round2(l.amount), l.detail]);
  rows.push(['סה"כ לתשלום', res.total]);
  rows.push(['סטטוס תשלום', summary.isPaid ? `שולם${summary.paidAt ? ` ב-${summary.paidAt}` : ''}` : 'טרם שולם']);

  const csv = `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kerem-nanny-${key}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('הקובץ הורד');
}

// ---------------------------------------------------------------------
//  ערכת נושא
// ---------------------------------------------------------------------
function getGreetName() { try { return localStorage.getItem('kn-name') || ''; } catch { return ''; } }
function getTheme() { try { return localStorage.getItem('kn-theme') || 'auto'; } catch { return 'auto'; } }
function applyTheme(t) {
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('meta[name=theme-color]').content = dark ? '#101816' : '#2e9e6b';
}

// ---------------------------------------------------------------------
//  רינדור כללי וניווט
// ---------------------------------------------------------------------
function render() {
  if (!state.role) return;
  renderHeader();
  renderToday();
  renderCalendar();
  renderSummary();
  renderSettings();
}

function setTab(tab) {
  state.tab = tab;
  $$('[data-screen]').forEach((el) => { el.hidden = el.dataset.screen !== tab; });
  $$('.bottom-nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  window.scrollTo({ top: 0 });
}

function changeMonth(delta) {
  state.viewMonth = shiftMonth(state.viewMonth, delta);
  store.watchMonth(state.viewMonth);
  render();
}

function showScreen(which) {
  $('#boot').hidden = which !== 'boot';
  $('#loginScreen').hidden = which !== 'login';
  $('#noAccessScreen').hidden = which !== 'noaccess';
  $('#app').hidden = which !== 'app';
}

function showLoginError(e) {
  const msgs = {
    'auth/popup-closed-by-user': 'חלון ההתחברות נסגר',
    'auth/cancelled-popup-request': '',
    'auth/network-request-failed': 'אין חיבור לאינטרנט',
    'auth/unauthorized-domain': 'הדומיין אינו מורשה ב-Firebase Authentication',
  };
  const el = $('#loginError');
  if (el) el.textContent = e.code in msgs ? msgs[e.code] : 'ההתחברות נכשלה. נסו שוב.';
}

async function onUser(user) {
  if (!user) {
    state.user = null; state.role = null;
    showScreen('login');
    return;
  }
  state.user = user;
  showScreen('boot');
  const role = await store.start();
  if (!role) {
    $('#noAccessEmail').textContent = user.email || '';
    showScreen('noaccess');
    return;
  }
  showScreen('app');
  render();
}

// ---------------------------------------------------------------------
//  אירועים
// ---------------------------------------------------------------------
const actions = {
  'sign-in': async () => {
    $('#loginError').textContent = '';
    try { await store.signIn(); } catch (e) { showLoginError(e); }
  },
  'sign-out': async () => {
    if (!(await confirmDialog('להתנתק מהחשבון?', 'התנתקות'))) return;
    await store.signOut();
    state.attendance = {}; state.summaries = {};
    showScreen('login');
  },
  'check-in': () => checkIn(),
  'check-out': () => checkOut(),
  'quick-tag': (el) => toggleQuickTag(el.dataset.tag),
  'manual-today': () => openDayModal(state.today),
  'month-prev': () => changeMonth(-1),
  'month-next': () => changeMonth(1),
  'open-day': (el) => openDayModal(el.dataset.date),
  'add-day': () => {
    const key = state.viewMonth;
    const date = state.today.startsWith(key) ? state.today : `${key}-01`;
    openDayModal(date);
  },
  'dm-close': () => $('#dayModal').close(),
  'dm-save': () => saveDayModal(),
  'dm-add-session': () => {
    const s = state.settings;
    const last = editing.sessions[editing.sessions.length - 1];
    editing.sessions.push({ checkIn: last?.checkOut || s.standardStart, checkOut: '' });
    renderDayModal();
  },
  'dm-rm': (el) => { editing.sessions.splice(Number(el.dataset.i), 1); renderDayModal(); },
  'dm-tag': (el) => {
    const t = el.dataset.tag;
    const i = editing.tags.indexOf(t);
    if (i >= 0) editing.tags.splice(i, 1); else editing.tags.push(t);
    renderDayModal();
  },
  'dm-delete': async () => {
    if (!(await confirmDialog('למחוק את הרישום של יום זה?', 'מחיקה'))) return;
    const date = editing.date;
    const prev = state.attendance[date] ? clone(state.attendance[date]) : null;
    removeDay(date);
    $('#dayModal').close();
    toast('הרישום נמחק', { undo: () => restoreDay(date, prev) });
  },
  'save-adjustment': () => {
    const raw = $('#adjAmount').value.trim();
    const amount = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(amount)) { toast('סכום לא תקין', { error: true }); return; }
    updateSummary({ manualAdjustment: amount, adjustmentNote: $('#adjNote').value.trim() });
    toast('ההתאמה נשמרה');
  },
  'send-whatsapp': () => sendWhatsApp(),
  'copy-summary': async () => {
    const ok = await copyText(buildWhatsAppText());
    toast(ok ? 'הסיכום הועתק ללוח' : 'ההעתקה נכשלה', { error: !ok });
  },
  'export-csv': () => exportCsv(),
};

function updateSummary(patch) {
  if (!canEdit()) return;
  const key = state.viewMonth;
  const next = { ...getSummary(key), monthKey: key, ...patch };
  state.summaries[key] = next;
  store.saveSummary(key, patch);
  render();
}

function bindEvents() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const fn = actions[el.dataset.action];
    if (fn) Promise.resolve(fn(el, e)).catch((err) => reportError(err));
  });

  $$('.bottom-nav button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

  // חלונית עריכה
  $('#dmStatus').addEventListener('change', (e) => { editing.status = e.target.value; renderDayModal(); });
  $('#dmSessions').addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.f) editing.sessions[Number(t.dataset.i)][t.dataset.f] = t.value;
  });
  $('#dayModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

  // הערה מהירה
  $('#todayNote').addEventListener('change', (e) => saveTodayNote(e.target.value.trim()));

  // סיכום חודשי
  $('#paidToggle').addEventListener('change', (e) => {
    const on = e.target.checked;
    updateSummary({ isPaid: on, paidAt: on ? ($('#paidDate').value || state.today) : null });
  });
  $('#paidDate').addEventListener('change', (e) => updateSummary({ paidAt: e.target.value || null }));

  // הגדרות
  const form = $('#settingsForm');
  form.addEventListener('input', () => { settingsDirty = true; });
  form.addEventListener('change', () => { updateBaseRateLabel(($('input[name=billingModel]:checked') || {}).value); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!canEdit()) return;
    const { settings, error } = readSettingsForm();
    if (error) { toast(error, { error: true }); return; }
    state.settings = settings;
    store.saveSettings(settings);
    settingsDirty = false;
    render();
    toast('ההגדרות נשמרו');
  });
  $('#sTheme').addEventListener('change', (e) => {
    try { localStorage.setItem('kn-theme', e.target.value); } catch { /* noop */ }
    applyTheme(e.target.value);
  });
  $('#sGreetName').addEventListener('input', (e) => {
    try { localStorage.setItem('kn-name', e.target.value.trim()); } catch { /* noop */ }
    renderHeader();
  });
  $('#demoNanny').addEventListener('change', (e) => {
    store.setDemoRole(e.target.checked);
    render();
    setTab('settings');
  });

  window.addEventListener('online', () => { state.online = true; if (state.role) renderHeader(); });
  window.addEventListener('offline', () => { state.online = false; if (state.role) renderHeader(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.role) tick(); });
}

// ---------------------------------------------------------------------
//  אתחול
// ---------------------------------------------------------------------
async function init() {
  applyTheme(getTheme());
  bindEvents();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
  }
  try {
    store = USE_FIREBASE ? await createFirebaseStore(() => { if (state.role) render(); }) : createLocalStore();
  } catch (e) {
    console.error(e);
    // אין רשת בהפעלה ראשונה ואין מטמון של Firebase — לא נעבור בשקט למצב מקומי כדי לא לפצל נתונים
    $('#boot').innerHTML = '<p class="muted" style="padding:24px">לא ניתן לטעון את שירותי הענן. בדקו את החיבור ורעננו את הדף.</p>';
    return;
  }
  setInterval(tick, 1000);
  await store.authInit(onUser);
}

init();
