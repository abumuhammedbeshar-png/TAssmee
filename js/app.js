/* تسميع — التطبيق الرئيسي */
(() => {
  'use strict';
  const M = window.Matcher;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const AR = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const BUILD = 37; // رقم إصدار التطبيق، يظهر في الإعدادات
  const API = 'https://api.alquran.cloud/v1';
  const AUDIO = (ed, n) => `https://cdn.islamic.network/quran/audio/128/${ed}/${n}.mp3`;
  const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const IS_ANDROID = /Android/i.test(navigator.userAgent);
  const RECITERS = [
    ['ar.alafasy', 'مشاري العفاسي'], ['ar.husary', 'محمود خليل الحصري'], ['ar.minshawi', 'محمد صديق المنشاوي'],
    ['ar.abdulbasitmurattal', 'عبد الباسط عبد الصمد (مرتّل)'], ['ar.mahermuaiqly', 'ماهر المعيقلي'],
    ['ar.abdurrahmaansudais', 'عبد الرحمن السديس'], ['ar.saoodshuraym', 'سعود الشريم'],
  ];
  const DIALECTS = [['ar-SA', 'العربية (السعودية)'], ['ar-EG', 'العربية (مصر)'], ['ar-AE', 'العربية (الإمارات)'], ['ar-JO', 'العربية (الأردن)'], ['ar-MA', 'العربية (المغرب)']];

  /* ================= الإعدادات ================= */
  const store = {
    get(k, d) { try { const v = localStorage.getItem('tasmee:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('tasmee:' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
  };
  const DEF = { strict: 'mid', strictBook: 'mid', font: 28, reciter: 'ar.alafasy', lang: 'ar-SA', goal: 150, hidden: false, theme: 'auto', engine: 'auto', server: '', onErr: 'stop', errAlert: 'both', harakat: 'off', view: 'page', paper: 'def', rpEach: '3', rpLoops: '1', rpGap: '0', rpRate: '1', tap: 'word', lp: 'ayah', edge: 'bar', pinch: 'on' };
  // خيارات «العرض واللمس» وقيمها الافتراضية (لزر «استعادة الإعدادات الافتراضية»)
  const DISP = ['view', 'paper', 'theme', 'font', 'tap', 'lp', 'edge', 'pinch'];
  const STORED = store.get('settings', {});
  const S = Object.assign({}, DEF, STORED);
  // من كان على «ترتيل · الجهاز» افتراضياً (دون أن يختاره بنفسه) ينتقل إلى «تلقائي»
  if (!STORED.engineChosen && (!STORED.engine || STORED.engine === 'local')) S.engine = 'auto';
  // «ترتيل · على الجهاز» أُزيل: من اختاره ينتقل إلى «المعلّم» (يعمل على الجهاز أيضاً)
  if (S.engine === 'local') S.engine = 'ctc';
  function saveSettings() { store.set('settings', S); applySettings(); }
  function applySettings() {
    const r = document.documentElement;
    if (S.theme === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', S.theme);
    if (S.paper && S.paper !== 'def') r.setAttribute('data-paper', S.paper); else r.removeAttribute('data-paper');
    r.style.setProperty('--fs', S.font + 'px');
    const hero = getComputedStyle(r).getPropertyValue('--hero').trim();
    if (hero) $('meta[name=theme-color]').setAttribute('content', hero);
    if (R.sess) { R.sess.setStrictness(effStrict(R.kind)); setStopMode(); }
    syncEngines();
  }
  function syncEngines() {
    window.ASR.ServerEngine.url = S.server;
  }

  /* ================= التخزين (IndexedDB مع بديل في الذاكرة) ================= */
  const DB = (() => {
    const mem = {};
    const ms = (s) => (mem[s] = mem[s] || new Map());
    let dbp = null;
    function open() {
      if (!dbp) {
        dbp = new Promise((res, rej) => {
          if (!window.indexedDB) return rej(new Error('no-idb'));
          const r = indexedDB.open('tasmee', 1);
          r.onupgradeneeded = () => { for (const s of ['kv', 'books', 'pdfs', 'sessions']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
      }
      return dbp;
    }
    async function run(s, mode, fn) {
      const db = await open();
      return new Promise((res, rej) => {
        const t = db.transaction(s, mode);
        const q = fn(t.objectStore(s));
        t.oncomplete = () => res(q.result);
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error);
      });
    }
    return {
      async get(s, k) { try { return await run(s, 'readonly', (o) => o.get(k)); } catch (e) { return ms(s).get(k); } },
      async put(s, k, v) { try { await run(s, 'readwrite', (o) => o.put(v, k)); } catch (e) { ms(s).set(k, v); } },
      async del(s, k) { try { await run(s, 'readwrite', (o) => o.delete(k)); } catch (e) { ms(s).delete(k); } },
      async all(s) { try { return await run(s, 'readonly', (o) => o.getAll()); } catch (e) { return Array.from(ms(s).values()); } },
      async clear(s) { try { await run(s, 'readwrite', (o) => o.clear()); } catch (e) { ms(s).clear(); } },
    };
  })();

  /* ================= بيانات القرآن ================= */
  const BASM = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
  let SURAHS = [];
  let QIDX = null;

  async function fetchJSON(url, onProg) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (!onProg || !r.body || !r.body.getReader) return r.json();
    const rd = r.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      chunks.push(value); got += value.length; onProg(got);
    }
    const buf = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    return JSON.parse(new TextDecoder().decode(buf));
  }
  function splitBasmala(text) {
    const parts = text.split(/\s+/);
    let seen = 0, i = 0;
    while (i < parts.length && seen < 4) {
      const n = M.norm(parts[i]);
      if (n) { if (n !== BASM[seen]) return null; seen++; }
      i++;
    }
    while (i < parts.length && !M.norm(parts[i])) i++;
    return seen === 4 && i < parts.length ? { basmala: parts.slice(0, i).join(' '), rest: parts.slice(i).join(' ') } : null;
  }
  function cleanSurah(s) {
    let basmala = '';
    const ayahs = s.ayahs.map((a, i) => {
      let text = a.text;
      if (i === 0 && s.number !== 1 && s.number !== 9) {
        const b = splitBasmala(text);
        if (b) { basmala = b.basmala; text = b.rest; }
      }
      return { k: a.numberInSurah, g: a.number, text };
    });
    return { n: s.number, name: s.name, basmala, ayahs };
  }
  /*
   * نص المصحف مضمَّن في التطبيق: رسم مصحف المدينة (بيانات «حفص» من مجمع الملك فهد، الإصدار ١٨)
   * مع النص الإملائي المقابل لكل آية، للمطابقة مع ما يكتبه التعرّف على الكلام وللبحث.
   * يُحمَّل مرة واحدة (نحو ٥٠٠ ك.ب مضغوطاً) ويُحفظ مع النماذج فيعمل دون إنترنت.
   */
  const HAFS_URL = 'data/quran-hafs.txt?v=18';
  let HAFS = null, hafsLoading = null;
  async function hafsCached() {
    try { const c = await caches.open('tasmee-models'); return !!(await c.match(new URL(HAFS_URL, location.href).href)); } catch (e) { return false; }
  }
  function loadHafs(onProg) {
    if (HAFS) return Promise.resolve(HAFS);
    hafsLoading = hafsLoading || (async () => {
      const url = new URL(HAFS_URL, location.href).href;
      let r = null, c = null;
      try { c = await caches.open('tasmee-models'); r = await c.match(url); } catch (e) { /* ignore */ }
      if (!r) {
        r = await fetch(url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        if (c) await c.put(url, r.clone()).catch(() => {});
      }
      const txt = await r.text();
      const names = [], ay = [], start = [];
      for (const line of txt.split('\n')) {
        if (!line) continue;
        if (line.startsWith('#S|')) { const p = line.split('|'); names[+p[1]] = { name: p[2], en: p[3], ayahs: +p[4] }; continue; }
        if (line[0] === '#') continue;
        const p = line.split('|');
        ay.push({ page: +p[0], juz: +p[1], u: p[2], e: p[3] });
      }
      if (ay.length !== 6236 || names.length !== 115) throw new Error('data ' + ay.length);
      for (let n = 1, g = 0; n <= 114; n++) { start[n] = g; g += names[n].ayahs; }
      // صفحات مصحف المدينة (٦٠٤): كل صفحة تبدأ بآية وتنتهي بآية، فنعرف آياتها وسورها
      const sOf = new Uint8Array(ay.length), pg = [];
      for (let n = 1; n <= 114; n++) for (let k = 0; k < names[n].ayahs; k++) sOf[start[n] + k] = n;
      ay.forEach((a, i) => { const r = pg[a.page] || (pg[a.page] = [i, i + 1]); r[1] = i + 1; });
      store.set('quranAll', 1); // نص المصحف كاملاً على الجهاز: كل سورة تُفتح دون إنترنت
      HAFS = { names, ay, start, sOf, pg };
      // نسخة المصحف الإملائية القديمة (من الإصدارات السابقة) لم تعد لازمة: نوفّر مساحتها
      if (!store.get('oldQuranFreed')) { store.set('oldQuranFreed', 1); DB.del('kv', 'quran').catch(() => {}); }
      return HAFS;
    })().catch((e) => { hafsLoading = null; throw e; });
    return hafsLoading;
  }
  /** سورة بالرسم العثماني: الآيات (للعرض) ونصّها الإملائي (للمطابقة) */
  function hafsSurah(H, n) {
    const s0 = H.start[n], cnt = H.names[n].ayahs;
    const ayahs = [];
    for (let k = 1; k <= cnt; k++) { const a = H.ay[s0 + k - 1]; ayahs.push({ k, g: s0 + k, text: a.u, plain: a.e, page: a.page, juz: a.juz }); }
    const meta = SURAHS.find((x) => x.n === n);
    return { n, name: meta ? meta.name : 'سُورَةُ ' + H.names[n].name, basmala: n !== 1 && n !== 9 ? H.ay[0].u : '', ayahs, madina: true };
  }
  /** أجزاء الصفحة p: لكل سورة فيها آياتها من..إلى (قصار السور تشترك في الصفحة) */
  function pageParts(H, p) {
    const r = H && H.pg && H.pg[p];
    if (!r) return [];
    const out = [];
    for (let i = r[0]; i < r[1]; i++) {
      const n = H.sOf[i], k = i - H.start[n] + 1, last = out[out.length - 1];
      if (last && last.s === n) last.to = k; else out.push({ s: n, from: k, to: k, juz: H.ay[i].juz });
    }
    return out;
  }
  /* سجلّ الصفحات: آخر تسميع لكل صفحة من كل سورة («سورة:صفحة») وكم أخطأ فيها، كي يعود إليها */
  const pageLog = () => store.get('pageLog', {}) || {};
  function savePageLog() {
    if (R.kind !== 'quran' || !R.pages || !R.pages.length || !R.sess) return;
    const log = pageLog();
    let ch = false;
    for (const pg of R.pages) {
      let j = 0, e = 0, h = 0;
      for (let i = pg.start; i < pg.end; i++) {
        const st = R.sess.state[i];
        if (st === 'p') continue;
        j++;
        if (st === 'err') e++; else if (st === 'hint') h++;
      }
      const n = pg.end - pg.start;
      // صفحة لم يسمّع منها إلا قليلاً دون خطأ: لا تمحو ما سُجّل لها من قبل
      if (!j || (!e && !h && j < Math.max(1, n * 0.6))) continue;
      log[R.ref + ':' + pg.p] = { e, h, j, n, at: Date.now(), hid: S.hidden ? 1 : 0 };
      ch = true;
    }
    if (ch) store.set('pageLog', log);
  }
  const daysAgo = (t) => {
    const a = new Date(); a.setHours(0, 0, 0, 0);
    const b = new Date(t); b.setHours(0, 0, 0, 0);
    const d = Math.round((a - b) / 86400000);
    return d <= 0 ? 'اليوم' : d === 1 ? 'أمس' : d === 2 ? 'قبل يومين' : d <= 10 ? `قبل ${AR(d)} أيام` : `قبل ${AR(d)} يوماً`;
  };
  const errWord = (n) => (n === 1 ? 'خطأ واحد' : n === 2 ? 'خطآن' : n <= 10 ? `${AR(n)} أخطاء` : `${AR(n)} خطأً`);
  async function surahList() {
    let l = await DB.get('kv', 'surahs');
    if (l && l.length) return l;
    try {
      const j = await fetchJSON(`${API}/surah`);
      l = j.data.map((s) => ({ n: s.number, name: s.name, en: s.englishName, ayahs: s.numberOfAyahs, type: s.revelationType }));
      await DB.put('kv', 'surahs', l);
    } catch (e) {
      // دون اتصال: الأسماء من نص المصحف المضمَّن
      const H = await loadHafs();
      l = H.names.slice(1).map((x, i) => ({ n: i + 1, name: 'سُورَةُ ' + x.name, en: x.en, ayahs: x.ayahs, type: '' }));
    }
    return l;
  }
  async function getSurah(n) {
    try { return hafsSurah(await loadHafs(), +n); } catch (e) {
      // تعذّر نص المدينة (دون اتصال أول مرة): نسخة محفوظة من قبل بالخط الإملائي
      const s = await DB.get('kv', 'surah:' + n);
      if (s) return s;
      throw e;
    }
  }
  async function quranIndex() {
    if (QIDX) return QIDX;
    const H = await loadHafs();
    QIDX = [];
    for (let n = 1; n <= 114; n++) {
      const name = (SURAHS.find((x) => x.n === n) || {}).name || 'سُورَةُ ' + H.names[n].name;
      for (let k = 1; k <= H.names[n].ayahs; k++) { const a = H.ay[H.start[n] + k - 1]; QIDX.push({ s: n, name, k, text: a.u, w: M.words(a.e) }); }
    }
    return QIDX;
  }
  function lcs(A, B) {
    const n = B.length;
    let prev = new Uint16Array(n + 1), cur = new Uint16Array(n + 1);
    for (let i = 1; i <= A.length; i++) {
      const a = A[i - 1];
      for (let j = 1; j <= n; j++) {
        const b = B[j - 1];
        const eq = a === b || (Math.abs(a.length - b.length) <= 2 && M.sim(a, b) >= 0.8);
        cur[j] = eq ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
      }
      [prev, cur] = [cur, prev];
      cur.fill(0);
    }
    return prev[n];
  }
  function searchQuran(q) {
    const Q = M.words(q).slice(0, 20);
    if (!Q.length || !QIDX) return [];
    const need = Math.max(1, Math.ceil(Q.length * 0.6));
    const res = [];
    for (const a of QIDX) {
      const sc = lcs(Q, a.w);
      if (sc >= need) res.push({ a, sc: sc / Q.length - a.w.length * 0.0004 });
    }
    res.sort((x, y) => y.sc - x.sc);
    return res.slice(0, 8);
  }
  const shortName = (name) => String(name || '').replace(/^سُورَةُ\s+/, '');
  const typeAr = (t) => (t === 'Meccan' ? 'مكية' : 'مدنية');

  /* ================= واجهة عامة ================= */
  let toastT = 0;
  function toast(msg, ms) {
    const t = $('#toast');
    const dock = !$('#quiz').hidden ? $('#qz-foot') : !$('#reader').hidden ? (R.imm ? null : $('#reader .dock')) : $('#bookview').hidden ? $('.tabbar') : null;
    t.style.bottom = (dock ? dock.offsetHeight + 14 : 24) + 'px';
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), ms || 2600);
  }
  let sheetOnClose = null;
  function openSheet(html, onClose) {
    if (!$('#sheet').hidden) closeSheet();
    $('#sheet-body').innerHTML = html;
    $('#sheet').hidden = false;
    const card = $('#sheet .sheet-card');
    if (card) card.scrollTop = 0; // نافذة جديدة تبدأ من أعلاها
    sheetOnClose = onClose || null;
    return $('#sheet-body');
  }
  function closeSheet() {
    if ($('#sheet').hidden) return;
    $('#sheet').hidden = true;
    $('#sheet-body').innerHTML = '';
    const f = sheetOnClose; sheetOnClose = null;
    if (f) f();
  }
  function ringSVG(pct, color, track) {
    const size = 120, sw = 10, r = (size - sw) / 2, c = 2 * Math.PI * r;
    const off = c * (1 - clamp(pct, 0, 100) / 100);
    return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="60" cy="60" r="${r}" fill="none" stroke="${track}" stroke-width="${sw}"/>` +
      `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>`;
  }
  const fmtDur = (s) => AR(Math.floor(s / 60)) + ':' + AR(String(s % 60).padStart(2, '0'));
  const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms || 50); } catch (e) { /* ignore */ } };

  function go(tab) {
    $$('.tab').forEach((s) => { s.hidden = s.dataset.tab !== tab; });
    $$('.tabbar button').forEach((b) => { if (b.dataset.go === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (tab === 'books') renderBooks();
    if (tab === 'progress') renderProgress();
    if (tab === 'quiz' && window.Quiz && Quiz.renderTab) Quiz.renderTab();
    window.scrollTo(0, 0);
    if (window.Guide && (tab === 'books' || tab === 'progress')) Guide.tips(tab);
    if (window.Guide && tab === 'quiz') Guide.tips('quizTab');
  }

  // زر الرجوع في الجوال يغلق الشاشة المفتوحة بدل الخروج من التطبيق
  let navDepth = 0;
  const topOpen = () => !$('#reader').hidden || !$('#bookview').hidden || !$('#admin').hidden || !$('#quiz').hidden;
  function pushNav() { try { history.pushState({ d: ++navDepth }, ''); } catch (e) { /* ignore */ } }
  function navBack() { if (navDepth > 0) history.back(); else closeTop(); }
  function closeTop() { if (!$('#quiz').hidden) Quiz.requestClose(); else if (!$('#reader').hidden) closeReader(); else if (!$('#admin').hidden) closeAdmin(); else if (!$('#bookview').hidden) closeBook(); }
  window.addEventListener('popstate', () => {
    if (!$('#sheet').hidden) { closeSheet(); if (topOpen()) { try { history.pushState({ d: navDepth }, ''); } catch (e) { /* ignore */ } } return; }
    navDepth = Math.max(0, navDepth - 1);
    closeTop();
  });

  /* ================= التعرّف على الكلام ================= */
  class Listener {
    constructor(o) { Object.assign(this, o); this.active = false; this.rec = null; this.starts = []; }
    start() {
      if (!SR) return false;
      this.active = true;
      this._spawn();
      return true;
    }
    _spawn() {
      if (this.onPhraseEnd) this.onPhraseEnd();
      const now = Date.now();
      this.starts = this.starts.filter((t) => now - t < 8000);
      this.starts.push(now);
      if (this.starts.length > 12) { this.active = false; this.onError('loop'); this.onState('idle'); return; }
      const r = new SR();
      r.lang = this.lang;
      r.interimResults = true;
      r.continuous = !IS_ANDROID; // أندرويد يكرّر النص في الوضع المستمر، فنعيد التشغيل بعد كل عبارة
      r.maxAlternatives = this.choose ? 5 : 1; // عدة احتمالات لما سُمع، نختار أقربها إلى النص
      const done = new Set();
      r.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          let tx = res[0] ? res[0].transcript : '';
          let conf = res[0] ? res[0].confidence : undefined;
          if (res.isFinal && this.choose && res.length > 1) {
            const alts = Array.from(res);
            tx = this.choose(alts.map((a) => a.transcript)) || tx;
            const pick = alts.find((a) => a.transcript === tx);
            if (pick && pick !== res[0]) conf = Math.max(pick.confidence || 0, conf || 0);
          }
          if (res.isFinal) { if (!done.has(i)) { done.add(i); this.onFinal(tx, conf); } } else interim += tx + ' ';
        }
        this.onPartial(interim.trim());
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        this.active = false;
        this.onError(e.error);
      };
      r.onend = () => {
        if (this.rec !== r) return;
        if (this.active) setTimeout(() => { if (this.active && this.rec === r) this._spawn(); }, 60);
        else { this.rec = null; this.onState('idle'); }
      };
      this.rec = r;
      try { r.start(); this.onState('listening'); } catch (err) { this.active = false; this.rec = null; this.onError('start'); this.onState('idle'); }
    }
    stop() {
      this.active = false;
      return new Promise((res) => {
        if (!this.rec) { this.onState('idle'); res(); return; }
        const t = setTimeout(res, 1500);
        const prev = this.onState;
        this.onState = (st) => { prev(st); if (st === 'idle') { clearTimeout(t); res(); } };
        try { this.rec.stop(); } catch (e) { this.rec = null; this.onState('idle'); }
      });
    }
  }
  const MIC_ERR = {
    'not-allowed': 'لم يُسمح باستخدام الميكروفون. فعّل الإذن لهذا الموقع من إعدادات المتصفح.',
    'service-not-allowed': 'خدمة التعرّف على الصوت غير متاحة. جرّب متصفح Chrome.',
    'audio-capture': 'لم يُعثر على ميكروفون يعمل.',
    network: 'تعرّف المتصفح يحتاج اتصالاً بالإنترنت. لتسميع القرآن دون إنترنت جهّز «المعلّم» من الإعدادات.',
    'language-not-supported': 'هذه اللغة غير مدعومة للتعرّف على الصوت في متصفحك.',
    loop: 'توقّف الاستماع. اضغط الميكروفون للمتابعة.',
    start: 'تعذّر تشغيل الميكروفون. أعد المحاولة.',
    'engine-load': 'تعذّر تشغيل محرّك التعرّف. تحقّق من اتصالك بالإنترنت، أو اختر محرّكاً آخر من الإعدادات.',
    'engine-run': 'تعذّر التعرّف على هذا المقطع. تابع القراءة.',
    'engine-unsupported': 'متصفحك لا يدعم تشغيل النموذج على الجهاز. اختر «خادم» أو «المتصفح» من الإعدادات.',
    'no-server': 'أدخل رابط خادم التعرّف من الإعدادات أولاً.',
    'tilawa-load': 'تعذّر تحميل «تلاوة». تحقّق من اتصالك بالإنترنت، أو بدّل إلى «المعلّم» من زر المحرّك في شاشة التسميع.',
    'ctc-load': 'تعذّر تحميل «المعلّم». تحقّق من اتصالك بالإنترنت، أو اختر محرّكاً آخر من الإعدادات.',
    server: 'تعذّر الوصول إلى خادم التعرّف. تأكد أن الخادم يعمل.',
  };
  const ENGINE_NAME = { browser: 'تعرّف المتصفح', server: 'نموذج التلاوة على خادمك', ctc: '«المعلّم» على جهازك (تجريبي)', tilawa: '«تلاوة» على جهازك (تجريبي)' };
  const ENGINE_SHORT = { browser: 'المتصفح', server: 'خادمك', ctc: '«المعلّم»', tilawa: '«تلاوة»' };
  // «تلاوة» (Tilawa v2): محرّك ثانٍ على الجهاز إلى جانب «المعلّم»، يتابع القارئ كلمةً كلمة أثناء القراءة
  const TLE = () => window.Tilawa && window.Tilawa.Engine;
  const tlSupported = () => !!(TLE() && window.Worker && window.WebAssembly && window.caches);
  const TLOFF = { model: false, ref: false, runtime: false };
  const tlOffline = () => TLOFF.model && TLOFF.ref && TLOFF.runtime;
  // النماذج مدرَّبة على القرآن فقط، فالكتب تبقى على تعرّف المتصفح
  // «تلقائي»: «المعلّم» إن أمكن تشغيله في المتصفح، وإلا تعرّف المتصفح
  const ctcSupported = () => !!(window.Worker && window.WebAssembly && window.caches);
  // ما يلزم «المعلّم» ليعمل دون إنترنت: النموذج، ومحرّك التشغيل، ونص المصحف كاملاً (يُحدَّث في offlineCheck)
  const OFF = { model: false, runtime: false, quran: false, checked: false };
  /*
   * المحرّكات التي أوقفها المدير من «لوحة المدير» (Firestore: config/app.engineOff)، تصل كل المستخدمين دون رفع ملفات.
   * تُحفظ آخر نسخة على الجهاز فتعمل دون اتصال. الإيقاف يخصّ تسميع القرآن والتمارين؛ الكتب والبحث بالتلاوة على تعرّف المتصفح دائماً.
   */
  const ENG_KEYS = ['ctc', 'tilawa', 'browser', 'server'];
  const cleanOff = (o) => { const r = {}; for (const k of ENG_KEYS) if (o && o[k] === true) r[k] = true; return r; };
  let ENGOFF = cleanOff(store.get('engOff', {}));
  const engOn = (e) => !ENGOFF[e];
  const engAvail = (e) => (e === 'ctc' ? ctcSupported() : e === 'tilawa' ? tlSupported() : e === 'browser' ? !!SR : e === 'server' ? !!String(S.server || '').trim() : false);
  /** «تلقائي»: أول محرّك متاح غير موقوف: «المعلّم» ثم «تلاوة» ثم تعرّف المتصفح */
  function autoEngine() {
    for (const e of ['ctc', 'tilawa', 'browser']) if (engOn(e) && engAvail(e)) return e;
    return ctcSupported() ? 'ctc' : 'browser'; // كل المتاح موقوف (لا يحدث عادةً): لا نترك القارئ دون محرّك
  }
  // kind: 'quran' (تسميع سورة) · 'search' (البحث بالتلاوة) · غير ذلك (الكتب)
  const engineFor = (kind) => {
    if (kind !== 'quran' && kind !== 'search') return 'browser';
    let e = S.engine === 'auto' ? autoEngine() : S.engine;
    if (e === 'tilawa' && !tlSupported()) e = autoEngine();
    // محرّك أوقفه المدير: نستعمل أول محرّك متاح غير موقوف
    if (kind === 'quran' && !engOn(e)) e = autoEngine();
    // دون إنترنت: تعرّف المتصفح والخادم لا يعملان، و«المعلّم» أو «تلاوة» يعمل إن كان محفوظاً على الجهاز
    if (kind === 'quran' && !navigator.onLine && ctcSupported()) {
      const ctcOff = engOn('ctc') && OFF.model && OFF.runtime, tlOff = engOn('tilawa') && tlSupported() && tlOffline();
      if (e === 'tilawa' ? !tlOff : e === 'ctc' ? !ctcOff : true) { if (ctcOff) e = 'ctc'; else if (tlOff) e = 'tilawa'; }
    }
    // «المعلّم» و«تلاوة» يقارنان بما يجب أن يُقرأ، فلا يصلحان للبحث عن آية مجهولة
    if ((e === 'ctc' || e === 'tilawa') && kind === 'search') e = SR || !S.server ? 'browser' : 'server';
    return ENGINE_NAME[e] ? e : 'browser';
  };
  const canListen = (kind) => (engineFor(kind) === 'browser' ? !!SR : !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia));
  function makeListener(kind, h) {
    const e = engineFor(kind);
    if (e === 'browser') return SR ? new Listener(h) : null;
    if (e === 'tilawa') return new window.Tilawa.Listener(h);
    const A = window.ASR;
    return new A.ModelListener(Object.assign({ engine: e === 'ctc' ? A.CtcEngine : A.ServerEngine }, h));
  }
  // تعرّف المتصفح أقل دقة مع التلاوة، فنتساهل معه ما لم يختر المستخدم دقة بنفسه
  // الكتب لها دقّتها الخاصة (الافتراضي «متوسطة»)، والقرآن: ما اختاره المستخدم، أو متساهلة مع تعرّف المتصفح
  const effStrict = (kind) => {
    if (kind !== 'quran' && kind !== 'search') return S.strictBook || 'mid';
    return S.strictChosen ? S.strict : engineFor(kind) === 'browser' ? 'low' : S.strict;
  };
  const needsConsent = (kind) => {
    const e = engineFor(kind);
    if (e === 'tilawa') return !TLE().ready && !S.tlOk;
    return e === 'ctc' && !window.ASR.CtcEngine.ready && !S.ctcOk;
  };
  function askModelDownload(go, kind) {
    if (engineFor(kind || 'quran') === 'tilawa' && !S.tlOk) {
      const T = TLE();
      openSheet(`<h3>تحميل «تلاوة» (تجريبي)</h3>
        <p>«تلاوة» محرّك ثانٍ يعمل على جهازك إلى جانب «المعلّم»: يتابعك <b>كلمةً كلمة أثناء القراءة</b> دون أن ينتظر وقفتك، وينبّهك إلى الكلمة الخاطئة أو الناقصة أو المقطع المتجاوَز. سيُحمَّل مرة واحدة: نحو ${AR(Math.round(T.bytes() / 1048576))} م.ب للنموذج و٨ م.ب لمرجع المصحف${window.ASR.CtcEngine.ready || OFF.runtime ? '' : ' و١٠ م.ب لمحرّك التشغيل'}. يُستحسن الاتصال بشبكة Wi-Fi.</p>
        <p class="note"><b>تستطيع التبديل بينه وبين «المعلّم» متى شئت</b> من زر المحرّك أسفل شاشة التسميع أو من الإعدادات، فجرّب الاثنين واختر الأدق مع صوتك. وبعد التحميل يعمل دون إنترنت، ولا يغادر صوتك جهازك.</p>
        <div class="row"><button class="btn primary" id="md-ok">حمّل وابدأ</button><button class="btn ghost" id="md-no">استخدم «المعلّم»</button></div>
        <p class="note tl-credit">محرّك Tilawa مفتوح المصدر (tilawa.dev)، ونموذجه برخصة CC BY 4.0.</p>`);
      $('#md-ok').onclick = () => { S.tlOk = true; store.set('settings', S); closeSheet(); go(); };
      $('#md-no').onclick = () => { S.engine = 'ctc'; S.engineChosen = true; saveSettings(); closeSheet(); renderEngPill(); askModelDownload(go, kind); };
      return;
    }
    if (engineFor(kind || 'quran') === 'ctc' && !S.ctcOk) {
      openSheet(`<h3>تحميل «المعلّم» (تجريبي)</h3>
        <p>«المعلّم» نموذج يسمع تلاوتك ويقارنها بالآيات حرفاً حرفاً، فيصحّح بسرعة كبيرة حتى على الجوالات التي لا تدعم تسريع الرسوميات. سيُحمَّل إلى جهازك مرة واحدة: نحو ٢٣ م.ب للنموذج و١٠ م.ب لمحرّك التشغيل. يُستحسن الاتصال بشبكة Wi-Fi، وإن انقطع التحميل يُستكمل من حيث توقف.</p>
        <p class="note"><b>يعمل بالإنترنت ودونه:</b> بعد التحميل يعمل داخل جهازك، ولا يغادره صوتك، ونحفظ معه نص المصحف كاملاً (نحو ٢ م.ب) كي تُفتح كل سورة دون اتصال. ما زال تجريبياً: إن رأيت تصحيحاً غير دقيق فأخبرنا، أو اختر محرّكاً آخر من الإعدادات.</p>
        <div class="row"><button class="btn primary" id="md-ok">حمّل وابدأ</button><button class="btn ghost" id="md-no">استخدم تعرّف المتصفح</button></div>`);
      $('#md-ok').onclick = () => { S.ctcOk = true; store.set('settings', S); closeSheet(); go(); };
      $('#md-no').onclick = () => { S.engine = 'browser'; S.engineChosen = true; saveSettings(); closeSheet(); go(); };
      return;
    }
    go();
  }
  function micError(code, detail) {
    // التفاصيل التقنية (مثل «model: HTTP 404») تساعد على معرفة سبب تعذّر التحميل
    const msg = (MIC_ERR[code] || 'حدث خطأ في الاستماع. أعد المحاولة.') + (detail && /load|unsupported/.test(code) ? ` (${detail})` : '');
    toast(msg, 7000);
    const h = $('#r-heard');
    if (h && !$('#reader').hidden) { h.textContent = msg; h.classList.remove('on'); }
  }

  const secs = (ms, d) => AR((ms / 1000).toFixed(d)).replace('.', '٫'); // ثوانٍ بفاصلة عربية
  /* ---------- التبديل بين المحرّكات: «المعلّم» و«تلاوة» (وتعرّف المتصفح) ---------- */
  const ENG_INFO = {
    ctc: { t: '«المعلّم»', d: 'يسمع الأصوات ويقارنها بالآية حرفاً حرفاً، ويصحّح بعد كل وقفة قصيرة، ويتتبّع الحركات إن شغّلتها من الإعدادات. نحو ٣٣ م.ب.' },
    tilawa: { t: '«تلاوة»', d: 'جديد: يتابعك كلمةً كلمة أثناء القراءة دون أن ينتظر وقفتك، وينبّهك إلى الكلمة الخاطئة أو الناقصة أو المقطع المتجاوَز. لا يتتبّع الحركات. نحو ٣٢ م.ب.' },
    browser: { t: 'تعرّف المتصفح', d: 'فوري ولا يحتاج تحميلاً، لكنه يحتاج الإنترنت وغير مدرَّب على التلاوة.' },
  };
  /** حالة المحرّك على الجهاز: جاهز / محفوظ / يحتاج تحميلاً */
  async function engTag(e) {
    if (e === 'browser') return SR ? '' : 'غير متاح في متصفحك';
    if (e === 'ctc') {
      const C = window.ASR.CtcEngine;
      if (!ctcSupported()) return 'غير متاح في متصفحك';
      if (C.ready) return '✓ جاهز';
      const k = await C.stored();
      return k === 'saved' ? '✓ محفوظ على جهازك' : k === 'partial' ? 'تحميل لم يكتمل' : 'يُحمَّل عند أول استعمال';
    }
    if (e === 'tilawa') {
      if (!tlSupported()) return 'غير متاح في متصفحك';
      if (TLE().ready) return '✓ جاهز';
      const k = await TLE().stored();
      return k === 'saved' ? '✓ محفوظ على جهازك' : k === 'partial' ? 'تحميل لم يكتمل' : 'يُحمَّل عند أول استعمال';
    }
    return '';
  }
  function renderEngPill() {
    const row = $('#r-engrow');
    if (!row) return;
    // يظهر حين يكون هناك ما يُبدَّل إليه: محرّكان متاحان على الأقل لم يوقفهما المدير
    const show = R.kind === 'quran' && ['ctc', 'tilawa', 'browser'].filter((e) => engOn(e) && engAvail(e)).length >= 2;
    row.hidden = !show;
    if (show) $('#r-eng-n').textContent = ENGINE_SHORT[engineFor('quran')] || '';
  }
  /** لا نُبقي نموذجين في ذاكرة الجوال معاً: نغلق المحرّك الآخر إن كان جاهزاً (يُعاد فتحه من الجهاز عند الحاجة) */
  function freeOtherEngine() {
    const e = engineFor('quran'), C = window.ASR.CtcEngine, T = TLE();
    if (e !== 'ctc' && C.ready) C.reset();
    if (e !== 'tilawa' && T && T.ready) T.reset();
  }
  function setEngine(e) {
    if (S.engine === e) return;
    if (R.listener) stopListening();
    S.engine = e; S.engineChosen = true;
    freeOtherEngine();
    if (e === 'tilawa') store.set('tlNoteHide', 1);
    saveSettings();
    renderEngPill();
    if ($('#eng-panel')) renderEngPanel();
    if (!$('#reader').hidden && R.kind === 'quran') {
      const h = $('#r-heard');
      h.classList.remove('on', 'bad', 'good');
      h.textContent = `المحرّك الآن: ${ENGINE_NAME[engineFor('quran')]} · اضغط الميكروفون وتابع`;
    }
    toast(`بدّلتَ إلى ${ENGINE_SHORT[e]}. تستطيع العودة متى شئت`, 3000);
  }
  function openEngSwitch() {
    const cur = engineFor('quran');
    const list = ['ctc', 'tilawa', 'browser'].filter((e) => (engOn(e) && engAvail(e)) || e === cur);
    openSheet(`<h3>محرّك التسميع</h3>
      <p class="note">جرّب «المعلّم» و«تلاوة» وبدّل بينهما متى شئت؛ تقدّمك محفوظ ولا يتأثر بالتبديل. اختر الأدق مع صوتك وطريقة قراءتك.</p>
      <div class="englist">${list.map((e) => `<button type="button" class="engopt" data-eng="${e}" aria-pressed="${e === cur}"><span class="dot"></span><span class="tx"><b>${ENG_INFO[e].t}</b><span>${ENG_INFO[e].d}</span><span class="tag" data-tag="${e}"></span></span></button>`).join('')}</div>
      <p class="note">الكتب والبحث بالتلاوة يستعملان تعرّف المتصفح دائماً. وتجد هذا الاختيار أيضاً في الإعدادات.</p>
      <p class="note tl-credit">«تلاوة»: محرّك Tilawa مفتوح المصدر (tilawa.dev)، ونموذجه برخصة CC BY 4.0.</p>`);
    for (const e of list) engTag(e).then((t) => { const el = $(`#sheet [data-tag="${e}"]`); if (el) { el.textContent = t; el.classList.toggle('need', !/✓/.test(t)); } });
    $$('#sheet .engopt').forEach((b) => b.addEventListener('click', () => {
      $$('#sheet .engopt').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      setEngine(b.dataset.eng);
      setTimeout(closeSheet, 250);
    }));
  }
  /** إعدادات المحرّكات من المدير (config/app.engineOff): تُطبَّق فوراً، وتُحفظ للعمل دون اتصال */
  function applyEngCfg(off) {
    const next = cleanOff(off);
    if (JSON.stringify(next) === JSON.stringify(ENGOFF)) return;
    ENGOFF = next;
    store.set('engOff', ENGOFF);
    // محرّك يعمل الآن وقد أُوقف: نوقف الاستماع ونُعلم القارئ
    if (R.listener && R.kind === 'quran' && R.leng && !engOn(R.leng)) {
      stopListening();
      toast(`أوقفت إدارة التطبيق ${ENGINE_SHORT[R.leng] || ''}، فيُستعمل الآن ${ENGINE_SHORT[engineFor('quran')] || ''}. اضغط الميكروفون وتابع`, 5000);
    }
    const C = window.ASR.CtcEngine, T = TLE();
    if (!engOn('ctc') && C.ready && !R.listener) C.reset();
    if (!engOn('tilawa') && T && T.ready && !R.listener) T.reset();
    renderEngPill(); renderOffNote(); renderTlNote();
    if ($('#eng-panel') && $('#sheet .seg[data-k="engine"]')) openSettings();
    if (!$('#admin').hidden) renderEngAdmin();
  }

  /** بطاقة في الصفحة الرئيسية (مرة واحدة): «تلاوة» متاح إلى جانب «المعلّم»، والتبديل بينهما ممكن */
  function renderTlNote() {
    const el = $('#tlnote');
    if (!el) return;
    if (!tlSupported() || !engOn('tilawa') || store.get('tlNoteHide') || S.engine === 'tilawa' || !$('#offnote') || $('#offnote').innerHTML.trim()) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="offnote"><span class="ic"><svg><use href="#i-swap"/></svg></span>
      <div class="tx"><b>جديد: محرّك «تلاوة» إلى جانب «المعلّم»</b><span>يتابعك كلمةً كلمة أثناء القراءة. تستطيع التبديل بين المحرّكين متى شئت من زر «المحرّك» في شاشة التسميع أو من الإعدادات.</span>
      <div class="acts"><button class="btn sm gold" type="button" id="tl-try">جرّب «تلاوة»</button><button class="btn sm ghost light" type="button" id="tl-later">حسناً</button></div></div></div>`;
    $('#tl-later').onclick = () => { store.set('tlNoteHide', 1); el.innerHTML = ''; };
    $('#tl-try').onclick = () => { store.set('tlNoteHide', 1); el.innerHTML = ''; openEngSwitch(); };
  }

  /* ================= شاشة التسميع ================= */
  const R = { kind: null, ref: null, title: '', sub: '', words: [], sess: null, els: [], live: [], listener: null, t0: 0, sid: null, lang: 'ar-SA', log: '', audio: null, ayahs: [], extra: {}, prevCur: 0, wake: null };

  function buildText(blocks, base) {
    base = base || 0; // عند إلحاق صفحة: ترقيم الكلمات يبدأ بعد ما سبقها
    const words = [], html = [], ayahs = [], pages = [];
    let wrap = '';
    const open = (c) => { if (wrap !== c) { if (wrap) html.push('</div>'); html.push(`<div class="${c}">`); wrap = c; } };
    const close = () => { if (wrap) html.push('</div>'); wrap = ''; };
    const W = (toks) => toks.map((t) => { const i = base + words.length; words.push(t); return `<span class="w" data-i="${i}">${esc(t.disp)}</span>`; }).join(' ');
    // كل صفحة من المصحف في قسم وحدها: في «عرض الصفحات» تُقلَّب بالسحب، وفي العرض المتصل لا أثر للقسم
    let sec = 0;
    const endSec = () => { if (sec) html.push(`<footer class="mfoot"><span>${AR(sec)}</span></footer></div></section>`); sec = 0; };
    for (const b of blocks) {
      if (b.type === 'title') { close(); html.push(`<div class="stitle"><span>${esc(b.text)}</span></div>`); }
      else if (b.type === 'basmala') { close(); html.push(`<p class="basmala">${esc(b.text)}</p>`); }
      else if (b.type === 'ayah') {
        open('mushaf');
        ayahs.push({ start: words.length, k: b.k, g: b.g });
        html.push(W(b.toks) + ` <button class="am" data-k="${b.k}" data-g="${b.g}" aria-label="الآية ${b.k}">${AR(b.k)}</button> `);
      } else if (b.type === 'qpage') {
        // بداية صفحة من مصحف المدينة: فاصل برقمها (والجزء إن بدأ فيها) وحالها في آخر تسميع
        close(); endSec();
        pages.push({ p: b.page, juz: b.juz, start: words.length });
        html.push(`<section class="mpage" data-p="${b.page}"><div class="mpage-in"><header class="mhead"><span>${esc(b.sname || '')}</span><span>${b.jz ? 'الجزء ' + AR(b.jz) : ''}</span></header>`);
        html.push(`<div class="pgbreak qpg${b.mark ? ' hasmk' : ''}" data-p="${b.page}"><span>صفحة ${AR(b.page)}${b.juz ? ' · الجزء ' + AR(b.juz) : ''}</span>${b.mark || ''}</div>`);
        sec = b.page;
      } else if (b.type === 'page') { open('bookflow'); html.push(`<div class="pgbreak">صفحة ${AR(b.page)}</div>`); }
      else if (b.type === 'para') { open('bookflow'); html.push(`<p class="para" dir="auto">${W(b.toks)}</p>`); }
    }
    close(); endSec();
    pages.forEach((x, i) => { x.end = i + 1 < pages.length ? pages[i + 1].start : words.length; });
    return { words, html: html.join(''), ayahs, pages: pages.filter((x) => x.end > x.start) };
  }

  function openReader(o) {
    if (needAccount()) { trialGate(); return false; }
    stopListening(); stopAudio();
    const built = buildText(o.blocks);
    Object.assign(R, { kind: o.kind, ref: o.ref, title: o.title, sub: o.sub || '', lang: o.lang || 'ar-SA', t0: 0, sid: null, log: '', live: [], vcur: null, finished: false, extra: o.extra || {}, words: built.words, ayahs: built.ayahs, pages: built.pages, pgView: 0, bookObj: null, holdBar: 0, rp: null });
    // قبول فرق الألف وحده خاص بالرسم العثماني في القرآن؛ في الكتب «قال» و«قل» كلمتان مختلفتان
    R.sess = new M.Session(built.words, { strictness: effStrict(o.kind), uthmani: o.kind === 'quran', stop: S.onErr !== 'go' });
    const box = $('#r-text');
    box.innerHTML = `<div class="page" dir="${o.dir || 'rtl'}">${built.html}</div>`;
    applyView(); applyTouch(); setImmersive(false, true);
    $('#r-listen').hidden = o.kind !== 'quran' || !built.ayahs.length;
    R.els = [];
    for (const el of $$('.w', box)) R.els[+el.dataset.i] = el;
    $('#r-title').textContent = o.title;
    // المصحف: رقم الصفحة الظاهرة أول السطر، ويفتح صفحات السورة
    if (built.pages.length) {
      $('#r-sub').innerHTML = `<button type="button" class="pgchip" id="r-pg" aria-label="صفحات السورة"><span>صفحة ${AR(built.pages[0].p)}</span><svg><use href="#i-back"/></svg></button>${o.sub ? ' · ' + esc(o.sub) : ''}`;
      $('#r-pg').onclick = () => openPagesSheet();
    } else $('#r-sub').textContent = o.sub || '';
    if (o.restore && o.restore.st && o.restore.n === R.sess.N) {
      const rs = o.restore;
      R.sess.state = rs.st.split('').map((c) => CH2ST[c] || 'p');
      R.sess.pos = clamp(rs.pos | 0, 0, R.sess.N);
      R.sess.start = clamp(rs.start | 0, 0, R.sess.N);
      for (const k in rs.heard) R.sess.heard[+k] = rs.heard[k];
      R.sid = rs.sid || null;
      R.t0 = rs.el ? Date.now() - rs.el : 0;
    }
    let pos = o.restore ? 0 : o.pos || 0;
    if (o.ayah) { const a = R.ayahs.find((x) => x.k === o.ayah); if (a) pos = a.start; }
    if (pos) R.sess.setPos(pos);
    setHidden(S.hidden, true);
    $('#r-type').hidden = canListen(o.kind);
    const h = $('#r-heard');
    h.classList.remove('on');
    const eng = engineFor(o.kind), off = !navigator.onLine;
    h.textContent = !canListen(o.kind) ? 'متصفحك لا يدعم التعرّف على الصوت؛ استخدم Chrome، أو اكتب من حفظك'
      : off && eng !== 'ctc' && eng !== 'tilawa' ? 'أنت دون إنترنت: التعرّف على الصوت هنا يحتاج الاتصال، فاكتب من حفظك بزر لوحة المفاتيح'
      : `اضغط الميكروفون وابدأ القراءة من حفظك · ${ENGINE_NAME[eng]}${off ? ' · دون إنترنت' : ''}`;
    micState('idle');
    renderEngPill();
    $('#reader').hidden = false;
    document.body.style.overflow = 'hidden';
    pushNav();
    paintAll(); updateStats(); paintBmarks();
    box.scrollTop = 0;
    requestAnimationFrame(() => { scrollToCur(true); updatePgChip(); });
    if (window.Guide) { Guide.tips('reader', { kind: o.kind }); if (o.kind === 'quran' && !$('#r-engrow').hidden) Guide.tips('engswitch'); if (built.pages.length) Guide.tips('pages'); if (o.kind === 'quran') { Guide.tips('mushaf35', { paged: R.paged }); Guide.tips('touch36'); } }
  }

  /* ---------- عرض الصفحات: صفحة من المصحف في كل شاشة، تُقلَّب بالسحب ---------- */
  const calm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const pager = () => (R.paged ? $('#r-text > .page') : null);
  const secOf = (p) => $(`#r-text .mpage[data-p="${p}"]`);
  function applyView() {
    R.paged = R.kind === 'quran' && S.view !== 'scroll' && !!$('#r-text .mpage');
    $('#r-text').classList.toggle('paged', R.paged);
    $('#r-pgnext').hidden = $('#r-pgprev').hidden = !R.paged || $$('#r-text .mpage').length < 2;
  }
  /** الصفحة الظاهرة الآن في عرض الصفحات */
  function shownPage() {
    const sc = pager();
    if (!sc) return 0;
    const r = sc.getBoundingClientRect(), cx = r.left + r.width / 2;
    for (const s of sc.children) {
      if (!s.classList.contains('mpage')) continue;
      const b = s.getBoundingClientRect();
      if (b.left <= cx && b.right > cx) return +s.dataset.p;
    }
    return 0;
  }
  function showPage(p, smooth) {
    const s = secOf(p), sc = pager();
    if (!s || !sc) return false;
    const d = s.getBoundingClientRect().left - sc.getBoundingClientRect().left;
    if (Math.abs(d) > 1) sc.scrollTo({ left: sc.scrollLeft + d, behavior: smooth && !calm() ? 'smooth' : 'auto' });
    return true;
  }
  /** تقليب صفحة: ١ التالية، -١ السابقة */
  function turnPage(dir) {
    const secs = $$('#r-text .mpage');
    const i = secs.findIndex((s) => +s.dataset.p === shownPage());
    const nx = secs[i + dir];
    if (nx) showPage(+nx.dataset.p, true);
    else buzz(15);
  }
  /** اذهب إلى أول صفحة p: تقليباً في عرض الصفحات، وتمريراً في العرض المتصل */
  function revealPage(p, smooth) {
    if (R.paged) { if (showPage(p, smooth)) { const s = secOf(p); s.scrollTo({ top: 0 }); } return; }
    const el = $(`#r-text .qpg[data-p="${p}"]`);
    if (el) el.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' }); else scrollToCur(true);
  }
  const viewSeg = () => `<div class="seg two" data-k="view">${[['page', 'صفحةً صفحة'], ['scroll', 'نص متصل']].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${(S.view !== 'scroll' ? 'page' : 'scroll') === v}">${l}</button>`).join('')}</div>`;
  function bindViewSeg(root) {
    const sg = $('.seg[data-k="view"]', root);
    if (!sg) return;
    sg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      e.stopPropagation();
      $$('[data-v]', sg).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      setView(b.dataset.v);
    });
  }
  /* ---------- نافذة «العرض واللمس» ---------- */
  const EDGE_OPTS = [
    ['bar', 'إخفاء الأزرار وإظهارها', 'نقرة على أي حافة تخفي الشريطين فتقرأ بملء الشاشة، ونقرة أخرى تعيدهما'],
    ['page', 'تقليب الصفحة', 'الحافة اليسرى للصفحة التالية، واليمنى للسابقة'],
    ['none', 'لا شيء', ''],
  ];
  function openDisplay(back) {
    const seg = (k, opts, cls) => `<div class="seg ${cls || ''}" data-k="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(S[k]) === v}">${l}</button>`).join('')}</div>`;
    const body = openSheet(`<div class="shead">${back ? '<button class="icon sm" type="button" id="dp-back" aria-label="رجوع إلى الإعدادات"><svg><use href="#i-back"/></svg></button>' : ''}<h3>العرض واللمس</h3></div>
      <div class="set dpset">
        <h4 class="dph">المصحف</h4>
        <div class="field"><span>عرض المصحف <small>· «صفحةً صفحة» كالمصحف: تقلّب الصفحات بالسحب، ويقلّبها التطبيق وحده وأنت تسمّع</small></span>${seg('view', [['page', 'صفحةً صفحة'], ['scroll', 'نص متصل']], 'two')}</div>
        <div class="field"><span>لون الصفحة</span>${seg('paper', [['def', 'أبيض'], ['cream', 'ورقي'], ['sepia', 'عتيق']], 'paper')}</div>
        <div class="field"><span>المظهر</span>${seg('theme', [['auto', 'تلقائي'], ['light', 'فاتح'], ['dark', 'داكن']])}</div>
        <label class="field"><span>حجم الخط: <b id="dp-fv">${AR(S.font)}</b> <small>· أو قرّب إصبعيك على النص وباعدهما</small></span><input type="range" id="dp-font" min="20" max="44" step="1" value="${S.font}"></label>
        <h4 class="dph">اللمس</h4>
        <div class="tzmap" aria-hidden="true">
          <svg viewBox="0 0 120 150"><rect x="20" y="4" width="80" height="142" rx="12" fill="var(--page)" stroke="var(--ink)" stroke-width="3"/>
            <rect x="21.5" y="16" width="9" height="118" fill="color-mix(in srgb,var(--primary) 18%,transparent)"/><rect x="89.5" y="16" width="9" height="118" fill="color-mix(in srgb,var(--primary) 18%,transparent)"/>
            <g stroke="var(--rule)" stroke-width="4" stroke-linecap="round"><path d="M38 30h44M38 44h44M38 72h44M38 86h44M38 100h30"/></g>
            <rect x="36" y="52" width="48" height="12" rx="4" fill="color-mix(in srgb,var(--gold) 35%,transparent)"/>
            <g font-family="sans-serif" font-size="11" font-weight="700" text-anchor="middle"><circle cx="60" cy="58" r="8" fill="var(--gold)"/><text x="60" y="62" fill="#2a1e05">١</text>
              <circle cx="26" cy="118" r="8" fill="var(--primary)"/><text x="26" y="122" fill="var(--primary-ink)">٢</text><circle cx="94" cy="118" r="8" fill="var(--primary)"/><text x="94" y="122" fill="var(--primary-ink)">٢</text>
              <circle cx="60" cy="118" r="8" fill="var(--hint)"/><text x="60" y="122" fill="#fff">٣</text></g></svg>
          <ol><li><i class="n1">١</i>الكلمة والآية</li><li><i class="n2">٢</i>حافتا الشاشة</li><li><i class="n3">٣</i>التكبير بإصبعين</li></ol>
        </div>
        <div class="field"><span><i class="tzn n1">١</i>نقرة على كلمة تفتح</span>${seg('tap', [['word', 'الكلمة'], ['ayah', 'الآية'], ['none', 'لا شيء']])}</div>
        <div class="field"><span><i class="tzn n1">١</i>ضغطة مطوّلة على كلمة تفتح</span>${seg('lp', [['ayah', 'الآية'], ['word', 'الكلمة'], ['none', 'لا شيء']])}</div>
        <div class="field"><span><i class="tzn n2">٢</i>النقر على حافة الشاشة <small>· شريط ضيّق على يمين الشاشة ويسارها</small></span>
          <div class="ropts" data-k="edge">${EDGE_OPTS.map(([v, t, d]) => `<button type="button" class="ropt" data-v="${v}" aria-pressed="${S.edge === v}"><i class="rdot"></i><span><b>${t}</b>${d ? `<small>${d}</small>` : ''}</span></button>`).join('')}</div></div>
        <button type="button" class="engtog" id="dp-pinch" aria-pressed="${S.pinch !== 'off'}"><span class="tx"><b><i class="tzn n3">٣</i>التكبير بإصبعين</b><span>قرّب إصبعيك على النص أو باعدهما لتصغير الخط أو تكبيره، في عرض الصفحات والنص المتصل</span></span><span class="sw" aria-hidden="true"></span></button>
        <p class="note">رقم الآية يفتح نافذة الآية دائماً: الاستماع والتكرار والتفسير والعلامة.</p>
        <button type="button" class="linkbtn dpreset" id="dp-reset">استعادة الإعدادات الافتراضية</button>
      </div>`);
    const apply = (k) => {
      if (k === 'view') setView(S.view);
      else if (k === 'font') { $('#dp-font', body).value = S.font; $('#dp-fv', body).textContent = AR(S.font); }
      applyTouch();
    };
    $$('.seg', body).forEach((sg) => sg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      S[sg.dataset.k] = b.dataset.v;
      $$('[data-v]', sg).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      saveSettings(); apply(sg.dataset.k);
    }));
    $$('.ropt', body).forEach((b) => { b.onclick = () => { S.edge = b.dataset.v; $$('.ropt', body).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); saveSettings(); if (S.edge !== 'bar') setImmersive(false); }; });
    $('#dp-pinch', body).onclick = (e) => { const b = e.currentTarget; S.pinch = S.pinch === 'off' ? 'on' : 'off'; b.setAttribute('aria-pressed', String(S.pinch !== 'off')); saveSettings(); applyTouch(); };
    $('#dp-font', body).oninput = (e) => { S.font = +e.target.value; $('#dp-fv', body).textContent = AR(S.font); saveSettings(); };
    $('#dp-reset', body).onclick = () => {
      for (const k of DISP) S[k] = DEF[k];
      saveSettings(); setView(S.view); setImmersive(false); applyTouch();
      toast('أُعيدت خيارات العرض واللمس إلى أصلها');
      openDisplay(back);
    };
    if (back) $('#dp-back', body).onclick = () => openSettings();
  }

  /* ---------- اللمس في شاشة التسميع: النقرة، والضغطة المطوّلة، وحافة الشاشة، والتكبير بإصبعين ---------- */
  const EDGE_W = 28; // عرض شريط الحافة بالبكسل
  function applyTouch() {
    const t = $('#r-text');
    t.classList.toggle('nosel', S.lp !== 'none');
    t.classList.toggle('pinchz', S.pinch !== 'off');
  }
  /** القراءة بملء الشاشة: يختفي الشريطان العلوي والسفلي، ويبقى زر ميكروفون صغير */
  function setImmersive(on, quiet) {
    on = !!on && !$('#reader').hidden;
    if (!!R.imm === on) return;
    R.imm = on;
    const rd = $('#reader');
    if (on) rd.style.setProperty('--rbh', $('#reader .rbar').offsetHeight + $('#reader .pline').offsetHeight + 'px');
    rd.classList.toggle('imm', on);
    if (on && !quiet) {
      const n = store.get('immTip', 0) || 0;
      if (n < 3) { store.set('immTip', n + 1); toast('بملء الشاشة · انقر حافة الشاشة لإظهار الأزرار', 2800); }
    }
  }
  /** ما تفتحه النقرة أو الضغطة المطوّلة على كلمة */
  function openFor(act, i) {
    if (act === 'none' || !R.sess) return;
    if (act === 'ayah' && R.kind === 'quran') { const a = ayahOf(i); if (a) { ayahSheet(a.k); return; } }
    wordSheet(i);
  }
  function edgeTap(dir) {
    if (S.edge === 'bar') { setImmersive(!R.imm); return; }
    if (S.edge !== 'page') return;
    if (R.paged) { turnPage(dir); return; }
    const box = $('#r-text');
    box.scrollBy({ top: dir * box.clientHeight * 0.8, behavior: calm() ? 'auto' : 'smooth' });
  }
  function bindTouch() {
    const box = $('#r-text');
    // الضغطة المطوّلة
    let lpT = 0, lpXY = null;
    const lpClear = () => { if (lpT) { clearTimeout(lpT); lpT = 0; } };
    box.addEventListener('pointerdown', (e) => {
      lpClear();
      if (S.lp === 'none' || e.button > 0 || !R.sess) return;
      const t = e.target.closest('.w, .am');
      if (!t) return;
      lpXY = [e.clientX, e.clientY];
      lpT = setTimeout(() => {
        lpT = 0;
        R.lpEat = 1; // رفع الإصبع بعدها يولّد نقرة على ما تحته (خلفية النافذة التي فُتحت): نبتلعها
        buzz(20);
        if (t.classList.contains('am')) { if (R.kind === 'quran') ayahSheet(+t.dataset.k); }
        else openFor(S.lp, +t.dataset.i);
      }, 480);
    });
    box.addEventListener('pointermove', (e) => { if (lpT && lpXY && Math.hypot(e.clientX - lpXY[0], e.clientY - lpXY[1]) > 10) lpClear(); }, { passive: true });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) box.addEventListener(ev, lpClear, { passive: true });
    box.addEventListener('contextmenu', (e) => { if (S.lp !== 'none' && e.target.closest('.w, .am')) e.preventDefault(); });
    document.addEventListener('pointerup', () => { if (R.lpEat === 1) R.lpEat = Date.now() + 450; }, true);
    document.addEventListener('pointercancel', () => { if (R.lpEat === 1) R.lpEat = 0; }, true);
    document.addEventListener('click', (e) => {
      if (!R.lpEat) return;
      const eat = R.lpEat === 1 || Date.now() < R.lpEat;
      R.lpEat = 0;
      if (eat) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    // التكبير بإصبعين: أثناء الحركة نكبّر الصورة تكبيراً مرئياً خفيفاً (سريع حتى في البقرة)،
    // وعند رفع الإصبعين يُعتمد حجم الخط نفسه مرة واحدة، وتبقى الكلمة التي أعلى الشاشة في مكانها
    let pz = null, pzRaf = 0;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const anchorEl = () => {
      const sc = R.paged ? secOf(shownPage()) : box;
      if (!sc) return null;
      const top = sc.getBoundingClientRect().top + 8;
      let best = null;
      for (const el of $$('.w', sc)) { const r = el.getBoundingClientRect(); if (r.bottom > top) { best = el; break; } }
      return best && { el: best, sc, off: best.getBoundingClientRect().top - sc.getBoundingClientRect().top };
    };
    box.addEventListener('touchstart', (e) => {
      if (S.pinch === 'off' || e.touches.length !== 2) return;
      lpClear();
      const sec = R.paged ? secOf(shownPage()) : null;
      const tgt = sec ? $('.mpage-in', sec) : $('.page', box);
      if (!tgt) return;
      const r = tgt.getBoundingClientRect();
      const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      tgt.style.transformOrigin = `${mx - r.left}px ${my - r.top}px`;
      tgt.style.willChange = 'transform';
      pz = { d0: dist(e.touches) || 1, f0: S.font, z: S.font, a: anchorEl(), tgt };
    }, { passive: true });
    box.addEventListener('touchmove', (e) => {
      if (!pz || e.touches.length !== 2) return;
      pz.z = clamp(pz.f0 * (dist(e.touches) / pz.d0), 20, 44);
      if (pzRaf) return;
      pzRaf = requestAnimationFrame(() => { pzRaf = 0; if (pz) pz.tgt.style.transform = `scale(${(pz.z / pz.f0).toFixed(3)})`; });
    }, { passive: true });
    const pzEnd = (e) => {
      if (!pz || e.touches.length >= 2) return;
      const { tgt, a } = pz, f = Math.round(pz.z);
      pz = null;
      if (pzRaf) { cancelAnimationFrame(pzRaf); pzRaf = 0; }
      tgt.style.transform = ''; tgt.style.transformOrigin = ''; tgt.style.willChange = '';
      if (f === S.font) return;
      S.font = f; saveSettings();
      if (a && a.el.isConnected) a.sc.scrollTop += a.el.getBoundingClientRect().top - a.sc.getBoundingClientRect().top - a.off;
      toast('حجم الخط ' + AR(f), 1200);
    };
    box.addEventListener('touchend', pzEnd, { passive: true });
    box.addEventListener('touchcancel', pzEnd, { passive: true });
  }

  /** بدّل بين عرض الصفحات والعرض المتصل دون أن يضيع موضع القارئ */
  function setView(v) {
    const keep = R.sess && (R.listener || R.sess.pos > 0) ? null : (R.paged ? shownPage() : R.pgView);
    S.view = v; store.set('settings', S);
    if ($('#reader').hidden || !R.sess) return;
    applyView();
    requestAnimationFrame(() => {
      if (keep) revealPage(keep, false); else scrollToCur(true);
      R.pgView = 0; updatePgChip();
    });
  }

  /** الصفحة الظاهرة أعلى النص (تتغيّر مع التمرير ومع تقدّم القراءة) */
  function updatePgChip() {
    const b = $('#r-pg');
    if (!b || !R.pages || !R.pages.length) return;
    let p = R.pages[0].p;
    if (R.listener && R.sess) {
      // أثناء التسميع: صفحة الكلمة التي يقرؤها
      const i = R.vcur != null ? R.vcur : R.sess.pos;
      for (const pg of R.pages) if (pg.start <= i) p = pg.p;
    } else if (R.paged) p = shownPage() || p;
    else {
      const box = $('#r-text');
      const top = box.getBoundingClientRect().top + 70;
      for (const d of $$('.qpg', box)) { if (d.getBoundingClientRect().top <= top) p = +d.dataset.p; else break; }
    }
    if (p === R.pgView) return;
    R.pgView = p;
    $('span', b).textContent = 'صفحة ' + AR(p);
  }
  /** حال الصفحة في هذه الجلسة: كم سُمّع منها وكم خطأ */
  function pageNow(pg) {
    let j = 0, e = 0, h = 0;
    for (let i = pg.start; i < pg.end; i++) { const st = R.sess.state[i]; if (st === 'p') continue; j++; if (st === 'err') e++; else if (st === 'hint') h++; }
    return { j, e, h, n: pg.end - pg.start };
  }
  function openPagesSheet() {
    if (!R.sess || !R.extra || !R.extra.spages || !R.extra.spages.length) return;
    const X = R.extra, n = R.ref, log = pageLog();
    const here = new Map(R.pages.map((x) => [x.p, x]));
    const info = (p) => {
      const pg = here.get(p);
      const now = pg ? pageNow(pg) : null;
      if (now && now.j) return { cls: now.e || now.h ? 'e' : now.j >= now.n * 0.6 ? 'ok' : 'part', c: now.e + now.h, txt: now.e || now.h ? `في هذه الجلسة: ${now.e ? errWord(now.e) : ''}${now.e && now.h ? ' و' : ''}${now.h ? (now.h === 1 ? 'تلميح' : AR(now.h) + ' تلميحات') : ''}` : now.j >= now.n * 0.6 ? 'في هذه الجلسة: دون خطأ حتى الآن' : 'في هذه الجلسة: بدأتها' };
      const r = log[n + ':' + p];
      if (r) return { cls: r.e || r.h ? 'e' : 'ok', c: r.e + r.h, old: 1, txt: `آخر تسميع ${daysAgo(r.at)}: ${r.e ? errWord(r.e) : r.h ? 'بتلميح' : 'أتقنتها'}` };
      return { cls: '', c: 0, txt: 'لم تسمّعها بعد' };
    };
    const first = X.spages[0].p, last = X.spages[X.spages.length - 1].p;
    const cur = R.pgView || (R.pages[0] && R.pages[0].p) || first;
    const body = openSheet(`<h3>صفحات سورة ${esc(X.name)}</h3>
      <p class="note">${first === last ? `في الصفحة ${AR(first)} من المصحف` : `من الصفحة ${AR(first)} إلى ${AR(last)} من المصحف`}. اختر صفحة لتعود إليها.</p>
      <div class="pggrid">${X.spages.map((x) => { const f = info(x.p); return `<button type="button" class="pgc ${f.cls}${f.old ? ' old' : ''}${x.p === cur ? ' cur' : ''}${here.has(x.p) ? '' : ' away'}" data-p="${x.p}"><b>${AR(x.p)}</b>${f.c ? `<small>${AR(f.c)}</small>` : f.cls === 'ok' ? '<small>✓</small>' : ''}</button>`; }).join('')}</div>
      <div class="pglegend"><span><i class="d e"></i>أخطأت فيها</span><span><i class="d ok"></i>أتقنتها</span><span><i class="d"></i>لم تُسمَّع</span></div>
      <div id="pg-act" class="pgact"></div>
      ${X.from ? '<button class="btn ghost wide" id="pg-full" type="button">افتح السورة كاملة</button>' : ''}
      <div class="field pgview"><span>طريقة العرض</span>${viewSeg()}</div>
      <button class="linkbtn" type="button" id="pg-disp">كل خيارات العرض واللمس</button>`);
    $('#pg-disp').onclick = () => openDisplay(false);
    bindViewSeg(body);
    // المعروض الآن هو هذه الصفحة وحدها (سورة في صفحة واحدة، أو صفحة فُتحت وحدها)
    const alone = (p) => R.pages.length === 1 && R.pages[0].p === p;
    const show = (p) => {
      $$('.pgc', body).forEach((b) => b.classList.toggle('sel', +b.dataset.p === p));
      const sp = X.spages.find((x) => x.p === p), f = info(p), pg = here.get(p);
      $('#pg-act').innerHTML = `<div class="pgact-h"><b>صفحة ${AR(p)}</b> · الجزء ${AR(sp.juz)}<span class="${f.cls}">${esc(f.txt)}</span></div>
        <div class="row">${pg ? '<button class="btn ghost" id="pa-here" type="button">ابدأ من هذه الصفحة</button>' : `<button class="btn ghost" id="pa-open" type="button">افتح السورة من هنا</button>`}${alone(p) ? '' : '<button class="btn primary" id="pa-only" type="button">سمّع هذه الصفحة وحدها</button>'}</div>`;
      const h = $('#pa-here');
      if (h) h.onclick = async () => {
        closeSheet();
        const was = !!R.listener;
        if (was) await stopListening();
        if (!R.sess) return;
        R.sess.setPos(pg.start); R.vcur = null; R.live = []; tlNote({ e: 'setPos', i: pg.start, page: p });
        paintAll(); updateStats(); saveResume();
        revealPage(p, true);
        heardBar(`سنبدأ من أول صفحة ${AR(p)}${was ? ' · اضغط الميكروفون واقرأ' : ''}`);
      };
      const op = $('#pa-open');
      if (op) op.onclick = () => { closeSheet(); openSurah(n, { page: p }); };
      const po = $('#pa-only');
      if (po) po.onclick = () => { closeSheet(); openPage(p, n); };
    };
    $$('.pgc', body).forEach((b) => { b.onclick = () => show(+b.dataset.p); });
    const fb = $('#pg-full');
    if (fb) fb.onclick = () => { const p = R.pgView || X.p0; closeSheet(); openSurah(n, { page: p }); };
    show(X.spages.some((x) => x.p === cur) ? cur : first);
    const c = $('.pgc.sel', body);
    if (c) c.scrollIntoView({ block: 'nearest' });
  }

  function closeReader() {
    stopListening(); stopAudio(); setImmersive(false, true);
    if (R.sess) saveResume({ done: !!R.finished });
    const saved = R.sess && R.sess.stats().judged ? saveSession() : Promise.resolve();
    $('#reader').hidden = true;
    if ($('#bookview').hidden) document.body.style.overflow = '';
    $('#r-text').innerHTML = '';
    R.els = []; R.sess = null; R.live = []; R.vcur = null; R.pages = [];
    renderContinue(); renderRevPages(); renderBmarks();
    saved.then(refreshMemo, refreshMemo);
  }

  function paint(i) {
    const el = R.els[i];
    if (!el) return;
    const s = R.sess.state[i];
    const fixed = s === 'err' && R.sess.fixed.has(i);
    const wait = s === 'err' && !fixed && R.sess.stop && i === R.sess.pos;
    el.className = 'w s-' + s + (i === (R.vcur != null ? R.vcur : R.sess.pos) ? ' cur' : '') + (R.live.includes(i) ? ' live' : '') + (wait ? ' wait' : '') + (fixed ? ' fixed' : '') + (R.rp && i >= R.rp[0] && i < R.rp[1] ? ' rp' : '');
    if (s === 'err') el.title = (fixed ? 'أخطأت ثم صحّحت · ' : '') + (R.sess.heard[i] ? 'سمعتُ: ' + R.sess.heard[i] : 'لم تُقرأ');
    else if (el.title) el.removeAttribute('title');
  }
  function paintAll() { for (let i = 0; i < R.els.length; i++) paint(i); R.prevCur = R.sess.pos; }
  function moveCur() { const p = R.prevCur; R.prevCur = R.sess.pos; paint(p); paint(R.sess.pos); }
  function setLive(idx) {
    const old = R.live, oldV = R.vcur;
    R.live = idx;
    // المؤشر يتقدّم مع الكلمات المسموعة لحظياً، قبل اعتمادها
    R.vcur = idx.length ? Math.max(...idx) + 1 : null;
    for (const i of old) paint(i);
    for (const i of idx) paint(i);
    if (oldV != null) paint(oldV);
    if (R.vcur != null) paint(R.vcur);
    paint(R.sess.pos);
    if (R.vcur != null && R.vcur !== oldV) scrollToCur();
  }
  function updateStats() {
    const st = R.sess.stats();
    $('#c-ok').textContent = AR(st.ok);
    $('#c-err').textContent = AR(st.err);
    $('#c-hint').textContent = AR(st.hint);
    $('#r-prog').style.width = (R.sess.N ? (R.sess.pos / R.sess.N) * 100 : 0) + '%';
    if (R.pages && R.pages.length) updatePgChip();
  }
  function scrollToCur(instant) {
    if (!R.els.length) return;
    scrollToEl(R.els[Math.min(R.vcur != null ? R.vcur : R.sess.pos, R.els.length - 1)], instant);
  }
  /** أظهر الكلمة: في عرض الصفحات نقلّب إلى صفحتها أولاً، ثم نمرّر داخلها إن لزم */
  function scrollToEl(el, instant) {
    if (!el) return;
    let box = $('#r-text');
    if (R.paged) {
      const sec = el.closest('.mpage');
      if (sec) { if (+sec.dataset.p !== shownPage()) showPage(+sec.dataset.p, !instant); box = sec; }
    }
    const bb = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const bottom = window.innerHeight - (R.imm ? 90 : $('#reader .dock').offsetHeight) - 24;
    if (r.top < bb.top + 30 || r.bottom > bottom) {
      const target = box.scrollTop + (r.top - bb.top) - (bottom - bb.top) * 0.35;
      box.scrollTo({ top: Math.max(0, target), behavior: instant ? 'auto' : 'smooth' });
    }
  }
  function logHeard(text, final) {
    const h = $('#r-heard');
    if (final) R.log = (R.log + ' ' + text).trim().slice(-300);
    if (R.holdBar && Date.now() < R.holdBar) return; // نُبقي «أحسنت» أو التنبيه ظاهراً لحظة
    const show = (R.log + ' ' + (final ? '' : text)).trim();
    if (!show) return;
    h.textContent = show.length > 70 ? '… ' + show.slice(-70) : show;
    h.classList.add('on');
    h.classList.remove('bad', 'good');
  }

  function onFinal(text, conf) {
    if (!R.sess || !text) return;
    // محرّك «المعلّم» يعيد حكماً جاهزاً على الكلمات بدل نصّ
    const judged = typeof text === 'object';
    if (!R.sess.stop) logHeard(judged ? text.text || '' : text, true);
    setLive([]);
    const res = judged ? R.sess.apply(text) : R.sess.feed(text, { conf });
    const { changed, jumped } = res;
    for (const i of changed) paint(i);
    moveCur(); updateStats(); saveResume();
    if (jumped) toast('تابعناك من الموضع الذي تقرأ منه');
    if (R.sess.stop) stopFeedback(res, judged ? text.text || '' : text);
    else if (changed.some((i) => R.sess.state[i] === 'err')) buzz(70);
    if (judged) { finishOfflineQuietly(); finishTlQuietly(); }
    ensureAhead();
    scrollToCur();
    // لا ننهي تلقائياً إن وصلنا للنهاية بقفزة؛ قد يعود القارئ إلى ما تخطّاه
    if (R.sess.done && !jumped) { stopListening(); setTimeout(finish, 350); }
  }
  function onPartial(text) {
    if (!R.sess) return;
    const obj = text && typeof text === 'object';
    if (R.sess.stop && text) {
      // وضع التوقف: ننبّه إلى الخطأ أثناء القراءة، فور أن يتجاوزه القارئ، دون انتظار الوقفة
      const res = obj ? R.sess.applyInterim(text) : R.sess.checkInterim(text);
      if (res) {
        for (const i of res.changed) paint(i);
        moveCur(); updateStats(); saveResume();
        stopFeedback(res, obj ? text.text || '' : text);
        ensureAhead();
        scrollToCur();
        if (R.sess.done && !res.jumped) { stopListening(); setTimeout(finish, 350); return; }
      }
      if (res && res.error != null) { setLive([]); return; }
      if (!R.sess.waiting) { if (obj) { if (text.text) logHeard(text.text, false); } else logHeard(text, false); }
      setLive(obj ? (R.sess.waiting ? [] : (text.preview || []).filter((i) => i >= R.sess.pos)) : R.sess.preview(text));
      return;
    }
    if (obj) { if (text.text) logHeard(text.text, false); setLive(text.preview || []); return; }
    if (text) logHeard(text, false);
    setLive(text ? R.sess.preview(text) : []);
  }

  /* ---------- وضع «التوقف عند الخطأ»: تنبيه فوري، ولا تقدّم حتى التصحيح ---------- */
  function setStopMode() {
    const on = S.onErr !== 'go';
    if (!R.sess || R.sess.stop === on) return;
    R.sess.stop = on;
    R.sess.endPhrase();
    paintAll();
  }
  let beepCtx = null;
  function beep() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      beepCtx = beepCtx || new AC();
      if (beepCtx.state === 'suspended') beepCtx.resume();
      // نغمتان هابطتان واضحتان (خطأ)، بموجة غنية بالتوافقيات تُسمع جيداً من سمّاعة الجوال، ومضغوطة لتعلو دون تشويش
      const t = beepCtx.currentTime;
      const comp = beepCtx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.knee.value = 6; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.1;
      const out = beepCtx.createGain();
      out.gain.value = 1.6;
      comp.connect(out).connect(beepCtx.destination);
      [[880, 0], [587, 0.16]].forEach(([f, d]) => {
        const o = beepCtx.createOscillator(), g = beepCtx.createGain();
        o.type = 'square';
        o.frequency.setValueAtTime(f, t + d);
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.exponentialRampToValueAtTime(0.45, t + d + 0.012);
        g.gain.setValueAtTime(0.45, t + d + 0.1);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.15);
        o.connect(g).connect(comp);
        o.start(t + d); o.stop(t + d + 0.17);
      });
    } catch (e) { /* ignore */ }
  }
  function heardBar(html, cls) {
    const h = $('#r-heard');
    h.innerHTML = html;
    h.classList.add('on');
    h.classList.remove('bad', 'good');
    if (cls) h.classList.add(cls);
  }
  function stopFeedback(res, said) {
    if (!res) return;
    if (res.error != null) {
      // نُبّه إليه أثناء العبارة نفسها: يبقى التنبيه الأول كما هو
      if (res.quiet) { R.log = ''; return; }
      setImmersive(false); // يرى رسالة الخطأ وزر التلقين
      buzz(res.again ? [120, 60, 120] : [160, 80, 160]);
      if (S.errAlert !== 'vib') beep();
      const heard = res.heard ? ` · سمعتُ: «${esc(res.heard)}»` : ' · لم أسمعها';
      const vw = res.why && res.why.vowel;
      heardBar(vw
        ? `<b>✗ ${res.again ? 'ما زالت الحركة خطأً' : 'خطأ في الحركة'}</b> · قرأتَ «${esc(vw.heard)}» والصواب «${esc(vw.want)}»<br><small>أعد قراءة الكلمة المظلّلة بحركتها الصحيحة</small>`
        : res.late
        ? `<b>✗ أخطأت في كلمة سابقة</b>${heard}<br><small>عُد إلى الكلمة المظلّلة وأعد القراءة منها</small>`
        : res.again
        ? `<b>✗ ما زلت عند الكلمة المظلّلة</b>${heard}<br><small>أعد قراءتها صحيحةً لتتابع، أو اضغط زر التلقين</small>`
        : `<b>✗ أخطأت هنا</b>${heard}<br><small>أعد قراءة الكلمة المظلّلة صحيحةً لتتابع</small>`, 'bad');
      R.log = '';
      return;
    }
    if (res.corrected && res.corrected.length) { buzz(25); heardBar('<b>✓ أحسنت، صحّحتها</b> · تابع القراءة', 'good'); R.log = ''; R.holdBar = Date.now() + 1500; return; }
    if (res.released != null && res.error == null) { heardBar('<b>لم أتبيّن هذه الكلمة من صوتك جيداً</b> · تجاوزتها دون أن أحسبها خطأً، تابع', 'good'); R.log = ''; R.holdBar = Date.now() + 1800; return; }
    if (res.unclear) { heardBar(`<b>لم أتبيّن قراءتك هنا</b><br><small>أعد من الكلمة المؤشَّر عليها بوضوح</small>`); R.log = ''; return; }
    if (res.withdrawn) { heardBar('<b>✓ قراءتك صحيحة</b> · ألغيتُ التنبيه السابق، تابع', 'good'); R.log = ''; R.holdBar = Date.now() + 1500; return; }
    if (res.revoked != null) { heardBar('تابع القراءة', 'good'); R.log = ''; return; }
    if (said && !R.sess.waiting) { $('#r-heard').classList.remove('bad', 'good'); logHeard(said, true); }
  }
  function micState(st) {
    const on = st === 'listening', busy = st === 'loading';
    const b = $('#r-mic');
    b.classList.toggle('on', on);
    b.classList.toggle('busy', busy);
    const fm = $('#r-fmic');
    fm.classList.toggle('on', on); fm.classList.toggle('busy', busy);
    fm.setAttribute('aria-label', on ? 'أوقف الاستماع' : 'ابدأ التسميع');
    $('use', fm).setAttribute('href', on || busy ? '#i-stop' : '#i-mic');
    b.setAttribute('aria-label', on ? 'أوقف الاستماع' : busy ? 'إلغاء' : 'ابدأ التسميع');
    $('use', b).setAttribute('href', on || busy ? '#i-stop' : '#i-mic');
    if (on && !R.log && !$('#r-heard').classList.contains('bad')) { const h = $('#r-heard'), e = engineFor(R.kind); h.textContent = e === 'browser' ? 'أستمع إليك…' : e === 'tilawa' ? 'أستمع إليك… «تلاوة» يتابعك كلمةً كلمة' : 'أستمع إليك… يظهر التصحيح بعد كل وقفة قصيرة'; h.classList.remove('on'); }
    if (!on && R.live.length) setLive([]);
  }
  function startListening() {
    if (!R.sess) return;
    if (R.sess.done) { toast('أتممت النص. اضغط زر الإعادة لتبدأ من جديد'); return; }
    if (needsConsent(R.kind)) { askModelDownload(startListening, R.kind); return; }
    stopAudio();
    const L = makeListener(R.kind, {
      lang: R.lang, onFinal, onPartial, onError: micError,
      context: () => ({ words: R.words, ayahs: R.kind === 'quran' ? R.ayahs : [], surah: R.kind === 'quran' ? +R.ref : 0, sess: R.sess, pos: R.sess.pos, strict: effStrict(R.kind), stop: R.sess.stop, harakat: R.kind === 'quran' && S.harakat === 'on' }),
      // «تلاوة»: كلمة زائدة ليست في الآية (لا تُخطّئ كلمة من النص، ننبّه إليها فقط)
      onNote: (n) => {
        if (R.listener !== L || !R.sess) return;
        // جهاز أبطأ من القراءة: التنبيه يصل متأخراً بقدر ذلك
        if (n.type === 'slow') { toast(`«تلاوة» يعالج صوتك أبطأ من قراءتك على هذا الجهاز (متأخر نحو ${secs(n.lag, 1)} ث)، فتصل التنبيهات متأخرة. جرّب «المعلّم» من زر «المحرّك»`, 7000); return; }
        // ينتظر تصحيح كلمة والقارئ في آية أخرى (غالباً آية تشبهها): نقول له أين هو وإلى أين يعود
        if (n.type === 'elsewhere') {
          buzz(40);
          heardBar(`<b>أنت تقرأ من الآية ${AR(n.ayah)}</b>، والمطلوب الآية ${AR(n.want)}: ارجع إلى الكلمة المظلّلة`, 'bad');
          R.holdBar = Date.now() + 4000;
          return;
        }
        if (R.sess.waiting || n.type !== 'added') return;
        buzz(40);
        heardBar(`<b>زدتَ كلمة ليست في الآية</b>${n.heard ? ` · سمعتُ: «${esc(n.heard)}»` : ''}`, 'bad');
        R.log = ''; R.holdBar = Date.now() + 1800;
      },
      onPhraseEnd: () => { if (R.sess) R.sess.endPhrase(); },
      // تعرّف المتصفح: من بين احتمالاته نختار الأقرب إلى النص، إلا في الدقة الصارمة (نعتمد احتماله الأول كما هو)
      choose: (alts) => (effStrict(R.kind) === 'high' || !R.sess ? alts[0] : R.sess.bestOf(alts)),
      onState: (st) => { if (R.listener === L || !R.listener) micState(st); },
      onStatus: (t) => {
        if (!t || R.listener !== L) return;
        const h = $('#r-heard');
        if (R.sess && R.sess.waiting && h.classList.contains('bad')) return; // لا نخفي تنبيه الخطأ
        h.textContent = t; h.classList.remove('on', 'bad', 'good');
      },
    });
    if (!L) {
      $('#r-type').hidden = false; $('#r-typein').focus();
      toast('التعرّف على الصوت غير متاح في هذا المتصفح. جرّب Chrome، أو اكتب من حفظك.', 4000);
      return;
    }
    R.listener = L;
    R.leng = engineFor(R.kind);
    if (R.leng === 'tilawa' && R.kind === 'quran' && S.harakat === 'on' && !R.harakatWarned) {
      R.harakatWarned = true;
      toast('«تلاوة» لا يتتبّع الحركات؛ لتتبّعها بدّل إلى «المعلّم» من زر «المحرّك»', 5000);
    }
    L.start();
    if (!R.t0) R.t0 = Date.now();
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { R.wake = w; }, () => {}); } catch (e) { /* ignore */ }
  }
  function stopListening() {
    const L = R.listener;
    R.listener = null;
    if (R.wake) { try { R.wake.release(); } catch (e) { /* ignore */ } R.wake = null; }
    return L ? Promise.resolve(L.stop()) : Promise.resolve();
  }

  function setHidden(v, silent) {
    S.hidden = !!v; store.set('settings', S);
    $('#r-text').classList.toggle('veil', S.hidden);
    const b = $('#r-hide');
    b.setAttribute('aria-pressed', String(S.hidden));
    b.setAttribute('aria-label', S.hidden ? 'إظهار النص' : 'إخفاء النص');
    $('use', b).setAttribute('href', S.hidden ? '#i-eyeoff' : '#i-eye');
    if (!silent) toast(S.hidden ? 'وضع الحفظ: النص مخفيّ ويظهر كلما قرأته' : 'النص ظاهر');
  }

  /** ما يفعله القارئ بيده أثناء «تلاوة» (تلميح، بدء من موضع) يُسجَّل في سجلّها ليُفهم ما جرى */
  const tlNote = (x) => { try { if (R.kind === 'quran' && R.listener && R.leng === 'tilawa' && window.Tilawa) window.Tilawa.Engine.note(x); } catch (e) { /* ignore */ } };
  function hint() {
    if (!R.sess) return;
    const wasWaiting = R.sess.waiting;
    const g = R.sess.hint();
    tlNote({ e: 'hint', i: g });
    if (g < 0) return;
    R.sess.endPhrase();
    paint(g); moveCur(); ensureAhead(); updateStats(); scrollToCur(); saveResume();
    if (wasWaiting) heardBar('الكلمة: <b>' + esc(R.words[g].disp || R.words[g]) + '</b> · تابع من بعدها');
    if (R.sess.done) setTimeout(finish, 350);
  }
  function resetReader() {
    if (needAccount()) { trialGate(); return; }
    stopListening();
    R.sess.reset(R.sess.start);
    R.sid = null; R.t0 = 0; R.log = ''; R.live = []; R.vcur = null; R.finished = false;
    paintAll(); updateStats(); saveResume();
    const h = $('#r-heard'); h.classList.remove('on'); h.textContent = 'بدأنا من جديد. اضغط الميكروفون واقرأ';
    scrollToCur(true);
  }
  // حفظ الجلسة كاملة (حالة كل كلمة والموضع والمدة) كي تتابع من حيث توقفت بعد إغلاق التطبيق
  const ST2CH = { p: 'p', ok: 'o', err: 'e', skip: 's', hint: 'h' };
  const CH2ST = { p: 'p', o: 'ok', e: 'err', s: 'skip', h: 'hint' };
  function saveResume(extra) {
    if (!R.sess) return;
    const heard = {};
    R.sess.state.forEach((st, i) => { if (st === 'err' && R.sess.heard[i]) heard[i] = R.sess.heard[i]; });
    store.set('session', Object.assign({
      v: 1, kind: R.kind, ref: R.ref, title: R.title, sub: R.kind === 'quran' && R.extra && R.extra.pgs ? R.extra.pgs + ' · ' + R.sub : R.sub, lang: R.lang,
      from: R.extra.from, to: R.extra.to,
      pos: R.sess.pos, start: R.sess.start, n: R.sess.N,
      st: R.sess.state.map((x) => ST2CH[x] || 'p').join(''), heard,
      sid: R.sid, el: R.t0 ? Date.now() - R.t0 : 0, at: Date.now(), done: false,
    }, extra || {}));
  }
  function lastSession() {
    const r = store.get('session', null);
    if (r && r.title) return r;
    const old = store.get('resume', null); // توافق مع النسخة السابقة
    return old && old.title ? old : null;
  }
  function openFromState(r) {
    if (r.kind === 'quran') openSurah(r.ref, { pos: r.pos, restore: r, from: r.from, to: r.to });
    else openBookReader(r.ref, { from: r.from, to: r.to, pos: r.pos, restore: r });
  }
  let autoResumed = false;
  function maybeAutoResume() {
    if (autoResumed) return;
    autoResumed = true;
    const r = lastSession();
    if (!r || r.done || !r.st || !/[oesh]/.test(r.st)) return;
    if (Date.now() - (r.at || 0) > 12 * 3600 * 1000) return;
    openFromState(r);
    setTimeout(() => { if (!$('#reader').hidden) toast('تابعنا من حيث توقفت'); }, 600);
  }
  /** حفظ ما سُمّع قبل أن يُغلق التطبيق، كي لا يضيع التقدّم */
  function parkSession() {
    if (R.listener) stopListening();
    if (!R.sess) return;
    saveResume({ done: !!R.finished || R.sess.done });
    if (R.sess.stats().judged) saveSession();
  }
  async function saveSession() {
    if (!R.sess) return null;
    const st = R.sess.stats();
    if (!st.judged) return null;
    if (!R.sid) R.sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    savePageLog();
    const part = R.kind === 'quran' && R.extra && R.extra.full;
    const rec = { id: R.sid, kind: R.kind, ref: R.ref, title: part && R.extra.pgs ? R.title + ' · ' + R.extra.pgs : R.title, date: Date.now(), ok: st.ok, err: st.err, hint: st.hint, skip: st.skip, judged: st.judged, total: part ? Math.max(st.total, R.extra.full) : st.total, accuracy: st.accuracy, hidden: !!S.hidden, dur: R.t0 ? Math.round((Date.now() - R.t0) / 1000) : 0 };
    if (part) rec.part = R.extra.from + '-' + R.extra.to;
    // نسخة فورية: الكتابة في قاعدة البيانات قد لا تكتمل إن أُغلق التطبيق الآن
    store.set('pending', rec);
    countGuestSession(rec); // جلسة من جلسات التجربة (للزائر دون حساب)
    await DB.put('sessions', rec.id, rec);
    const p = store.get('pending', null);
    if (p && p.id === rec.id && p.judged <= rec.judged) store.set('pending', null);
    if (window.Cloud && Cloud.user) Cloud.logSession(rec).catch((e) => console.warn('sync', e));
    SESS = null;
    return rec;
  }
  /** نتيجة درس من التمارين: تُحفظ مع الجلسات (للسلسلة والسجل) وتُرفع إلى الحساب */
  async function saveQuiz(rec) {
    await DB.put('sessions', rec.id, rec);
    SESS = null;
    if (window.Cloud && Cloud.user) Cloud.logSession(rec).catch(() => {});
    else countGuestSession(Object.assign({}, rec, { judged: 99 }));
    refreshMemo();
    return rec;
  }
  /** جلسة لم تكتمل كتابتها قبل إغلاق التطبيق: نحفظها عند التشغيل التالي */
  async function flushPending() {
    const rec = store.get('pending', null);
    if (!rec || !rec.id) return;
    try {
      const cur = await DB.get('sessions', rec.id);
      if (!cur || (cur.judged || 0) < rec.judged) {
        await DB.put('sessions', rec.id, rec);
        if (window.Cloud && Cloud.user) Cloud.logSession(rec).catch(() => {});
      }
      SESS = null;
    } catch (e) { return; }
    const p = store.get('pending', null);
    if (p && p.id === rec.id) store.set('pending', null);
  }

  async function finish() {
    if (!R.sess) return;
    if (R.listener) {
      const h = $('#r-heard'); h.textContent = 'لحظة… أُكمل معالجة آخر ما قرأت'; h.classList.remove('on');
      await stopListening();
      if (!R.sess) return;
    }
    const st = R.sess.stats();
    if (!st.judged) { toast('لم تقرأ شيئاً بعد. اضغط الميكروفون وابدأ.'); return; }
    R.finished = true;
    saveSession();
    saveResume({ done: true });
    const dur = R.t0 ? Math.round((Date.now() - R.t0) / 1000) : 0;
    const errs = [];
    R.sess.state.forEach((s, i) => { if (s === 'err') errs.push(i); });
    const color = st.accuracy >= 90 ? 'var(--ok)' : st.accuracy >= 70 ? 'var(--hint)' : 'var(--err)';
    const pgOf = (i) => { const pg = R.pages && R.pages.find((x) => x.start <= i && i < x.end); return pg ? pg.p : 0; };
    const byPg = {};
    if (R.pages && R.pages.length) for (const pg of R.pages) { const x = pageNow(pg); if (x.e + x.h) byPg[pg.p] = x.e + x.h; }
    const pgKeys = Object.keys(byPg).map(Number);
    const nextPg = R.kind === 'quran' && R.extra && R.extra.p1 ? nextPagePart(R.ref, R.extra.p1) : null;
    const msg = st.accuracy >= 95 ? 'ممتاز! حفظٌ متقن.' : st.accuracy >= 80 ? 'جيد، راجع الكلمات المعلَّمة بالأحمر.' : 'يحتاج إلى مراجعة. جرّب القراءة والنص ظاهر أولاً.';
    openSheet(`<h3>نتيجة التسميع</h3>
      <div class="score"><div class="ring">${ringSVG(st.accuracy, color, 'var(--line)')}<div class="c"><b>${AR(st.accuracy)}٪</b><span>الدقة</span></div></div></div>
      <p style="text-align:center">${msg}</p>
      <div class="sumgrid"><div><b>${AR(st.ok)}</b><span>صحيحة</span></div><div><b>${AR(st.err)}</b><span>أخطاء</span></div><div><b>${AR(st.hint)}</b><span>تلميحات</span></div><div><b>${fmtDur(dur)}</b><span>المدة</span></div></div>
      ${pgKeys.length ? `<h3 style="font-size:16px">صفحات تحتاج مراجعة</h3><div class="revp-list">${pgKeys.map((p) => `<button type="button" class="revc" data-pgjump="${p}"><b>صفحة ${AR(p)}</b><i>${AR(byPg[p])}</i></button>`).join('')}</div>` : ''}
      ${errs.length ? `<h3 style="font-size:16px">راجع هذه الكلمات</h3><ul class="errs">${errs.slice(0, 60).map((i) => `<li><button data-jump="${i}"><span class="exp">${esc(R.words[i].disp)}</span><span class="got">${R.sess.heard[i] ? 'سمعتُ: ' + esc(R.sess.heard[i]) : 'لم تُقرأ'}${pgOf(i) ? ' · ص ' + AR(pgOf(i)) : ''}</span></button></li>`).join('')}</ul>` : ''}
      <div class="row"><button class="btn ghost" id="s-again"><svg><use href="#i-redo"/></svg>أعد التسميع</button><button class="btn primary" id="s-done">تم</button></div>
      ${nextPg ? `<button class="btn ghost wide" id="s-next" style="margin-top:8px">سمّع ${nextPg.s !== R.ref ? 'سورة ' + esc(shortName((SURAHS.find((x) => x.n === nextPg.s) || {}).name || '')) + ' · ' : ''}صفحة ${AR(nextPg.p)}</button>` : ''}
      ${R.kind === 'quran' && window.Quiz ? '<button class="btn ghost wide" id="s-quiz" style="margin-top:8px"><svg><use href="#i-target"/></svg>تمرّن على هذه السورة بأسئلة</button>' : ''}
      ${trialNoteHTML()}`);
    const sq = $('#s-quiz');
    if (sq) { const n = R.ref; sq.onclick = () => { closeSheet(); navBack(); setTimeout(() => Quiz.surahSheet(n), 400); }; }
    $('#s-again').onclick = () => { closeSheet(); resetReader(); };
    $('#s-done').onclick = closeSheet;
    const sn = $('#s-next');
    if (sn) sn.onclick = () => { closeSheet(); closeReader(); openPage(nextPg.p, nextPg.s); };
    $$('[data-pgjump]').forEach((b) => { b.onclick = () => { closeSheet(); revealPage(+b.dataset.pgjump, true); }; });
    $$('[data-jump]').forEach((b) => { b.onclick = () => { closeSheet(); flashWord(+b.dataset.jump); }; });
  }
  function flashWord(i) {
    const el = R.els[i];
    if (!el) return;
    if (R.paged) {
      const sec = el.closest('.mpage');
      if (sec) { showPage(+sec.dataset.p, true); sec.scrollTo({ top: Math.max(0, sec.scrollTop + el.getBoundingClientRect().top - sec.getBoundingClientRect().top - sec.clientHeight * 0.3), behavior: 'smooth' }); }
    } else el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 600 });
  }
  function ayahOf(i) {
    let a = null;
    for (const x of R.ayahs) { if (x.start <= i) a = x; else break; }
    return a;
  }
  function wordSheet(i) {
    const st = R.sess.state[i];
    const veiled = S.hidden && st === 'p';
    const a = R.kind === 'quran' ? ayahOf(i) : null;
    openSheet(`<div class="bigword" id="w-big">${veiled ? '• • •' : esc(R.words[i].disp)}</div>
      ${st === 'err' ? `<p style="text-align:center;color:var(--err)">${R.sess.heard[i] ? 'سمعتُ: «' + esc(R.sess.heard[i]) + '»' : 'لم تُقرأ هذه الكلمة'}</p>` : ''}
      <div class="actions">
        <button class="btn ghost" id="w-here"><svg><use href="#i-mic"/></svg>ابدأ التسميع من هنا</button>
        ${a ? `<button class="btn ghost" id="w-play"><svg><use href="#i-play"/></svg>استمع إلى الآية ${AR(a.k)}</button><button class="btn ghost" id="w-ayah"><svg><use href="#i-tafsir"/></svg>الآية ${AR(a.k)}: التفسير والتكرار</button>` : ''}
        ${veiled ? '<button class="btn ghost" id="w-peek"><svg><use href="#i-eye"/></svg>اكشف الكلمة</button>' : ''}
      </div>`);
    $('#w-here').onclick = () => { R.sess.setPos(i); tlNote({ e: 'setPos', i }); ensureAhead(); paintAll(); updateStats(); saveResume(); closeSheet(); toast('سيبدأ التسميع من هذه الكلمة'); };
    if (a) { $('#w-play').onclick = () => { closeSheet(); playAyah(a.k); }; $('#w-ayah').onclick = () => ayahSheet(a.k); }
    if (veiled) $('#w-peek').onclick = () => { $('#w-big').textContent = R.words[i].disp; $('#w-peek').remove(); };
  }

  /* ---------- مصادر التلاوة: ثلاثة خوادم، إن تعذّر أحدها جُرّب التالي ---------- */
  // في بعض الشبكات يُحجب خادم أو يتعثّر؛ نبدأ بالخادم الذي نجح آخر مرة على هذا الجهاز
  const EVERYAYAH = { 'ar.alafasy': 'Alafasy_128kbps', 'ar.husary': 'Husary_64kbps', 'ar.minshawi': 'Minshawy_Murattal_128kbps', 'ar.abdulbasitmurattal': 'Abdul_Basit_Murattal_64kbps', 'ar.mahermuaiqly': 'MaherAlMuaiqly128kbps', 'ar.abdurrahmaansudais': 'Abdurrahmaan_As-Sudais_192kbps', 'ar.saoodshuraym': 'Saood_ash-Shuraym_128kbps' };
  const QURANCOM = { 'ar.alafasy': 'Alafasy/mp3', 'ar.abdulbasitmurattal': 'AbdulBaset/Murattal/mp3' };
  const pad3 = (n) => String(n).padStart(3, '0');
  const hostOf = (u) => { try { return new URL(u).hostname; } catch (e) { return ''; } };
  function audioSrcs(rec, s, k, g) {
    const list = [AUDIO(rec, g)];
    if (EVERYAYAH[rec]) list.push(`https://everyayah.com/data/${EVERYAYAH[rec]}/${pad3(s)}${pad3(k)}.mp3`);
    if (QURANCOM[rec]) list.push(`https://verses.quran.com/${QURANCOM[rec]}/${pad3(s)}${pad3(k)}.mp3`);
    const best = store.get('audHost', '');
    const i = list.findIndex((u) => hostOf(u) === best);
    if (i > 0) list.unshift(list.splice(i, 1)[0]);
    return list;
  }
  function mkAudio(a) {
    const au = new Audio();
    au.preload = 'auto';
    au.g = a.g; au.srcs = audioSrcs(P.rec, +R.ref, a.k, a.g); au.si = 0; au.errs = [];
    au.src = au.srcs[0];
    return au;
  }

  /* ---------- الاستماع والتكرار للحفظ (التلقين) ---------- */
  const P = { on: false, done: false, cont: false, list: [], i: 0, n: 0, loop: 0, each: 1, loops: 1, gap: '0', rate: 1, rec: '', a: null, pre: null, t: 0, wait: false, paused: false };
  const recName = (id) => (RECITERS.find((r) => r[0] === id) || RECITERS[0])[1];
  const ayahEnd = (a) => { const j = R.ayahs.indexOf(a); return j >= 0 && j + 1 < R.ayahs.length ? R.ayahs[j + 1].start : R.words.length; };
  /** ظلّل الآية التي تُتلى الآن، وقلّب إليها */
  function markAyah(a) {
    const old = R.rp;
    R.rp = a ? [a.start, ayahEnd(a)] : null;
    if (old) for (let i = old[0]; i < old[1]; i++) paint(i);
    $$('#r-text .am.playing').forEach((e) => e.classList.remove('playing'));
    if (!a) return;
    for (let i = R.rp[0]; i < R.rp[1]; i++) paint(i);
    const am = $(`#r-text .am[data-k="${a.k}"]`);
    if (am) am.classList.add('playing');
    scrollToEl(R.els[a.start], false);
  }
  /** ما سيُتلى بعد الحالي (لتجهيزه مسبقاً) */
  function repPeek() {
    let i = P.i, n = P.n + 1, loop = P.loop;
    if (n < P.each) return P.list[i];
    i++;
    if (i >= P.list.length) { loop++; if (P.loops && loop >= P.loops) return null; i = 0; }
    return P.list[i];
  }
  function repStart(o) {
    if (!R.sess || R.kind !== 'quran') return;
    const list = R.ayahs.filter((a) => a.k >= o.from && a.k <= o.to);
    if (!list.length) return;
    stopListening(); repStop(); setImmersive(false); // أزرار الاستماع في اللوحة السفلية
    Object.assign(P, { on: true, done: false, cont: !!o.cont, list, i: 0, n: 0, loop: 0, each: Math.max(1, +o.each || 1), loops: Math.max(0, +o.loops || 0), gap: String(o.gap || '0'), rate: +o.rate || 1, rec: o.rec || S.reciter, paused: false, wait: false });
    $('#r-rep').hidden = false; $('.rp-ctl').hidden = false; $('#rp-recite').hidden = true;
    $('#reader').classList.add('rep');
    mediaHandlers();
    repPlay();
  }
  function repPlay() {
    clearTimeout(P.t); P.wait = false;
    const a = P.list[P.i];
    if (!P.on || !a) return;
    let au = P.a;
    if (au && au.g === a.g) { try { au.currentTime = 0; } catch (e) { /* ignore */ } }
    else {
      if (au) { try { au.pause(); } catch (e) { /* ignore */ } }
      au = P.pre && P.pre.g === a.g ? P.pre : mkAudio(a);
      P.pre = null;
      // جُهّزت قبل أن نعرف أيّ خادم يعمل: إن لم يصلها شيء بعد فلتبدأ من الخادم الذي نجح
      if (au.readyState < 1 && !au.used && hostOf(au.srcs[au.si]) !== store.get('audHost', '')) { au.srcs = audioSrcs(P.rec, +R.ref, a.k, a.g); au.si = 0; au.src = au.srcs[0]; }
    }
    P.a = au; P.paused = false; P.last = a;
    au.playbackRate = P.rate;
    au.onended = () => { if (P.a === au && P.on) repAfter(au.duration); };
    // خادم لا يجيب أو يرفض: ننتقل إلى التالي. الخطأ ورفض التشغيل يصلان معاً لمحاولة واحدة، فنعدّها مرة واحدة
    const next = (why, si) => {
      if (P.a !== au || !P.on || si !== au.si) return;
      clearTimeout(au.to);
      au.errs.push(hostOf(au.srcs[au.si]) + ':' + why);
      if (au.si + 1 < au.srcs.length) {
        au.si++;
        au.src = au.srcs[au.si];
        attempt();
        return;
      }
      console.warn('audio failed:', au.errs.join(' | '));
      repStop();
      heardBar('<b>تعذّر تحميل التلاوة</b><br><small>لم يصل التطبيق إلى خوادم التلاوة من هذا الاتصال. تأكد أن الإنترنت يعمل، أو جرّب شبكة أخرى (واي فاي أو بيانات الجوال)، أو قارئاً آخر من الإعدادات</small>', 'bad');
      R.holdBar = Date.now() + 6000;
      buzz(60);
    };
    const attempt = () => {
      const si = au.si;
      P.loading = true; repBar();
      clearTimeout(au.to);
      // لم يبدأ الخادم بإرسال التلاوة خلال ١٢ ثانية: نجرّب غيره (الاتصال البطيء الذي بدأ يرسل لا يُقطع)
      au.to = setTimeout(() => { if (au.readyState < 1) next('timeout', si); }, 12000);
      const pr = au.play();
      if (pr && pr.catch) pr.catch((e) => {
        if (P.a !== au || !P.on || (e && e.name === 'AbortError')) return;
        if (e && e.name === 'NotAllowedError') { clearTimeout(au.to); P.loading = false; P.paused = true; repBar(); return; } // المتصفح يريد لمسة لبدء الصوت
        next((e && e.name) || 'play', si);
      });
    };
    au.onerror = () => next('err' + (au.error ? au.error.code : ''), au.si);
    au.onwaiting = () => { if (P.a === au && P.on) { P.loading = true; repBar(); } };
    au.onplaying = () => {
      if (P.a !== au) return;
      clearTimeout(au.to); P.loading = false; repBar();
      const h = hostOf(au.currentSrc || au.src);
      if (h && store.get('audHost', '') !== h) store.set('audHost', h);
    };
    markAyah(a);
    // سبق تحميلها مسبقاً وتعذّر خادمها الأول: نبدأ من التالي مباشرة
    if (au.error && au.si + 1 < au.srcs.length && !au.used) { au.errs.push(hostOf(au.srcs[au.si]) + ':pre'); au.si++; au.src = au.srcs[au.si]; }
    au.used = true;
    attempt();
    // نجهّز الآية التالية كي لا تنقطع التلاوة بين الآيات
    const nx = repPeek();
    if (nx && nx.g !== a.g && (!P.pre || P.pre.g !== nx.g)) P.pre = mkAudio(nx);
    repBar(); mediaMeta(a);
  }
  function repAfter(dur) {
    P.n++;
    if (P.n >= P.each) {
      P.n = 0; P.i++;
      if (P.i >= P.list.length) {
        P.loop++;
        if (P.loops && P.loop >= P.loops) { repDone(); return; }
        P.i = 0;
      }
    }
    // وقفة الترديد: ثوانٍ ثابتة، أو بقدر طول الآية المتلوّة
    const ms = P.gap === 'len' ? Math.min(40000, (isFinite(dur) && dur > 0 ? dur : 4) * 1000 + 600) : (+P.gap || 0) * 1000;
    if (ms > 0) { P.wait = true; P.t = setTimeout(repPlay, ms); repBar(); } else repPlay();
  }
  function repDone() {
    const first = P.list[0], cont = P.cont;
    clearTimeout(P.t);
    if (P.a) { try { P.a.pause(); } catch (e) { /* ignore */ } }
    Object.assign(P, { on: false, done: !cont, a: null, pre: null, wait: false });
    markAyah(null); mediaClear();
    if (cont) { repHide(); return; }
    // انتهى التكرار: الخطوة التالية أن يسمّع ما ردّده من حفظه
    P.from = first.k;
    setImmersive(false);
    $('.rp-ctl').hidden = true; $('#rp-recite').hidden = false;
    $('#rp-t').textContent = 'أتممت التكرار';
    $('#rp-s').textContent = 'اختبر حفظك الآن لما ردّدته';
    buzz(30);
  }
  function repStop() {
    clearTimeout(P.t);
    const was = P.on || P.done;
    if (P.a) { clearTimeout(P.a.to); try { P.a.pause(); } catch (e) { /* ignore */ } }
    Object.assign(P, { on: false, done: false, a: null, pre: null, wait: false, paused: false, loading: false });
    if (was) { if (R.rp) markAyah(null); mediaClear(); }
    repHide();
  }
  function repHide() { $('#r-rep').hidden = true; $('#reader').classList.remove('rep'); }
  function repToggle() {
    if (!P.on) return;
    if (P.paused) {
      P.paused = false;
      if (P.wait || !P.a || P.a.ended) repPlay();
      else P.a.play().catch(() => {});
    } else {
      P.paused = true; clearTimeout(P.t);
      if (P.a) { clearTimeout(P.a.to); try { P.a.pause(); } catch (e) { /* ignore */ } }
    }
    repBar();
    try { navigator.mediaSession.playbackState = P.paused ? 'paused' : 'playing'; } catch (e) { /* ignore */ }
  }
  function repSkip(d) {
    if (!P.on) return;
    const i = P.i + d;
    if (i < 0 || i >= P.list.length) { buzz(15); return; }
    P.i = i; P.n = 0;
    repPlay();
  }
  function repBar() {
    if (!P.on) return;
    const a = P.wait ? P.last : P.list[P.i];
    if (!a) return;
    $('#rp-t').textContent = P.wait ? `ردّد الآية ${AR(a.k)} الآن…` : `الآية ${AR(a.k)}${P.paused ? ' · متوقّف' : P.loading ? ' · جارٍ تحميل التلاوة…' : ''}`;
    const bits = [];
    if (P.each > 1) bits.push(`المرة ${AR(P.wait ? (P.n || P.each) : P.n + 1)} من ${AR(P.each)}`);
    if (P.loops !== 1 && P.list.length > 1) bits.push(P.loops ? `الجولة ${AR(Math.min(P.loop + 1, P.loops))} من ${AR(P.loops)}` : `الجولة ${AR(P.loop + 1)}`);
    if (!bits.length) bits.push(recName(P.rec) + (P.rate !== 1 ? ` · ${P.rate < 1 ? 'أبطأ' : 'أسرع'}` : ''));
    $('#rp-s').textContent = bits.join(' · ');
    $('use', $('#rp-pp')).setAttribute('href', P.paused ? '#i-play' : '#i-pause');
    $('#rp-pp').setAttribute('aria-label', P.paused ? 'تابع الاستماع' : 'إيقاف مؤقت');
  }
  // أزرار التشغيل في شاشة القفل وسمّاعات البلوتوث
  let mediaSet = false;
  function mediaHandlers() {
    if (mediaSet || !('mediaSession' in navigator)) return;
    mediaSet = true;
    const h = { play: () => { if (P.paused) repToggle(); }, pause: () => { if (P.on && !P.paused) repToggle(); }, previoustrack: () => repSkip(-1), nexttrack: () => repSkip(1), stop: () => repStop() };
    for (const k in h) { try { navigator.mediaSession.setActionHandler(k, h[k]); } catch (e) { /* ignore */ } }
  }
  function mediaMeta(a) {
    try {
      if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
      navigator.mediaSession.metadata = new MediaMetadata({ title: `${R.title} · الآية ${AR(a.k)}`, artist: recName(P.rec), album: 'تسميع', artwork: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] });
      navigator.mediaSession.playbackState = 'playing';
    } catch (e) { /* ignore */ }
  }
  function mediaClear() { try { if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } } catch (e) { /* ignore */ } }
  /** استماع متصل من الآية k إلى آخر النص (ضغطة ثانية على الآية نفسها توقفه) */
  function playAyah(k) {
    if (P.on && P.cont && P.list[P.i] && P.list[P.i].k === k) { repStop(); return; }
    if (!R.ayahs.length) return;
    repStart({ from: k, to: R.ayahs[R.ayahs.length - 1].k, each: 1, loops: 1, gap: '0', rate: 1, cont: true });
  }
  function stopAudio() { repStop(); }

  /** نافذة التكرار: المقطع، وعدد المرات، ووقفة الترديد، والسرعة، والقارئ */
  function openRepeat(k) {
    if (!R.sess || R.kind !== 'quran' || !R.ayahs.length) return;
    const ks = R.ayahs;
    let a = k ? ks.find((x) => x.k === k) : null;
    if (!a) {
      // دون آية محدّدة: آية موضع القارئ، وإلا أول الصفحة الظاهرة
      const pv = R.paged ? shownPage() : R.pgView;
      const pg = R.pages && R.pages.find((x) => x.p === pv);
      a = ayahOf(R.sess.pos > 0 && R.sess.pos < R.words.length ? R.sess.pos : pg ? pg.start : 0) || ks[0];
    }
    const pgOf = (x) => (R.pages && R.pages.length ? R.pages.filter((pg) => pg.start <= x.start).pop() : null);
    const pgA = pgOf(a);
    const rng = {
      ayah: [a.k, a.k],
      page: pgA ? [ayahOf(pgA.start).k, ayahOf(pgA.end - 1).k] : [a.k, a.k],
      all: [ks[0].k, ks[ks.length - 1].k],
    };
    const [from, to] = k ? rng.ayah : rng.page;
    const opts = (sel) => ks.map((x) => `<option value="${x.k}"${x.k === sel ? ' selected' : ''}>${AR(x.k)}</option>`).join('');
    const seg = (key, list, cls) => `<div class="seg ${cls || ''}" data-k="${key}">${list.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(S[key]) === v}">${l}</button>`).join('')}</div>`;
    const body = openSheet(`<h3>الاستماع والتكرار</h3>
      <p class="note">استمع إلى المقطع بصوت القارئ وردّده خلفه حتى تحفظه، ثم سمّعه من حفظك.</p>
      <div class="rprange"><label>من الآية<select id="rp-from">${opts(from)}</select></label><label>إلى الآية<select id="rp-to">${opts(to)}</select></label></div>
      <div class="rpquick"><button type="button" class="btn ghost sm" data-rng="ayah">الآية ${AR(a.k)}</button>${pgA ? `<button type="button" class="btn ghost sm" data-rng="page">صفحة ${AR(pgA.p)}</button>` : ''}<button type="button" class="btn ghost sm" data-rng="all">${R.extra && R.extra.from ? 'كل المعروض' : 'السورة كلها'}</button></div>
      <div class="set rpset"><div class="field"><span>كرّر كل آية</span>${seg('rpEach', [['1', 'مرة'], ['2', '٢'], ['3', '٣'], ['5', '٥'], ['10', '١٠']], 'five')}</div>
      <div class="field"><span>كرّر المقطع كله</span>${seg('rpLoops', [['1', 'مرة'], ['2', '٢'], ['3', '٣'], ['5', '٥'], ['0', 'دائماً']], 'five')}</div>
      <div class="field"><span>وقفة بعد كل آية <small>· لتردّدها خلف القارئ</small></span>${seg('rpGap', [['0', 'دون وقفة'], ['3', '٣ ثوانٍ'], ['len', 'بطول الآية']])}</div>
      <div class="field"><span>سرعة التلاوة</span>${seg('rpRate', [['0.75', 'أبطأ'], ['1', 'عادية'], ['1.25', 'أسرع']])}</div>
      <label class="field"><span>القارئ</span><select id="rp-rec">${RECITERS.map(([v, l]) => `<option value="${v}"${v === S.reciter ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <button class="btn primary wide" id="rp-go" type="button"><svg><use href="#i-play"/></svg>ابدأ الاستماع</button>`);
    $$('.seg', body).forEach((sg) => sg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      S[sg.dataset.k] = b.dataset.v; store.set('settings', S);
      $$('[data-v]', sg).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    const fs = $('#rp-from', body), ts = $('#rp-to', body);
    fs.onchange = () => { if (+ts.value < +fs.value) ts.value = fs.value; };
    ts.onchange = () => { if (+ts.value < +fs.value) fs.value = ts.value; };
    $$('[data-rng]', body).forEach((b) => { b.onclick = () => { const r = rng[b.dataset.rng]; fs.value = r[0]; ts.value = r[1]; }; });
    $('#rp-rec', body).onchange = (e) => { S.reciter = e.target.value; saveSettings(); };
    $('#rp-go', body).onclick = () => {
      const o = { from: +fs.value, to: +ts.value, each: S.rpEach, loops: S.rpLoops, gap: S.rpGap, rate: S.rpRate, rec: S.reciter };
      closeSheet(); repStart(o);
    };
  }

  /* ---------- التفسير الميسّر (مجمع الملك فهد) ---------- */
  const TF = new Map();
  async function tafsirSurah(n) {
    if (TF.has(n)) return TF.get(n);
    let d = await DB.get('kv', 'tf:' + n);
    if (!Array.isArray(d) || !d.length) {
      const j = await fetchJSON(`${API}/surah/${n}/ar.muyassar`);
      d = ((j && j.data && j.data.ayahs) || []).map((x) => String(x.text || '').trim());
      if (!d.length) throw new Error('empty');
      DB.put('kv', 'tf:' + n, d);
    }
    TF.set(n, d);
    return d;
  }
  const tafsirOf = (n, k) => tafsirSurah(n).then((d) => { if (!d[k - 1]) throw new Error('none'); return d[k - 1]; });
  /** يحفظ التفسير كله على الجهاز ليُقرأ دون إنترنت */
  async function tafsirAll(onProg) {
    const j = await fetchJSON(`${API}/quran/ar.muyassar`, onProg);
    const list = (j && j.data && j.data.surahs) || [];
    if (list.length < 114) throw new Error('partial');
    for (const su of list) { const d = su.ayahs.map((x) => String(x.text || '').trim()); TF.set(su.number, d); await DB.put('kv', 'tf:' + su.number, d); }
    S.tfAll = 1; store.set('settings', S);
  }

  /* ---------- علامة «توقفت هنا»: علامة واحدة في كل سورة ---------- */
  const bmarks = () => { const l = store.get('bmarks', []); return Array.isArray(l) ? l : []; };
  const bmarkOf = (n) => bmarks().find((b) => b.s === n) || null;
  function setBmark(n, k) {
    const l = bmarks().filter((b) => b.s !== n);
    if (k) l.unshift({ s: n, k, at: Date.now() });
    store.set('bmarks', l.slice(0, 40));
    paintBmarks();
  }
  function paintBmarks() {
    $$('#r-text .am.bm').forEach((e) => e.classList.remove('bm'));
    if (R.kind !== 'quran') return;
    const b = bmarkOf(+R.ref);
    const el = b && $(`#r-text .am[data-k="${b.k}"]`);
    if (el) el.classList.add('bm');
  }
  function renderBmarks() {
    const el = $('#bmarks');
    if (!el) return;
    const l = bmarks();
    if (!l.length) { el.innerHTML = ''; return; }
    const name = (n) => { const s = SURAHS.find((x) => x.n === n); return s ? shortName(s.name) : 'سورة ' + AR(n); };
    el.innerHTML = `<div class="revp bmk"><div class="revp-h"><b>علاماتك</b><span>حيث توقفت في كل سورة · اضغط لتفتحها عند علامتها</span></div>
      <div class="revp-list">${l.map((b) => `<button type="button" class="bmc" data-bm="${b.s}:${b.k}"><svg><use href="#i-bookmarked"/></svg><span><b>${esc(name(b.s))}</b><small>الآية ${AR(b.k)} · ${daysAgo(b.at)}</small></span></button>`).join('')}</div></div>`;
  }

  /** نافذة الآية: استمع، كرّر، سمّع من هنا، علامة، والتفسير */
  function ayahSheet(k) {
    if (!R.sess || R.kind !== 'quran') return;
    const j = R.ayahs.findIndex((x) => x.k === k);
    if (j < 0) return;
    const a = R.ayahs[j], n = +R.ref, bm = bmarkOf(n), on = !!(bm && bm.k === k);
    const prev = R.ayahs[j - 1], next = R.ayahs[j + 1];
    const body = openSheet(`<div class="ayh">
        <button class="icon sm" id="ay-prev" type="button" aria-label="الآية السابقة"${prev ? '' : ' disabled'}><svg><use href="#i-back"/></svg></button>
        <h3>${esc(R.title)} · الآية ${AR(k)}</h3>
        <button class="icon sm" id="ay-next" type="button" aria-label="الآية التالية"${next ? '' : ' disabled'}><svg style="transform:scaleX(-1)"><use href="#i-back"/></svg></button>
      </div>
      <div class="ayacts">
        <button class="btn ghost" id="ay-play" type="button"><svg><use href="#i-play"/></svg>استمع</button>
        <button class="btn ghost" id="ay-rep" type="button"><svg><use href="#i-repeat"/></svg>كرّر للحفظ</button>
        <button class="btn ghost" id="ay-here" type="button"><svg><use href="#i-mic"/></svg>سمّع من هنا</button>
        <button class="btn ghost${on ? ' on' : ''}" id="ay-bm" type="button" aria-pressed="${on}"><svg><use href="#i-${on ? 'bookmarked' : 'bookmark'}"/></svg>${on ? 'أزل العلامة' : 'توقفت هنا'}</button>
      </div>
      <div class="tafsir"><div class="tf-h"><svg><use href="#i-tafsir"/></svg><b>التفسير الميسّر</b></div><div id="ay-tf" class="tf-t"><p class="muted">جارٍ تحميل التفسير…</p></div>
        <small class="tf-src">من إعداد مجمع الملك فهد لطباعة المصحف الشريف</small></div>`);
    if (prev) $('#ay-prev', body).onclick = () => ayahSheet(prev.k);
    if (next) $('#ay-next', body).onclick = () => ayahSheet(next.k);
    $('#ay-play', body).onclick = () => { closeSheet(); playAyah(k); };
    $('#ay-rep', body).onclick = () => openRepeat(k);
    $('#ay-here', body).onclick = async () => {
      closeSheet();
      // كما في «ابدأ من هذه الصفحة»: نوقف الاستماع كي يبدأ المحرّك من الموضع الجديد
      const was = !!R.listener;
      if (was) await stopListening();
      if (!R.sess) return;
      R.sess.setPos(a.start); R.vcur = null; R.live = []; tlNote({ e: 'setPos', i: a.start, ayah: k });
      paintAll(); updateStats(); saveResume(); scrollToCur(true);
      heardBar(`سنبدأ من الآية ${AR(k)} · اضغط الميكروفون واقرأ`);
    };
    $('#ay-bm', body).onclick = () => {
      setBmark(n, on ? 0 : k); closeSheet();
      toast(on ? 'أُزيلت العلامة' : `وضعنا علامة «توقفت هنا» عند الآية ${AR(k)}، وتجدها في الصفحة الرئيسية`, 3200);
    };
    const tf = $('#ay-tf', body);
    tafsirOf(n, k).then((t) => {
      if (!tf.isConnected) return;
      tf.innerHTML = `<p>${esc(t)}</p>${S.tfAll ? '' : '<button class="linkbtn" id="tf-all" type="button"><svg><use href="#i-download"/></svg>احفظ التفسير كله على جهازك ليُقرأ دون إنترنت</button>'}`;
      const b = $('#tf-all', tf);
      if (b) b.onclick = async () => {
        b.disabled = true; b.lastChild.textContent = 'جارٍ تحميل التفسير…';
        try {
          await tafsirAll((got) => { if (b.isConnected) b.lastChild.textContent = `جارٍ تحميل التفسير… ${AR((got / 1048576).toFixed(1)).replace('.', '٫')} م.ب`; });
          if (b.isConnected) b.remove();
          toast('حُفظ التفسير كله على جهازك');
        } catch (e) { if (b.isConnected) { b.disabled = false; b.lastChild.textContent = 'تعذّر التحميل؛ اضغط لتعيد المحاولة'; } }
      };
    }, () => {
      if (!tf.isConnected) return;
      tf.innerHTML = `<p class="muted">${navigator.onLine ? 'تعذّر تحميل التفسير الآن.' : 'أنت دون إنترنت: التفسير يُحمَّل أول مرة لكل سورة، ثم يبقى على جهازك.'}</p><button class="btn ghost sm" id="tf-retry" type="button">أعد المحاولة</button>`;
      $('#tf-retry', tf).onclick = () => ayahSheet(k);
    });
  }

  /* ================= المصحف ================= */
  let MEMO = {};
  async function loadSurahs() {
    const ol = $('#surahs');
    try {
      SURAHS = await surahList();
      renderSurahs();
    } catch (e) {
      ol.innerHTML = '<li class="empty">تعذّر تحميل فهرس السور. تحقّق من اتصالك بالإنترنت.<br><button class="btn ghost sm" id="retry" style="margin-top:10px">أعد المحاولة</button></li>';
      $('#retry').onclick = () => { ol.innerHTML = '<li class="loading">جارٍ تحميل فهرس السور…</li>'; loadSurahs(); };
    }
  }
  function renderSurahs() {
    if (!SURAHS.length) return;
    const raw = $('#q-surah').value.trim();
    const q = M.norm(raw);
    const qn = raw.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
    // «ص ٥٠» أو «صفحة 50» أو رقم وحده (≤ ٦٠٤): صفحة من المصحف
    const pm = qn.match(/^(?:ص|صفحه|صفحة|ص\.)?\s*(\d{1,3})$/);
    const pgNum = pm && +pm[1] >= 1 && +pm[1] <= 604 ? +pm[1] : 0;
    const onlyPg = pgNum && /^ص/.test(qn);
    const list = onlyPg ? [] : SURAHS.filter((s) => !q || String(s.n) === qn || M.norm(s.name).includes(q) || M.norm(s.en).includes(q));
    let pgRows = '';
    if (pgNum) {
      if (!HAFS) loadHafs().then(() => { if ($('#q-surah').value.trim() === raw) renderSurahs(); }).catch(() => {});
      const parts = HAFS ? pageParts(HAFS, pgNum) : [{ s: 0 }];
      const log = pageLog();
      pgRows = parts.map((x) => {
        const sm = x.s ? SURAHS.find((y) => y.n === x.s) : null;
        const r = x.s ? log[x.s + ':' + pgNum] : null;
        const badge = r ? (r.e || r.h ? `<span class="badge err">${errWord(r.e + r.h)}</span>` : '<span class="badge done">أتقنتها</span>') : '';
        return `<li><button class="srow pgrow" data-pg="${pgNum}" data-s="${x.s || ''}"><span class="num pg"><span>${AR(pgNum)}</span></span>` +
          `<div><div class="sname">صفحة ${AR(pgNum)}</div><div class="smeta">${sm ? 'سورة ' + esc(shortName(sm.name)) + (x.from === 1 ? '' : ` · من الآية ${AR(x.from)}`) + ' · الجزء ' + AR(x.juz) : 'من المصحف'}</div></div>${badge}</button></li>`;
      }).join('');
    }
    $('#surahs').innerHTML = (!list.length && pgRows ? '' : list.length ? list.map((s) => {
      const m = MEMO[s.n];
      const badge = m ? (m.done ? '<span class="badge done">محفوظة</span>' : m.pct >= 5 ? `<span class="badge part">${AR(m.pct)}٪</span>` : '') : '';
      return `<li><button class="srow" data-s="${s.n}"><span class="num"><svg><use href="#i-star8"/></svg><span>${AR(s.n)}</span></span>` +
        `<div><div class="sname">${esc(shortName(s.name))}</div><div class="smeta">${typeAr(s.type)} · ${AR(s.ayahs)} آية</div></div>${badge}</button></li>`;
    }).join('') : /^ص/.test(qn) && /\d/.test(qn) ? '<li class="empty">لا توجد صفحة بهذا الرقم: صفحات المصحف من ١ إلى ٦٠٤</li>' : '<li class="empty">لا توجد سورة بهذا الاسم</li>') + pgRows;
  }
  /** الصفحات التي أخطأ فيها في آخر تسميع لها، الأحدث أولاً */
  function renderRevPages() {
    const el = $('#revpages');
    if (!el) return;
    const log = pageLog();
    const list = Object.keys(log).map((k) => { const [s, p] = k.split(':').map(Number); return Object.assign({}, log[k], { s, p }); })
      .filter((x) => x.e + x.h > 0).sort((a, b) => b.at - a.at);
    if (!list.length) { el.innerHTML = ''; return; }
    const name = (n) => { const s = SURAHS.find((x) => x.n === n); return s ? shortName(s.name) : 'سورة ' + AR(n); };
    el.innerHTML = `<div class="revp"><div class="revp-h"><b>صفحات تحتاج مراجعة</b><span>أخطأت فيها آخر مرة سمّعتها</span></div>
      <div class="revp-list">${list.slice(0, 14).map((x) => `<button type="button" class="revc" data-pg="${x.p}" data-s="${x.s}" title="${daysAgo(x.at)}"><b>صفحة ${AR(x.p)}</b><span>${esc(name(x.s))}</span><i>${AR(x.e + x.h)}</i></button>`).join('')}</div></div>`;
  }
  async function openSurah(n, o) {
    o = o || {};
    let s;
    try { s = await getSurah(n); } catch (e) {
      toast(navigator.onLine ? 'تعذّر تحميل السورة. تحقّق من اتصالك بالإنترنت.' : 'هذه السورة لم تُحفظ على جهازك بعد. اتصل بالإنترنت وجهّز «المعلّم» للعمل دونه من الإعدادات، فيُحفظ المصحف كاملاً.', 5000);
      return;
    }
    const meta = SURAHS.find((x) => x.n === n);
    const toks = (a) => (a.plain ? M.tokenizePair(a.text, a.plain) : M.tokenize(a.text));
    const len = s.ayahs.length;
    // جزء من السورة (صفحة أو صفحات): الآيات من..إلى
    const part = o.from ? { from: clamp(o.from | 0, 1, len), to: clamp((o.to || len) | 0, 1, len) } : null;
    if (part && part.to < part.from) part.to = part.from;
    const list = part ? s.ayahs.filter((a) => a.k >= part.from && a.k <= part.to) : s.ayahs;
    const hasPg = !!(list.length && list[0].page);
    const log = hasPg ? pageLog() : {};
    // صفحات السورة كلها (لصفحة السور): الصفحة وأول آية منها في هذه السورة
    const spages = [];
    if (hasPg) for (const a of s.ayahs) if (!spages.length || spages[spages.length - 1].p !== a.page) spages.push({ p: a.page, k: a.k, juz: a.juz });
    const blocks = [];
    let prevP = 0, prevJ = 0;
    const mark = (p) => {
      const r = log[n + ':' + p];
      if (!r) return '';
      return r.e || r.h ? `<i class="pgmk e" title="${daysAgo(r.at)}">${r.e ? errWord(r.e) : 'تلميح'} آخر مرة</i>` : '<i class="pgmk ok" title="أتقنتها آخر مرة">✓</i>';
    };
    const sname = 'سورة ' + shortName(s.name);
    const pgBlock = (a) => { blocks.push({ type: 'qpage', page: a.page, juz: a.juz !== prevJ ? a.juz : 0, jz: a.juz, sname, mark: mark(a.page) }); prevP = a.page; prevJ = a.juz; };
    if (hasPg) pgBlock(list[0]);
    if (!part || part.from === 1) {
      blocks.push({ type: 'title', text: s.name });
      if (s.basmala) blocks.push({ type: 'basmala', text: s.basmala });
    }
    for (const a of list) {
      if (hasPg && a.page !== prevP) pgBlock(a);
      blocks.push({ type: 'ayah', k: a.k, g: a.g, toks: toks(a) });
    }
    let sub = (meta ? typeAr(meta.type) + ' · ' : '') + AR(len) + ' آية';
    const extra = { n, spages, name: shortName(s.name) };
    if (part) {
      const p0 = list[0].page, p1 = list[list.length - 1].page;
      extra.pgs = !hasPg ? '' : p0 === p1 ? `صفحة ${AR(p0)}` : `الصفحات ${AR(p0)}–${AR(p1)}`;
      // رقم الصفحة في شارة الصفحة أول السطر؛ وبلا صفحات (نسخة قديمة) نكتبه هنا
      sub = [hasPg ? '' : extra.pgs, part.from === part.to ? `الآية ${AR(part.from)}` : `الآيات ${AR(part.from)}–${AR(part.to)}`].filter(Boolean).join(' · ');
      Object.assign(extra, { from: part.from, to: part.to, p0, p1 });
      // للتقدّم في حفظ السورة: هذه الجلسة جزء منها لا السورة كلها
      extra.full = s.ayahs.reduce((c, a) => c + toks(a).length, 0);
    }
    if (openReader({ kind: 'quran', ref: n, title: 'سورة ' + shortName(s.name), sub, blocks, lang: S.lang, pos: o.pos, ayah: o.ayah, restore: o.restore, extra }) === false) return;
    if (o.page && R.pages) { const pg = R.pages.find((x) => x.p === o.page); if (pg && !o.restore && pg.start) { R.sess.setPos(pg.start); paintAll(); updateStats(); requestAnimationFrame(() => scrollToCur(true)); } }
  }
  /** صفحة من المصحف وحدها (أو جزء السورة n منها) */
  async function openPage(p, n) {
    let H;
    try { H = await loadHafs(); } catch (e) { toast('تعذّر تحميل نص المصحف. تحقّق من اتصالك بالإنترنت.', 4000); return; }
    const parts = pageParts(H, p);
    const part = parts.find((x) => x.s === n) || parts[0];
    if (!part) { toast('لا توجد صفحة بهذا الرقم: صفحات المصحف من ١ إلى ٦٠٤'); return; }
    await openSurah(part.s, { from: part.from, to: part.to });
  }
  /** ما بعد صفحة p من السورة n: باقي الصفحة إن كانت فيها سورة أخرى، وإلا الصفحة التالية */
  function nextPagePart(n, p) {
    const H = HAFS;
    if (!H) return null;
    const parts = pageParts(H, p);
    const i = parts.findIndex((x) => x.s === n);
    if (i >= 0 && i + 1 < parts.length) return { p, s: parts[i + 1].s };
    if (p >= 604) return null;
    const nx = pageParts(H, p + 1)[0];
    return nx ? { p: p + 1, s: nx.s } : null;
  }
  function renderContinue() {
    const r = lastSession();
    const el = $('#continue');
    if (!r || !r.title) { el.innerHTML = ''; return; }
    const pct = r.n ? Math.round((r.pos / r.n) * 100) : 0;
    const line = [r.sub || '', r.n && !r.done ? `أتممتَ ${AR(pct)}٪` : r.done ? 'اكتملت' : ''].filter(Boolean).join(' · ');
    el.innerHTML = `<button class="cont" id="cont-btn"><div><span class="k">${r.done ? 'آخر تسميع' : 'تابع من حيث توقفت'}</span><b>${esc(r.title)}</b><span class="k">${esc(line)}</span></div><span class="go"><svg><use href="#i-back"/></svg></span></button>`;
    $('#cont-btn').onclick = () => openFromState(r);
  }

  function openVoiceSearch(autoMic) {
    if (autoMic !== true) autoMic = false;
    let vl = null;
    openSheet(`<h3>ابحث بالتلاوة</h3>
      <p class="note">اقرأ بضع كلمات من أي آية، أو اكتبها، فنجد لك موضعها.</p>
      <div class="listen"><button class="mic" id="vs-mic" aria-label="استمع"><svg><use href="#i-mic"/></svg></button><p id="vs-heard">اضغط الميكروفون واقرأ</p></div>
      <form id="vs-form" class="typein"><input id="vs-q" type="search" placeholder="مثال: الله نور السماوات والأرض" autocomplete="off"><button class="btn primary" type="submit">ابحث</button></form>
      <p class="note" id="vs-status"></p><ol class="results" id="vs-res"></ol>`, () => { if (vl) vl.stop(); });
    const status = $('#vs-status');
    const ensure = async () => {
      if (QIDX) return true;
      status.textContent = 'جارٍ تحميل نص المصحف (مرة واحدة فقط)…';
      try {
        await quranIndex((b) => { if ($('#vs-status')) status.textContent = `جارٍ التحميل… ${AR((b / 1048576).toFixed(1))} م.ب`; });
        status.textContent = '';
        return true;
      } catch (e) { status.textContent = 'تعذّر تحميل المصحف. تحقّق من اتصالك بالإنترنت.'; return false; }
    };
    const run = async (q) => {
      if (!q.trim() || !(await ensure()) || !$('#vs-res')) return 0;
      const res = searchQuran(q);
      $('#vs-res').innerHTML = res.length ? res.map(({ a }) => `<li><button data-s="${a.s}" data-k="${a.k}"><span class="ref">${esc(a.name)} · الآية ${AR(a.k)}</span><span class="txt">${esc(a.text)}</span></button></li>`).join('') : '<li class="empty">لم نجد آية مطابقة. جرّب كلمات أكثر.</li>';
      $$('#vs-res [data-s]').forEach((b) => { b.onclick = () => { closeSheet(); openSurah(+b.dataset.s, { ayah: +b.dataset.k }); }; });
      return res.length;
    };
    $('#vs-form').onsubmit = (e) => { e.preventDefault(); run($('#vs-q').value); };
    $('#vs-mic').onclick = () => {
      if (!canListen('search')) { toast('التعرّف على الصوت غير متاح في هذا المتصفح؛ اكتب الكلمات بدلاً من ذلك.'); $('#vs-q').focus(); return; }
      if (vl) { vl.stop(); return; }
      if (needsConsent('search')) { askModelDownload(() => openVoiceSearch(true), 'search'); return; }
      let acc = '';
      vl = makeListener('search', {
        lang: S.lang,
        onStatus: (t) => { const h = $('#vs-heard'); if (h && t) h.textContent = t; },
        onPartial: (t) => { const h = $('#vs-heard'); if (h) h.textContent = (acc + ' ' + t).trim() || 'أستمع…'; },
        onFinal: async (t) => {
          acc = (acc + ' ' + t).trim();
          if (!$('#vs-q')) return;
          $('#vs-q').value = acc; $('#vs-heard').textContent = acc;
          if ((await run(acc)) && vl) vl.stop();
        },
        onState: (st) => {
          const b = $('#vs-mic');
          if (b) { b.classList.toggle('on', st === 'listening'); b.classList.toggle('busy', st === 'loading'); }
          if (st === 'listening' && !acc && $('#vs-heard')) $('#vs-heard').textContent = 'أستمع… اقرأ ثم توقّف لحظة';
          if (st === 'idle') vl = null;
        },
        onError: (c) => toast(MIC_ERR[c] || 'حدث خطأ في الاستماع', 4000),
      });
      vl.start();
      ensure();
    };
    if (autoMic) $('#vs-mic').click();
  }

  /* ================= الكتب (PDF) ================= */
  let PDFJS = null;
  const WASM = () => new URL('lib/', location.href).href;
  async function loadPdfjs() {
    if (PDFJS) return PDFJS;
    const m = await import(new URL('lib/pdf.min.js', location.href).href);
    m.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.js', location.href).href;
    PDFJS = m;
    return m;
  }
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (Array.from(document.scripts).some((s) => s.src === src)) return res();
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  // استخراج النص وإصلاح تقطيع الكلمات العربية: js/pdftext.js
  const { pageText, cleanText, flipText, looksReversed, detectLang, hasText, repairBase, looksReadable, readableRatio } = window.PdfText;
  const XV = 2; // إصدار طريقة الاستخراج؛ الكتب الأقدم تُعاد معالجتها تلقائياً

  async function extractPages(buf, onProg) {
    const pdfjs = await loadPdfjs();
    const task = pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)), wasmUrl: WASM(), isEvalSupported: false });
    const doc = await task.promise;
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      pages.push(pageText(tc.items));
      page.cleanup();
      if (onProg) onProg(p, doc.numPages);
    }
    try { await task.destroy(); } catch (e) { /* ignore */ }
    let flipped = false;
    if (looksReversed(pages)) { for (let i = 0; i < pages.length; i++) pages[i] = flipText(pages[i]); flipped = true; }
    return { pages, flipped };
  }

  /** الكتب المستوردة بإصدار أقدم: نعيد استخراجها من ملف PDF المحفوظ (مع إبقاء الصفحات المعدّلة يدوياً) */
  async function upgradeBook(b) {
    if (b.xv === XV) return false;
    const manual = new Set(b.manual || []);
    const blob = await DB.get('pdfs', b.id);
    if (blob && !b.pasted) {
      toast('نحسّن استخراج نص هذا الكتاب…', 4000);
      try {
        const { pages, flipped } = await extractPages(await blob.arrayBuffer());
        pages.forEach((t, i) => {
          if (manual.has(i + 1)) return;
          if (!hasText(t) && hasText(b.pages[i])) return;
          b.pages[i] = t;
        });
        b.flipped = flipped;
      } catch (e) { console.error(e); b.pages = b.pages.map((t, i) => (manual.has(i + 1) ? t : repairBase(t))); }
    } else {
      b.pages = b.pages.map((t, i) => (manual.has(i + 1) ? t : repairBase(t)));
    }
    b.xv = XV;
    await DB.put('books', b.id, b);
    return true;
  }
  const markManual = (b, p) => { b.manual = Array.from(new Set([...(b.manual || []), p])); };
  function toParas(t) {
    const out = [];
    let cur = '';
    for (const raw of String(t || '').split('\n')) {
      const l = raw.trim();
      if (!l) { if (cur) { out.push(cur); cur = ''; } continue; }
      cur = cur ? cur + ' ' + l : l;
      if (/[.!?؟۔:»"]$/.test(l) && cur.length > 60) { out.push(cur); cur = ''; }
    }
    if (cur) out.push(cur);
    return out;
  }
  function paginate(text, per) {
    const pages = [];
    let cur = [], n = 0;
    for (const p of text.split('\n')) {
      const c = M.words(p).length;
      if (n + c > per && cur.length) { pages.push(cur.join('\n')); cur = []; n = 0; }
      cur.push(p); n += c;
    }
    if (cur.length) pages.push(cur.join('\n'));
    return pages;
  }

  async function importPdf(file) {
    if (!file) return;
    if (!/pdf/i.test(file.type) && !/\.pdf$/i.test(file.name)) { toast('اختر ملفاً بصيغة PDF'); return; }
    const prog = $('#pdf-prog'), bar = $('#pdf-prog i'), lab = $('#pdf-prog span');
    prog.hidden = false; bar.style.width = '0%'; lab.textContent = 'جارٍ فتح الملف…';
    try {
      const buf = await file.arrayBuffer();
      const { pages, flipped } = await extractPages(buf, (p, n) => {
        bar.style.width = (p / n) * 100 + '%';
        lab.textContent = `استخراج النص: صفحة ${AR(p)} من ${AR(n)}`;
      });
      const first = Math.max(1, pages.findIndex(hasText) + 1);
      const id = 'b' + Date.now().toString(36);
      const book = { id, name: file.name.replace(/\.pdf$/i, ''), pageCount: pages.length, pages, lang: detectLang(pages.join(' ')), flipped, created: Date.now(), from: first, to: first, xv: XV };
      await DB.put('books', id, book);
      try { await DB.put('pdfs', id, new Blob([buf], { type: 'application/pdf' })); } catch (e) { /* ignore */ }
      prog.hidden = true;
      renderBooks();
      if (!pages.some(hasText)) toast('هذا الكتاب مصوَّر (بلا طبقة نص). استخدم زر «استخراج النص من الصفحات المصوّرة».', 5000);
      else if (flipped) toast('صحّحنا اتجاه النص المعكوس تلقائياً', 3500);
      openBook(id);
    } catch (e) {
      console.error(e);
      prog.hidden = true;
      toast(e && e.name === 'PasswordException' ? 'الملف محميّ بكلمة مرور' : 'تعذّر قراءة الملف. تأكد أنه PDF سليم.', 4000);
    }
    $('#pdf-in').value = '';
  }

  async function renderBooks() {
    const books = (await DB.all('books')) || [];
    books.sort((a, b) => (b.used || b.created) - (a.used || a.created));
    $('#books').innerHTML = books.length ? books.map((b) => `<button class="bcard" data-book="${esc(b.id)}"><span class="spine" aria-hidden="true"></span><span><b>${esc(b.name)}</b>` +
      `<span>${AR(b.pageCount)} صفحة · ${b.lang === 'en-US' ? 'English' : 'العربية'}${b.last ? ' · آخر تسميع: ص ' + AR(b.last.from) + (b.last.to !== b.last.from ? '–' + AR(b.last.to) : '') : ''}</span></span></button>`).join('')
      : '<p class="empty">مكتبتك فارغة. ارفع أول كتاب لتبدأ التسميع منه.</p>';
  }

  const BV = { book: null, pg: 1 };
  async function openBook(id) {
    const b = await DB.get('books', id);
    if (!b) { toast('لم يُعثر على الكتاب'); return; }
    if (await upgradeBook(b)) toast('حسّنّا استخراج النص وأصلحنا الكلمات المقطّعة', 3500);
    BV.book = b;
    BV.pg = b.from || 1;
    $('#bv-title').textContent = b.name;
    $('#bv-meta').textContent = `${AR(b.pageCount)} صفحة`;
    for (const k of ['from', 'to']) { const inp = $('#bv-' + k); inp.max = b.pageCount; inp.value = b[k] || 1; }
    $('#bv-lang').value = b.lang;
    $('#bv-editwrap').hidden = true; $('#bv-preview').hidden = false;
    $('#bookview').hidden = false;
    document.body.style.overflow = 'hidden';
    $('.bv-body').scrollTop = 0;
    pushNav();
    renderBV();
    if (window.Guide) Guide.tips('book');
  }
  function closeBook() {
    $('#bookview').hidden = true;
    document.body.style.overflow = '';
    BV.book = null;
    renderBooks();
  }
  function bvRange() {
    const b = BV.book;
    let from = clamp(parseInt($('#bv-from').value, 10) || 1, 1, b.pageCount);
    let to = clamp(parseInt($('#bv-to').value, 10) || from, 1, b.pageCount);
    if (to < from) to = from;
    return { from, to };
  }
  function renderBV() {
    const b = BV.book;
    if (!b) return;
    const p = BV.pg, t = b.pages[p - 1] || '';
    $('#bv-pg').textContent = AR(p) + ' من ' + AR(b.pageCount);
    const pv = $('#bv-preview');
    if (!hasText(t)) {
      pv.className = 'bookpage empty-pg'; pv.removeAttribute('dir');
      pv.textContent = 'لا يوجد نص قابل للقراءة في هذه الصفحة (قد تكون صورة ممسوحة). استخدم «استخراج النص من الصفحات المصوّرة»، أو «تعديل النص» لكتابته يدوياً.';
    } else { pv.className = 'bookpage'; pv.dir = b.lang === 'en-US' ? 'ltr' : 'rtl'; pv.textContent = t; }
    $('#bv-prev').disabled = p <= 1;
    $('#bv-next').disabled = p >= b.pageCount;
    const { from, to } = bvRange();
    let words = 0, empty = 0;
    for (let i = from; i <= to; i++) { const tx = b.pages[i - 1] || ''; if (hasText(tx)) words += M.words(tx).length; else empty++; }
    const n = to - from + 1;
    $('#bv-count').textContent = `${AR(words)} كلمة في ${AR(n)} ${n === 1 ? 'صفحة' : 'صفحات'}` + (empty ? ` · ${AR(empty)} بلا نص` : '') + (words > 2500 ? ' · نطاق طويل، يُستحسن تقسيمه' : '');
    const ocr = $('#bv-ocr');
    ocr.hidden = !empty;
    if (!ocr.disabled) ocr.textContent = `استخراج النص من الصفحات المصوّرة (${AR(empty)})`;
  }
  function onRangeChange() {
    const b = BV.book;
    const { from, to } = bvRange();
    b.from = from; b.to = to;
    BV.pg = from;
    DB.put('books', b.id, b);
    renderBV();
  }
  async function openBookReader(id, o) {
    o = o || {};
    const b = BV.book && BV.book.id === id ? BV.book : await DB.get('books', id);
    if (!b) { toast('لم يُعثر على الكتاب'); return; }
    await upgradeBook(b);
    const from = clamp(o.from || b.from || 1, 1, b.pageCount);
    const to = clamp(o.to || b.to || from, from, b.pageCount);
    const blocks = [];
    for (let p = from; p <= to; p++) {
      const paras = toParas(b.pages[p - 1]);
      if (!paras.length) continue;
      blocks.push({ type: 'page', page: p });
      for (const t of paras) { const toks = M.tokenize(t); if (toks.length) blocks.push({ type: 'para', toks }); }
    }
    if (!blocks.some((x) => x.type === 'para')) { toast('لا يوجد نص في هذه الصفحات. استخرج النص أو عدّله يدوياً أولاً.', 4000); return; }
    b.last = { from, to }; b.used = Date.now();
    DB.put('books', b.id, b);
    if (openReader({ kind: 'book', ref: b.id, title: b.name, sub: pagesSub(from, to), blocks, lang: b.lang, pos: o.pos || 0, restore: o.restore, extra: { from, to }, dir: b.lang === 'en-US' ? 'ltr' : 'rtl' }) === false) return;
    R.bookObj = b;
    R.extra.chosenTo = to > from ? to : 0; // نطاق اختاره القارئ بنفسه (أكثر من صفحة)
    ensureAhead();
  }
  const pagesSub = (from, to) => (from === to ? `صفحة ${AR(from)}` : `الصفحات ${AR(from)}–${AR(to)}`);
  /**
   * التسميع لا يقف عند آخر الصفحات المختارة: حين يقترب القارئ من آخر النص تُلحق الصفحة التالية
   * من الكتاب (وتُتخطّى الصفحات الخالية) دون قطع الاستماع، حتى آخر الكتاب.
   */
  function extendBook() {
    const b = R.bookObj;
    if (R.kind !== 'book' || !b || !R.sess) return false;
    for (let p = (R.extra.to || 0) + 1; p <= b.pageCount; p++) {
      R.extra.to = p;
      const blocks = [{ type: 'page', page: p }];
      for (const t of toParas(b.pages[p - 1])) { const toks = M.tokenize(t); if (toks.length) blocks.push({ type: 'para', toks }); }
      if (blocks.length < 2) continue;
      const built = buildText(blocks, R.words.length);
      const page = $('#r-text .page');
      const tmp = document.createElement('div');
      tmp.innerHTML = built.html;
      for (const el of $$('.w', tmp)) R.els[+el.dataset.i] = el;
      while (tmp.firstChild) page.appendChild(tmp.firstChild);
      R.words.push(...built.words);
      R.sess.extend(built.words);
      if (!R.extra.passed && R.extra.chosenTo && p > R.extra.chosenTo) { R.extra.passed = true; toast('أتممت الصفحات التي اخترتها، ونتابع معك إلى ما بعدها', 3000); }
      R.sub = pagesSub(R.extra.from, p);
      $('#r-sub').textContent = R.sub;
      b.last = { from: R.extra.from, to: p }; b.used = Date.now();
      DB.put('books', b.id, b);
      for (let i = R.words.length - built.words.length; i < R.words.length; i++) paint(i);
      updateStats(); saveResume();
      return true;
    }
    return false;
  }
  function ensureAhead() {
    if (R.kind !== 'book' || !R.sess) return;
    let k = 0;
    while (R.sess.N - R.sess.pos < 60 && k++ < 5 && extendBook());
  }
  /** تحسين الصورة قبل التعرّف: تدرّج رمادي ثم مدّ التباين */
  function prepCanvas(c) {
    const ctx = c.getContext('2d');
    let im;
    try { im = ctx.getImageData(0, 0, c.width, c.height); } catch (e) { return; }
    const d = im.data;
    let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 4) {
      const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
      d[i] = d[i + 1] = d[i + 2] = g;
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
    if (hi - lo > 30 && hi - lo < 250) {
      const k = 255 / (hi - lo);
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.max(0, Math.min(255, ((d[i] - lo) * k) | 0));
        d[i] = d[i + 1] = d[i + 2] = v;
      }
    }
    ctx.putImageData(im, 0, 0);
  }
  async function renderPage(doc, p, scale) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
    page.cleanup();
    return c;
  }
  async function runOCR() {
    const b = BV.book;
    const { from, to } = bvRange();
    const targets = [];
    for (let p = from; p <= to; p++) if (!hasText(b.pages[p - 1])) targets.push(p);
    if (!targets.length) { toast('كل الصفحات المحددة فيها نص'); return; }
    if (targets.length > 30) { toast('اختر ٣٠ صفحة على الأكثر في كل مرة'); return; }
    const blob = await DB.get('pdfs', b.id);
    if (!blob) { toast('ملف PDF الأصلي غير محفوظ؛ ارفع الكتاب مرة أخرى'); return; }
    const btn = $('#bv-ocr');
    btn.disabled = true;
    const out = {};
    let worker = null, task = null;
    try {
      btn.textContent = 'جارٍ تجهيز الصفحات…';
      const pdfjs = await loadPdfjs();
      task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), wasmUrl: WASM(), isEvalSupported: false });
      const doc = await task.promise;
      btn.textContent = 'جارٍ تحميل أداة التعرّف الضوئي (مرة واحدة)…';
      await loadScript(TESSERACT);
      worker = await window.Tesseract.createWorker(b.lang === 'en-US' ? 'eng' : 'ara');
      let k = 0;
      for (const p of targets) {
        btn.textContent = `التعرّف على صفحة ${AR(p)} (${AR(++k)} من ${AR(targets.length)})…`;
        const pg0 = await doc.getPage(p);
        const w0 = pg0.getViewport({ scale: 1 }).width;
        pg0.cleanup();
        const scale = clamp(2200 / (w0 || 600), 1.5, 4); // التعرّف الضوئي يحتاج صورة كبيرة
        const canvas = await renderPage(doc, p, scale);
        prepCanvas(canvas);
        const r = await worker.recognize(canvas);
        out[p] = repairBase(cleanText(r.data.text));
      }
      await reviewOCR(b, out);
    } catch (e) {
      console.error(e);
      toast('تعذّر التعرّف الضوئي. تحقّق من اتصالك بالإنترنت ثم أعد المحاولة.', 4500);
    }
    if (worker) { try { await worker.terminate(); } catch (e) { /* ignore */ } }
    if (task) { try { await task.destroy(); } catch (e) { /* ignore */ } }
    btn.disabled = false;
    renderBV();
  }
  /** يعرض ما قرأه التعرّف الضوئي ليقرّر المستخدم حفظه أو رفضه */
  async function reviewOCR(b, out) {
    const pages = Object.keys(out).map(Number).sort((x, y) => x - y);
    const texts = pages.map((p) => out[p]);
    const got = texts.filter(hasText);
    if (!got.length) {
      openSheet(`<h3>تعذّرت قراءة الصفحات</h3>
        <p>لم نستطع قراءة أي نص من هذه الصفحات. غالباً الصور منخفضة الجودة.</p>${ocrTips()}`);
      bindOcrTips();
      return;
    }
    const ok = readableRatio(texts) >= 0.5;
    const sample = (got.find(looksReadable) || got[0]).slice(0, 600);
    openSheet(`<h3>${ok ? 'راجع النص المستخرج' : 'النص المستخرج غير مفهوم'}</h3>
      <p class="note">قرأنا ${AR(got.length)} من ${AR(pages.length)} صفحة. هذا نموذج مما قرأناه:</p>
      <div class="bookpage" dir="auto" style="max-height:34vh;overflow:auto;font-size:16px">${esc(sample)}</div>
      ${ok ? '<p class="note">إن كان مطابقاً للكتاب فاحفظه، وعدّل ما يلزم من «تعديل النص».</p>'
           : `<p class="note">الحروف متناثرة وغير مطابقة للكتاب، فلا ينفع للتسميع.</p>${ocrTips()}`}
      <div class="row">${ok ? '<button class="btn primary" id="oc-save">احفظ النص</button>' : '<button class="btn ghost" id="oc-save">احفظه على أي حال</button>'}
        <button class="btn ghost" id="oc-drop">تجاهل</button></div>`);
    bindOcrTips();
    $('#oc-drop').onclick = closeSheet;
    $('#oc-save').onclick = async () => {
      for (const p of pages) { if (hasText(out[p])) { b.pages[p - 1] = out[p]; markManual(b, p); } }
      await DB.put('books', b.id, b);
      closeSheet(); renderBV();
      toast('حُفظ النص. راجعه وعدّل ما يلزم قبل التسميع.', 4000);
    };
  }
  const ocrTips = () => `<p class="note"><b>الأفضل لهذا الكتاب:</b></p>
    <ul class="note" style="margin:0;padding-inline-start:20px">
      <li>انسخ نص الكتاب من الإنترنت إن كان متوفراً، والصقه هنا.</li>
      <li>أو استخدم «عدسة Google» على صور الكتاب، فهي أدقّ بكثير مع الخطوط المزخرفة، ثم الصق ما تقرؤه.</li>
      <li>أو ابحث عن نسخة PDF نصّية من الكتاب بدل المصوّرة.</li>
    </ul>
    <div class="row"><button class="btn primary" id="oc-paste"><svg><use href="#i-paste"/></svg>الصق نصاً الآن</button></div>`;
  function bindOcrTips() { const b = $('#oc-paste'); if (b) b.onclick = () => { closeSheet(); openPaste(); }; }

  /** استيراد ملف نصّي (.txt) — يكتشف ترميز ويندوز العربي تلقائياً */
  async function importTxt(file) {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(buf);
      if (/\uFFFD/.test(text)) {
        try { text = new TextDecoder('windows-1256').decode(buf); } catch (e) { /* ignore */ }
      }
      text = cleanText(text);
      if (M.words(text).length < 2) { toast('الملف فارغ أو غير مقروء'); return; }
      await addTextBook(file.name.replace(/\.(txt|md)$/i, ''), text);
    } catch (e) { console.error(e); toast('تعذّرت قراءة الملف'); }
    $('#txt-in').value = '';
  }
  async function addTextBook(name, text) {
    const pages = paginate(text, 220);
    const id = 'b' + Date.now().toString(36);
    const book = { id, name: name || 'نص', pageCount: pages.length, pages, lang: detectLang(text), created: Date.now(), from: 1, to: Math.min(pages.length, 3), pasted: true, xv: XV };
    await DB.put('books', id, book);
    renderBooks();
    openBook(id);
    return book;
  }

  function openPaste() {
    openSheet(`<h3>الصق نصاً للتسميع</h3>
      <div class="set">
        <label class="field"><span>العنوان <small>· اختياري، ويمكن تغييره لاحقاً</small></span><input type="text" id="p-name" dir="auto" maxlength="120" placeholder="مثال: متن الأجرومية"></label>
        <label class="field"><span>النص</span><textarea id="p-text" rows="8" dir="auto" placeholder="الصق هنا النص الذي تحفظه"></textarea></label>
      </div>
      <div class="row"><button class="btn primary" id="p-save">حفظ وفتح</button></div>`);
    $('#p-save').onclick = async () => {
      const text = cleanText($('#p-text').value);
      const name = $('#p-name').value.trim() || titleFrom(text) || 'نص ملصق';
      if (M.words(text).length < 2) { toast('النص قصير جداً'); return; }
      closeSheet();
      await addTextBook(name, text);
    };
  }
  /* ================= مشاركة التطبيق ================= */
  const SHARE_TEXT = 'تسميع: تطبيق مجاني لمراجعة حفظ القرآن الكريم بصوتك، يتابعك كلمةً كلمة وينبّهك إلى الخطأ، ويمكنك تسميع أي كتاب أو نص تحفظه.';
  async function shareApp() {
    const url = new URL('./', location.href).href;
    // قائمة المشاركة في الجوال (واتساب، تيليجرام…)، وإلا نعرض الرابط ليُنسخ
    if (navigator.share) {
      try { await navigator.share({ title: 'تسميع', text: SHARE_TEXT, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const msg = SHARE_TEXT + '\n' + url;
    openSheet(`<h3>شارك التطبيق</h3>
      <p>${esc(SHARE_TEXT)}</p>
      <label class="field"><span>الرابط</span><input type="text" id="sh-url" dir="ltr" readonly value="${esc(url)}"></label>
      <div class="row">
        <button class="btn primary" id="sh-copy">انسخ الرابط</button>
        <a class="btn ghost" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">واتساب</a>
        <a class="btn ghost" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(SHARE_TEXT)}" target="_blank" rel="noopener">تيليجرام</a>
      </div>`);
    $('#sh-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(msg); toast('نُسخ الرابط، الصقه حيث تريد'); }
      catch (e) { const i = $('#sh-url'); i.focus(); i.select(); toast('حدّد الرابط وانسخه'); }
    };
  }

  /* ================= عنوان الكتاب ================= */
  // عنوان افتراضي للنص الملصق: أول كلماته
  function titleFrom(text) {
    const first = String(text || '').split('\n').map((l) => l.trim()).find((l) => M.words(l).length) || '';
    const ws = first.split(/\s+/).filter(Boolean);
    return ws.slice(0, 6).join(' ') + (ws.length > 6 ? '…' : '');
  }
  function renameBook() {
    const b = BV.book;
    if (!b) return;
    openSheet(`<h3>عنوان الكتاب</h3>
      <label class="field"><span>العنوان</span><input type="text" id="rn-name" dir="auto" maxlength="120" value="${esc(b.name)}"></label>
      <div class="row"><button class="btn primary" id="rn-ok">حفظ</button><button class="btn ghost" id="rn-no">إلغاء</button></div>`);
    const inp = $('#rn-name');
    inp.focus(); inp.select();
    const save = async () => {
      const name = inp.value.trim();
      if (!name) { toast('اكتب عنواناً'); return; }
      b.name = name;
      await DB.put('books', b.id, b);
      $('#bv-title').textContent = name;
      const r = lastSession();
      if (r && r.ref === b.id) { r.title = name; store.set('session', r); renderContinue(); }
      closeSheet(); renderBooks(); toast('غُيّر العنوان');
    };
    $('#rn-ok').onclick = save;
    inp.onkeydown = (e) => { if (e.key === 'Enter') save(); };
    $('#rn-no').onclick = closeSheet;
  }

  function confirmSheet(title, text, okLabel, onOk) {
    openSheet(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="row"><button class="btn danger" id="cf-ok">${esc(okLabel)}</button><button class="btn ghost" id="cf-no">إلغاء</button></div>`);
    $('#cf-ok').onclick = () => { closeSheet(); onOk(); };
    $('#cf-no').onclick = closeSheet;
  }

  /* ================= التقدّم ================= */
  let SESS = null;
  async function sessions() {
    if (!SESS) SESS = ((await DB.all('sessions')) || []).sort((a, b) => b.date - a.date);
    return SESS;
  }
  function computeMemo(ss) {
    const m = {};
    for (const s of ss) {
      if (s.kind !== 'quran' || !s.hidden || !s.total) continue;
      const pct = Math.round((s.ok / s.total) * 100);
      const cur = m[s.ref] || { pct: 0, done: false };
      cur.pct = Math.max(cur.pct, pct);
      if (s.judged / s.total >= 0.9 && s.accuracy >= 90) cur.done = true;
      m[s.ref] = cur;
    }
    return m;
  }
  async function refreshMemo() {
    const ss = await sessions();
    MEMO = computeMemo(ss);
    // الإتقان من النتائج كلها (التسميع والتمارين): «محفوظة» من ٨٥٪
    if (window.Quiz && Quiz.mastery) {
      const ms = Quiz.mastery(ss, store.get('quiz', {}) || {});
      for (const n of Object.keys(ms)) MEMO[n] = { pct: ms[n].score, done: ms[n].score >= 85 };
    }
    renderSurahs();
  }
  const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
  function streakText(n) {
    if (!n) return 'ابدأ اليوم سلسلة أيام المراجعة';
    if (n === 1) return 'اليوم الأول في سلسلة المراجعة';
    if (n === 2) return 'يومان متتاليان من المراجعة';
    if (n <= 10) return `${AR(n)} أيام متتالية من المراجعة`;
    return `${AR(n)} يوماً متتالياً من المراجعة`;
  }
  async function renderProgress() {
    const ss = await sessions();
    const byDay = {};
    let words = 0, ok = 0;
    const active = new Set(); // أيام فيها تسميع أو تمرين
    for (const s of ss) { const k = dayKey(s.date); active.add(k); if (s.kind === 'quiz') continue; byDay[k] = (byDay[k] || 0) + s.judged; words += s.judged; ok += s.ok; }
    const today = byDay[dayKey(Date.now())] || 0;
    let streak = 0;
    const d = new Date();
    if (!active.has(dayKey(d))) d.setDate(d.getDate() - 1);
    while (active.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
    const pct = Math.min(100, Math.round((today / S.goal) * 100));
    $('#today').innerHTML = `<div class="ring">${ringSVG(pct, 'var(--gold)', 'rgb(255 255 255 / .16)')}<div class="c"><b>${AR(today)}</b><span>من ${AR(S.goal)} كلمة</span></div></div>` +
      `<div><h1>${pct >= 100 ? 'أتممت هدف اليوم' : 'هدف اليوم'}</h1><p>${streakText(streak)}</p></div>`;
    const days = [];
    const names = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
    for (let i = 6; i >= 0; i--) { const x = new Date(); x.setDate(x.getDate() - i); days.push({ v: byDay[dayKey(x)] || 0, n: names[x.getDay()], t: i === 0 }); }
    const max = Math.max(S.goal, ...days.map((x) => x.v));
    await refreshMemo();
    const memo = MEMO;
    const done = Object.keys(memo).filter((k) => memo[k].done).map(Number).sort((a, b) => a - b);
    const lvl = window.Quiz && Quiz.progressHTML ? await Quiz.progressHTML() : '';
    const sname = (n) => { const s = SURAHS.find((x) => x.n === n); return s ? shortName(s.name) : 'سورة ' + AR(n); };
    const when = (t) => new Date(t).toLocaleString('ar-u-nu-arab', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    $('#progress').innerHTML = `${lvl}
      <h2 class="sec">التسميع</h2>
      <div class="stats"><div class="stat"><b>${AR(streak)}</b><span>أيام متتالية</span></div><div class="stat"><b>${AR(words)}</b><span>كلمة سمّعتها</span></div><div class="stat"><b>${AR(words ? Math.round((ok / words) * 100) : 0)}٪</b><span>متوسط الدقة</span></div></div>
      <h2 class="sec">آخر سبعة أيام</h2>
      <div class="week">${days.map((x) => `<div class="${x.t ? 't' : ''}" title="${AR(x.v)} كلمة"><i style="height:${Math.max(3, Math.round((x.v / max) * 96))}px"></i><span>${x.n}</span></div>`).join('')}</div>
      <h2 class="sec">السور المحفوظة · ${AR(done.length)} من ١١٤</h2>
      ${done.length ? `<div class="chipsrow">${done.map((n) => `<span class="mchip">${esc(sname(n))}</span>`).join('')}</div>` : '<p class="note">تُحسب السورة محفوظة إذا بلغ إتقانها ٨٥٪: سمّعها كاملة والنص مخفيّ، وتمرّن عليها.</p>'}
      <h2 class="sec">آخر الجلسات</h2>
      ${ss.length ? `<ul class="hist">${ss.slice(0, 15).map((s) => `<li><span class="acc ${s.accuracy >= 90 ? 'g' : s.accuracy >= 70 ? 'm' : 'b'}">${AR(s.accuracy)}٪</span><div><b>${esc(s.title)}</b><span>${esc(when(s.date))} · ${s.kind === 'quiz' ? `${AR(s.qn || 0)} أسئلة · +${AR(s.xp || 0)} نقطة` : `${AR(s.judged)} كلمة${s.err ? ' · ' + errWord(s.err) : ''}${s.hidden ? ' · النص مخفي' : ''}`}</span></div></li>`).join('')}</ul>` : '<p class="note">لا توجد جلسات بعد. افتح سورة أو كتاباً وابدأ التسميع.</p>'}`;
    if (window.Quiz && Quiz.bindProgress) Quiz.bindProgress($('#progress'));
  }

  /* ================= الإعدادات ================= */
  function openSettings() {
    const seg = (k, opts, cls) => `<div class="seg ${cls || ''}" data-k="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${S[k] === v}">${l}</button>`).join('')}</div>`;
    const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${l}</option>`).join('');
    openSheet(`<h3>الإعدادات</h3><div class="set">${accountBlock()}
      <div class="field"><span>دقّة تصحيح القرآن <small>· المتساهلة تتجاوز عن أخطاء التعرّف الصوتي، والصارمة تدقّق أكثر${S.strictChosen ? '' : ' · تُضبط تلقائياً حسب المحرّك'}</small></span>${seg('strict', [['low', 'متساهلة'], ['mid', 'متوسطة'], ['high', 'صارمة']])}</div>
      <div class="field"><span>تتبّع الحركات (تجريبي) <small>· مع «المعلّم» فقط: ينبّهك إن سمع حركة مختلفة بوضوح (فتحة مكان ضمة…) داخل الكلمة، أو في آخرها حين تصلها بما بعدها؛ ولا يحاسبك على آخر الكلمة عند الوقف. «تلاوة» لا يتتبّع الحركات${S.harakat === 'on' && engineFor('quran') === 'tilawa' ? ' — <b>محرّكك الآن «تلاوة»، فبدّل إلى «المعلّم» لتعمل</b>' : ''}</small></span>${seg('harakat', [['off', 'لا'], ['on', 'نعم']])}</div>
      <div class="field"><span>دقّة تصحيح الكتب <small>· المتساهلة تقبل اختلاف حرفين في الكلمة الطويلة، والمتوسطة حرفاً واحداً في الكلمة من أربعة أحرف فأكثر، والصارمة لا تقبل اختلاف حرف إلا في الكلمات الطويلة جداً</small></span>${seg('strictBook', [['low', 'متساهلة'], ['mid', 'متوسطة'], ['high', 'صارمة']])}</div>
      <div class="field"><span>عند الخطأ <small>· «توقّف» ينبّهك فور الخطأ ولا يتقدّم حتى تعيد الكلمة صحيحة، كما يفعل المعلّم. «تابع» يسجّل الخطأ ويكمل معك</small></span>${seg('onErr', [['stop', 'توقّف حتى أصحّح'], ['go', 'تابع وسجّل الخطأ']])}</div>
      <div class="field"><span>تنبيه الخطأ</span>${seg('errAlert', [['both', 'صوت واهتزاز'], ['vib', 'اهتزاز فقط']])}</div>
      <button class="engtog dpbtn" type="button" id="st-disp"><svg><use href="#i-quran"/></svg><span class="tx"><b>العرض واللمس</b><span>صفحةً صفحة، لون الصفحة، المظهر، حجم الخط، وما تفتحه النقرة والضغطة المطوّلة وحافة الشاشة</span></span><svg class="go"><use href="#i-back"/></svg></button>
      <label class="field"><span>القارئ</span><select id="st-rec">${opt(RECITERS, S.reciter)}</select></label>
      <div class="field"><span>محرّك التعرّف على التلاوة</span>${seg('engine', [['auto', 'تلقائي'], ['ctc', 'المعلّم · على الجهاز'], ...(tlSupported() || S.engine === 'tilawa' ? [['tilawa', 'تلاوة · على الجهاز (جديد)']] : []), ['browser', 'المتصفح · فوري'], ['server', 'خادم خاص']].filter(([v]) => v === 'auto' || engOn(v)), 'two')}<div id="eng-panel" class="engpanel"></div></div>
      <div class="field"><span>«المعلّم» بالإنترنت ودونه</span><div id="off-panel" class="engpanel"></div></div>
      <label class="field"><span>لهجة تعرّف المتصفح</span><select id="st-lang">${opt(DIALECTS, S.lang)}</select></label>
      <label class="field"><span>الهدف اليومي (عدد الكلمات)</span><input type="number" id="st-goal" min="10" step="10" inputmode="numeric" value="${S.goal}"></label>
      <div class="field"><span>إصدار التطبيق: <b>${AR(BUILD)}</b></span>
        <button class="btn ghost sm" type="button" id="st-upd"><svg><use href="#i-redo"/></svg>تحقّق من وجود تحديث</button>
        <small>يجلب أحدث نسخة من الموقع ويعيد تشغيل التطبيق. لا يحذف كتبك ولا تقدّمك.</small></div>
      <div class="row" style="margin-top:0"><button class="btn ghost" type="button" data-act="guide"><svg><use href="#i-help"/></svg>كيف يعمل التطبيق؟</button><button class="btn ghost" type="button" data-act="guide-reset"><svg><use href="#i-bulb"/></svg>أعد عرض إرشادات الشاشات</button></div>
      <button class="btn ghost" type="button" data-act="share"><svg><use href="#i-share"/></svg>شارك التطبيق مع غيرك</button>
      <button class="btn danger" id="st-wipe"><svg><use href="#i-trash"/></svg>مسح كل البيانات المحفوظة</button>
      <p class="note">نص المصحف وخطّه من مجمع الملك فهد لطباعة المصحف الشريف (رواية حفص برسم مصحف المدينة، الإصدار ١٨) دون تعديل، مضمَّن في التطبيق. والتلاوات من خدمة Islamic Network، والتفسير الميسّر من إعداد المجمع نفسه عبر AlQuran.cloud. الكتب التي ترفعها تبقى على جهازك ولا تُرسل إلى أي خادم.</p>
      <p class="note tl-credit">محرّك «تلاوة» من مشروع Tilawa مفتوح المصدر (tilawa.dev، رخصة MIT)، ونموذجه برخصة CC BY 4.0. و«المعلّم» نموذج HisnLabs Tajweed v2 (Apache-2.0).</p>
    </div>`);
    $$('#sheet .seg').forEach((sg) => sg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      S[sg.dataset.k] = b.dataset.v;
      $$('[data-v]', sg).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      saveSettings();
      if (sg.dataset.k === 'engine') { S.engineChosen = true; store.set('settings', S); if (R.listener) stopListening(); freeOtherEngine(); renderEngPanel(); renderEngPill(); }
      if (sg.dataset.k === 'strict') { S.strictChosen = true; store.set('settings', S); }
      if (sg.dataset.k === 'harakat' && S.harakat === 'on') {
        R.harakatWarned = false;
        if (engOn('ctc') && ctcSupported() && engineFor('quran') !== 'ctc') toast('تتبّع الحركات يعمل مع «المعلّم» فقط. بدّل إليه من «محرّك التعرّف» أدناه أو من زر «المحرّك»', 5000);
      }
    }));
    renderEngPanel();
    renderOffPanel();
    offlineCheck().then(renderOffPanel);
    $('#st-disp').onclick = () => openDisplay(true);
    $('#st-rec').onchange = (e) => { S.reciter = e.target.value; saveSettings(); };
    $('#st-lang').onchange = (e) => { S.lang = e.target.value; saveSettings(); if (R.kind === 'quran') R.lang = S.lang; };
    $('#st-goal').onchange = (e) => { S.goal = clamp(parseInt(e.target.value, 10) || DEF.goal, 10, 100000); saveSettings(); if (!$('#tab-progress').hidden) renderProgress(); };
    $('#st-upd').onclick = async () => {
      const b = $('#st-upd');
      b.disabled = true; b.textContent = 'جارٍ التحديث…';
      try {
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
        }
        if (window.caches) {
          // نُبقي نموذج «المعلّم» المحمَّل كي لا يُعاد تحميله مع كل تحديث
          const keep = ['tasmee-partial', 'tasmee-models', 'tilawa-models'];
          const ks = await caches.keys();
          await Promise.all(ks.filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
        }
      } catch (e) { /* ignore */ }
      location.reload();
    };
    $('#st-wipe').onclick = () => confirmSheet('مسح كل البيانات؟', 'سيُحذف سجلّ التقدّم والكتب المرفوعة ونص المصحف المحفوظ للعمل دون اتصال. لا يمكن التراجع.', 'امسح', async () => {
      for (const s of ['kv', 'books', 'pdfs', 'sessions']) await DB.clear(s);
      try { Object.keys(localStorage).filter((k) => k.startsWith('tasmee:')).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* ignore */ }
      location.reload();
    });
  }

  function renderEngPanel() {
    const box = $('#eng-panel');
    if (!box) return;
    const books = '<p class="note">الكتب تستخدم تعرّف المتصفح دائماً، لأن نماذج التلاوة مدرَّبة على القرآن وحده.</p>';
    if (S.engine !== 'auto' && !engOn(S.engine)) {
      box.innerHTML = `<p class="note"><b>أوقفت إدارة التطبيق ${esc(ENGINE_SHORT[S.engine] || S.engine)}</b>، فيُستعمل الآن ${esc(ENGINE_NAME[engineFor('quran')])}. اختر محرّكاً آخر من الأعلى إن شئت.</p>`;
      return;
    }
    const swap = tlSupported() && engOn('ctc') && engOn('tilawa') ? '<p class="note"><b>«المعلّم» أم «تلاوة»؟</b> كلاهما يعمل على جهازك ودون إنترنت بعد تحميله. جرّب الاثنين وبدّل بينهما متى شئت من هنا أو من زر «المحرّك» أسفل شاشة التسميع؛ تقدّمك لا يتأثر بالتبديل.</p>' : '';
    if (S.engine === 'tilawa') {
      const T = TLE();
      if (!T) { box.innerHTML = '<p class="note">«تلاوة» غير متاح في هذه النسخة. حدّث التطبيق من زر التحديث أدناه.</p>'; return; }
      box.innerHTML = `<p class="note">«تلاوة» (Tilawa v2) نموذج مفتوح متدفّق يتابعك <b>كلمةً كلمة أثناء القراءة</b>: لا ينتظر وقفتك، ويحكم بنفسه على الكلمة الخاطئة أو الناقصة أو الزائدة أو المقطع المتجاوَز، فينبّهك حين تبدأ الكلمة التالية. يعمل داخل جهازك دون إنترنت بعد تحميله مرة واحدة (نحو ${AR(Math.round(T.bytes() / 1048576) + 8)} م.ب مع مرجع المصحف).</p>
        <p class="note">تجريبي: لا يحكم على التجويد والحركات، بل على الكلمات (لتتبّع الحركات استعمل «المعلّم» مع «تتبّع الحركات»). والكلمة التي لم يتأكد منها تُعلَّم «لم تُتحقَّق» لا «خطأ». البحث بالتلاوة يستخدم محرّكاً آخر.</p>
        <p class="note" id="eng-st">${esc(T.ready ? `جاهز على جهازك · النموذج ${T.info && T.info.tier === 'full' ? 'الكامل' : 'الخفيف'}` : T.loading ? 'جارٍ التحميل…' : 'لم يُحمَّل بعد.')}</p>
        ${T.ready ? '' : '<button class="btn ghost sm" id="eng-load" type="button">حمّل «تلاوة» الآن</button>'}
        ${T.trace.length ? '<button class="btn ghost sm" id="tl-share" type="button">شارك سجلّ «تلاوة» مع المطوّر</button>' : ''}
        ${T.log.length || T.maxLag ? `<details class="ctc-log"><summary>تشخيص: سرعة «تلاوة» وآخر الأخطاء</summary>
          <div class="note">تأخّر المعالجة عن صوتك الآن: ${secs(T.lag, 1)} ث · أقصاه في آخر جلسة: ${secs(T.maxLag, 1)} ث${T.maxLag > 1500 ? ' (جهازك أبطأ من القراءة، فيتأخر التنبيه)' : ''}</div>
          ${T.log.map((x) => `<div class="note" dir="rtl" style="border-top:1px solid var(--line,#ddd);padding-top:.4em">
            <div><b>${esc(x.w)}</b> · ${({ wrong_word: 'كلمة خاطئة', omitted_word: 'كلمة ناقصة', skipped_passage: 'مقطع متجاوَز' })[x.cls] || esc(x.cls)}${x.heard ? ` · سُمع: «${esc(x.heard)}»` : ''}</div>
            <div><small>من بلوغ الكلمة إلى الاشتباه: ${x.susp == null ? '—' : secs(x.susp, 2) + ' ث'} · إلى التأكيد: ${x.conf == null ? '—' : secs(x.conf, 2) + ' ث'} · إلى التنبيه: ${x.sent == null ? '—' : secs(x.sent, 2) + ' ث'} · تأخّر الجهاز: ${secs(x.lag, 1)} ث</small></div></div>`).join('')}</details>` : ''}
        ${swap}${books}<p class="note tl-credit">المصدر: Tilawa (tilawa.dev) · الشيفرة MIT · النموذج CC BY 4.0.</p>`;
      const sh = $('#tl-share');
      if (sh) sh.onclick = () => shareTlTrace();
      const lb = $('#eng-load');
      if (lb && !T.loading) {
        Promise.all([T.stored(), T.offline()]).then(([k, off]) => {
          const st = $('#eng-st');
          if (!k || !st || !lb.isConnected || T.ready || T.loading) return;
          if (k === 'saved') { st.textContent = off.ref && off.runtime ? 'محفوظ على جهازك، ويعمل دون إنترنت. يُشغَّل تلقائياً عند أول تسميع.' : 'محفوظ على جهازك. شغّله مرة وأنت متصل ليكتمل حفظ ما يلزمه للعمل دون إنترنت.'; lb.textContent = 'شغّله الآن'; }
          else { st.textContent = 'تحميل سابق لم يكتمل، وسيُستكمل من حيث توقف.'; lb.textContent = 'أكمل التحميل'; }
        });
      }
      if (lb) lb.onclick = () => {
        S.tlOk = true; store.set('settings', S);
        lb.disabled = true;
        const st = $('#eng-st');
        T.ensure((t) => { if (t && st.isConnected) st.textContent = t; })
          .then(() => T.keep())
          .then(() => tlOfflineCheck())
          .then(() => { toast('«تلاوة» جاهز، ويعمل بالإنترنت ودونه'); if ($('#eng-panel')) renderEngPanel(); })
          .catch((e) => { if (st.isConnected) st.textContent = MIC_ERR['tilawa-load'] + (e && e.message ? ` (${e.message})` : ''); lb.disabled = false; });
      };
      return;
    }
    if (S.engine === 'auto') {
      const e = autoEngine();
      box.innerHTML = `<p class="note">يستخدم «المعلّم» على جهازك إن كان متصفحك يدعمه، ثم «تلاوة»، وإلا تعرّف المتصفح.</p>
        <p class="note"><b>على جهازك الآن:</b> ${esc(ENGINE_NAME[e])}</p>${swap}${books}`;
    } else if (S.engine === 'ctc') {
      const C = window.ASR.CtcEngine;
      box.innerHTML = `<p class="note">«المعلّم» نموذج مفتوح (HisnLabs Tajweed v2) يسمع الأصوات لا الكلمات، فيقارن تلاوتك بالآيات حرفاً حرفاً ولا «يصحّح» خطأك تلقائياً كما تفعل نماذج الكتابة. يعمل داخل جهازك دون إنترنت بعد تحميله مرة واحدة (نحو ٣٣ م.ب)، ويصحّح فور كل وقفة حتى على الجوالات المتوسطة.</p>
        <p class="note">تجريبي: دُرّب أكثره على أصوات قرّاء رجال، فقد تقلّ دقته مع غيرهم. الحرف الذي لم يتأكد منه يُعلَّم «لم تُتحقَّق» لا «خطأ». البحث بالتلاوة يستخدم محرّكاً آخر.</p>
        <p class="note" id="eng-st">${esc(C.ready ? `جاهز على جهازك · ${C.info && C.info.threads > 1 ? 'عدة أنوية' : 'نواة واحدة'}` : C.loading ? 'جارٍ التحميل…' : 'لم يُحمَّل بعد.')}</p>
        ${C.ready ? '' : '<button class="btn ghost sm" id="eng-load" type="button">حمّل «المعلّم» الآن</button>'}
        ${C.log.length ? `<details class="ctc-log"><summary>تشخيص: آخر ما سمعه «المعلّم»</summary>${C.log.map((x) => `<div class="note" dir="rtl" style="border-top:1px solid var(--line,#ddd);padding-top:.4em">
          <div><b>سُمع:</b> ${esc(x.heard)}</div><div><b>المتوقَّع:</b> ${esc(x.expected || '—')}</div>
          <div><b>الحكم:</b> ${x.words.map((w) => `${esc(w.w)} ${w.st === 'ok' ? '✓' : w.st === 'err' ? `✗(${esc(w.heard || '')})` : '؟'}`).join(' · ') || 'لم يُطابق النص'}</div>
          ${x.ms ? `<div><small>${AR(x.ms)} م.ث</small></div>` : ''}</div>`).join('')}</details>` : ''}${swap}${books}`;
      const lb = $('#eng-load');
      if (lb && !C.loading) {
        C.stored().then((k) => {
          const st = $('#eng-st');
          if (!k || !st || !lb.isConnected || C.ready || C.loading) return;
          if (k === 'saved') { st.textContent = 'محفوظ على جهازك، ويعمل دون إنترنت. يُشغَّل تلقائياً عند أول تسميع.'; lb.textContent = 'شغّله الآن'; }
          else { st.textContent = 'تحميل سابق لم يكتمل، وسيُستكمل من حيث توقف.'; lb.textContent = 'أكمل التحميل'; }
        });
      }
      if (lb) lb.onclick = () => {
        S.ctcOk = true; store.set('settings', S);
        lb.disabled = true;
        const st = $('#eng-st');
        C.ensure((t) => { if (t && st.isConnected) st.textContent = t; })
          .then(() => { toast('«المعلّم» جاهز'); if ($('#eng-panel')) renderEngPanel(); })
          .catch((e) => { if (st.isConnected) st.textContent = MIC_ERR['ctc-load'] + (e && e.message ? ` (${e.message})` : ''); lb.disabled = false; });
      };
    } else if (S.engine === 'server') {
      box.innerHTML = `<p class="note">انشر أحد الخادمين المرفقين على Hugging Face Spaces مجاناً، ثم الصق رابطه هنا: مجلد <b dir="ltr">server</b> (نموذج ترتيل)، أو مجلد <b dir="ltr">server-fastconformer</b> (نموذج FastConformer-Quran، أدق، للاستخدام غير الربحي). الخطوات في ملف README داخل كل مجلد.</p>
        <label class="field"><span>رابط الخادم</span><input type="url" id="st-server" dir="ltr" placeholder="https://username-tasmee-asr.hf.space" value="${esc(S.server)}" autocomplete="off"></label>
        <div class="row"><button class="btn ghost sm" id="eng-test" type="button">اختبر الاتصال</button></div><p class="note" id="eng-st"></p>${books}`;
      $('#st-server').onchange = (e) => { S.server = e.target.value.trim(); saveSettings(); };
      $('#eng-test').onclick = async () => {
        S.server = $('#st-server').value.trim(); saveSettings();
        const st = $('#eng-st');
        st.textContent = 'جارٍ الاتصال…';
        try {
          await window.ASR.ServerEngine.ensure();
          const j = await window.ASR.ServerEngine.health();
          st.textContent = `متصل · ${j.model || 'نموذج التلاوة'}${j.ready === false ? ' (يُحمَّل الآن على الخادم)' : ''}`;
        } catch (e) { st.textContent = MIC_ERR[(e && e.code) || 'server'] || MIC_ERR.server; }
      };
    } else {
      box.innerHTML = '<p class="note">سريع ولا يحتاج تحميلاً، لكنه غير مدرَّب على التلاوة، فيخطئ أكثر مع المدود والقراءة السريعة. في Chrome يُرسَل الصوت إلى خوادم Google.</p>';
    }
  }


  /* ================= «المعلّم» بالإنترنت ودونه ================= */
  async function tlOfflineCheck() {
    if (tlSupported()) Object.assign(TLOFF, await TLE().offline());
    return TLOFF;
  }
  async function offlineCheck() {
    const C = window.ASR && window.ASR.CtcEngine;
    if (C && ctcSupported()) Object.assign(OFF, await C.offline());
    await tlOfflineCheck();
    OFF.quran = await hafsCached();
    OFF.checked = true;
    markOffReady();
    return OFF;
  }
  const offlineReady = () => OFF.model && OFF.runtime && OFF.quran;
  const markOffReady = () => document.documentElement.classList.toggle('off-ready', offlineReady());
  let preparing = null;
  const offSubs = new Set();
  const offEmit = (t) => { for (const f of offSubs) { try { f(t); } catch (e) { /* ignore */ } } };
  /** ينزّل «المعلّم» (إن لم يكن) ويحفظ محرّك التشغيل ونص المصحف كاملاً، كي يعمل التسميع دون إنترنت */
  function prepareOffline(onStatus) {
    if (onStatus) offSubs.add(onStatus);
    if (preparing) return preparing;
    preparing = (async () => {
      if (!navigator.onLine) throw new Error('دون إنترنت');
      const C = window.ASR.CtcEngine;
      S.ctcOk = true; store.set('settings', S);
      await C.ensure(offEmit);
      offEmit('جارٍ حفظ محرّك التشغيل على جهازك…');
      await C.keep();
      if (!(await hafsCached())) {
        offEmit('جارٍ تحميل نص المصحف كاملاً (مرة واحدة)…');
        await loadHafs();
      }
      await offlineCheck();
      if (!offlineReady()) throw new Error(!OFF.runtime ? 'لم يُحفظ محرّك التشغيل' : 'لم يكتمل الحفظ');
      return true;
    })().finally(() => { preparing = null; offSubs.clear(); });
    return preparing;
  }
  function runPrepare(stEl, btn, onDone) {
    if (!navigator.onLine) { toast('اتصل بالإنترنت أولاً: يُنزَّل «المعلّم» مرة واحدة، ثم يعمل دونه', 4000); return; }
    btn.disabled = true;
    prepareOffline((t) => { if (t && stEl && stEl.isConnected) stEl.textContent = t; })
      .then(() => { toast('«المعلّم» جاهز: يعمل الآن بالإنترنت ودونه', 3500); onDone(); })
      .catch((e) => {
        if (stEl && stEl.isConnected) stEl.textContent = 'تعذّر إكمال التجهيز. تحقّق من اتصالك وأعد المحاولة، وسيُستكمل من حيث توقف.' + (e && e.message ? ` (${e.message})` : '');
        btn.disabled = false; btn.textContent = 'أعد المحاولة';
      });
  }
  /** بطاقة في الصفحة الرئيسية تنبّه إلى أن «المعلّم» يعمل دون إنترنت بعد تنزيله */
  function renderOffNote() {
    const el = $('#offnote');
    if (!el || el.dataset.busy) return;
    if (!ctcSupported() || !engOn('ctc') || !OFF.checked || offlineReady() || (S.engine === 'tilawa' && tlOffline()) || store.get('offNoteHide')) { el.innerHTML = ''; return; }
    const part = OFF.model;
    el.innerHTML = `<div class="offnote"><span class="ic"><svg><use href="#i-offline"/></svg></span>
      <div class="tx"><b>سمّع القرآن دون إنترنت</b><span id="off-st">${part ? 'بقيت خطوة: احفظ محرّك التشغيل ونص المصحف على جهازك.' : 'نزّل «المعلّم» مرة واحدة (نحو ٣٥ م.ب)، فيعمل التسميع بالإنترنت ودونه، ويبقى صوتك على جهازك.'}</span>
      <div class="acts"><button class="btn sm gold" type="button" id="off-go">${part ? 'أكمل التجهيز' : 'جهّزه الآن'}</button><button class="btn sm ghost light" type="button" id="off-later">لاحقاً</button></div></div></div>`;
    $('#off-later').onclick = () => { store.set('offNoteHide', 1); el.innerHTML = ''; toast('تجده متى شئت في الإعدادات ← «المعلّم» بالإنترنت ودونه', 3500); };
    $('#off-go').onclick = () => {
      el.dataset.busy = '1';
      $('#off-later').hidden = true;
      runPrepare($('#off-st'), $('#off-go'), () => {
        const n = el.querySelector('.offnote');
        if (n) { n.classList.add('done'); $('#off-st').textContent = '✓ جاهز: يعمل التسميع الآن بالإنترنت ودونه.'; $('#off-go').hidden = true; }
        setTimeout(() => { delete el.dataset.busy; renderOffNote(); }, 5000);
      });
    };
  }
  function renderOffPanel() {
    const box = $('#off-panel');
    if (!box) return;
    if (!engOn('ctc')) { box.innerHTML = '<p class="note">«المعلّم» موقوف الآن من إدارة التطبيق.</p>'; return; }
    if (!ctcSupported()) { box.innerHTML = '<p class="note">متصفحك لا يدعم تشغيل «المعلّم» على الجهاز، فالتسميع بالصوت يحتاج الإنترنت. جرّب نسخة حديثة من Chrome.</p>'; return; }
    const li = (ok, t) => `<li class="${ok ? 'ok' : ''}"><i>${ok ? '✓' : '○'}</i>${t}</li>`;
    const ready = offlineReady();
    box.innerHTML = `<p class="note">«المعلّم» يعمل داخل جهازك: يحتاج الإنترنت مرة واحدة لتنزيله، ثم يعمل بالإنترنت ودونه. وحين ينقطع الاتصال يُستعمل تلقائياً لتسميع القرآن أياً كان المحرّك المختار.</p>
      <ul class="offlist">${li(OFF.model, 'النموذج (نحو ٢٣ م.ب)')}${li(OFF.runtime, 'محرّك التشغيل (نحو ١٠ م.ب)')}${li(OFF.quran, 'نص المصحف كاملاً (نحو ٢ م.ب)')}</ul>
      <p class="note" id="off-st2">${ready ? '<b>✓ جاهز:</b> يعمل بالإنترنت ودونه.' : ''}</p>
      ${ready ? '' : `<button class="btn ghost sm" type="button" id="off-go2"><svg><use href="#i-download"/></svg>${OFF.model ? 'أكمل التجهيز' : 'جهّزه للعمل دون إنترنت'}</button>`}
      <p class="note">الكتب والبحث بالتلاوة يستعملان تعرّف المتصفح، فيحتاجان الإنترنت.</p>`;
    const b = $('#off-go2');
    if (b) b.onclick = () => runPrepare($('#off-st2'), b, () => { renderOffPanel(); renderOffNote(); if ($('#eng-panel')) renderEngPanel(); });
  }
  /** من نزّل «المعلّم» أثناء التسميع: نكمل حفظ ما يلزمه للعمل دون إنترنت بهدوء */
  function finishOfflineQuietly() {
    if (preparing || offlineReady() || !navigator.onLine || !window.ASR.CtcEngine.ready || store.get('offQuietTried') === BUILD) return;
    store.set('offQuietTried', BUILD);
    prepareOffline(null).then(() => { toast('«المعلّم» جاهز الآن للعمل دون إنترنت', 3500); renderOffNote(); }).catch(() => {});
  }
  /** ملف بآخر أحداث «تلاوة» وقرارات التطبيق، يُرسل إلى المطوّر ليرى ما حدث بالضبط (لا صوت فيه ولا بيانات شخصية) */
  async function shareTlTrace() {
    const T = TLE();
    const data = JSON.stringify({ build: BUILD, at: new Date().toISOString(), ua: navigator.userAgent, engine: T.info, settings: { onErr: S.onErr, hidden: !!S.hidden }, lag: T.maxLag, log: T.log, trace: T.trace });
    // نصّ عادي (.txt): أندرويد يسمح بمشاركته عبر واتساب وتيليجرام، بخلاف ملفات JSON
    const name = `tilawa-log-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`;
    const file = new File([data], name, { type: 'text/plain' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'سجلّ «تلاوة»' }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('حُفظ ملف السجلّ في التنزيلات: أرسله إلى المطوّر', 4000);
  }

  /** من استعمل «تلاوة»: نحفظ بهدوء محرّك التشغيل ومكتبته كي يعمل دون إنترنت */
  function finishTlQuietly() {
    const T = TLE();
    if (!T || !T.ready || tlOffline() || !navigator.onLine || store.get('tlQuietTried') === BUILD) return;
    store.set('tlQuietTried', BUILD);
    T.keep().then(tlOfflineCheck).then(() => { if (tlOffline()) toast('«تلاوة» جاهز الآن للعمل دون إنترنت', 3500); }).catch(() => {});
  }
  function onNetChange() {
    if (navigator.onLine) return;
    if (!offlineReady() && tlSupported() && tlOffline()) { toast('أنت دون إنترنت · تسميع القرآن يعمل بـ«تلاوة» على جهازك', 5000); return; }
    toast(offlineReady() ? 'أنت دون إنترنت · تسميع القرآن يعمل بـ«المعلّم» على جهازك'
      : ctcSupported() ? 'أنت دون إنترنت · التسميع بالصوت يحتاج الاتصال حتى تجهّز «المعلّم» للعمل دونه (من الإعدادات)'
        : 'أنت دون إنترنت · التسميع بالصوت يحتاج الاتصال', 5000);
  }

  /* ================= الحسابات ================= */
  const Cloud = window.Cloud;
  const AUTH_ERR = {
    'auth/invalid-email': 'البريد الإلكتروني غير صحيح.',
    'auth/missing-email': 'اكتب بريدك الإلكتروني.',
    'auth/missing-password': 'اكتب كلمة المرور.',
    'auth/user-disabled': 'هذا الحساب موقوف. تواصل مع إدارة التطبيق.',
    'auth/user-not-found': 'لا يوجد حساب بهذا البريد.',
    'auth/wrong-password': 'البريد أو كلمة المرور غير صحيحة.',
    'auth/invalid-credential': 'البريد أو كلمة المرور غير صحيحة.',
    'auth/invalid-login-credentials': 'البريد أو كلمة المرور غير صحيحة.',
    'auth/email-already-in-use': 'هذا البريد مسجّل من قبل. سجّل الدخول، أو استعد كلمة المرور.',
    'auth/weak-password': 'كلمة المرور قصيرة: ٦ أحرف على الأقل.',
    'auth/password-does-not-meet-requirements': 'كلمة المرور لا تستوفي الشروط المطلوبة.',
    'auth/too-many-requests': 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
    'auth/network-request-failed': 'لا يوجد اتصال بالإنترنت.',
    'auth/operation-not-allowed': 'الدخول بالبريد غير مفعّل في مشروع Firebase (Authentication ← Sign-in method ← Email/Password).',
    'auth/unauthorized-domain': 'هذا الموقع غير مضاف في Firebase (Authentication ← Settings ← Authorized domains).',
    'permission-denied': 'لا تملك صلاحية لهذا الإجراء. تحقّق من قواعد Firestore.',
    'sdk-load': 'تعذّر الاتصال بخدمة الحسابات. تحقّق من الإنترنت.',
  };
  const authErr = (e) => AUTH_ERR[(e && e.code) || ''] || 'حدث خطأ. أعد المحاولة.' + (e && e.code ? ` (${e.code})` : '');
  let authMode = 'login';

  /* ---------- التجربة قبل التسجيل ---------- */
  // الزائر الجديد يجرّب التطبيق كاملاً عدداً من الجلسات دون حساب، ثم يُطلب منه التسجيل ليكمل
  const TRIAL = Math.max(0, +((window.TASMEE_CONFIG || {}).trialSessions ?? 3) || 0);
  const MIN_TRIAL_WORDS = 5; // جلسة قُرئ فيها أقل من هذا لا تُحسب من التجربة
  let authTrial = ''; // '' | 'open' (يسجّل باختياره أثناء التجربة) | 'end' (انتهت التجربة)
  const cloudOn = () => !!(window.Cloud && Cloud.configured);
  const isGuest = () => cloudOn() && !Cloud.user && !store.get('lastUser', null);
  const guestIds = () => store.get('guestIds', []) || [];
  const trialLeft = () => (store.get('hadAccount') ? 0 : Math.max(0, TRIAL - guestIds().length));
  const trialOpen = () => cloudOn() && Cloud.requireLogin && trialLeft() > 0;
  /** يلزم حساب الآن: الدخول مطلوب والتجربة انتهت (أو لا تجربة) */
  const needAccount = () => cloudOn() && Cloud.requireLogin && isGuest() && !trialOpen();
  const sessionsAr = (n) => (n === 1 ? 'جلسة واحدة' : n === 2 ? 'جلستان' : n <= 10 ? `${AR(n)} جلسات` : `${AR(n)} جلسة`);
  const sessionsAcc = (n) => (n === 1 ? 'جلسة واحدة' : n === 2 ? 'جلستين' : n <= 10 ? `${AR(n)} جلسات` : `${AR(n)} جلسة`);
  function countGuestSession(rec) {
    if (!isGuest() || !rec || (rec.judged || 0) < MIN_TRIAL_WORDS) return;
    const ids = guestIds();
    if (ids.includes(rec.id)) return;
    ids.push(rec.id);
    store.set('guestIds', ids);
    renderGuestNote();
  }
  /** بعد الدخول: تنتقل جلسات التجربة إلى الحساب */
  async function syncGuest() {
    const ids = guestIds();
    store.set('hadAccount', 1);
    if (!ids.length || !Cloud.user) return;
    for (const id of ids) {
      try { const rec = await DB.get('sessions', id); if (rec) await Cloud.logSession(rec); } catch (e) { return; } // نعيد المحاولة في الدخول التالي
    }
    store.set('guestIds', []);
  }
  /** انتهت التجربة: نطلب إنشاء حساب قبل جلسة جديدة */
  function trialGate() {
    closeSheet();
    authTrial = 'end'; authMode = 'signup';
    showAuth('form');
  }
  function openSignup() {
    closeSheet();
    authTrial = trialOpen() ? 'open' : (needAccount() ? 'end' : '');
    authMode = 'signup';
    showAuth('form');
  }
  /** شريط صغير في الصفحة الرئيسية: أنت تجرّب دون حساب */
  function renderGuestNote() {
    const el = $('#guestnote');
    if (!el) return;
    if (!(isGuest() && trialOpen())) { el.innerHTML = ''; return; }
    const left = trialLeft();
    el.innerHTML = `<div class="guestnote"><span><b>تجربة دون حساب</b> · ${left === TRIAL ? `جرّب التطبيق ${sessionsAcc(TRIAL)} قبل أن تسجّل` : `بقيت لك ${sessionsAr(left)}`}</span><button class="btn sm gold" type="button" data-act="signup">أنشئ حساباً</button></div>`;
  }
  function trialNoteHTML() {
    if (!isGuest() || !cloudOn() || !Cloud.requireLogin) return '';
    const left = trialLeft();
    return `<div class="trialnote"><p>${left > 0 ? `بقيت لك ${sessionsAr(left)} في التجربة. أنشئ حساباً مجانياً ليُحفظ تقدّمك.` : '<b>كانت هذه آخر جلسة تجريبية.</b> أنشئ حساباً مجانياً لتكمل التسميع، وتنتقل إليه جلساتك وتقدّمك.'}</p><button class="btn ${left > 0 ? 'ghost' : 'primary'} sm" type="button" data-act="signup">أنشئ حساباً مجانياً</button></div>`;
  }
  const initials = (n, e) => esc((String(n || e || '؟').trim()[0] || '؟').toUpperCase());
  const ago = (t) => {
    if (!t) return '—';
    const d = (Date.now() - t) / 1000;
    if (d < 60) return 'الآن';
    if (d < 3600) return `منذ ${AR(Math.floor(d / 60))} د`;
    if (d < 86400) return `منذ ${AR(Math.floor(d / 3600))} س`;
    if (d < 86400 * 30) return `منذ ${AR(Math.floor(d / 86400))} يوم`;
    return new Date(t).toLocaleDateString('ar-u-nu-arab', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  function showAuth(view, data) {
    const box = $('#auth-card');
    $('#auth').hidden = false;
    document.body.style.overflow = 'hidden';
    data = data || {};
    if (view === 'loading') {
      box.innerHTML = '<p class="center note">جارٍ التحقق من حسابك…</p>';
    } else if (view === 'form') {
      const su = authMode === 'signup';
      const trialMsg = authTrial === 'end'
        ? '<div class="trialbanner"><b>انتهت جلساتك التجريبية</b><span>أعجبك التطبيق؟ أنشئ حساباً مجانياً لتكمل التسميع، وتنتقل إليه جلساتك وتقدّمك.</span></div>'
        : authTrial === 'open' ? '<div class="trialbanner"><b>أنشئ حساباً مجانياً</b><span>يُحفظ تقدّمك في حسابك، وتنتقل إليه جلسات التجربة.</span></div>' : '';
      box.innerHTML = `${trialMsg}<div class="seg"><button type="button" data-m="login" aria-pressed="${!su}">تسجيل الدخول</button><button type="button" data-m="signup" aria-pressed="${su}">حساب جديد</button></div>
        <form id="auth-form" novalidate>
          ${su ? '<label class="field"><span>الاسم</span><input type="text" name="name" autocomplete="name" required placeholder="اسمك كما يظهر للمدير"></label>' : ''}
          <label class="field"><span>البريد الإلكتروني</span><input type="email" name="email" autocomplete="email" inputmode="email" required placeholder="name@example.com" value="${esc(data.email || '')}"></label>
          <label class="field"><span>كلمة المرور</span><div class="pw"><input type="password" name="pass" autocomplete="${su ? 'new-password' : 'current-password'}" required minlength="6" placeholder="${su ? '٦ أحرف على الأقل' : ''}"><button type="button" id="pw-eye" aria-label="إظهار كلمة المرور"><svg><use href="#i-eye"/></svg></button></div></label>
          <p class="auth-msg ${data.ok ? 'ok' : 'err'}" id="auth-msg" ${data.msg ? '' : 'hidden'}>${esc(data.msg || '')}</p>
          <button class="btn primary wide" type="submit" id="auth-go">${su ? 'إنشاء الحساب' : 'دخول'}</button>
          ${su ? '' : '<button type="button" class="linkbtn" id="auth-forgot">نسيت كلمة المرور؟</button>'}
        </form>
        ${trialOpen() && isGuest() ? `<button type="button" class="linkbtn trial-back" id="auth-trial">تابع التجربة دون حساب · بقيت ${sessionsAr(trialLeft())}</button>` : ''}`;
      const tb = $('#auth-trial');
      if (tb) tb.onclick = () => { authTrial = ''; hideAuth(); renderGuestNote(); };
      $$('[data-m]', box).forEach((b) => { b.onclick = () => { authMode = b.dataset.m; showAuth('form', { email: $('#auth-form [name=email]').value }); }; });
      $('#pw-eye').onclick = () => { const i = $('#auth-form [name=pass]'); i.type = i.type === 'password' ? 'text' : 'password'; };
      const msg = (t, ok) => { const m = $('#auth-msg'); m.hidden = !t; m.textContent = t || ''; m.className = 'auth-msg ' + (ok ? 'ok' : 'err'); };
      $('#auth-form').onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target, email = f.email.value.trim(), pass = f.pass.value, name = su ? f.name.value.trim() : '';
        if (su && !name) { msg('اكتب اسمك.'); return; }
        if (!email || !pass) { msg('اكتب البريد وكلمة المرور.'); return; }
        const go = $('#auth-go'); go.disabled = true; msg('');
        try { if (su) await Cloud.signUp(name, email, pass); else await Cloud.signIn(email, pass); }
        catch (er) { msg(authErr(er)); go.disabled = false; }
      };
      const fg = $('#auth-forgot');
      if (fg) fg.onclick = async () => {
        const email = $('#auth-form [name=email]').value.trim();
        if (!email) { msg('اكتب بريدك أولاً، ثم اضغط «نسيت كلمة المرور».'); return; }
        try { await Cloud.reset(email); msg('أرسلنا رابط تعيين كلمة المرور إلى بريدك. افحص صندوق الوارد والرسائل غير المرغوبة.', true); }
        catch (er) { msg(authErr(er)); }
      };
    } else if (view === 'verify') {
      box.innerHTML = `<div class="big-ic"><svg><use href="#i-paste"/></svg></div>
        <h2 class="center">فعّل بريدك الإلكتروني</h2>
        <p class="center">أرسلنا رابط التفعيل إلى<br><b dir="ltr">${esc(data.email || '')}</b><br>افتح الرابط، ثم ارجع واضغط «تحقّقتُ».</p>
        <p class="auth-msg err" id="auth-msg" hidden></p>
        <div class="row"><button class="btn primary" id="v-done">تحقّقتُ، تابع</button><button class="btn ghost" id="v-resend">أعد الإرسال</button></div>
        <button class="linkbtn" data-act="logout">الدخول بحساب آخر</button>`;
      const msg = (t, ok) => { const m = $('#auth-msg'); m.hidden = !t; m.textContent = t; m.className = 'auth-msg ' + (ok ? 'ok' : 'err'); };
      $('#v-done').onclick = async () => {
        try { const u = await Cloud.reloadUser(); if (u.emailVerified) onUser(u); else msg('لم يُفعَّل البريد بعد. افتح الرابط في رسالتنا (وافحص الرسائل غير المرغوبة).'); }
        catch (er) { msg(authErr(er)); }
      };
      $('#v-resend').onclick = async () => { try { await Cloud.resendVerify(); msg('أُعيد إرسال الرابط.', true); } catch (er) { msg(authErr(er)); } };
    } else if (view === 'blocked') {
      box.innerHTML = `<div class="big-ic bad"><svg><use href="#i-logout"/></svg></div>
        <h2 class="center">الحساب موقوف</h2><p class="center">أوقفت الإدارة هذا الحساب. تواصل مع إدارة التطبيق لإعادة تفعيله.</p>
        <button class="btn ghost wide" data-act="logout">تسجيل الخروج</button>`;
    } else if (view === 'error') {
      box.innerHTML = `<h2 class="center">تعذّر الاتصال</h2><p class="center">${esc(data.msg || '')}</p><button class="btn primary wide" id="a-retry">أعد المحاولة</button>`;
      $('#a-retry').onclick = () => location.reload();
    }
  }
  function hideAuth() { $('#auth').hidden = true; if (!topOpen()) document.body.style.overflow = ''; }
  function setAdminUI() { $$('.admin-only').forEach((el) => { el.hidden = !(Cloud && Cloud.isAdmin); }); }

  async function onUser(u) {
    setAdminUI();
    if (!u) {
      store.set('lastUser', null);
      renderGuestNote();
      // زائر جديد: يجرّب التطبيق أولاً، ولا تظهر شاشة الدخول حتى تنتهي التجربة (أو يطلبها هو)
      if (Cloud.requireLogin && trialOpen()) { if (!authTrial) hideAuth(); return; }
      if (Cloud.requireLogin) {
        if (guestIds().length && !store.get('hadAccount')) { authTrial = 'end'; authMode = 'signup'; } else authMode = authMode || 'login';
        showAuth('form');
      } else hideAuth();
      return;
    }
    if (Cloud.requireVerified && !u.emailVerified) { showAuth('verify', { email: u.email }); return; }
    try {
      const p = await Cloud.ensureProfile(u);
      store.set('lastUser', { uid: u.uid, email: u.email, name: p.name || u.displayName || '', status: p.status, role: p.role });
    } catch (e) {
      // دون اتصال: نعتمد آخر حالة معروفة لهذا المستخدم
      const last = store.get('lastUser', null);
      if (!(last && last.uid === u.uid)) { console.warn(e); }
      else Cloud.profile = Object.assign({ uid: u.uid }, last);
    }
    if (Cloud.profile && Cloud.profile.status === 'blocked') { showAuth('blocked'); return; }
    setAdminUI();
    authTrial = '';
    hideAuth();
    renderGuestNote();
    syncGuest();
    flushPending();
    maybeAutoResume();
  }
  async function doLogout() {
    closeSheet();
    if (!$('#admin').hidden) closeAdmin();
    try { await Cloud.signOut(); } catch (e) { /* ignore */ }
    authMode = 'login';
  }
  function initAuth() {
    if (!Cloud || !Cloud.configured) return;
    // إعدادات المدير (المحرّكات الموقوفة) للجميع، وتُحدَّث فور تغييرها
    Cloud.watchConfig((d) => applyEngCfg((d && d.engineOff) || {})).catch(() => {});
    const last = store.get('lastUser', null);
    if (Cloud.requireLogin && !last && !trialOpen()) showAuth('loading');
    Cloud.onChange(onUser).catch((e) => {
      // تعذّر تحميل خدمة الحسابات (غالباً دون اتصال): من سجّل دخوله سابقاً يتابع، والزائر يكمل تجربته، وغيرهما ينتظر الاتصال
      if (last && last.status !== 'blocked') { hideAuth(); return; }
      if (trialOpen()) { hideAuth(); return; }
      if (Cloud.requireLogin) showAuth('error', { msg: authErr(e) });
    });
  }
  function accountBlock() {
    if (!Cloud || !Cloud.configured) return '';
    const u = Cloud.user;
    if (!u) {
      const t = trialOpen() ? `تجرّب دون حساب · بقيت ${sessionsAr(trialLeft())}` : 'سجّل الدخول ليُحفظ تقدّمك في حسابك';
      return `<div class="acct"><div class="avatar">؟</div><div style="flex:1"><b>لم تسجّل الدخول</b><span>${t}</span></div></div>
        <div class="row" style="margin-top:0"><button class="btn primary sm" type="button" data-act="signup">أنشئ حساباً</button><button class="btn ghost sm" type="button" data-act="login">دخول</button></div>`;
    }
    const p = Cloud.profile || {};
    return `<div class="acct"><div class="avatar">${initials(p.name || u.displayName, u.email)}</div>
      <div style="flex:1;min-width:0"><b>${esc(p.name || u.displayName || 'مستخدم')}${Cloud.isAdmin ? '<span class="role">مدير</span>' : ''}</b><span dir="ltr">${esc(u.email)}</span></div></div>
      <div class="row" style="margin-top:0">${Cloud.isAdmin ? '<button class="btn ghost sm" type="button" data-act="admin"><svg><use href="#i-users"/></svg>لوحة المدير</button>' : ''}<button class="btn ghost sm" type="button" data-act="logout"><svg><use href="#i-logout"/></svg>تسجيل الخروج</button></div>`;
  }

  /* ================= لوحة المدير: المحرّكات ================= */
  const ENG_ADM = [
    ['ctc', '«المعلّم»', 'على الجهاز · يصحّح بعد كل وقفة'],
    ['tilawa', '«تلاوة»', 'على الجهاز · يتابع كلمةً كلمة'],
    ['browser', 'تعرّف المتصفح', 'يحتاج الإنترنت · سريع'],
    ['server', 'خادم خاص', 'لمن أدخل رابط خادم في الإعدادات'],
  ];
  function renderEngAdmin() {
    const box = $('#adm-eng');
    if (!box) return;
    box.innerHTML = `<h3>محرّكات التسميع</h3>
      <p class="note">أوقف أي محرّك أو شغّله، فيصل التغيير إلى جميع المستخدمين خلال لحظات دون رفع ملفات. من كان يستعمل محرّكاً موقوفاً ينتقل تلقائياً إلى أول محرّك يعمل («المعلّم» ثم «تلاوة» ثم المتصفح). يخصّ هذا تسميع القرآن والتمارين؛ الكتب والبحث بالتلاوة على تعرّف المتصفح دائماً.</p>
      <div class="englist">${ENG_ADM.map(([e, t, d]) => `<button type="button" class="engtog" data-eng="${e}" aria-pressed="${engOn(e)}"><span class="tx"><b>${t}</b><span>${d}</span></span><span class="state">${engOn(e) ? 'يعمل' : 'موقوف'}</span><span class="sw" aria-hidden="true"></span></button>`).join('')}</div>
      <p class="note" id="adm-eng-st"></p>`;
    $$('#adm-eng .engtog').forEach((b) => b.addEventListener('click', async () => {
      const e = b.dataset.eng, st = $('#adm-eng-st');
      const off = Object.assign({}, ENGOFF);
      if (off[e]) delete off[e]; else off[e] = true;
      if (['ctc', 'tilawa', 'browser'].every((k) => off[k])) { toast('لا بدّ أن يبقى واحد على الأقل من «المعلّم» و«تلاوة» والمتصفح', 4000); return; }
      $$('#adm-eng .engtog').forEach((x) => { x.disabled = true; });
      st.textContent = 'جارٍ الحفظ…';
      try {
        const full = {};
        for (const k of ENG_KEYS) full[k] = !!off[k];
        await Cloud.setConfig({ engineOff: full });
        applyEngCfg(off);
        renderEngAdmin();
        toast(`${ENG_ADM.find((x) => x[0] === e)[1]} ${off[e] ? 'موقوف الآن عند جميع المستخدمين' : 'يعمل الآن عند جميع المستخدمين'}`, 3500);
      } catch (er) {
        console.error(er);
        $$('#adm-eng .engtog').forEach((x) => { x.disabled = false; });
        st.textContent = er && er.code === 'permission-denied'
          ? 'لم يُسمح بالحفظ: انسخ ملف firestore.rules الجديد إلى Firebase (Firestore Database ← Rules ← Publish) ثم أعد المحاولة.'
          : 'تعذّر الحفظ: ' + authErr(er);
      }
    }));
  }

  /* ================= لوحة إدارة المستخدمين ================= */
  const ADM = { users: [], filter: 'all' };
  async function openAdmin() {
    if (!Cloud || !Cloud.isAdmin) { toast('هذه الصفحة للمدير فقط'); return; }
    closeSheet();
    $('#admin').hidden = false;
    document.body.style.overflow = 'hidden';
    pushNav();
    renderEngAdmin();
    await loadAdmin();
  }
  function closeAdmin() { $('#admin').hidden = true; if (!topOpen()) document.body.style.overflow = ''; }
  async function loadAdmin() {
    $('#adm-list').innerHTML = '<li class="empty">جارٍ تحميل المستخدمين…</li>';
    try { ADM.users = await Cloud.listUsers(); renderAdmin(); }
    catch (e) { console.error(e); $('#adm-list').innerHTML = `<li class="empty">${esc(authErr(e))}</li>`; }
  }
  const isAdminUser = (x) => x.role === 'admin' || Cloud.isAdminEmail(x.email);
  function renderAdmin() {
    const us = ADM.users;
    const week = Date.now() - 7 * 86400000;
    const active = us.filter((x) => Cloud.ms(x.lastActive) > week).length;
    const blocked = us.filter((x) => x.status === 'blocked').length;
    $('#adm-sub').textContent = `${AR(us.length)} مستخدم`;
    $('#adm-stats').innerHTML = [[us.length, 'المستخدمون'], [active, 'نشطون هذا الأسبوع'], [blocked, 'موقوفون'], [us.reduce((a, x) => a + (x.words || 0), 0), 'كلمة سُمّعت']]
      .map(([v, l]) => `<div class="stat"><b>${AR(v)}</b><span>${l}</span></div>`).join('');
    const q = $('#adm-q').value.trim().toLowerCase();
    const list = us.filter((x) => {
      if (ADM.filter === 'active' && x.status === 'blocked') return false;
      if (ADM.filter === 'blocked' && x.status !== 'blocked') return false;
      if (ADM.filter === 'admin' && !isAdminUser(x)) return false;
      return !q || String(x.name || '').toLowerCase().includes(q) || String(x.email || '').toLowerCase().includes(q);
    });
    $('#adm-list').innerHTML = list.length ? list.map((x) => {
      const acc = x.words ? Math.round(((x.ok || 0) / x.words) * 100) : 0;
      return `<li><button class="urow" data-uid="${esc(x.uid)}"><span class="avatar">${initials(x.name, x.email)}</span>
        <span class="who"><b>${esc(x.name || 'بلا اسم')}${x.status === 'blocked' ? '<span class="tag blocked">موقوف</span>' : ''}${isAdminUser(x) ? '<span class="tag admin">مدير</span>' : ''}</b>
        <span class="mail">${esc(x.email || '')}</span><span class="meta">آخر نشاط: ${esc(ago(Cloud.ms(x.lastActive)))}</span></span>
        <span class="num-r"><b>${AR(x.sessions || 0)}</b><br>جلسة</span><span class="num-r"><b>${x.words ? AR(acc) + '٪' : '—'}</b><br>الدقة</span></button></li>`;
    }).join('') : '<li class="empty">لا يوجد مستخدمون مطابقون</li>';
  }
  async function userSheet(uid) {
    const x = ADM.users.find((u) => u.uid === uid);
    if (!x) return;
    const me = Cloud.user && Cloud.user.uid === uid;
    const acc = x.words ? Math.round(((x.ok || 0) / x.words) * 100) : 0;
    const blocked = x.status === 'blocked';
    const admin = x.role === 'admin';
    openSheet(`<div class="acct"><div class="avatar">${initials(x.name, x.email)}</div><div style="flex:1;min-width:0"><b>${esc(x.name || 'بلا اسم')}</b><span dir="ltr">${esc(x.email || '')}</span></div></div>
      <dl class="kv">
        <dt>الحالة</dt><dd>${blocked ? '<span class="tag blocked" style="margin:0">موقوف</span>' : 'نشط'}${isAdminUser(x) ? ' · مدير' : ''}</dd>
        <dt>تاريخ التسجيل</dt><dd>${esc(ago(Cloud.ms(x.createdAt)))}</dd>
        <dt>آخر دخول</dt><dd>${esc(ago(Cloud.ms(x.lastLogin)))}</dd>
        <dt>الجلسات</dt><dd>${AR(x.sessions || 0)} جلسة · ${AR(x.words || 0)} كلمة · دقة ${AR(acc)}٪</dd>
      </dl>
      <h3 style="font-size:16px">آخر الجلسات</h3><ul class="hist" id="u-sess"><li><span class="note">جارٍ التحميل…</span></li></ul>
      ${me ? '<p class="note">هذا حسابك.</p>' : `<div class="row">
        <button class="btn ${blocked ? 'primary' : 'danger'}" id="u-block">${blocked ? 'إعادة تفعيل الحساب' : 'إيقاف الحساب'}</button>
        <button class="btn ghost" id="u-role">${admin ? 'إزالة صلاحية المدير' : 'جعله مديراً'}</button></div>`}
      <p class="note">لحذف الحساب نهائياً أو تغيير كلمة مروره: Firebase console ← Authentication ← Users.</p>`);
    if (!me) {
      $('#u-block').onclick = async () => {
        try { await Cloud.setStatus(uid, blocked ? 'active' : 'blocked'); x.status = blocked ? 'active' : 'blocked'; toast(blocked ? 'أُعيد تفعيل الحساب' : 'أُوقف الحساب'); renderAdmin(); userSheet(uid); }
        catch (e) { toast(authErr(e), 4000); }
      };
      $('#u-role').onclick = async () => {
        try { await Cloud.setRole(uid, admin ? 'user' : 'admin'); x.role = admin ? 'user' : 'admin'; toast(admin ? 'أُزيلت صلاحية المدير' : 'أصبح مديراً'); renderAdmin(); userSheet(uid); }
        catch (e) { toast(authErr(e), 4000); }
      };
    }
    try {
      const ss = await Cloud.userSessions(uid);
      const ul = $('#u-sess');
      if (!ul) return;
      ul.innerHTML = ss.length ? ss.map((r) => `<li><span class="acc ${r.accuracy >= 90 ? 'g' : r.accuracy >= 70 ? 'm' : 'b'}">${AR(r.accuracy || 0)}٪</span><div><b>${esc(r.title || '')}</b><span>${esc(ago(Cloud.ms(r.date)))} · ${AR(r.judged || 0)} كلمة${r.err ? ' · ' + errWord(r.err) : ''}</span></div></li>`).join('')
        : '<li><span class="note">لا توجد جلسات بعد.</span></li>';
    } catch (e) { const ul = $('#u-sess'); if (ul) ul.innerHTML = `<li><span class="note">${esc(authErr(e))}</span></li>`; }
  }
  function exportCSV() {
    const rows = [['الاسم', 'البريد', 'الحالة', 'الدور', 'تاريخ التسجيل', 'آخر نشاط', 'الجلسات', 'الكلمات', 'الدقة %']];
    for (const x of ADM.users) {
      rows.push([x.name || '', x.email || '', x.status || '', isAdminUser(x) ? 'admin' : 'user', new Date(Cloud.ms(x.createdAt) || 0).toISOString().slice(0, 10),
        new Date(Cloud.ms(x.lastActive) || 0).toISOString().slice(0, 10), x.sessions || 0, x.words || 0, x.words ? Math.round(((x.ok || 0) / x.words) * 100) : 0]);
    }
    const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `tasmee-users-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ================= الربط ================= */
  function bind() {
    document.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]');
      if (a) {
        const act = a.dataset.act;
        if (act === 'settings') openSettings();
        else if (act === 'vsearch') openVoiceSearch();
        else if (act === 'go-books') go('books');
        else if (act === 'paste') openPaste();
        else if (act === 'share') shareApp();
        else if (act === 'signup') openSignup();
        else if (act === 'login') { closeSheet(); authTrial = trialOpen() ? 'open' : ''; authMode = 'login'; showAuth('form'); }
        else if (act === 'guide') { closeSheet(); if (window.Guide) Guide.tour(); }
        else if (act === 'guide-reset') { if (window.Guide) Guide.reset(); closeSheet(); toast('ستظهر الإرشادات من جديد أول ما تفتح كل شاشة', 3200); }
        else if (act === 'txt') $('#txt-in').click();
        else if (act === 'admin') openAdmin();
        else if (act === 'logout') doLogout();
        return;
      }
      const g = e.target.closest('[data-go]');
      if (g) { go(g.dataset.go); return; }
      const bmk = e.target.closest('[data-bm]');
      if (bmk) { const [bs, bk] = bmk.dataset.bm.split(':').map(Number); openSurah(bs, { ayah: bk }); return; }
      const pgr = e.target.closest('[data-pg]');
      if (pgr && pgr.closest('#home, #surahs, #revpages')) { openPage(+pgr.dataset.pg, +pgr.dataset.s || 0); return; }
      const s = e.target.closest('.srow');
      if (s) { openSurah(+s.dataset.s); return; }
      const bk = e.target.closest('[data-book]');
      if (bk) openBook(bk.dataset.book);
    });
    $('#sheet').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { if (!$('#sheet').hidden) closeSheet(); else if (topOpen()) navBack(); return; }
      // عرض الصفحات على الحاسوب: السهم الأيسر للصفحة التالية كما في المصحف، والأيمن للسابقة
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && R.paged && !$('#reader').hidden && $('#sheet').hidden && !e.target.closest('input,textarea,select')) {
        e.preventDefault(); turnPage(e.key === 'ArrowLeft' ? 1 : -1);
      }
    });
    $('#q-surah').addEventListener('input', renderSurahs);
    let pgRaf = 0;
    // التمرير في النص، وتقليب الصفحات في عرض الصفحات (حدث التمرير لا ينتشر صعوداً، فنلتقطه في طريقه)
    $('#r-text').addEventListener('scroll', () => { if (!pgRaf) pgRaf = requestAnimationFrame(() => { pgRaf = 0; updatePgChip(); }); }, { passive: true, capture: true });
    $('#r-pgnext').onclick = () => turnPage(1);
    $('#r-pgprev').onclick = () => turnPage(-1);

    // الكتب
    $('#pdf-in').addEventListener('change', (e) => importPdf(e.target.files[0]));
    $('#txt-in').addEventListener('change', (e) => importTxt(e.target.files[0]));
    const drop = $('#drop');
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); importPdf(e.dataTransfer.files[0]); });
    $('#bv-back').onclick = navBack;
    $('#bv-from').addEventListener('change', onRangeChange);
    $('#bv-to').addEventListener('change', onRangeChange);
    $('#bv-lang').onchange = (e) => { BV.book.lang = e.target.value; DB.put('books', BV.book.id, BV.book); renderBV(); };
    $('#bv-prev').onclick = () => { if (BV.pg > 1) { BV.pg--; renderBV(); } };
    $('#bv-next').onclick = () => { if (BV.pg < BV.book.pageCount) { BV.pg++; renderBV(); } };
    $('#bv-flip').onclick = () => {
      const b = BV.book;
      b.pages = b.pages.map(flipText); b.flipped = !b.flipped;
      DB.put('books', b.id, b); renderBV();
      toast('قلبنا اتجاه النص في كل الصفحات');
    };
    $('#bv-ocr').onclick = runOCR;
    $('#bv-edit').onclick = () => {
      $('#bv-editor').value = BV.book.pages[BV.pg - 1] || '';
      $('#bv-editwrap').hidden = false; $('#bv-preview').hidden = true; $('#bv-editor').focus();
    };
    $('#bv-cancel').onclick = () => { $('#bv-editwrap').hidden = true; $('#bv-preview').hidden = false; };
    $('#bv-save').onclick = () => {
      BV.book.pages[BV.pg - 1] = cleanText($('#bv-editor').value);
      markManual(BV.book, BV.pg);
      DB.put('books', BV.book.id, BV.book);
      $('#bv-editwrap').hidden = true; $('#bv-preview').hidden = false;
      renderBV(); toast('حُفظ نص الصفحة');
    };
    $('#bv-rename').onclick = renameBook;
    $('#bv-title').onclick = renameBook;
    $('#bv-del').onclick = () => confirmSheet('حذف الكتاب؟', `سيُحذف «${BV.book.name}» من جهازك.`, 'احذف', async () => {
      const id = BV.book.id;
      await DB.del('books', id); await DB.del('pdfs', id);
      const r = lastSession();
      if (r && r.ref === id) { store.set('session', null); store.set('resume', null); renderContinue(); }
      navBack();
    });
    $('#bv-start').onclick = () => { const { from, to } = bvRange(); openBookReader(BV.book.id, { from, to }); };

    // إدارة المستخدمين
    $('#adm-back').onclick = navBack;
    $('#adm-refresh').onclick = loadAdmin;
    $('#adm-csv').onclick = exportCSV;
    $('#adm-q').addEventListener('input', renderAdmin);
    $('#adm-filter').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      ADM.filter = b.dataset.f;
      $$('#adm-filter [data-f]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      renderAdmin();
    });
    $('#adm-list').addEventListener('click', (e) => { const b = e.target.closest('[data-uid]'); if (b) userSheet(b.dataset.uid); });

    // شاشة التسميع
    $('#r-back').onclick = navBack;
    $('#r-mic').onclick = () => { if (R.listener) stopListening(); else startListening(); };
    $('#r-eng').onclick = openEngSwitch;
    $('#r-hint').onclick = hint;
    $('#r-finish').onclick = finish;
    $('#r-reset').onclick = () => { if (R.sess && R.sess.touched()) confirmSheet('إعادة التسميع؟', 'ستُمسح نتيجة هذه المحاولة من الشاشة (تبقى محفوظة في سجلّك).', 'أعد', () => { saveSession(); resetReader(); }); else resetReader(); };
    $('#r-hide').onclick = () => setHidden(!S.hidden);
    $('#r-listen').onclick = () => openRepeat();
    $('#rp-x').onclick = () => repStop();
    $('#rp-pp').onclick = () => repToggle();
    $('#rp-prev').onclick = () => repSkip(-1);
    $('#rp-next').onclick = () => repSkip(1);
    $('#rp-recite').onclick = () => {
      const a = R.ayahs.find((x) => x.k === P.from);
      repStop();
      if (!R.sess || !a) return;
      R.sess.setPos(a.start); R.vcur = null; R.live = []; tlNote({ e: 'setPos', i: a.start, ayah: a.k });
      paintAll(); updateStats(); saveResume(); scrollToCur(true);
      startListening();
    };
    $('#r-kbd').onclick = () => { const f = $('#r-type'); f.hidden = !f.hidden; if (!f.hidden) $('#r-typein').focus(); };
    $('#r-type').onsubmit = (e) => { e.preventDefault(); const v = $('#r-typein').value.trim(); if (v) { if (!R.t0) R.t0 = Date.now(); onFinal(v); } $('#r-typein').value = ''; };
    $('#r-typein').addEventListener('input', (e) => {
      const v = e.target.value;
      if (/\s$/.test(v) && v.trim()) { if (!R.t0) R.t0 = Date.now(); onFinal(v.trim()); e.target.value = ''; }
    });
    $('#r-text').addEventListener('click', (e) => {
      const am = e.target.closest('.am');
      // حافة الشاشة: شريط ضيّق يميناً ويساراً (الأيسر للتالية كما في المصحف)
      if (!am && S.edge !== 'none' && (e.clientX < EDGE_W || e.clientX > innerWidth - EDGE_W)) { edgeTap(e.clientX < EDGE_W ? 1 : -1); return; }
      if (am) { if (R.kind === 'quran') ayahSheet(+am.dataset.k); return; }
      const w = e.target.closest('.w');
      if (w && R.sess) openFor(S.tap, +w.dataset.i);
    });
    $('#r-fmic').onclick = () => { if (R.listener) stopListening(); else startListening(); };
    bindTouch();
    document.addEventListener('visibilitychange', () => { if (document.hidden) parkSession(); });
    window.addEventListener('pagehide', parkSession);
  }

  /** حذف نموذج ترتيل القديم (١٠٠–٢٠٠ م.ب) من الجهاز بعد إزالة محرّكه، مرة واحدة */
  async function freeOldModel() {
    if (S.oldModelFreed || !window.caches) return;
    try {
      await caches.delete('transformers-cache');
      if (await caches.has('tasmee-partial')) {
        const c = await caches.open('tasmee-partial');
        for (const k of await c.keys()) if (!k.url.includes('tajweed-v2')) await c.delete(k);
      }
      S.oldModelFreed = true;
      delete S.model; delete S.modelOk;
      store.set('settings', S);
    } catch (e) { /* ignore */ }
  }

  function init() {
    applySettings();
    freeOldModel();
    bind();
    flushPending();
    initAuth();
    const homeCards = () => { renderRevPages(); renderBmarks(); };
    loadSurahs().then(homeCards, homeCards);
    renderContinue();
    if (!Cloud || !Cloud.configured || !Cloud.requireLogin || store.get('lastUser', null) || trialOpen()) maybeAutoResume();
    renderGuestNote();
    refreshMemo();
    if (window.Quiz && Quiz.init) Quiz.init({
      store, DB, M, AR, esc, toast, openSheet, closeSheet, buzz, micError,
      sessions, surahs: () => SURAHS, shortName, getSurah, openSurah: (n) => openSurah(n),
      needAccount, trialGate, pushNav, navBack, goTab: go, settings: () => S,
      canVoice: () => canListen('quran') && (navigator.onLine || engineFor('quran') === 'ctc' || engineFor('quran') === 'tilawa'),
      makeListener: (h) => makeListener('quran', Object.assign({ lang: S.lang }, h)),
      needsConsent: () => needsConsent('quran'),
      askModelDownload: (go2) => askModelDownload(go2, 'quran'),
      effStrict: () => effStrict('quran'),
      harakat: () => S.harakat === 'on',
      saveQuiz,
    });
    if (window.Guide) Guide.maybeTour();
    offlineCheck().then(() => { renderOffNote(); renderTlNote(); if (!navigator.onLine) onNetChange(); });
    addEventListener('offline', onNetChange);
    // زر «جهّزه للعمل دون إنترنت» في الجولة التعريفية
    addEventListener('guide:act', (e) => {
      if (e.detail !== 'offline') return;
      if (offlineReady()) { toast('«المعلّم» جاهز: يعمل بالإنترنت ودونه'); return; }
      store.set('offNoteHide', 0);
      if (!$('#reader').hidden || !$('#bookview').hidden) { openSettings(); return; }
      go('quran'); renderOffNote();
      const b = $('#off-go');
      if (b) { b.scrollIntoView({ block: 'center' }); b.click(); } else openSettings();
    });
    try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applySettings); } catch (e) { /* ignore */ }
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      const hadController = !!navigator.serviceWorker.controller;
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        // نسخة جديدة من التطبيق نُشرت: نعيد التحميل إن لم يكن المستخدم في منتصف تسميع
        // ولا نعيد التحميل أثناء تنزيل «المعلّم» كي لا ينقطع
        const C = window.ASR && window.ASR.CtcEngine, T = TLE();
        if (!hadController || reloading || !$('#reader').hidden || (C && C.loading && !C.ready) || (T && T.loading && !T.ready)) return;
        reloading = true;
        location.reload();
      });
      window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').then((reg) => {
        if (!reg || !reg.update) return;
        const check = () => { if (!document.hidden) { try { reg.update().catch(() => {}); } catch (e) { /* ignore */ } } };
        document.addEventListener('visibilitychange', check);
        setTimeout(check, 3000);
      }).catch(() => {}));
    }
    window.__tasmee = { R, S, DB, loadPdfjs, renderPage, flipText, looksReversed, Cloud: window.Cloud, onPartial, onFinal };
  }
  init();
})();
