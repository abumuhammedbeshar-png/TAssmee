/*
 * التمارين التفاعلية (على طريقة دولينغو) ومستوى الحفظ.
 *
 * الأسئلة تُولَّد من نص السورة نفسه: أكمل الكلمة التالية، الكلمة الناقصة، رتّب الكلمات،
 * الآية التالية، واقرأ بصوتك. والنقاط والمستويات وإتقان كل سورة تُحسب من النتائج فقط
 * (التسميع والتمارين)، دون اختبار تحديد مستوى.
 *
 * القسم الأول منطق خالص يُختبر في Node (tests/quiz.test.js)، والثاني واجهة تُربط من app.js عبر Quiz.init(api).
 */
(function (root) {
  'use strict';
  const M = root.Matcher || (typeof require === 'function' ? require('./matcher.js') : null);

  /* ================= بيانات ثابتة ================= */
  // طول كل سورة موزّعاً على الأجزاء (عدد الحروف في الرسم الصوتي data/quran-ph.txt): «جزء:حروف» لكل سورة
  const PARTS = '1:126;1:10124,2:10336,3:4069;3:6236,4:7685;4:2462,5:10418,6:2319;6:7781,7:3444;7:7548,8:4604;8:5856,9:7826;9:2436,10:2548;10:7298,11:3035;11:7146;11:281,12:7234;12:3425,13:3602;13:3321;13:3331;14:2763;14:7381;15:6333;15:4500,16:1788;16:3771;16:5211;17:4877;17:4905;18:4300;18:5438;18:1109,19:2561;19:5381;19:2773,20:1835;20:5670;20:2636,21:1379;21:3276;21:2042;21:1485;21:2154,22:3219;22:3396;22:3039;22:871,23:2056;23:3724;23:2926;23:2006,24:2563;24:4772;24:2671,25:525;25:3302;25:3485;25:1409;25:1962;26:2541;26:2232;26:2362;26:1404;26:1461;26:641,27:836;27:1268;27:1350;27:1398;27:1605;27:1685;27:2363;28:1900;28:1810;28:1458;28:906;28:689;28:757;28:1000;28:1139;28:1042;29:1259;29:1245;29:1103;29:925;29:912;29:1059;29:794;29:982;29:649;29:1059;29:810;30:760;30:739;30:541;30:395;30:308;30:708;30:429;30:429;30:232;30:276;30:377;30:546;30:321;30:240;30:302;30:157;30:98;30:145;30:267;30:108;30:366;30:150;30:165;30:151;30:116;30:60;30:125;30:96;30:70;30:108;30:40;30:95;30:75;30:80;30:44;30:70;30:68'.split(';').map((s) => s.split(',').map((x) => x.split(':').map(Number)));
  const SIZE = PARTS.map((p) => p.reduce((a, x) => a + x[1], 0));
  const TOTAL = SIZE.reduce((a, b) => a + b, 0);
  const JUZ_SIZE = new Array(31).fill(0);
  PARTS.forEach((p) => p.forEach(([j, c]) => { JUZ_SIZE[j] += c; }));
  // كلمات شائعة احتياطاً لبدائل الاختيار في السور القصيرة جداً
  const COMMON = ['اللَّهِ', 'الَّذِينَ', 'مِنْ', 'فِي', 'عَلَى', 'إِنَّ', 'قُلْ', 'رَبِّ', 'يَوْمَ', 'الْأَرْضِ', 'السَّمَاءِ', 'النَّاسِ', 'كَانَ', 'هُوَ', 'لَهُمْ', 'إِلَّا', 'وَمَا', 'عَذَابٌ', 'الْحَقِّ', 'أَنْفُسَهُمْ'];

  /* ================= أدوات ================= */
  function rng(seed) { // mulberry32: عشوائية قابلة للتكرار في الاختبارات
    let a = (seed >>> 0) || 1;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  function shuffle(r, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // آية برسم المصحف مع نصّها الإملائي: نعرض العثماني ونقارن بالإملائي
  const ayToks = (a) => (a.plain ? M.tokenizePair(a.text, a.plain) : M.tokenize(a.text));

  /* ================= المقاطع ================= */
  /** صفحات مصحف المدينة في كل درس */
  const SEG_PAGES = 5;
  const PAGE_WORDS = 128; // متوسط كلمات صفحة المصحف (٧٧٤٣٠ كلمة في ٦٠٤ صفحات)، لنص بلا أرقام صفحات
  /**
   * تقسيم السورة إلى دروس: كل درس خمس صفحات من مصحف المدينة (والأخير ما بقي)، والسورة الأقصر من ذلك درس واحد.
   * الصفحة الأولى للسورة تُعدّ وإن بدأت السورة في وسطها. ونص بلا أرقام صفحات: نحو خمس صفحات من الكلمات.
   */
  function segments(ayahs) {
    const out = [];
    let cur = [], pages = new Set(), w = 0;
    const paged = ayahs.length > 0 && ayahs.every((a) => a.page > 0);
    for (const a of ayahs) {
      const n = ayToks(a).length;
      const full = paged ? !pages.has(a.page) && pages.size >= SEG_PAGES : cur.length && w + n > SEG_PAGES * PAGE_WORDS;
      if (full) { out.push(cur); cur = []; pages = new Set(); w = 0; }
      cur.push(a); w += n;
      if (paged) pages.add(a.page);
    }
    if (cur.length) out.push(cur);
    return out.map((list, i) => ({
      i, from: list[0].k, to: list[list.length - 1].k, ayahs: list, words: list.reduce((a, x) => a + ayToks(x).length, 0),
      p0: paged ? list[0].page : 0, p1: paged ? list[list.length - 1].page : 0,
    }));
  }
  const segKey = (n, seg) => `${n}:${seg.from}-${seg.to}`;
  /** اسم الدرس: صفحاته (وآياته)، أو آياته لنص بلا صفحات */
  const segName = (seg, AR) => {
    const ay = seg.from === seg.to ? `الآية ${AR(seg.from)}` : `الآيات ${AR(seg.from)}–${AR(seg.to)}`;
    if (!seg.p0) return ay;
    return (seg.p0 === seg.p1 ? `الصفحة ${AR(seg.p0)}` : `الصفحات ${AR(seg.p0)}–${AR(seg.p1)}`);
  };
  /**
   * إتقان الدروس بتقسيم سابق (دروس من بضع آيات): تُضمّ إجاباتها إلى الدرس الجديد الذي فيه أول آياتها،
   * فلا يضيع ما تمرّنت عليه ولا يُحسب مرتين في إتقان السورة. تعيد true إن تغيّر شيء.
   */
  function migrate(state, n, segs) {
    const seg = state && state.seg;
    if (!seg || !segs.length) return false;
    const keep = new Set(segs.map((g) => segKey(n, g)));
    let ch = false;
    for (const key of Object.keys(seg)) {
      if (keep.has(key)) continue;
      const m = /^(\d+):(\d+)-(\d+)$/.exec(key);
      if (!m || +m[1] !== +n) continue;
      const from = +m[2];
      const to = segs.find((g) => g.from <= from && from <= g.to) || segs[segs.length - 1];
      const nk = segKey(n, to), old = seg[key];
      const g = (seg[nk] = seg[nk] || { h: [], w: to.words, at: 0 });
      g.h = g.h.concat(old.h || []).slice(-20);
      g.w = to.words; g.at = Math.max(g.at || 0, old.at || 0);
      delete seg[key];
      ch = true;
    }
    return ch;
  }

  /* ================= توليد الأسئلة ================= */
  /** سياق السورة: الكلمات، وما يتلو كل كلمتين (لتجنّب بديل يصلح هو أيضاً) */
  function context(surah) {
    const ay = surah.ayahs.map((a) => ({ k: a.k, g: a.g, text: a.text, t: ayToks(a) }));
    const stream = [];
    ay.forEach((a) => a.t.forEach((x) => stream.push(x.n)));
    const follow = new Map(), around = new Set(), pool = new Map(), count = new Map();
    for (let i = 0; i < stream.length; i++) {
      if (i >= 2) { const k = stream[i - 2] + '|' + stream[i - 1]; if (!follow.has(k)) follow.set(k, new Set()); follow.get(k).add(stream[i]); }
      if (i >= 1 && i < stream.length - 1) around.add(stream[i - 1] + '|' + stream[i] + '|' + stream[i + 1]);
      count.set(stream[i], (count.get(stream[i]) || 0) + 1);
    }
    ay.forEach((a) => a.t.forEach((x) => { if (!pool.has(x.n)) pool.set(x.n, x.disp); }));
    const ayahText = new Map();
    ay.forEach((a) => { const key = a.t.map((x) => x.n).join(' '); ayahText.set(key, (ayahText.get(key) || 0) + 1); });
    return { n: surah.n, name: surah.name, ay, follow, around, pool, count, ayahText };
  }
  /** بدائل خاطئة مقنعة لكلمة: من كلمات السورة، قريبة الطول، ولا تصلح مكانها */
  function distractors(C, r, correct, k, bad) {
    const cand = [];
    for (const [n, disp] of C.pool) {
      if (n === correct || (bad && bad(n)) || n.length < 2) continue;
      if (M.sim(n, correct) >= 0.75) continue; // قريبة جداً: قد تُحسب صحيحة
      const score = -Math.abs(n.length - correct.length) * 0.6 + (n[0] === correct[0] ? 0.8 : 0) + (n.slice(0, 2) === 'ال' && correct.slice(0, 2) === 'ال' ? 0.5 : 0) + r() * 2.2;
      cand.push({ n, disp, score });
    }
    cand.sort((a, b) => b.score - a.score);
    const out = cand.slice(0, k);
    for (const w of COMMON) {
      if (out.length >= k) break;
      const n = M.norm(w);
      if (n !== correct && !(bad && bad(n)) && !out.some((x) => x.n === n) && M.sim(n, correct) < 0.75) out.push({ n, disp: w });
    }
    return out;
  }
  const choicesOf = (r, right, wrong) => shuffle(r, [right, ...wrong]).map((x) => ({ t: x.disp, n: x.n }));
  const ayahIdx = (C, k) => C.ay.findIndex((a) => a.k === k);

  /** أكمل الكلمة التالية */
  function qNext(C, r, a, level) {
    if (a.t.length < 3) return null;
    const j = 1 + Math.floor(r() * (a.t.length - 1));
    const L = [6, 4, 3][level] || 4;
    let before = a.t.slice(Math.max(0, j - L), j).map((x) => x.disp);
    const cut = j - L > 0;
    // في أول الآية نضيف آخر الآية السابقة كي يتّضح السياق
    const i = ayahIdx(C, a.k);
    let prevTail = [];
    if (j < 3 && i > 0) prevTail = C.ay[i - 1].t.slice(-3).map((x) => x.disp);
    const prev2 = (j >= 2 ? a.t[j - 2].n : i > 0 ? C.ay[i - 1].t[C.ay[i - 1].t.length - 1].n : '') + '|' + a.t[j - 1].n;
    const fits = C.follow.get(prev2) || new Set();
    const right = a.t[j];
    const wrong = distractors(C, r, right.n, 3, (n) => fits.has(n));
    if (wrong.length < 2) return null;
    return { type: 'next', key: `next:${a.k}:${j}`, k: a.k, title: 'أكمل الكلمة التالية', prevTail, before, cut, choices: choicesOf(r, right, wrong), answer: right.n, show: right.disp, full: a.text };
  }
  /** الكلمة الناقصة */
  function qMissing(C, r, a) {
    if (a.t.length < 4) return null;
    const idx = [];
    for (let j = 1; j < a.t.length - 1; j++) if (a.t[j].n.length >= 3) idx.push(j);
    if (!idx.length) return null;
    const j = pick(r, idx);
    const lo = Math.max(0, j - 6), hi = Math.min(a.t.length, j + 6);
    const right = a.t[j];
    const wrong = distractors(C, r, right.n, 3, (n) => C.around.has(a.t[j - 1].n + '|' + n + '|' + a.t[j + 1].n));
    if (wrong.length < 2) return null;
    return {
      type: 'missing', key: `missing:${a.k}:${j}`, k: a.k, title: 'اختر الكلمة الناقصة',
      before: a.t.slice(lo, j).map((x) => x.disp), after: a.t.slice(j + 1, hi).map((x) => x.disp), cutL: lo > 0, cutR: hi < a.t.length,
      choices: choicesOf(r, right, wrong), answer: right.n, show: right.disp, full: a.text,
    };
  }
  /** رتّب الكلمات */
  function qArrange(C, r, a, level) {
    const W = [4, 6, 7][level] || 5;
    if (a.t.length < 3) return null;
    let s = 0, e = a.t.length;
    if (a.t.length > W + 1) { s = Math.floor(r() * (a.t.length - W + 1)); e = s + W; }
    const part = a.t.slice(s, e);
    const answer = part.map((x) => x.n);
    if (new Set(answer).size < 2) return null;
    let bank = part.map((x, i) => ({ id: i, t: x.disp, n: x.n }));
    for (let tries = 0; tries < 8; tries++) { bank = shuffle(r, bank); if (bank.map((x) => x.n).join(' ') !== answer.join(' ')) break; }
    return { type: 'arrange', key: `arrange:${a.k}:${s}`, k: a.k, title: 'رتّب الكلمات كما في الآية', lead: a.t.slice(Math.max(0, s - 2), s).map((x) => x.disp), leadCut: s > 2, tailCut: e < a.t.length, bank, answer, show: part.map((x) => x.disp).join(' '), full: a.text };
  }
  /** الآية التالية */
  function qNextAyah(C, r, a, level) {
    const i = ayahIdx(C, a.k);
    if (i < 0 || i >= C.ay.length - 1) return null;
    const keyOf = (x) => x.t.map((y) => y.n).join(' ');
    if (C.ayahText.get(keyOf(a)) > 1) return null; // آية متكرّرة في السورة: ما بعدها يختلف بحسب الموضع
    const P = [8, 6, 5][level] || 6;
    const head = (x) => x.t.slice(0, P);
    const label = (x) => head(x).map((y) => y.disp).join(' ') + (x.t.length > P ? ' …' : '');
    const hkey = (x) => head(x).map((y) => y.n).join(' ');
    const right = C.ay[i + 1];
    const seen = new Set([hkey(right)]);
    const others = shuffle(r, C.ay.filter((x, k) => k !== i && k !== i + 1)).sort((x, y) => (level >= 1 ? Math.abs(ayahIdx(C, x.k) - i) - Math.abs(ayahIdx(C, y.k) - i) : 0));
    const wrong = [];
    for (const x of others) { const h = hkey(x); if (seen.has(h)) continue; seen.add(h); wrong.push(x); if (wrong.length >= 3) break; }
    if (wrong.length < 2) return null;
    const show = a.t.length > 16 ? '… ' + a.t.slice(-12).map((y) => y.disp).join(' ') : a.text;
    const ch = shuffle(r, [right, ...wrong]).map((x) => ({ t: label(x), n: hkey(x), k: x.k }));
    return { type: 'nextAyah', key: `nextAyah:${a.k}`, k: a.k, title: 'ما الآية التالية؟', prompt: show, promptK: a.k, choices: ch, answer: hkey(right), show: right.text, full: right.text };
  }
  /** اقرأ بصوتك: الآية بعد آية معروضة (أو أول السورة) */
  function qRecite(C, r, a) {
    if (a.t.length < 2) return null;
    const i = ayahIdx(C, a.k);
    return { type: 'recite', key: `recite:${a.k}`, k: a.k, g: a.g, title: 'اقرأ الآية من حفظك', prev: i > 0 ? C.ay[i - 1].text : '', prevK: i > 0 ? C.ay[i - 1].k : 0, text: a.text, toks: a.t, answer: a.t.map((x) => x.n), show: a.text, full: a.text };
  }
  const MAKERS = { next: qNext, missing: qMissing, arrange: qArrange, nextAyah: qNextAyah, recite: qRecite };

  /**
   * درس من نحو ١٠ أسئلة على مقطع من السورة. opts: { seed, level (0..2), voice, count }
   * الأسئلة تتدرّج: الاختيار أولاً، ثم الترتيب والآية التالية، ثم القراءة بالصوت.
   */
  function buildLesson(surah, seg, opts) {
    opts = opts || {};
    const r = rng(opts.seed == null ? Date.now() : opts.seed);
    const C = context(surah);
    const level = Math.max(0, Math.min(2, opts.level || 0));
    const count = opts.count || 10;
    let plan = ['next', 'missing', 'arrange', 'next', 'nextAyah', 'missing', 'arrange', 'nextAyah', 'next', 'arrange'];
    if (opts.voice) { plan[4] = 'recite'; plan[9] = 'recite'; }
    plan = plan.slice(0, count);
    const segAy = seg.ayahs.map((x) => C.ay[ayahIdx(C, x.k)]).filter(Boolean);
    // للآية الطويلة جداً في القراءة بالصوت: نفضّل الأقصر
    const order = shuffle(r, segAy);
    const out = [], used = new Set();
    let ai = 0;
    for (const type of plan) {
      let q = null;
      const tries = [type, 'next', 'missing', 'arrange'];
      for (const t of tries) {
        for (let k = 0; k < order.length * 2 && !q; k++) {
          let a = order[(ai + k) % order.length];
          if (t === 'recite') a = segAy.filter((x) => x.t.length <= 30).sort(() => r() - 0.5)[0] || a;
          const cand = MAKERS[t](C, r, a, level);
          if (cand && !used.has(cand.key) && !(t === 'recite' && out.some((x) => x.type === 'recite' && x.k === cand.k))) q = cand;
        }
        if (q) break;
      }
      ai++;
      if (q) { used.add(q.key); q.n = surah.n; out.push(q); }
    }
    return out;
  }

  /** هل الإجابة صحيحة؟ */
  function check(q, ans) {
    if (q.type === 'arrange') return Array.isArray(ans) && ans.length === q.answer.length && ans.every((n, i) => n === q.answer[i]);
    if (q.type === 'recite') return !!ans && ans.total > 0 && ans.ok / ans.total >= 0.75;
    return ans != null && ans === q.answer;
  }

  /* ================= النقاط والمستويات ================= */
  // المستوى التالي يحتاج ١٠٠ نقطة، ثم يزيد ٥٠ في كل مستوى
  const levelBase = (L) => 100 * (L - 1) + 25 * (L - 1) * (L - 2);
  function levelOf(xp) {
    let L = 1;
    while (levelBase(L + 1) <= xp) L++;
    const base = levelBase(L), next = levelBase(L + 1);
    return { level: L, xp, cur: xp - base, need: next - base, pct: Math.round(((xp - base) / (next - base)) * 100) };
  }
  /** نقاط جلسة تسميع: كل خمس كلمات صحيحة نقطة، وكل ثلاث والنص مخفي */
  const sessionXP = (s) => (s && s.kind !== 'quiz' ? Math.round((s.ok || 0) * (s.hidden ? 1 / 3 : 1 / 5)) : 0);
  const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
  /** مجموع النقاط (التمارين + التسميع) ونقاط اليوم */
  function xpTotals(sessions, state) {
    let total = (state && state.xp) || 0, today = 0;
    const tk = dayKey(Date.now());
    if (state && state.days) today += state.days[tk] || 0;
    for (const s of sessions || []) { const x = sessionXP(s); total += x; if (dayKey(s.date) === tk) today += x; }
    return { total, today, ...levelOf(total) };
  }

  /* ================= إتقان السور ومستوى الحفظ ================= */
  /**
   * إتقان كل سورة (٠–١٠٠) من النتائج وحدها:
   *  - التسميع: الدقة × نسبة ما قُرئ من السورة، والنص الظاهر أقل وزناً، والقديم يضعف قليلاً.
   *  - التمارين: دقة آخر الإجابات في كل مقطع × ثقتها، موزونة بحجم المقطع من السورة.
   *  والتمارين وحدها لا تتجاوز ٩٠ (الاختيار أسهل من التسميع).
   */
  function mastery(sessions, state, now) {
    now = now || Date.now();
    const out = {};
    const get = (n) => (out[n] = out[n] || { rec: 0, quiz: 0, score: 0, last: 0, q: 0 });
    for (const s of sessions || []) {
      if (s.kind !== 'quran' || !s.total) continue;
      const cov = Math.min(1, (s.judged || 0) / s.total);
      const age = (now - (s.date || now)) / 86400000;
      const decay = age > 90 ? 0.75 : age > 30 ? 0.88 : 1;
      const v = ((s.accuracy || 0) / 100) * cov * (s.hidden ? 1 : 0.7) * decay;
      const o = get(s.ref);
      o.rec = Math.max(o.rec, v); o.last = Math.max(o.last, s.date || 0);
    }
    const segs = (state && state.seg) || {};
    const sum = {};
    for (const key of Object.keys(segs)) {
      const n = +key.split(':')[0], g = segs[key];
      const h = g.h || [];
      if (!h.length) continue;
      const acc = h.filter(Boolean).length / h.length;
      const conf = Math.min(1, h.length / 6);
      const x = (sum[n] = sum[n] || { w: 0, tot: (state.sw && state.sw[n]) || 0, at: 0, q: 0 });
      x.w += acc * conf * (g.w || 1);
      if (!state.sw || !state.sw[n]) x.tot += g.w || 1;
      x.at = Math.max(x.at, g.at || 0); x.q += h.length;
    }
    for (const n of Object.keys(sum)) {
      const o = get(n), x = sum[n];
      o.quiz = x.tot ? Math.min(1, x.w / x.tot) : 0;
      o.last = Math.max(o.last, x.at); o.q = x.q;
    }
    for (const n of Object.keys(out)) {
      const o = out[n];
      o.score = Math.round(100 * Math.max(o.rec, 0.9 * o.quiz, 0.6 * o.rec + 0.4 * o.quiz));
    }
    return out;
  }
  const memoLabel = (s) => (s >= 85 ? 'محفوظة' : s >= 60 ? 'قيد الإتقان' : s >= 20 ? 'بدأتها' : s > 0 ? 'بداية' : 'لم تبدأ');
  /** مستوى الحفظ العام: الأجزاء المحفوظة تقديراً، والسور المحفوظة، ونسبة كل جزء */
  function summary(mast) {
    const perJuz = new Array(31).fill(0);
    let mem = 0, memorized = 0, started = 0;
    for (const n of Object.keys(mast)) {
      const sc = mast[n].score, i = +n - 1;
      if (i < 0 || i >= 114) continue;
      if (sc > 0) started++;
      if (sc >= 85) memorized++;
      const f = Math.max(0, Math.min(1, (sc - 30) / 60)); // ٣٠ فأقل لا يُحسب، و٩٠ فأكثر كامل
      mem += f * SIZE[i];
      for (const [j, c] of PARTS[i]) perJuz[j] += f * c;
    }
    const fr = perJuz.slice(1).map((v, j) => Math.min(1, v / JUZ_SIZE[j + 1]));
    const juz = fr.reduce((a, b) => a + b, 0); // كل جزء محفوظ يُعدّ جزءاً كاملاً مهما اختلف طوله
    const tiers = [
      [29.5, 'حافظ للقرآن', 'ما شاء الله! تحفظ القرآن كاملاً تقريباً'],
      [15, 'متمكّن', 'تحفظ أكثر من نصف القرآن'],
      [5, 'متقدّم', 'تحفظ عدة أجزاء'],
      [1, 'متوسط', 'تجاوزت الجزء الأول'],
      [0, 'مبتدئ', 'في الطريق إلى أول جزء'],
    ];
    const t = started ? tiers.find((x) => juz >= x[0]) : [0, 'لم يُحدَّد بعد', 'سمّع أو تمرّن ليظهر مستواك'];
    return { juz, pct: (mem / TOTAL) * 100, memorized, started, tier: t[1], desc: t[2], perJuz: fr };
  }
  /** تسجيل إجابة في إحصاء المقطع (آخر ٢٠ إجابة) */
  function record(state, key, ok, words) {
    state.seg = state.seg || {};
    const g = (state.seg[key] = state.seg[key] || { h: [], w: words || 1, at: 0 });
    g.h.push(!!ok); if (g.h.length > 20) g.h.shift();
    g.w = words || g.w; g.at = Date.now();
    return g;
  }
  const segScore = (state, key) => { const g = state && state.seg && state.seg[key]; if (!g || !g.h.length) return 0; return Math.round((100 * g.h.filter(Boolean).length / g.h.length) * Math.min(1, g.h.length / 6)); };
  const levelFor = (score) => (score >= 75 ? 2 : score >= 40 ? 1 : 0);

  const api = { segments, segKey, segName, migrate, SEG_PAGES, context, buildLesson, check, levelOf, levelBase, xpTotals, sessionXP, mastery, summary, memoLabel, record, segScore, levelFor, rng, PARTS, SIZE, TOTAL, JUZ_SIZE, dayKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Quiz = Object.assign(root.Quiz || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);

/* =====================================================================
 * الواجهة: قسم «تمرّن»، وشاشة الدرس، ونتيجته، ومستوى الحفظ في «تقدّمي»
 * ===================================================================== */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  const Q = root.Quiz;
  let A = null; // أدوات التطبيق (app.js)
  const ST = () => Object.assign({ xp: 0, days: {}, seg: {}, sw: {}, last: [] }, A.store.get('quiz', null) || {});
  const saveST = (s) => A.store.set('quiz', s);
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const ico = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  const PRAISE = ['أحسنت!', 'ممتاز!', 'بارك الله فيك!', 'رائع!', 'إجابة صحيحة!', 'أصبت!'];

  let MAST = {}, SUMM = null;
  async function refresh() {
    const ss = await A.sessions();
    const st = ST();
    MAST = Q.mastery(ss, st);
    SUMM = Q.summary(MAST);
    return { ss, st, xp: Q.xpTotals(ss, st) };
  }
  const scoreOf = (n) => (MAST[n] ? MAST[n].score : 0);
  const name = (n) => { const s = A.surahs().find((x) => x.n === +n); return s ? A.shortName(s.name) : 'سورة ' + A.AR(n); };
  const juzAr = (j) => (j < 0.05 ? 'أقل من عُشر جزء' : `${A.AR(j >= 10 ? Math.round(j) : (Math.round(j * 10) / 10).toString().replace('.', '٫'))} ${j >= 3 && j < 11 ? 'أجزاء' : 'جزء'}`);
  function streakOf(ss) {
    const days = new Set(ss.map((s) => Q.dayKey(s.date)));
    let n = 0;
    const d = new Date();
    if (!days.has(Q.dayKey(d))) d.setDate(d.getDate() - 1);
    while (days.has(Q.dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  const daysAr = (n) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n <= 10 ? `${A.AR(n)} أيام` : `${A.AR(n)} يوماً`);
  const bar = (pct, cls) => `<div class="mbar ${cls || ''}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`;
  const tone = (s) => (s >= 85 ? 'm4' : s >= 60 ? 'm3' : s >= 20 ? 'm2' : s > 0 ? 'm1' : 'm0');

  /* ---------- قسم «تمرّن» ---------- */
  async function renderTab() {
    const { ss, xp } = await refresh();
    const streak = streakOf(ss);
    $('#qz-hero').innerHTML = `<div class="xpcard">
        <div class="lvl"><span>المستوى</span><b>${A.AR(xp.level)}</b></div>
        <div class="xpw"><div class="xpline"><b>${A.AR(xp.total)} نقطة</b><span>${A.AR(xp.cur)} / ${A.AR(xp.need)} إلى المستوى ${A.AR(xp.level + 1)}</span></div>
          <div class="xpbar"><i style="width:${xp.pct}%"></i></div>
          <div class="xpmeta"><span>${ico('i-flame')}${streak ? daysAr(streak) + ' متتالية' : 'ابدأ سلسلتك اليوم'}</span><span>${ico('i-bolt')}اليوم ${A.AR(xp.today)} نقطة</span></div></div></div>
      <button class="btn wide qz-quick" type="button" data-qz="quick">${ico('i-bolt')}تمرين سريع</button>`;
    const recent = Object.keys(MAST).filter((n) => MAST[n].last).sort((a, b) => MAST[b].last - MAST[a].last).slice(0, 5);
    const S = SUMM;
    $('#qz-body').innerHTML = `
      <div class="lvlcard" data-qz="level">
        <div class="lv-top"><span class="lv-badge ${S.juz >= 1 ? 'on' : ''}">${ico('i-star8')}</span><div><small>مستوى حفظك</small><b>${A.esc(S.tier)}</b></div><span class="lv-go">التفاصيل</span></div>
        <p>${S.started ? `محفوظك التقديري <b>${juzAr(S.juz)}</b> من ٣٠ · ${A.AR(S.memorized)} سورة محفوظة` : 'يُحدَّد مستواك من نتائجك: سمّع أو تمرّن على السور التي تحفظها.'}</p>
        ${bar(S.juz / 30 * 100, 'gold')}
      </div>
      ${recent.length ? `<h2 class="sec">تابع تمارينك</h2><ul class="qzlist">${recent.map(row).join('')}</ul>` : ''}
      <h2 class="sec">اختر سورة</h2>
      <div class="search"><svg><use href="#i-search"/></svg><input id="qz-q" type="search" placeholder="ابحث باسم السورة أو رقمها" autocomplete="off"></div>
      <ul class="qzlist" id="qz-all"></ul>`;
    renderAll();
    $('#qz-q').oninput = renderAll;
  }
  function row(n) {
    n = +n;
    const s = scoreOf(n);
    return `<li><button class="qrow" type="button" data-qs="${n}"><span class="qnum ${tone(s)}">${A.AR(n)}</span>
      <div class="qmid"><b>${A.esc(name(n))}</b>${bar(s)}</div><span class="qpct">${s ? A.AR(s) + '٪' : ''}<small>${Q.memoLabel(s)}</small></span></button></li>`;
  }
  function renderAll() {
    const raw = ($('#qz-q') && $('#qz-q').value.trim()) || '';
    const q = A.M.norm(raw), qn = raw.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
    const list = A.surahs().filter((s) => !q || String(s.n) === qn || A.M.norm(s.name).includes(q) || A.M.norm(s.en || '').includes(q));
    // المقترح أولاً: جزء عمّ من آخره، ثم بقية السور
    const ord = q ? list : [...list.filter((s) => s.n === 1), ...list.filter((s) => s.n >= 78).sort((a, b) => b.n - a.n), ...list.filter((s) => s.n > 1 && s.n < 78)];
    $('#qz-all').innerHTML = ord.length ? ord.map((s) => row(s.n)).join('') : '<li class="empty">لا توجد سورة بهذا الاسم</li>';
  }

  /** اختيار المقطع: نافذة بمقاطع السورة وإتقان كلٍّ منها */
  async function surahSheet(n) {
    n = +n;
    let s;
    try { s = await A.getSurah(n); } catch (e) { A.toast(navigator.onLine ? 'تعذّر تحميل السورة.' : 'هذه السورة لم تُحفظ على جهازك بعد. اتصل بالإنترنت مرة.', 4000); return; }
    const segs = Q.segments(s.ayahs), st = ST();
    if (Q.migrate(st, n, segs)) { saveST(st); await refresh(); }
    if (!Object.keys(MAST).length) await refresh();
    const sc = scoreOf(n), m = MAST[n] || {};
    const rec = segs.findIndex((g) => Q.segScore(st, Q.segKey(n, g)) < 75);
    const ev = [];
    if (m.rec) ev.push(`التسميع: ${A.AR(Math.round(m.rec * 100))}٪`);
    if (m.q) ev.push(`التمارين: ${m.q === 1 ? 'إجابة واحدة' : m.q === 2 ? 'إجابتان' : m.q <= 10 ? A.AR(m.q) + ' إجابات' : A.AR(m.q) + ' إجابة'}`);
    A.openSheet(`<h3>${A.esc(name(n))}</h3>
      <div class="qz-sh"><span class="qnum big ${tone(sc)}">${A.AR(sc)}٪</span><div><b>${Q.memoLabel(sc)}</b><small>${ev.length ? ev.join(' · ') : 'لا نتائج بعد: ابدأ بالتمرين أو التسميع'}</small></div></div>
      ${segs.length > 1 ? `<p class="note">السورة مقسّمة إلى ${A.AR(segs.length)} دروس${segs[0].p0 ? `، في كل درس ${A.AR(Q.SEG_PAGES)} صفحات من المصحف` : ''}. ابدأ بالمقترح، أو اختر ما تريد.</p>` : ''}
      <ul class="seglist">${segs.map((g, i) => { const v = Q.segScore(st, Q.segKey(n, g)); return `<li><button type="button" data-seg="${i}" class="${i === (rec < 0 ? 0 : rec) ? 'rec' : ''}"><span>${segs.length > 1 ? Q.segName(g, A.AR) : 'السورة كاملة'}${i === (rec < 0 ? 0 : rec) ? '<em>المقترح</em>' : ''}${segs.length > 1 && g.p0 ? `<small>الآيات ${A.AR(g.from)}–${A.AR(g.to)}</small>` : ''}</span>${bar(v)}<b>${v ? A.AR(v) + '٪' : 'ابدأ'}</b></button></li>`; }).join('')}</ul>
      <div class="row"><button class="btn ghost" type="button" id="qs-read">${ico('i-mic')}سمّعها كاملة</button></div>`);
    $$('#sheet [data-seg]').forEach((b) => { b.onclick = () => { A.closeSheet(); start(n, +b.dataset.seg); }; });
    $('#qs-read').onclick = () => { A.closeSheet(); A.openSurah(n); };
  }

  /** تمرين سريع: أضعف مقطع تمرّنت عليه أو سمّعته مؤخراً، وإلا فالفاتحة ثم قصار السور */
  async function quick() {
    await refresh();
    const st = ST();
    const active = Object.keys(MAST).map(Number).filter((n) => MAST[n].score < 90).sort((a, b) => MAST[b].last - MAST[a].last).slice(0, 6);
    let n = active.length ? active.sort((a, b) => MAST[a].score - MAST[b].score)[0] : 0;
    if (!n) {
      const order = [1, 114, 113, 112, 111, 110, 109, 108, 107, 106, 105, 104, 103, 102, 101, 100, 99, 98, 97, 96, 95, 94, 93];
      n = order.find((x) => scoreOf(x) < 85) || 1;
    }
    let s;
    try { s = await A.getSurah(n); } catch (e) { A.toast('تعذّر تحميل السورة. تحقّق من اتصالك.'); return; }
    const segs = Q.segments(s.ayahs);
    if (Q.migrate(st, n, segs)) saveST(st);
    const i = segs.map((g, k) => [k, Q.segScore(st, Q.segKey(n, g))]).sort((a, b) => a[1] - b[1])[0][0];
    start(n, i, s);
  }

  /* ---------- الدرس ---------- */
  let L = null; // حالة الدرس الجاري
  const voiceMuted = () => (A.store.get('qzNoVoice', 0) || 0) > Date.now();
  async function start(n, segIndex, s) {
    if (A.needAccount()) { A.trialGate(); return; }
    try { s = s || await A.getSurah(n); } catch (e) { A.toast('تعذّر تحميل السورة. تحقّق من اتصالك.'); return; }
    const segs = Q.segments(s.ayahs);
    const seg = segs[Math.max(0, Math.min(segs.length - 1, segIndex || 0))];
    const st = ST(), key = Q.segKey(n, seg);
    if (Q.migrate(st, n, segs)) saveST(st);
    const before = Q.segScore(st, key);
    const qs = Q.buildLesson(s, seg, { level: Q.levelFor(before), voice: A.canVoice() && !voiceMuted() });
    if (!qs.length) { A.toast('تعذّر توليد أسئلة لهذا المقطع'); return; }
    const total = s.ayahs.reduce((a, x) => a + (x.plain ? A.M.tokenizePair(x.text, x.plain) : A.M.tokenize(x.text)).length, 0);
    L = { n, s, segs, seg, key, before, total, queue: qs.slice(), initial: qs.length, solved: 0, first: new Map(), tries: new Map(), xp: 0, wrong: [], t0: Date.now(), combo: 0, best: 0, q: null, answer: null, checked: false, done: false };
    $('#quiz').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#qz-title').textContent = name(n) + (segs.length > 1 ? (seg.p0 ? ` · ص ${A.AR(seg.p0)}${seg.p1 !== seg.p0 ? '–' + A.AR(seg.p1) : ''}` : ` · ${A.AR(seg.from)}–${A.AR(seg.to)}`) : '');
    A.pushNav();
    next();
    if (root.Guide) root.Guide.tips('quiz');
  }
  function progress() {
    $('#qz-prog').style.width = Math.round((L.solved / L.initial) * 100) + '%';
    $('#qz-xp').innerHTML = `${ico('i-bolt')}${A.AR(L.xp)}`;
    const c = $('#qz-combo');
    c.hidden = L.combo < 3;
    c.textContent = `${A.AR(L.combo)} متتالية`;
  }
  function next() {
    stopVoice();
    if (!L.queue.length) { finish(); return; }
    L.q = L.queue.shift(); L.answer = null; L.checked = false;
    const q = L.q;
    const ref = `<p class="qz-ref">${A.esc(name(L.n))} · الآية ${A.AR(q.k)}</p>`;
    let html = `<p class="qz-type">${A.esc(q.title)}</p>`;
    const W = (arr) => arr.map((w) => `<span class="qw">${A.esc(w)}</span>`).join(' ');
    if (q.type === 'next') {
      html += ref + `<div class="qz-card quran">${q.prevTail.length ? `<span class="qz-faint">${W(q.prevTail)} <span class="am">${A.AR(q.k - 1)}</span></span> ` : ''}${q.cut ? '… ' : ''}${W(q.before)} <span class="qz-blank" id="qz-slot">؟</span></div>`;
      html += choicesHTML(q, 'words');
    } else if (q.type === 'missing') {
      html += ref + `<div class="qz-card quran">${q.cutL ? '… ' : ''}${W(q.before)} <span class="qz-blank" id="qz-slot">؟</span> ${W(q.after)}${q.cutR ? ' …' : ''}</div>`;
      html += choicesHTML(q, 'words');
    } else if (q.type === 'arrange') {
      html += ref + `<div class="qz-card quran arr">${q.lead.length ? `<span class="qz-faint">${q.leadCut ? '… ' : ''}${W(q.lead)}</span>` : ''}<div class="qz-slots" id="qz-slots" aria-label="ترتيبك"></div>${q.tailCut ? '<span class="qz-faint">…</span>' : ''}</div>
        <div class="qz-bank quran" id="qz-bank">${q.bank.map((b) => `<button type="button" class="chipw" data-b="${b.id}">${A.esc(b.t)}</button>`).join('')}</div>`;
    } else if (q.type === 'nextAyah') {
      html += `<p class="qz-ref">${A.esc(name(L.n))} · بعد الآية ${A.AR(q.promptK)}</p><div class="qz-card quran">${A.esc(q.prompt)} <span class="am">${A.AR(q.promptK)}</span></div>`;
      html += choicesHTML(q, 'ayahs');
    } else if (q.type === 'recite') {
      html += `<p class="qz-ref">${A.esc(name(L.n))} · ${q.prevK ? `الآية التي بعد ${A.AR(q.prevK)}` : 'أول آية في السورة'}</p>
        ${q.prev ? `<div class="qz-card quran qz-prev">${A.esc(q.prev)} <span class="am">${A.AR(q.prevK)}</span></div>` : ''}
        <div class="qz-card quran veil qz-rec" id="qz-words">${q.toks.map((t, i) => `<span class="w s-p" data-i="${i}">${A.esc(t.disp)}</span>`).join(' ')}</div>
        <div class="qz-microw"><button type="button" class="qz-mic" id="qz-mic" aria-label="ابدأ القراءة">${ico('i-mic')}</button><p class="qz-heard" id="qz-heard">اضغط الميكروفون واقرأ الآية من حفظك</p></div>
        <button type="button" class="linkbtn qz-novoice" id="qz-novoice">لا أستطيع القراءة بصوت الآن</button>`;
    }
    $('#qz-main').innerHTML = `<div class="qz-q">${html}</div>`;
    $('#qz-main').scrollTop = 0;
    foot();
    progress();
    bindQuestion();
  }
  function choicesHTML(q, kind) {
    return `<div class="qz-choices ${kind}">${q.choices.map((c, i) => `<button type="button" class="qc ${kind === 'words' ? 'quran' : 'quran small'}" data-c="${i}">${A.esc(c.t)}</button>`).join('')}</div>`;
  }
  function foot(state) {
    const f = $('#qz-foot');
    f.className = 'qz-foot' + (state ? ' ' + state.cls : '');
    if (!state) {
      f.innerHTML = `<button class="btn primary wide" type="button" id="qz-check" disabled>تحقّق</button>`;
      $('#qz-check').onclick = checkNow;
      return;
    }
    f.innerHTML = `<div class="qz-fb"><span class="qz-fbic">${ico(state.ok ? 'i-check' : 'i-x')}</span><div><b>${state.title}</b>${state.body ? `<p>${state.body}</p>` : ''}</div></div>
      <button class="btn ${state.ok ? 'okb' : 'badb'} wide" type="button" id="qz-next">متابعة</button>`;
    $('#qz-next').onclick = next;
    $('#qz-next').focus({ preventScroll: true });
  }
  const ready = (v) => { const b = $('#qz-check'); if (b) b.disabled = !v; };
  function bindQuestion() {
    const q = L.q;
    if (q.choices) {
      $$('#qz-main [data-c]').forEach((b) => {
        b.onclick = () => {
          if (L.checked) return;
          $$('#qz-main [data-c]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          L.answer = q.choices[+b.dataset.c].n;
          const slot = $('#qz-slot');
          if (slot && q.type !== 'nextAyah') { slot.textContent = q.choices[+b.dataset.c].t; slot.classList.add('filled'); }
          ready(true);
          tap();
        };
      });
    } else if (q.type === 'arrange') {
      const placed = [];
      const draw = () => {
        $('#qz-slots').innerHTML = placed.length ? placed.map((id) => `<button type="button" class="chipw in" data-p="${id}">${A.esc(q.bank.find((b) => b.id === id).t)}</button>`).join('') : '<span class="qz-ph">اضغط الكلمات بالترتيب</span>';
        $$('#qz-bank [data-b]').forEach((b) => b.classList.toggle('used', placed.includes(+b.dataset.b)));
        $$('#qz-slots [data-p]').forEach((b) => { b.onclick = () => { if (L.checked) return; placed.splice(placed.indexOf(+b.dataset.p), 1); draw(); }; });
        L.answer = placed.map((id) => q.bank.find((b) => b.id === id).n);
        ready(placed.length === q.bank.length);
      };
      $$('#qz-bank [data-b]').forEach((b) => { b.onclick = () => { if (L.checked || placed.includes(+b.dataset.b)) return; placed.push(+b.dataset.b); tap(); draw(); }; });
      draw();
    } else if (q.type === 'recite') {
      $('#qz-mic').onclick = () => (L.voice && L.voice.listener ? stopVoice(true) : startVoice());
      $('#qz-novoice').onclick = () => {
        stopVoice();
        A.store.set('qzNoVoice', Date.now() + 15 * 60000);
        L.queue = L.queue.filter((x) => x.type !== 'recite');
        L.initial = Math.max(1, L.initial - 1 - L.queue.filter((x) => x.type === 'recite').length);
        A.toast('لن نطلب القراءة بصوت مدة ربع ساعة');
        next();
      };
    }
  }

  /* ---------- سؤال «اقرأ بصوتك» ---------- */
  function startVoice() {
    const q = L.q;
    if (A.needsConsent()) { A.askModelDownload(startVoice); return; }
    if (!L.voice) {
      const sess = new A.M.Session(q.toks, { strictness: A.effStrict(), uthmani: true });
      L.voice = { sess, listener: null };
    }
    const V = L.voice, sess = V.sess;
    const paint = (i) => { const el = $(`#qz-words [data-i="${i}"]`); if (el) el.className = 'w s-' + sess.state[i] + (i === sess.pos ? ' cur' : ''); };
    const heard = (t) => { const h = $('#qz-heard'); if (h) h.textContent = t; };
    const L0 = A.makeListener({
      onFinal: (text) => {
        if (!L || L.q !== q || !text) return;
        const res = typeof text === 'object' ? sess.apply(text) : sess.feed(text);
        res.changed.forEach(paint); q.toks.forEach((_, i) => paint(i));
        heard(typeof text === 'object' ? text.text || '' : text);
        if (sess.stats().judged) ready(true);
        if (sess.done) { stopVoice(); setTimeout(() => { if (L && L.q === q && !L.checked) checkNow(); }, 400); }
      },
      onPartial: (text) => { if (L && L.q === q && text) heard(typeof text === 'object' ? text.text || '…' : text); },
      onError: (code, detail) => { stopVoice(); A.micError(code, detail); },
      context: () => ({ words: q.toks, ayahs: [{ start: 0, k: q.k, g: q.g }], surah: L ? +L.n : 0, sess, pos: sess.pos, strict: A.effStrict(), stop: false, harakat: !!(A.harakat && A.harakat()) }),
      choose: (alts) => sess.bestOf(alts),
      onState: (stt) => { const b = $('#qz-mic'); if (b) b.classList.toggle('on', stt === 'listening' || stt === 'loading'); if (stt === 'loading') heard('لحظة… أجهّز التعرّف'); else if (stt === 'listening' && !sess.stats().judged) heard('أستمع إليك…'); },
      onStatus: (t) => { if (t) heard(t); },
    });
    if (!L0) { A.toast('التعرّف على الصوت غير متاح هنا'); return; }
    V.listener = L0;
    L0.start();
  }
  function stopVoice() {
    if (!L || !L.voice || !L.voice.listener) return Promise.resolve();
    const x = L.voice.listener; L.voice.listener = null;
    const b = $('#qz-mic'); if (b) b.classList.remove('on');
    return Promise.resolve(x.stop());
  }

  /* ---------- التحقّق ---------- */
  async function checkNow() {
    if (!L || L.checked) return;
    const q = L.q;
    let ans = L.answer;
    if (q.type === 'recite') {
      await stopVoice();
      const st = L.voice ? L.voice.sess.stats() : { ok: 0 };
      ans = { ok: st.ok, total: q.toks.length };
      $$('#qz-words .w').forEach((el) => { if (el.classList.contains('s-p')) el.className = 'w s-err'; });
      $('#qz-words').classList.remove('veil');
      L.voice = null;
    }
    const ok = Q.check(q, ans);
    L.checked = true;
    $$('#qz-main [data-c]').forEach((b) => { const c = q.choices[+b.dataset.c]; b.disabled = true; if (c.n === q.answer) b.classList.add('right'); else if (b.getAttribute('aria-pressed') === 'true') b.classList.add('wrong'); });
    $$('#qz-bank [data-b], #qz-slots [data-p]').forEach((b) => { b.disabled = true; });
    if (q.type === 'arrange') $('#qz-slots').classList.add(ok ? 'right' : 'wrong');
    const firstTime = !L.first.has(q.key);
    if (firstTime) L.first.set(q.key, ok);
    const tries = (L.tries.get(q.key) || 0) + 1;
    L.tries.set(q.key, tries);
    if (ok) {
      const gain = firstTime ? (q.type === 'recite' ? 15 : 10) : 5;
      L.xp += gain; L.solved++; L.combo++; L.best = Math.max(L.best, L.combo);
      sound(true);
      const extra = q.type === 'recite' ? `قرأت ${A.AR(ans.ok)} من ${A.AR(ans.total)} كلمة صحيحة` : '';
      foot({ ok: true, cls: 'ok', title: `${PRAISE[Math.floor(Math.random() * PRAISE.length)]} <span class="qz-gain">+${A.AR(gain)}</span>`, body: extra });
    } else {
      L.combo = 0;
      sound(false); A.buzz(80);
      if (firstTime) L.wrong.push(q);
      if (tries < 3) L.queue.push(Object.assign({}, q, q.bank ? { bank: shuffleBank(q.bank) } : {}, q.choices ? { choices: q.choices.slice().sort(() => Math.random() - 0.5) } : {}));
      else L.solved++; // ثلاث محاولات: نمضي ولا نعلّقه
      const pre = q.type === 'recite' ? `قرأت ${A.AR(ans.ok)} من ${A.AR(ans.total)} كلمة صحيحة. ` : '';
      foot({ ok: false, cls: 'bad', title: q.type === 'recite' ? 'تحتاج إلى مراجعة' : 'ليست صحيحة', body: `${pre}الصواب: <span class="quran">${A.esc(q.show)}</span>${tries < 3 ? '<br><small>سيعود هذا السؤال في آخر الدرس</small>' : ''}` });
    }
    progress();
  }
  const shuffleBank = (bank) => bank.slice().sort(() => Math.random() - 0.5);

  /* ---------- نهاية الدرس ---------- */
  async function finish() {
    stopVoice();
    L.done = true;
    const firstOk = [...L.first.values()].filter(Boolean).length;
    const acc = L.first.size ? Math.round((firstOk / L.first.size) * 100) : 0;
    const perfect = L.wrong.length === 0;
    const bonus = 5 + (perfect ? 10 : 0);
    L.xp += bonus;
    const before = await refresh();
    const st = ST();
    for (const [, ok] of L.first) Q.record(st, L.key, ok, L.seg.words);
    st.xp = (st.xp || 0) + L.xp;
    const dk = Q.dayKey(Date.now());
    st.days = st.days || {};
    st.days[dk] = (st.days[dk] || 0) + L.xp;
    for (const k of Object.keys(st.days)) if (Date.now() - parseDay(k) > 40 * 86400000) delete st.days[k];
    st.sw = st.sw || {}; st.sw[L.n] = L.total;
    st.last = [{ at: Date.now(), n: L.n, key: L.key, acc, xp: L.xp }, ...(st.last || [])].slice(0, 50);
    saveST(st);
    const dur = Math.round((Date.now() - L.t0) / 1000);
    await A.saveQuiz({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: 'quiz', ref: L.n, title: `تمرين: سورة ${name(L.n)}${L.segs.length > 1 ? ` (${Q.segName(L.seg, A.AR)})` : ''}`, date: Date.now(), ok: 0, err: 0, hint: 0, skip: 0, judged: 0, total: 0, accuracy: acc, hidden: false, dur, qn: L.first.size, qok: firstOk, xp: L.xp });
    const after = await refresh();
    const up = after.xp.level > before.xp.level;
    const segAfter = Q.segScore(st, L.key);
    $('#qz-prog').style.width = '100%';
    $('#qz-main').innerHTML = `<div class="qz-end">
      <div class="qz-trophy ${perfect ? 'gold' : ''}">${ico(perfect ? 'i-star8' : 'i-check')}</div>
      <h2>${perfect ? 'درس بلا أخطاء!' : 'أتممت التمرين!'}</h2>
      <p class="qz-sub">${A.esc(name(L.n))}${L.segs.length > 1 ? ` · ${Q.segName(L.seg, A.AR)}` : ''}</p>
      <div class="qz-endstats"><div class="xp"><b>+${A.AR(L.xp)}</b><span>نقطة</span></div><div><b>${A.AR(acc)}٪</b><span>من أول محاولة</span></div><div><b>${A.AR(Math.floor(dur / 60))}:${A.AR(String(dur % 60).padStart(2, '0'))}</b><span>المدة</span></div></div>
      ${up ? `<div class="qz-up">${ico('i-star8')}ارتقيت إلى المستوى ${A.AR(after.xp.level)}!</div>` : ''}
      <div class="qz-lv"><div class="xpline"><b>المستوى ${A.AR(after.xp.level)}</b><span>${A.AR(after.xp.cur)} / ${A.AR(after.xp.need)}</span></div><div class="xpbar"><i id="qz-lvbar" style="width:${up ? 0 : before.xp.pct}%"></i></div></div>
      <div class="qz-mast"><span>إتقان هذا الدرس</span><b>${A.AR(L.before)}٪ ← ${A.AR(segAfter)}٪</b></div>
      ${L.best >= 3 ? `<p class="note center">أطول سلسلة إجابات صحيحة: ${A.AR(L.best)}</p>` : ''}
      ${L.wrong.length ? `<h3>راجع ما أخطأت فيه</h3><ul class="qz-review">${L.wrong.map((q) => `<li><small>${A.esc(q.title)} · الآية ${A.AR(q.k)}</small><span class="quran">${A.esc(q.show)}</span></li>`).join('')}</ul>` : ''}
    </div>`;
    requestAnimationFrame(() => setTimeout(() => { const b = $('#qz-lvbar'); if (b) b.style.width = after.xp.pct + '%'; }, 250));
    const nextSeg = segAfter >= 75 && L.seg.i < L.segs.length - 1 ? L.seg.i + 1 : L.seg.i;
    const f = $('#qz-foot');
    f.className = 'qz-foot';
    f.innerHTML = `<div class="row"><button class="btn ghost" type="button" id="qz-again">${ico('i-redo')}${nextSeg !== L.seg.i ? 'الدرس التالي' : 'تمرين آخر'}</button><button class="btn primary" type="button" id="qz-done">تم</button></div>`;
    const n = L.n, s = L.s;
    $('#qz-again').onclick = () => { close(true); start(n, nextSeg, s); };
    $('#qz-done').onclick = () => A.navBack();
    sound(true, true);
    if (perfect || up) celebrate();
  }
  const parseDay = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m, d).getTime(); };

  /* ---------- الإغلاق ---------- */
  function close(silent) {
    stopVoice();
    $('#quiz').hidden = true;
    $('#qz-main').innerHTML = '';
    if (!silent) document.body.style.overflow = '';
    L = null;
    if (!$('#tab-quiz').hidden) renderTab();
  }
  /** زر الرجوع أو الإغلاق: في منتصف الدرس نسأل أولاً */
  function requestClose() {
    if (!L || L.done || (L.solved === 0 && !L.first.size)) { close(); return; }
    A.openSheet(`<h3>إنهاء التمرين الآن؟</h3><p>لن تُحسب نقاط هذا الدرس إن خرجت قبل إتمامه.</p>
      <div class="row"><button class="btn primary" type="button" id="qx-stay">تابع التمرين</button><button class="btn ghost" type="button" id="qx-quit">إنهاء</button></div>`);
    $('#qx-stay').onclick = () => { A.closeSheet(); A.pushNav(); };
    $('#qx-quit').onclick = () => { A.closeSheet(); close(); };
  }
  const isOpen = () => !$('#quiz').hidden;

  /* ---------- أصوات ولمسات ---------- */
  let ac = null;
  function tone2(freqs, dur, vol) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = ac || new AC();
      if (ac.state === 'suspended') ac.resume();
      let t = ac.currentTime;
      for (const f of freqs) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
        t += dur * 0.75;
      }
    } catch (e) { /* ignore */ }
  }
  const sound = (ok, end) => (A.settings().errAlert === 'vib' ? null : end ? tone2([523, 659, 784, 1047], 0.16, 0.09) : ok ? tone2([660, 880], 0.12, 0.08) : tone2([300, 220], 0.16, 0.08));
  const tap = () => A.buzz(8);
  function celebrate() {
    const box = document.createElement('div');
    box.className = 'confetti';
    const colors = ['var(--gold)', 'var(--ok)', 'var(--primary)', '#e8a33c', '#7fc8a9'];
    box.innerHTML = Array.from({ length: 36 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${colors[i % colors.length]};animation-delay:${(i % 9) * 0.07}s;transform:rotate(${i * 23}deg)"></i>`).join('');
    $('#quiz').appendChild(box);
    setTimeout(() => box.remove(), 2600);
  }

  /* ---------- مستوى الحفظ في «تقدّمي» ---------- */
  async function progressHTML() {
    const { xp } = await refresh();
    const S = SUMM;
    const cells = [];
    for (let n = 1; n <= 114; n++) { const s = scoreOf(n); cells.push(`<button type="button" class="mc ${tone(s)}" data-mc="${n}" title="${A.esc(name(n))} · ${A.AR(s)}٪" aria-label="${A.esc(name(n))} ${A.AR(s)}٪">${A.AR(n)}</button>`); }
    return `<div class="lvlcard big">
        <div class="lv-top"><span class="lv-badge ${S.juz >= 1 ? 'on' : ''}">${ico('i-star8')}</span><div><small>مستوى حفظك</small><b>${A.esc(S.tier)}</b></div>
          <div class="lv-xp"><small>المستوى</small><b>${A.AR(xp.level)}</b></div></div>
        <p>${S.started ? `${A.esc(S.desc)}. محفوظك التقديري <b>${juzAr(S.juz)}</b> من ٣٠، و<b>${A.AR(S.memorized)}</b> سورة محفوظة من ${A.AR(S.started)} بدأتها.` : 'يُحدَّد مستواك من نتائجك وحدها: كلما سمّعت سورة والنص مخفي أو تمرّنت عليها ظهر هنا ما تحفظه.'}</p>
        <div class="juzbars" aria-label="الأجزاء">${S.perJuz.map((v, j) => `<span title="الجزء ${A.AR(j + 1)}: ${A.AR(Math.round(v * 100))}٪"><i style="height:${Math.max(4, Math.round(v * 100))}%" class="${v >= 0.85 ? 'full' : ''}"></i></span>`).join('')}</div>
        <div class="juzlbl"><span>الجزء ١</span><span>الجزء ٣٠</span></div>
      </div>
      <h2 class="sec">خريطة السور</h2>
      <div class="mgrid" id="mgrid">${cells.join('')}</div>
      <div class="mlegend"><span><i class="m4"></i>محفوظة</span><span><i class="m3"></i>قيد الإتقان</span><span><i class="m2"></i>بدأتها</span><span><i class="m0"></i>لم تبدأ</span></div>`;
  }
  function bindProgress(box) {
    $$('[data-mc]', box).forEach((b) => { b.onclick = () => surahSheet(+b.dataset.mc); });
  }

  /* ---------- الربط ---------- */
  function bind() {
    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-qz], [data-qs]');
      if (!t) return;
      if (t.dataset.qs) { surahSheet(+t.dataset.qs); return; }
      if (t.dataset.qz === 'quick') quick();
      else if (t.dataset.qz === 'level') A.goTab('progress');
    });
    $('#qz-close').onclick = () => A.navBack();
    document.addEventListener('keydown', (e) => {
      if (!isOpen() || !L || $('#sheet').hidden === false) return;
      if (e.key === 'Enter') { const b = $('#qz-next') || $('#qz-check'); if (b && !b.disabled) { e.preventDefault(); b.click(); } }
      else if (/^[1-4]$/.test(e.key) && L.q && L.q.choices && !L.checked) { const b = $(`#qz-main [data-c="${+e.key - 1}"]`); if (b) b.click(); }
    });
  }

  Object.assign(Q, {
    init(api) { A = api; bind(); },
    renderTab, start, quick, surahSheet, progressHTML, bindProgress, requestClose, isOpen, refresh,
    masteryMap: () => MAST,
    current: () => (L ? L.q : null), // للاختبارات
  });
})(typeof window !== 'undefined' ? window : globalThis);
