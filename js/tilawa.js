/*
 * tilawa.js — محرّك «تِلاوة» (Tilawa v2) في التطبيق، إلى جانب «المعلّم»
 *  - Engine: يدير js/tilawa-worker.js (التحميل، الجلسات، الحفظ للعمل دون إنترنت)
 *  - Adapter: يحوّل أحداث «تلاوة» (الموضع، والأخطاء) إلى حكم على كلمات القارئ بالصيغة التي يفهمها matcher.js
 *  - Listener: بالواجهة نفسها التي يستعملها التطبيق مع بقية المحرّكات: start() / stop() / onFinal / onPartial / onState / onError
 * «تلاوة» يتتبّع القراءة صوتاً صوتاً أثناءها (لا ينتظر الوقفة)، ويحكم بنفسه على الخطأ حين يبدأ القارئ الكلمة التالية.
 */
(function (root) {
  'use strict';
  const RATE = 16000;
  const CACHE = 'tilawa-models';
  const ASSETS = 'https://tilawa.dev/v2/';
  // أحجام النموذجين (MODEL_REGISTRY في @tilawa/core 2.1.0) ومفتاح كلٍّ منهما في ذاكرة «تلاوة»
  const TIERS = {
    lite: { key: 'tilawa-v2-lite-c16-l128-int8@1/model.onnx', bytes: 24684101 },
    full: { key: 'tilawa-v2-full-c16-l128-int8@1/model.onnx', bytes: 67805289 },
  };
  const REF_KEY = 'reference/ref-v3.json';
  const AR = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  const fmtMB = (b) => AR(Math.max(1, Math.round(b / 1048576)));
  const err = (code, m) => Object.assign(new Error(m || code), { code });

  /* ---------- ما سُمع: رموز «تلاوة» الصوتية إلى كتابة عربية تقريبية ---------- */
  const VOW = { a: 'َ', i: 'ِ', u: 'ُ', A: 'َا', I: 'ِي', U: 'ُو', '|': ' ', '~': '…', 'ں': 'ن' };
  function heardText(ph) {
    return String(ph || '').split('').map((c) => (c in VOW ? VOW[c] : c)).join('').replace(/\s+/g, ' ').trim();
  }

  /* ---------- كلمة «تلاوة» {surah, ayah, word} ← رقم الكلمة في القارئ ----------
   * مرجع «تلاوة» (نص تنزيل العثماني) يطابق مصحف المدينة في تقسيم الكلمات إلا في ثلاث آيات
   * يكتبها مصحف المدينة كلمة واحدة: «لَّوۡمَا» (الحجر ٧)، «مَالِيَ» (النمل ٢٠)، «وَمَالِيَ» (يس ٢٢). */
  const MERGED = { '15:7': 0, '27:20': 3, '36:22': 0 };
  function makeMap(ctx) {
    const surah = +ctx.surah || 0;
    const N = ctx.words ? ctx.words.length : Infinity;
    const list = ctx.ayahs || [];
    const by = new Map();
    list.forEach((a, i) => by.set(+a.k, { start: a.start, end: i + 1 < list.length ? list[i + 1].start : N }));
    const map = (r) => {
      if (!r || +r.surah !== surah) return -1;
      const a = by.get(+r.ayah);
      if (!a || a.end <= a.start) return -1;
      let i = (r.word | 0) - 1;
      const m = MERGED[surah + ':' + r.ayah];
      if (m != null && i > m) i--;
      return a.start + Math.max(0, Math.min(a.end - a.start - 1, i));
    };
    map.ayahAt = (g) => { let k = list.length ? +list[0].k : 1; for (const a of list) { if (a.start > g) break; k = +a.k; } return k; };
    map.lastAyah = list.length ? +list[list.length - 1].k : 1;
    map.firstAyah = list.length ? +list[0].k : 1;
    return map;
  }

  /* ---------- أحداث «تلاوة» ← حكم على الكلمات ----------
   * position: الكلمة التي يقرؤها الآن (observed[0].word) وما غطّاه صوته (span)
   * checker:  خطأ مشتبه (suspected) ثم مؤكد (confirmed) أو صحّحه القارئ (resolved) أو غير واضح (uncertain)
   * الوقت هنا وقت الصوت (م.ث منذ بداية الجلسة) لا وقت الساعة: إن تأخّر الجهاز في المعالجة لا نسبق «تلاوة» بالحكم.
   * - الكلمة صحيحة حين يتجاوزها القارئ بكلمة كاملة، أو يمضي على تجاوزها HOLD م.ث من الصوت دون اشتباه، ولا خطأ مفتوح عندها.
   * - الخطأ يُرسل فور تأكيده، ومعه كل ما قبله (رصده «تلاوة» بعد أن طابق ما قبله، وإن تأخّر المتتبّع عنه).
   * - الكلمة الناقصة والمقطع المتجاوَز: نُنبّه حين يقول «تلاوة» إنه متأكد منه (due) أو يؤكده، لا عند مجرد الاشتباه
   *   (يشتبه كثيراً ثم يتبيّن أن الكلمة قُرئت). واشتباه لم يُحسم لا يحبس ما بعده أكثر من أربع كلمات (أو ٥ ث من الصوت):
   *   نعتمد ما بعده، فإن أكّده «تلاوة» بعدُ أُرسل متأخراً (late).
   * - حكم من «تلاوة» على كلمة لم يبلغها المتتبّع بعد (قبل أن يقفل على موضع القارئ، أو أبعد من موضعه بكلمتين):
   *   لا يُعتدّ به. يحدث هذا مع الاستعاذة والبسملة في أول القراءة، فيطابقها «تلاوة» بكلمات بعيدة من المقطع.
   * - خطأ نبّهنا إليه ثم سحبه «تلاوة» (resolved / uncertain) والقارئ لم يعد إليه: يُلغى ولا يُحسب (revoke).
   * - كلمات لم يمرّ بها صوت القارئ أصلاً (قفز عن أربع كلمات فأكثر، كسطر) ولم يحكم فيها «تلاوة»: نعدّها مقطعاً متجاوَزاً.
   * - خطأ حسمه «تلاوة» بعد أن اعتمدنا الكلمة: يُرسل متأخراً (late) فتُخطّأ، وفي وضع التوقف يعود القارئ إليها.
   * في وضع «التوقف»: نرسل الخطأ مرة واحدة، ثم لا جديد حتى يعود القارئ إلى الكلمة ويقرأها صحيحة ويتجاوزها،
   * أو يخطئ فيها من جديد (قراءة جديدة لها حكم جديد في «تلاوة»). وما دام التطبيق ينتظر تصحيح الكلمة (wait) لا نحكم
   * فيها حتى يُسمع صوت القارئ عليها: قد يتابع القراءة بعدها قبل أن ينتبه للتنبيه، فلا يُعدّ ذلك تجاوزاً لها. */
  const AHEAD = 2;      // أبعد ما نقبل حكماً من «تلاوة» أمام موضع المتتبّع
  const JUMP = 3;       // قفزة المتتبّع إلى الأمام بأكثر من ثلاث كلمات (عن غير اتصال): لا نصدّقها حتى تثبت
  const JUMP_MS = 2500; //   تثبت بكلمتين بعدها متتابعتين، أو ببقائه عندها ٢٫٥ ث
  const OPEN_MS = 5000; // اشتباه لم يُحسم منذ ٥ ث من الصوت: لا يحبس ما بعده
  const HOLD = 1000;   // م.ث من الصوت بعد تجاوز الكلمة: يكفي «تلاوة» ليشتبه فيها إن كانت خطأ
  const SETTLE = 1000; // وقفة: لم يتغيّر موضع القارئ منذ ثانية من الصوت
  class Adapter {
    constructor(map, o) {
      o = o || {};
      this.map = map;
      this.lag = o.lag == null ? 1 : o.lag;
      this.stale = o.stale || 12; // كلمة خاطئة مشتبهة لم تُحسم وقد تجاوزها القارئ باثنتي عشرة كلمة: لا تحبس ما بعدها
      this.head = -1;
      this.headT = 0;        // وقت آخر تغيّر في موضع القارئ
      this.clock = 0;        // ما عالجه «تلاوة» من الصوت حتى الآن
      this.passT = new Map(); // كلمة ← وقت تجاوزها
      this.reachT = new Map(); // كلمة ← وقت بلوغها (للتشخيص)
      this.open = new Map(); // id → {g, cls, t, ev}
      this.errs = new Map(); // g → {id, cls, heard, sent, left, back, …أوقات}
      this.seen = new Set();
      this.unsure = new Set(); // حكم عليها «تلاوة» بأنها غير واضحة: «لم تُتحقَّق» لا «صحيحة»
      this.notes = [];
      this.revokes = []; // أخطاء أُرسلت ثم سحبها «تلاوة»
      this.diag = [];
      this.mine = new Set();  // كلمات حكمنا عليها في هذه الجلسة (لا نُخطّئ متأخراً ما قُرئ قبلها)
      this.lost = false;     // فقد المتتبّع موضع القارئ منذ آخر تتبّع
      this.blind = new Set(); // كلمات لم يُسمع صوتها لأن المتتبّع كان فاقداً للموضع (لا نعدّها متروكة)
      this.peek = -1;
      this.ignored = 0;       // أحكام تجاهلناها لأنها أمام المتتبّع (للتشخيص)
      this.cand = null;       // قفزة إلى الأمام لم تثبت بعد
      this.jumps = 0;         // مواضع قفز إليها المتتبّع ولم نصدّقها (للتشخيص)
    }
    tick(ms) { if (ms > this.clock) this.clock = ms; }
    feed(events) {
      // أبعد موضع يبلغه المتتبّع في هذه الدفعة (قد يأتي حكم «تلاوة» قبل حدث الموضع في الدفعة نفسها)
      this.peek = this.head;
      for (const ev of events || []) {
        if (!ev || ev.type !== 'position' || ev.state !== 'locked' || !ev.observed || !ev.observed[0]) continue;
        const c = ev.observed[0], g = this.map(c.word), sp = c.span ? this.map(c.span.start) : g;
        if (g > this.peek && (this.peek < 0 || g - this.peek <= JUMP || (sp >= 0 && sp <= this.peek + 1))) this.peek = g;
      }
      for (const ev of events || []) {
        if (!ev) continue;
        if (ev.timeMs > this.clock) this.clock = ev.timeMs;
        if (ev.type === 'position') this._pos(ev);
        else if (ev.type === 'checker') this._chk(ev);
      }
    }
    _pos(ev) {
      if (ev.state !== 'locked') { if (ev.state === 'lost' || ev.state === 'acquiring') this.lost = true; return; }
      const c = ev.observed && ev.observed[0];
      if (!c) return;
      const g = this.map(c.word);
      if (g < 0) return;
      const t = ev.timeMs || this.clock;
      let s = c.span ? this.map(c.span.start) : -1;
      if (s < 0 || s > g) s = g;
      s = Math.max(s, g - 400);
      // قفزة إلى الأمام دون اتصال بما قبلها: كثيراً ما يخطئ المتتبّع لحظةً إلى عبارة متشابهة بعد آية ثم يعود.
      // لا نعتمد ما بينهما ولا نتقدّم إليها حتى تثبت (كلمتان بعدها متتابعتان، أو يبقى عندها ٢٫٥ ث)
      const H = this.head;
      if (H >= 0 && g > H + JUMP && s > H + 1) {
        const c = this.cand;
        if (c && g > c.to && g <= c.to + JUMP && s <= c.to + 1) { c.to = g; c.n++; } // يتابع القراءة من موضع القفزة
        else if (!(c && g === c.to)) this.cand = { to: g, from: s, n: 1, t };
        const k = this.cand;
        if (!(k.n >= 3 || (g >= k.to && t - k.t >= JUMP_MS))) { this.jumps++; return; }
        s = Math.min(s, k.from);
      }
      this.cand = null;
      if (this.lost && this.head >= 0) for (let k = this.head + 1; k < s; k++) this.blind.add(k);
      this.lost = false;
      for (let k = s; k <= g; k++) { this.seen.add(k); if (!this.reachT.has(k)) this.reachT.set(k, t); }
      for (const [k, e] of this.errs) {
        if (g > k) e.left = true;
        else if (e.left) e.back = true; // تجاوزها ثم عاد إليها (أو إلى ما قبلها) ليقرأها من جديد
      }
      if (g !== this.head) {
        if (g > this.head) { for (let k = Math.max(0, this.head, s); k < g; k++) if (!this.passT.has(k)) this.passT.set(k, t); }
        else for (const k of [...this.passT.keys()]) if (k >= g) this.passT.delete(k); // عاد ليعيد: يُحسب تجاوزها من جديد
        this.head = g; this.headT = t;
      }
    }
    _chk(ev) {
      const g = this.map(ev.location);
      if (g < 0) return;
      const cls = ev.errorClass;
      // حكم على كلمة لم يبلغها المتتبّع: مطابقة خاطئة (كالاستعاذة والبسملة قبل المقطع)، لا نعتدّ به ولا بما يتبعه
      let known = this.open.has(ev.id);
      if (!known) for (const e of this.errs.values()) if (e.id === ev.id) { known = true; break; }
      if (!known && (this.peek == null ? this.head : this.peek) < 0) { this.ignored++; return; }
      if (!known && g > Math.max(this.head, this.peek == null ? -1 : this.peek) + AHEAD) { this.ignored++; return; }
      if (ev.state === 'suspected') {
        const was = this.open.get(ev.id);
        // h0: موضع القارئ حين اشتبه «تلاوة» أول مرة (نعدّ ما قرأه بعده، لا بُعده عن الكلمة: المقطع المتروك بعيد من أوله)
        this.open.set(ev.id, { g, cls, t: was ? was.t : (ev.timeMs || this.clock), h0: was ? was.h0 : Math.max(this.head, this.cand ? this.cand.to : -1, g), ev });
        if (ev.due && (cls === 'omitted_word' || cls === 'skipped_passage')) this._decide(ev, g);
      } else if (ev.state === 'confirmed') this._decide(ev, g);
      else if (ev.state === 'resolved' || ev.state === 'uncertain') {
        this.open.delete(ev.id);
        const e = this.errs.get(g);
        if (e && e.id === ev.id) {
          this.errs.delete(g); // صحّحها القارئ بنفسه، أو لم يكن الحكم واضحاً
          // نبّهنا إليها ولم يعد إليها القارئ: «تلاوة» سحب حكمه، فنلغي التنبيه ولا نحسبه خطأً
          if (e.sent && !e.back) this.revokes.push({ i: g, st: ev.state === 'uncertain' ? 'skip' : 'ok' });
        }
        if (ev.state === 'uncertain' && ev.errorClass !== 'added_word') this.unsure.add(g);
        else this.unsure.delete(g);
      }
    }
    _decide(ev, g) {
      const o = this.open.get(ev.id);
      this.open.delete(ev.id);
      if (ev.errorClass === 'added_word') { this.notes.push({ type: 'added', g, heard: heardText(ev.observed) }); return; }
      const old = this.errs.get(g);
      if (old && old.id === ev.id) return; // «مستحق» ثم «مؤكد» للخطأ نفسه
      this.unsure.delete(g);
      this.errs.set(g, {
        id: ev.id, cls: ev.errorClass, heard: heardText(ev.observed), sent: false, left: this.head > g, back: false,
        tReach: this.reachT.get(g), tSusp: o ? o.t : ev.timeMs, tConf: ev.timeMs || this.clock,
      });
    }
    /** تجاوز القارئُ الكلمةَ منذ وقت كافٍ (أو بكلمة كاملة) */
    _passed(k) {
      if (k < this.head - this.lag) return true;
      const t = this.passT.get(k);
      return t != null && k < this.head && this.clock - t >= HOLD;
    }
    /** ctx: {pos, stop, final, settle, wait, user} → {judged, pos, preview, notes} */
    batch(ctx) {
      const P = Math.max(0, ctx.pos | 0);
      // أوقف القارئ التسميع: «تلاوة» يحسم عند الإنهاء ما بعد موضعه «ناقصاً»، وهو لم يبلغه بعد
      if (ctx.final && ctx.user) for (const [k, e] of [...this.errs]) if (k > this.head && !e.sent && (e.cls === 'omitted_word' || e.cls === 'skipped_passage' || e.cls === 'gap')) this.errs.delete(k);
      const stop = !!ctx.stop;
      const wait = !!ctx.wait; // ينتظر التطبيق تصحيح الكلمة P
      const settle = ctx.settle || (this.head >= 0 && this.clock - this.headT >= SETTLE);
      // قفز عن أربع كلمات فأكثر (سطر) لم يمرّ بها صوته ولم يحكم فيها «تلاوة»: مقطع متروك
      // (لا وهو ينتظر تصحيح كلمة: كثيراً ما يتابع القارئ بعدها قبل أن ينتبه للتنبيه)
      for (let k = P; !wait && k < this.head - 2; k++) {
        if (this.seen.has(k) || this.blind.has(k) || this.errs.has(k) || this.unsure.has(k)) continue;
        let r = k;
        while (r < this.head && !this.seen.has(r) && !this.blind.has(r)) r++;
        if (r - k >= 4 && this.head >= r + 1) {
          let busy = false;
          for (const o of this.open.values()) if (o.g >= k && o.g < r) busy = true;
          if (!busy) this.errs.set(k, { id: 'gap:' + k, cls: 'skipped_passage', heard: '', sent: false, left: true, back: false, tReach: null, tSusp: this.clock, tConf: this.clock });
        }
        k = r;
      }
      let limit = Infinity;
      for (const o of this.open.values()) {
        if (o.cls === 'added_word' || o.g < P) continue;
        // اشتباه طال دون حسم: الكلمة الخاطئة بعد ١٢ كلمة، والناقصة والمتروك بعد أن يقرأ بعد الاشتباه أربع كلمات،
        // وأيّها بعد ٥ ث من الصوت (يُرسل متأخراً إن أكّده «تلاوة» بعدُ)
        if (o.cls === 'wrong_word' ? this.head - o.g > this.stale : this.head - o.h0 > 4) continue;
        if (this.clock - o.t > OPEN_MS && this.head > o.g + 1) continue;
        limit = Math.min(limit, o.g);
      }
      const openAt = (k) => { for (const o of this.open.values()) if (o.g === k && o.cls !== 'added_word') return true; return false; };
      // أعاد الكلمة صحيحةً وتجاوزها دون حكم جديد عليها: زال الخطأ
      for (const [k, e] of this.errs) {
        if (e.sent && e.back && !openAt(k) && (this._passed(k) || (ctx.final && this.head >= k))) this.errs.delete(k);
      }
      // أول خطأ لم يُرسل: ما قبله طابقه «تلاوة» قبل أن يرصد الخطأ، فيُعتمد معه دون انتظار
      let floor = -1;
      for (const [k, e] of this.errs) if (!e.sent && k >= P && (floor < 0 || k < floor)) floor = k;
      // «ما قبل الخطأ» يُعتمد فقط إن بلغه المتتبّع فعلاً
      const can = (k) => ctx.final ? k <= this.head : (k < floor && k <= this.head) || this._passed(k) || (settle && k < this.head);
      // التنبيهات المسحوبة تُطبَّق قبل الأحكام (يتقدّم القارئ إن كان ينتظر عندها)
      const revoke = this.revokes; this.revokes = [];
      const rv = new Set(revoke.map((x) => x.i));
      for (const x of revoke) this.mine.add(x.i);
      const judged = [];
      for (let k = P; k < limit; k++) {
        if (rv.has(k)) continue;
        const e = this.errs.get(k);
        if (e) {
          if (!e.sent) {
            judged.push({ i: k, st: 'err', heard: e.heard });
            e.sent = true; e.tSent = this.clock;
            this.diag.unshift(e); this.diag.length = Math.min(this.diag.length, 8);
            if (stop) break;
            continue;
          }
          if (stop) break; // ما زال ينتظر تصحيحها
          continue;
        }
        // ينتظر تصحيحها: لا حكم حتى يُسمع صوته عليها في هذه الجلسة
        if (wait && k === P && !this.seen.has(k)) break;
        if (!can(k)) break;
        judged.push({ i: k, st: (this.seen.has(k) || k < floor) && !this.unsure.has(k) ? 'ok' : 'skip' });
      }
      // أخطاء حسمها «تلاوة» بعد أن اعتُمدت كلماتها: تُرسل متأخرة
      const late = [];
      for (const [k, e] of this.errs) {
        // ما قبل موضع البدء (قرأه في جلسة سابقة) لا يُخطّأ: «تلاوة» يبدأ من أول الآية وقد يعدّه متروكاً
        if (e.sent || k >= P || !this.mine.has(k)) continue;
        e.sent = true; e.tSent = this.clock;
        this.diag.unshift(e); this.diag.length = Math.min(this.diag.length, 8);
        late.push({ i: k, heard: e.heard });
      }
      late.sort((a, b) => a.i - b.i);
      for (const j of judged) this.mine.add(j.i);
      const notes = this.notes; this.notes = [];
      const last = judged.length ? judged[judged.length - 1].i : P - 1;
      const preview = [];
      for (let i = Math.max(P, last + 1); i <= this.head && preview.length < 12; i++) if (!this.errs.has(i)) preview.push(i);
      return { judged, pos: judged.length ? last + 1 : P, preview, notes, late, revoke };
    }
  }

  /* ---------- المحرّك: عامل «تلاوة» ---------- */
  const cfg = () => (root.TASMEE_CONFIG && root.TASMEE_CONFIG.tilawa) || {};
  const Engine = {
    worker: null, ready: false, loading: null, info: null, fast: true,
    lag: 0, maxLag: 0, log: [], // للتشخيص: تأخّر المعالجة عن الصوت (م.ث)، وآخر الأخطاء وأوقاتها
    // سجلّ مختصر لآخر أحداث «تلاوة» وقرارات التطبيق (لا صوت فيه)، يبقى بعد إغلاق التطبيق ويُشارك مع المطوّر من الإعدادات
    trace: (() => { try { return JSON.parse(root.localStorage.getItem('tasmee:tltrace')) || []; } catch (e) { return []; } })(),
    note(x) { x.t = Date.now(); this.trace.push(x); if (this.trace.length > 600) this.trace.splice(0, this.trace.length - 600); },
    saveTrace() { try { root.localStorage.setItem('tasmee:tltrace', JSON.stringify(this.trace)); } catch (e) { /* ignore */ } },
    listeners: new Set(), handlers: new Map(), waits: new Map(), seq: 0,
    assets() { return String(cfg().assets || ASSETS).replace(/\/?$/, '/'); },
    tier() { const t = cfg().tier; return t === 'full' ? 'full' : 'lite'; },
    bytes() { return TIERS[this.tier()].bytes; },
    supported() { return !!(root.Worker && root.WebAssembly && root.caches); },
    ensure(onStatus) {
      if (this.ready) return Promise.resolve(this.info);
      if (onStatus) this.listeners.add(onStatus);
      if (!this.loading) {
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* ignore */ }
        this.loading = new Promise((res, rej) => {
          let w;
          try { w = new Worker(new URL('js/tilawa-worker.js', root.location.href), { type: 'module' }); } catch (e) { rej(err('engine-unsupported')); return; }
          this.worker = w;
          this.emit('جارٍ تجهيز «تلاوة»…');
          const ref = { loaded: 0, total: 0 };
          w.onmessage = (e) => {
            const m = e.data || {};
            if (m.type === 'progress') {
              if (m.stage === 'reference') { ref.loaded = m.loaded || 0; ref.total = m.total || 0; }
              if (m.stage === 'model' && m.total > 0 && !m.fromCache) {
                const t = m.total + ref.total, n = m.loaded + ref.loaded;
                this.emit(`جارٍ تحميل «تلاوة»… ${AR(Math.min(99, Math.round((n / t) * 100)))}٪ (${fmtMB(n)} من ${fmtMB(t)} م.ب) · يُستكمل من حيث توقف إن خرجت`);
              } else if (m.stage === 'reference' && m.total > 0 && !m.fromCache && m.loaded < m.total) this.emit('جارٍ تحميل مرجع المصحف لـ«تلاوة»…');
              else if (m.stage === 'warmup') this.emit(m.fromCache ? 'جارٍ تشغيل «تلاوة» المحفوظ على جهازك…' : 'جارٍ تشغيل «تلاوة»…');
            } else if (m.type === 'ready') res(m);
            else if (m.type === 'fail') rej(err('tilawa-load', m.message));
            else if (m.type === 'kept') { const f = this._kept; this._kept = null; if (f) f(m); }
            else if (m.sid != null) {
              const wt = this.waits.get(m.sid + ':' + m.type);
              if (wt) { this.waits.delete(m.sid + ':' + m.type); wt(m); }
              const h = this.handlers.get(m.sid);
              if (h) h(m);
            }
          };
          w.onerror = (e) => rej(err('tilawa-load', 'worker: ' + (e.message || 'failed to start')));
          w.postMessage({ type: 'load', assets: this.assets(), tier: this.tier() });
        }).then((info) => {
          this.ready = true; this.info = info;
          this.emit('');
          return info;
        }).catch((e) => {
          this.loading = null;
          if (this.worker) { this.worker.terminate(); this.worker = null; }
          throw e && e.code ? e : err('tilawa-load', e && e.message);
        }).finally(() => { this.listeners.clear(); });
      }
      return this.loading;
    },
    emit(t) { for (const f of this.listeners) { try { f(t); } catch (e) { /* ignore */ } } },
    wait(sid, type, ms) {
      return new Promise((res) => {
        const t = setTimeout(() => { this.waits.delete(sid + ':' + type); res(null); }, ms);
        this.waits.set(sid + ':' + type, (m) => { clearTimeout(t); res(m); });
      });
    },
    /** جلسة حفظ لمقطع من سورة؛ تعيد رقمها */
    async start(passage, onMsg) {
      if (!this.ready) throw err('tilawa-load');
      const sid = ++this.seq;
      this.handlers.set(sid, onMsg);
      const got = this.wait(sid, 'started', 15000);
      const bad = this.wait(sid, 'error', 15000);
      this.worker.postMessage(Object.assign({ type: 'start', sid }, passage));
      const m = await Promise.race([got, bad]);
      if (!m || m.type !== 'started') { this.handlers.delete(sid); throw err('engine-run', (m && m.message) || 'start'); }
      return sid;
    },
    audio(sid, pcm) { if (this.worker) this.worker.postMessage({ type: 'audio', sid, pcm }, [pcm.buffer]); },
    async end(sid) {
      if (!this.worker) return [];
      const p = this.wait(sid, 'ended', 15000);
      this.worker.postMessage({ type: 'end', sid });
      const m = await p;
      return (m && m.events) || [];
    },
    drop(sid) { this.handlers.delete(sid); if (this.worker) this.worker.postMessage({ type: 'drop', sid }); },
    keep() {
      if (!this.ready || !this.worker) return Promise.resolve({ kept: 0, missing: 1 });
      return new Promise((res) => {
        const t = setTimeout(() => { this._kept = null; res({ kept: 0, missing: 1 }); }, 120000);
        this._kept = (m) => { clearTimeout(t); res(m); };
        this.worker.postMessage({ type: 'keep' });
      });
    },
    /** 'saved' | 'partial' | null */
    async stored() {
      try {
        if (!root.caches) return null;
        if (await caches.has(CACHE)) {
          const ks = (await (await caches.open(CACHE)).keys()).map((q) => q.url);
          if (ks.some((u) => u.endsWith('/' + TIERS[this.tier()].key))) return 'saved';
        }
        if ((await caches.has('tasmee-partial')) && (await (await caches.open('tasmee-partial')).keys()).some((q) => q.url.includes('tilawa-v2'))) return 'partial';
      } catch (e) { /* ignore */ }
      return null;
    },
    /** ما المحفوظ على الجهاز مما يلزم «تلاوة» ليعمل دون إنترنت */
    async offline() {
      const r = { model: false, ref: false, runtime: false };
      try {
        if (!root.caches) return r;
        if (await caches.has(CACHE)) {
          const ks = (await (await caches.open(CACHE)).keys()).map((q) => q.url);
          r.model = ks.some((u) => u.endsWith('/' + TIERS[this.tier()].key));
          r.ref = ks.some((u) => u.endsWith('/' + REF_KEY));
        }
        if (await caches.has('tasmee-models')) {
          const ks = (await (await caches.open('tasmee-models')).keys()).map((q) => q.url);
          r.runtime = ks.some((u) => u.includes('onnxruntime-web') && /\.m?js$/.test(u)) && ks.some((u) => u.includes('tilawa-core'));
        }
      } catch (e) { /* ignore */ }
      return r;
    },
    reset() {
      if (this.worker) this.worker.terminate();
      this.worker = null; this.ready = false; this.loading = null; this.info = null;
      this.handlers.clear();
      for (const f of this.waits.values()) f(null);
      this.waits.clear();
    },
  };

  /* ---------- التقاط الصوت كما هو (دون معالجة المتصفح)، بدفعات ~١٨٠ م.ث ---------- */
  const RAW = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  function concat(list) {
    let n = 0;
    for (const f of list) n += f.length;
    const out = new Float32Array(n);
    let o = 0;
    for (const f of list) { out.set(f, o); o += f.length; }
    return out;
  }
  function makeTap(onAudio) {
    const S = root.ASR && root.ASR.Segmenter;
    if (!S) throw err('engine-unsupported');
    class Tap extends S {
      constructor() { super({}); this.constraints = RAW; this.buf = []; }
      frame(f) { this.buf.push(f); if (this.buf.length >= 3) this.flushAudio(); } // كل ٩٠ م.ث
      flushAudio() { if (!this.buf.length) return; const a = concat(this.buf); this.buf = []; onAudio(a); }
    }
    return new Tap();
  }

  /* ---------- مستمع بالواجهة نفسها التي يستعملها التطبيق ---------- */
  class Listener {
    constructor(o) {
      Object.assign(this, { onFinal() {}, onPartial() {}, onState() {}, onError() {}, onStatus() {}, onNote() {} }, o);
      this.active = false; this.sid = 0; this.tap = null; this.ac = null; this.adapter = null; this.queue = Promise.resolve();
    }
    start() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { this.onError('audio-capture'); this.onState('idle'); return false; }
      this.active = true;
      const AC = root.AudioContext || root.webkitAudioContext;
      try { this.ac = new AC({ sampleRate: RATE }); } catch (e) { this.ac = new AC(); }
      this.onState('loading');
      (async () => {
        try {
          await Engine.ensure((t) => { if (this.active) this.onStatus(t); });
          if (!this.active) return;
          const ctx = this.context();
          const map = makeMap(ctx);
          if (!ctx.surah || !ctx.ayahs || !ctx.ayahs.length) throw err('engine-run', 'no passage');
          this.adapter = new Adapter(map);
          this.slow = false; Engine.maxLag = 0; this.waitKey = '';
          this.sess0 = ctx.sess || null;
          const from = map.ayahAt(ctx.pos | 0);
          this.sid = await Engine.start({ surah: +ctx.surah, fromAyah: from, toAyah: Math.max(from, map.lastAyah) }, (m) => this.message(m));
          Engine.note({ e: 'start', surah: +ctx.surah, from, P: ctx.pos, stop: !!ctx.stop, sid: this.sid });
          if (!this.active) { Engine.drop(this.sid); return; }
          this.pend = [];
          this.tap = makeTap((pcm) => this.pcm(pcm));
          try { await this.tap.start(this.ac); } catch (e) {
            // بعض المتصفحات ترفض ربط الميكروفون بسياق 16 ك.هرتز؛ نعيد بالمعدّل الافتراضي
            if (e && (e.name === 'NotAllowedError' || e.name === 'NotFoundError')) throw e;
            try { this.ac.close(); } catch (x) { /* ignore */ }
            this.ac = new AC();
            this.tap.stop();
            await this.tap.start(this.ac);
          }
          if (!this.active) { this.close(); return; }
          this.onStatus('');
          this.onState('listening');
        } catch (e) {
          const code = (e && e.code) || (e && e.name === 'NotAllowedError' ? 'not-allowed' : e && e.name === 'NotFoundError' ? 'audio-capture' : 'tilawa-load');
          const was = this.active;
          this.active = false;
          this.close();
          if (this.sid) { Engine.drop(this.sid); this.sid = 0; }
          if (was) this.onError(code, e && e.code ? e.message : e && e.name);
          this.onState('idle');
        }
      })();
      return true;
    }
    message(m) {
      if (m.type === 'events') {
        if (this.adapter && m.ms) this.adapter.tick(m.ms);
        if (m.lag != null) {
          Engine.lag = m.lag; Engine.maxLag = Math.max(Engine.maxLag, m.lag);
          // الجهاز أبطأ من القراءة: التنبيه يتأخّر بقدر ذلك، فنُعلم القارئ مرة واحدة
          if (m.lag > 2500 && !this.slow && this.active) { this.slow = true; try { this.onNote({ type: 'slow', lag: m.lag }); } catch (e) { /* ignore */ } }
        }
        this.handle(m.events, false);
        this.maybeEnd();
        // وقفة القارئ: لا أحداث جديدة ~١٫٥ ث، فنعتمد ما قرأه قبل الكلمة التي توقف عندها
        clearTimeout(this.settleT);
        this.settleT = setTimeout(() => { if (this.active && !this.ending) { this.handle([], false, true); this.maybeEnd(true); } }, 1500);
      } else if (m.type === 'error' && this.active) this.onError('engine-run', m.message);
    }
    handle(events, final, settle, user) {
      if (!this.adapter) return;
      const ctx = this.context() || {};
      if (this.sess0 && ctx.sess && ctx.sess !== this.sess0) return; // فُتح نص آخر في الأثناء
      for (const ev of events || []) {
        if (ev.type === 'position') {
          const o = ev.observed && ev.observed[0];
          const w = o ? [o.word, o.span && o.span.start] : null;
          const key = ev.state + JSON.stringify(w);
          if (key !== this.lastPos) { this.lastPos = key; Engine.note({ e: 'pos', s: ev.state, w, ms: ev.timeMs, sid: this.sid }); } // لا نكرّر الموضع نفسه
        }
        else if (ev.type === 'checker') Engine.note({ e: 'chk', id: ev.id, s: ev.state, c: ev.errorClass, at: ev.location, o: ev.observed, due: ev.due || undefined, cf: ev.confidence, ms: ev.timeMs, sid: this.sid });
      }
      this.adapter.feed(events);
      const res = this.adapter.batch({ pos: ctx.pos, stop: ctx.stop, final, settle, user, wait: !!(ctx.sess && ctx.sess.waiting) });
      if (res.judged.length || res.late.length || res.revoke.length) Engine.note({ e: 'out', P: ctx.pos, head: this.adapter.head, ign: this.adapter.ignored || undefined, jmp: this.adapter.jumps || undefined, w: ctx.sess && ctx.sess.waiting ? 1 : undefined, j: res.judged.map((j) => j.i + (j.st === 'ok' ? '' : ':' + j.st)).join(' '), late: res.late.map((x) => x.i), rv: res.revoke.map((x) => x.i), fin: final || undefined, set: settle || undefined });
      const W = ctx.words || [];
      const said = (list) => list.map((i) => (W[i] && (W[i].disp || W[i])) || '').join(' ');
      for (const x of res.revoke) this.onFinal({ judged: [], revoke: x, text: '', preview: [] });
      for (const j of res.judged) {
        if (j.st !== 'err') continue;
        const e = this.adapter.errs.get(j.i);
        if (!e) continue;
        const d = (a, b) => (a != null && b != null ? Math.max(0, Math.round(b - a)) : null);
        Engine.log.unshift({ w: said([j.i]), heard: e.heard, cls: e.cls, susp: d(e.tReach, e.tSusp), conf: d(e.tSusp, e.tConf), sent: d(e.tConf, e.tSent), lag: Math.round(Engine.lag) });
        Engine.log.length = Math.min(Engine.log.length, 8);
      }
      if (res.judged.length) this.onFinal({ judged: res.judged, pos: res.pos, text: said(res.judged.filter((j) => j.st === 'ok').map((j) => j.i)), preview: [] });
      // في وضع التوقف يكفي أول خطأ متأخر: يعود القارئ إليه
      for (const x of ctx.stop ? res.late.slice(0, 1) : res.late) {
        const e = this.adapter.errs.get(x.i);
        if (e) {
          const d = (a, b) => (a != null && b != null ? Math.max(0, Math.round(b - a)) : null);
          Engine.log.unshift({ w: said([x.i]), heard: e.heard, cls: e.cls, susp: d(e.tReach, e.tSusp), conf: d(e.tSusp, e.tConf), sent: d(e.tConf, e.tSent), lag: Math.round(Engine.lag), late: true });
          Engine.log.length = Math.min(Engine.log.length, 8);
        }
        this.onFinal({ judged: [], late: x, text: '', preview: [] });
      }
      for (const n of res.notes) { try { this.onNote(n); } catch (e) { /* ignore */ } }
      if (!final && this.active) this.onPartial({ judged: [], preview: res.preview, text: '' });
      if (!final) { this.lookAway(ctx); this.afterStop(ctx) || this.widen(ctx); }
    }
    /** مقطع قصير بعد التوقف: صحّح القارئ وبلغ آيته الأخيرة → جلسة بالمقطع كله من آية موضعه */
    widen(ctx) {
      const A = this.adapter, S = ctx && ctx.sess;
      if (!this.narrow || !A || !S || S.waiting || A.head < 0 || this.ending) return;
      if (A.map.ayahAt(A.head) < this.narrow) return;
      this.narrow = 0;
      // نعتمد ما قرأه قبل موضعه الآن، ونحمل إلى الجلسة الجديدة أنه سُمع حتى موضعه (لا تسمع ما قيل قبل بدئها)
      this.handle([], false, true);
      const P = (this.context() || {}).pos | 0;
      this.carry = [...A.seen].filter((k) => k >= P && k <= A.head);
      this.restart('widen');
    }
    /**
     * ينتظر التطبيق تصحيح كلمة والقارئ يقرأ من آية أخرى في السورة (يتابعه «تلاوة» فيها كلمةً كلمة):
     * كثيراً ما يكون قد انتقل إلى آية تشبهها (متشابهات). ننبّهه مرة: أين هو، وإلى أين يعود.
     */
    lookAway(ctx) {
      const A = this.adapter, S = ctx && ctx.sess;
      if (!A || !S || !S.waiting) { this.away = null; return; }
      const at = A.cand ? A.cand.to : A.head, P = S.pos;
      if (at < 0 || Math.abs(at - P) <= 30) { this.away = null; return; }
      const k = A.map.ayahAt(at), want = A.map.ayahAt(P);
      if (k < 0 || k === want) return;
      const w = this.away;
      if (w && w.k === k) { if (at > w.last) { w.n++; w.last = at; } }
      else this.away = { k, n: 1, last: at };
      const key = P + ':' + k;
      if (this.away.n >= 3 && this.awayNoted !== key) {
        this.awayNoted = key;
        Engine.note({ e: 'away', P, ayah: k, want });
        try { this.onNote({ type: 'elsewhere', ayah: k, want }); } catch (e) { /* ignore */ }
      }
    }
    /**
     * وضع «التوقف»: كلما وقف التطبيق عند خطأ (جديد أو مكرّر) نبدأ جلسة «تلاوة» جديدة من آية الكلمة.
     * «تلاوة» مصمَّم ليتابع قراءة متصلة، فإذا عاد القارئ ليعيد الكلمة اختلط عليه ما سمعه قبلها وبعدها،
     * فصار يعدّ الكلمة التالية «ناقصة» وهكذا كلمةً بعد كلمة. الجلسة الجديدة تسمع الإعادة كأنها بداية قراءة.
     */
    afterStop(ctx) {
      const S = ctx && ctx.sess;
      if (!S || !S.stop || !this.active || this.ending) return false;
      const key = S.waiting ? S.pos + ':' + (S.tries.get(S.pos) || 0) + ':' + S.state[S.pos] : '';
      if (key === (this.waitKey || '')) return false;
      this.waitKey = key;
      if (key) { this.restart('stop'); return true; }
      return false;
    }
    async restart(why) {
      if (!this.active || this.ending || !this.sid) return false;
      this.ending = true;
      clearTimeout(this.settleT);
      const old = this.sid;
      this.sid = 0;
      this.pend = [];
      Engine.drop(old);
      try { await this.reopen(why); } finally { this.ending = false; }
      return true;
    }
    pcm(pcm) {
      if (!this.active) return;
      if (this.sid) Engine.audio(this.sid, pcm);
      // بين جلستين (إعادة بعد توقف أو بعد آخر النص): نحفظ الصوت (حتى ~٥ ث) ثم نرسله للجلسة الجديدة فلا يضيع أول ما يُعاد
      else if (this.ending) { (this.pend = this.pend || []).push(pcm); if (this.pend.length > 60) this.pend.shift(); }
    }
    /** جلسة «تلاوة» جديدة من آية الموضع الحالي، ومعها ما سُجّل من صوت في الأثناء */
    async reopen(why) {
      try {
        const ctx = this.context() || {};
        if ((ctx.pos | 0) >= (ctx.words || []).length) return;
        const map = makeMap(ctx);
        this.adapter = new Adapter(map);
        for (const k of this.carry || []) this.adapter.seen.add(k);
        this.carry = null;
        // من الآية السابقة لآية الكلمة: كثيراً ما يعود القارئ إلى ما قبلها ليصل الكلام (وما قبل الكلمة لا يُحكم فيه)
        const kp = map.ayahAt(ctx.pos | 0);
        const from = Math.max(map.firstAyah, kp - (why === 'stop' ? 1 : 0));
        // بعد التوقف: مقطع قصير حول الكلمة (إلى آيتين بعدها). يعيد القارئ عادةً عبارة قصيرة، وكثير منها يتكرر في السورة
        // («إن الله غفور رحيم»)، فإذا كان المقطع إلى آخر السورة لم يقفل «تلاوة» على موضعه لكثرة أمثالها فيه.
        // ويتابعه «تلاوة» إن قرأ بعد آخر المقطع؛ ونوسّعه إلى آخر النص حين يبلغ آيته الأخيرة (widen)
        const to = why === 'stop' ? Math.min(map.lastAyah, kp + 2) : map.lastAyah;
        this.narrow = to < map.lastAyah ? to : 0;
        this.away = null;
        const id = await Engine.start({ surah: +ctx.surah, fromAyah: from, toAyah: Math.max(from, to) }, (m) => this.message(m));
        Engine.note({ e: 'reopen', why, P: ctx.pos, from, to, sid: id });
        Engine.saveTrace();
        if (!this.active) { Engine.drop(id); return; }
        this.sid = id;
        const pend = this.pend || [];
        this.pend = [];
        for (const pcm of pend) Engine.audio(id, pcm);
      } catch (e) {
        if (this.active) this.onError('engine-run', e && e.message);
      }
    }
    /**
     * آخر النص: «تلاوة» لا يحكم على الكلمة الأخيرة حتى تنتهي الجلسة (لا كلمة بعدها)، فإذا وقف القارئ عندها
     * أنهينا الجلسة بأنفسنا: تُحسم الأخطاء المفتوحة وتُعتمد الكلمة الأخيرة، فيكتمل النص ويتوقف التسميع تلقائياً.
     * quietWall: وقفة بالساعة (المؤقّت) إن لم يصل وقت صوت جديد.
     */
    maybeEnd(quietWall) {
      const A = this.adapter;
      if (!A || !this.active || this.ending || !this.sid || A.head < 0) return;
      const ctx = this.context() || {};
      const N = (ctx.words || []).length;
      if (!N || (ctx.pos | 0) >= N) return;
      const quiet = A.clock - A.headT;
      if ((A.head >= N - 1 && (quiet >= 1200 || quietWall)) || (A.head >= N - 2 && quiet >= 2500)) this.autoEnd();
    }
    async autoEnd() {
      this.ending = true;
      clearTimeout(this.settleT);
      const sid = this.sid;
      this.sid = 0;
      this.pend = [];
      let events = [];
      try { events = await Engine.end(sid); } catch (e) { /* ignore */ }
      Engine.drop(sid);
      Engine.note({ e: 'autoEnd', sid, n: events.length });
      this.handle(events, true);
      // اكتمل النص: يوقف التطبيق الاستماع ويعرض النتيجة (stop)
      if (!this.active) { this.ending = false; return; }
      // لم يكتمل (خطأ ينتظر التصحيح، أو وقف قبل آخره): جلسة جديدة من موضعه، والميكروفون مفتوح كما هو
      try { await this.reopen('end'); } finally { this.ending = false; }
    }
    close() {
      if (this.tap) { try { this.tap.stop(); } catch (e) { /* ignore */ } }
      if (this.ac) { try { this.ac.close(); } catch (e) { /* ignore */ } }
      this.tap = null; this.ac = null;
    }
    stop() {
      const sid = this.sid;
      if (this.tap && this.active) { try { this.tap.flushAudio(); } catch (e) { /* ignore */ } }
      this.active = false;
      clearTimeout(this.settleT);
      this.close();
      this.onState('idle');
      if (!sid) return Promise.resolve();
      this.sid = 0;
      // ننهي الجلسة: يُحسم كل خطأ مفتوح وتُعتمد الكلمة الأخيرة
      return Engine.end(sid).then((events) => { this.handle(events, true, false, true); }).catch(() => {}).finally(() => { Engine.drop(sid); Engine.note({ e: 'stop', sid }); Engine.saveTrace(); });
    }
  }

  const API = { Engine, Adapter, Listener, makeMap, heardText, TIERS, MERGED };
  if (typeof module === 'object' && module.exports) module.exports = API;
  else root.Tilawa = API;
})(typeof window !== 'undefined' ? window : globalThis);
