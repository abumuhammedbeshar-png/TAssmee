/*
 * matcher.js — محرّك التسميع
 * يطابق ما يقوله المستخدم (نص من التعرّف على الكلام) مع النص المحفوظ كلمةً كلمة،
 * بمحاذاة مرنة (برمجة ديناميكية) تتسامح مع أخطاء التعرّف وتكرار القارئ للكلمات.
 */
(function (root) {
  'use strict';

  // التشكيل وعلامات المصحف والتطويل
  const DIAC = /[ؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿـ]/g;

  /*
   * الأعداد: تعرّف الكلام يكتب «ثلاثة» و«ثلاثة وعشرون» أرقاماً (3، 23)، والكتاب يكتبها كلمات.
   * نحوّل العدد إلى كلماته العربية موصولةً («ثلاثهوعشرون») فيطابق الكلمات بالدمج، والرقم بالرقم.
   */
  const ONES = ['', 'واحد', 'اثنان', 'ثلاثه', 'اربعه', 'خمسه', 'سته', 'سبعه', 'ثمانيه', 'تسعه'];
  const TEENS = ['عشره', 'احدعشر', 'اثناعشر', 'ثلاثهعشر', 'اربعهعشر', 'خمسهعشر', 'ستهعشر', 'سبعهعشر', 'ثمانيهعشر', 'تسعهعشر'];
  const TENS = ['', '', 'عشرون', 'ثلاثون', 'اربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const HUNDREDS = ['', 'مايه', 'مايتان', 'ثلاثمايه', 'اربعمايه', 'خمسمايه', 'ستمايه', 'سبعمايه', 'ثمانمايه', 'تسعمايه'];
  function below1000(n) {
    const h = Math.floor(n / 100), r = n % 100, parts = [];
    if (h) parts.push(HUNDREDS[h]);
    if (r >= 20) parts.push(r % 10 ? ONES[r % 10] + 'و' + TENS[Math.floor(r / 10)] : TENS[Math.floor(r / 10)]);
    else if (r >= 10) parts.push(TEENS[r - 10]);
    else if (r) parts.push(ONES[r]);
    return parts.join('و');
  }
  function numWords(n) {
    if (n === 0) return 'صفر';
    const th = Math.floor(n / 1000), r = n % 1000, parts = [];
    if (th === 1) parts.push('الف');
    else if (th === 2) parts.push('الفان');
    else if (th >= 3 && th <= 10) parts.push(below1000(th) + 'الاف');
    else if (th > 10) parts.push(below1000(th) + 'الف');
    if (r) parts.push(below1000(r));
    return parts.join('و');
  }

  function norm(w) {
    if (!w) return '';
    let s = String(w).normalize('NFKC')
      .replace(/و[\u064B-\u065F]*\u0670/g, 'ا') // الرسم العثماني: الصلوٰة → الصلاة
      .replace(DIAC, '');
    s = s
      .replace(/[أإآٱٲٳٵ]/g, 'ا')
      .replace(/ؤ/g, 'و')
      .replace(/[ئىی]/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ک/g, 'ك')
      .replace(/ء/g, '')
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
    // عدد مكتوب بالأرقام (وحده، أو بعد حرف عطف/جر: «و3»، «ب5») ← كلماته
    const m = /^([وبلفك]?)(\d{1,6})$/.exec(s);
    if (m && !(m[2].length > 1 && m[2][0] === '0')) s = m[1] + numWords(+m[2]);
    return s;
  }

  /** يقسم النص إلى كلمات؛ العلامات التي لا حروف فيها تُلحق بالكلمة السابقة للعرض فقط */
  function tokenize(text) {
    const out = [];
    const raw = String(text || '').normalize('NFKC').split(/\s+/);
    let pre = ''; // علامة بلا حروف في أول النص (مثل ۞) تُلحق بالكلمة التالية
    for (const t of raw) {
      if (!t) continue;
      const n = norm(t);
      if (!n) {
        if (out.length) out[out.length - 1].disp += ' ' + t;
        else pre += t + ' ';
        continue;
      }
      out.push({ disp: pre + t, n });
      pre = '';
    }
    return out;
  }

  /**
   * كلمات آية بالرسم العثماني (للعرض) مع نصّها الإملائي (للمطابقة): التعرّف على الكلام يكتب بالإملاء
   * («الصلاة» لا «ٱلصَّلَوٰةَ»)، فنقارن به. وحين يختلف عدد الكلمات («أَوَلَا» = «أو لا») نحاذي بينهما.
   * الرسم العثماني نفسه لا يُغيَّر.
   */
  function tokenizePair(disp, plain) {
    const U = tokenize(disp);
    if (!plain) return U;
    const E = String(plain).split(/\s+/).map(norm).filter(Boolean);
    if (E.length === U.length) return U.map((t, i) => ({ disp: t.disp, n: E[i] }));
    // محاذاة: كل كلمة عثمانية تقابل كلمة إملائية أو كلمتين أو ثلاثاً متتالية
    const m = U.length, k = E.length, INF = 1e9;
    const D = Array.from({ length: m + 1 }, () => new Array(k + 1).fill(INF));
    const B = Array.from({ length: m + 1 }, () => new Array(k + 1).fill(0));
    D[0][0] = 0;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= k; j++) {
        for (let w = 1; w <= 3 && w <= j; w++) {
          const c = D[i - 1][j - w] + (1 - sim(U[i - 1].n, E.slice(j - w, j).join(''))) + (w - 1) * 0.05;
          if (c < D[i][j]) { D[i][j] = c; B[i][j] = w; }
        }
      }
    }
    if (D[m][k] >= INF || D[m][k] / m > 0.45) return U; // لا تتقابلان: نكتفي بالرسم العثماني
    const out = new Array(m);
    for (let i = m, j = k; i > 0; i--) { const w = B[i][j]; out[i - 1] = { disp: U[i - 1].disp, n: E.slice(j - w, j).join('') }; j -= w; }
    return out;
  }

  function words(text) {
    return tokenize(text).map((t) => t.n);
  }

  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1), cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= n; j++) {
        const c = ca === b.charCodeAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
      }
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  }

  // الرسم العثماني يحذف الألف أو يضيفها (الكتٰب، يٰأيها): نعدّ الفرق في الألف وحده تشابهاً «قريباً»
  // لا يُقبل في الوضع الصارم
  const noAlef = (s) => s.replace(/ا/g, '');
  const loose = (a, b) => { const x = noAlef(a); return x.length > 1 && x === noAlef(b); };

  /** uth: قبول فرق الألف وحده (للرسم العثماني في القرآن). في الكتب يُعطَّل: «قال» و«قل» كلمتان مختلفتان */
  function sim(a, b, uth = true) {
    if (a === b) return 1;
    if (!a || !b) return 0;
    const s = 1 - lev(a, b) / Math.max(a.length, b.length);
    return uth && s < 0.8 && loose(a, b) ? 0.8 : s;
  }

  const STRICTNESS = { low: 0.6, mid: 0.72, high: 0.86 };
  // كلمات تردّد لا تُعدّ قراءة (بعد التطبيع)
  const FILLERS = new Set(['اه', 'ام', 'امم', 'مم', 'ممم', 'اا', 'اي', 'ايه', 'اوه', 'اها', 'ها', 'هم', 'يعني', 'um', 'uh', 'hmm', 'ah', 'eh']);
  const INS = 1.0;   // كلمة زائدة سُمعت (تكرار/ضوضاء) — تُتجاهل
  const DEL = 1.0;   // كلمة متوقعة لم تُقرأ
  const SUB = 1.05;  // كلمة خاطئة مكان كلمة متوقعة

  /**
   * محاذاة R (كلمات مسموعة) مع T (نافذة من النص تبدأ عند موضع القارئ).
   * بداية النافذة إلزامية، ونهايتها حرّة (لا يُحاسب على ما لم يصل إليه بعد).
   */
  function align(R, T, thr, uth = true) {
    const n = R.length, m = T.length;
    const W = m + 1;
    const D = new Float64Array((n + 1) * W).fill(Infinity);
    const B = new Int8Array((n + 1) * W);
    const S = new Float32Array((n + 1) * W);
    const at = (i, j) => i * W + j;
    const mthr = Math.max(thr, 0.88); // الدمج/الفصل يحتاج تطابقاً شبه تام كي لا يبتلع كلمة ساقطة
    D[0] = 0;
    for (let j = 1; j <= m; j++) { D[at(0, j)] = j * DEL; B[at(0, j)] = 3; }
    for (let i = 1; i <= n; i++) {
      D[at(i, 0)] = i * INS; B[at(i, 0)] = 2;
      for (let j = 1; j <= m; j++) {
        let best = Infinity, bk = 0, bs = 0;
        const s = sim(R[i - 1], T[j - 1], uth);
        const c1 = D[at(i - 1, j - 1)] + (s >= thr ? (1 - s) * 0.5 : SUB);
        if (c1 < best) { best = c1; bk = s >= thr ? 1 : 4; bs = s; }
        const c2 = D[at(i - 1, j)] + INS;
        if (c2 < best) { best = c2; bk = 2; }
        const c3 = D[at(i, j - 1)] + DEL;
        if (c3 < best) { best = c3; bk = 3; }
        if (j >= 2) { // كلمة مسموعة واحدة = كلمتان في النص (دمج)
          const cat = T[j - 2] + T[j - 1];
          let s2 = sim(R[i - 1], cat, uth);
          const lz = uth && thr <= 0.8 && loose(R[i - 1], cat);
          if (lz) s2 = Math.max(s2, 0.8);
          if (s2 >= mthr || lz) {
            const c = D[at(i - 1, j - 2)] + 0.1 + (1 - s2) * 0.5;
            if (c < best) { best = c; bk = 5; bs = s2; }
          }
        }
        if (i >= 2) { // كلمتان مسموعتان = كلمة واحدة في النص (فصل)
          const cat = R[i - 2] + R[i - 1];
          let s3 = sim(cat, T[j - 1], uth);
          const lz = uth && thr <= 0.8 && loose(cat, T[j - 1]);
          if (lz) s3 = Math.max(s3, 0.8);
          if (s3 >= mthr || lz) {
            const c = D[at(i - 2, j - 1)] + 0.1 + (1 - s3) * 0.5;
            if (c < best) { best = c; bk = 6; bs = s3; }
          }
        }
        if (j >= 3) { // كلمة مسموعة = ثلاث قطع في النص (نصوص PDF المقطّعة)
          const cat3 = T[j - 3] + T[j - 2] + T[j - 1];
          const s4 = sim(R[i - 1], cat3, uth);
          if (s4 >= mthr) {
            const c = D[at(i - 1, j - 3)] + 0.15 + (1 - s4) * 0.5;
            if (c < best) { best = c; bk = 7; bs = s4; }
          }
        }
        D[at(i, j)] = best; B[at(i, j)] = bk; S[at(i, j)] = bs;
      }
    }
    let end = 0, bestCost = Infinity;
    for (let j = 0; j <= m; j++) {
      const c = D[at(n, j)];
      if (c < bestCost - 1e-9 || (Math.abs(c - bestCost) < 1e-9 && j > end)) { bestCost = c; end = j; }
    }
    const ops = [];
    let i = n, j = end;
    while (i > 0 || j > 0) {
      const k = B[at(i, j)];
      if (k === 1) { ops.push({ type: 'M', r: [i - 1], t: [j - 1], sim: S[at(i, j)] }); i--; j--; }
      else if (k === 4) { ops.push({ type: 'S', r: [i - 1], t: [j - 1] }); i--; j--; }
      else if (k === 2) { ops.push({ type: 'I', r: [i - 1], t: [] }); i--; }
      else if (k === 3) { ops.push({ type: 'D', r: [], t: [j - 1] }); j--; }
      else if (k === 5) { ops.push({ type: 'M', r: [i - 1], t: [j - 2, j - 1], sim: S[at(i, j)] }); i--; j -= 2; }
      else if (k === 6) { ops.push({ type: 'M', r: [i - 2, i - 1], t: [j - 1], sim: S[at(i, j)] }); i -= 2; j--; }
      else if (k === 7) { ops.push({ type: 'M', r: [i - 1], t: [j - 3, j - 2, j - 1], sim: S[at(i, j)] }); i--; j -= 3; }
      else break;
    }
    ops.reverse();
    return { ops, end, cost: bestCost };
  }

  const countM = (ops) => ops.reduce((a, o) => a + (o.type === 'M' ? o.t.length : 0), 0);

  /**
   * جلسة تسميع على قائمة كلمات.
   * الحالات: p = لم تُقرأ، ok = صحيحة، err = خطأ/سقط، skip = تخطّاها القارئ، hint = كُشفت بتلميح
   */
  class Session {
    constructor(list, opts) {
      this.T = list.map((w) => (typeof w === 'string' ? norm(w) : w.n));
      this.N = this.T.length;
      this.state = new Array(this.N).fill('p');
      this.heard = new Array(this.N).fill('');
      this.pos = 0;
      this.start = 0;
      this.trail = [];
      this.setStrictness((opts && opts.strictness) || 'mid');
      this.lz = !(opts && opts.uthmani === false);
      // وضع «التوقف عند الخطأ»: يُنبَّه القارئ فوراً، ولا يتقدّم حتى يصحّح الكلمة
      this.stop = !!(opts && opts.stop);
      this.fixed = new Set(); // كلمات أخطأ فيها ثم صحّحها
      this.lastInterimErr = -1; // خطأ نُبّه إليه من نتيجة مؤقتة في العبارة الجارية
      this.seenErr = -1; // خطأ رأته معاينة واحدة («المعلّم»): ننبّه حين تراه الثانية أيضاً
      this.cut = null;          // كلمات العبارة الجارية التي اعتُمدت من نتيجة مؤقتة
      this.cutErr = -1;         // موضع الكلمة الخاطئة فيها
      this.tries = new Map();   // محاولات قريبة لكلمة تنتظر التصحيح (لعلّ الخلل في السماع)
    }
    setStrictness(k) { this.thr = STRICTNESS[k] || STRICTNESS.mid; }
    get done() { return this.pos >= this.N; }
    /** إلحاق كلمات بآخر النص (الصفحة التالية من الكتاب) دون قطع التسميع */
    extend(list) {
      for (const w of list) { this.T.push(typeof w === 'string' ? norm(w) : w.n); this.state.push('p'); this.heard.push(''); }
      this.N = this.T.length;
    }
    /** هل ننتظر من القارئ تصحيح الكلمة التي عند المؤشر؟ */
    get waiting() { return this.stop && this.pos < this.N && this.state[this.pos] === 'err' && !this.fixed.has(this.pos); }

    setPos(i) {
      this.pos = Math.max(0, Math.min(this.N, i | 0));
      this.trail = [];
      if (!this.touched()) this.start = this.pos;
    }
    touched() { return this.state.some((s) => s !== 'p'); }

    reset(from) {
      this.state.fill('p'); this.heard.fill('');
      this.trail = [];
      this.fixed.clear();
      this.lastInterimErr = -1; this.cut = null; this.cutErr = -1; this.tries.clear(); this.seenErr = -1;
      this.pos = this.start = Math.max(0, Math.min(this.N, from | 0));
    }

    _window(n) { return this.T.slice(this.pos, Math.min(this.N, this.pos + n * 2 + 8)); }

    /** معاينة بلا حفظ: الكلمات التي يبدو أنها قُرئت صحيحة الآن (لنتائج التعرّف المؤقتة) */
    preview(text) {
      if (this.done) return [];
      let R = words(text);
      // وضع التوقف: ما اعتُمد من العبارة الجارية لا يُعاد، والمؤشر لا يتجاوز كلمة تنتظر التصحيح
      if (this.stop) {
        if (this.cut) { let k = 0; while (k < this.cut.length && k < R.length && R[k] === this.cut[k]) k++; R = R.slice(k); }
        if (this.waiting) {
          const { ops } = align(R, this._window(R.length), this.thr, this.lz);
          const f = ops.find((o) => o.type !== 'I');
          if (!(f && f.type === 'M' && f.t[0] === 0)) return [];
          return f.t.map((t) => this.pos + t);
        }
      }
      if (!R.length) return [];
      const { ops } = align(R, this._window(R.length), this.thr, this.lz);
      const out = [];
      for (const o of ops) if (o.type === 'M') for (const t of o.t) out.push(this.pos + t);
      return out;
    }

    /**
     * اعتماد عبارة نهائية من التعرّف.
     * opts.conf: ثقة التعرّف (٠–١). الثقة المنخفضة أو المطابقة الضعيفة لا تُخطّئ القارئ،
     * بل تُعلّم الكلمات «لم تُتحقَّق» كي لا يُتَّهم الحافظ بخطأ لم يرتكبه.
     */
    feed(text, opts) {
      opts = opts || {};
      if (this.stop) return this._feedStop(text, opts) || { changed: [], jumped: false };
      const toks = tokenize(text);
      const R = toks.map((t) => t.n);
      if (!R.length) return { changed: [], jumped: false };
      let base = this.pos;
      let ops = [], end = 0;
      if (!this.done) ({ ops, end } = align(R, this._window(R.length), this.thr, this.lz));
      let jumped = false;
      const changed = [];

      if (countM(ops) === 0 && R.length >= 3) {
        // القارئ ليس حيث نظن: نبحث عمّا يقرؤه أمام المؤشر، ثم خلفه (إن عاد إلى موضع سابق)
        // القفز للأمام يحتاج ٤ كلمات متطابقة على الأقل (أقل ضرراً أن نتأخر من أن نقفز خطأً)
        const j = (this.done ? null : this._find(R, this.pos + 1, Math.min(this.N, this.pos + 800), false, 4)) ||
          this._find(R, Math.max(0, this.pos - 1500), this.pos, true, 3);
        if (j) {
          for (let k = this.pos; k < j.at; k++) {
            if (this.state[k] === 'p') { this.state[k] = 'skip'; changed.push(k); }
          }
          base = j.at; ops = j.ops; end = j.end; jumped = true;
          this.trail = [];
        }
      }

      // جودة مطابقة هذه العبارة: كم كلمة متوقّعة طابقت مقابل ما خُطّئ أو سقط
      let mN = 0, badN = 0;
      for (const o of ops) {
        if (o.type === 'M') mN += o.t.length;
        else if (o.type === 'S' || o.type === 'D') badN++;
      }
      const quality = mN + badN ? mN / (mN + badN) : 1;
      const lowConf = opts.conf != null && opts.conf > 0 && opts.conf < 0.55;
      const soft = lowConf || (badN >= 2 && quality < 0.5);
      const bad = soft ? 'skip' : 'err';

      let seenM = false;
      const trailText = this.trail.join(' ');
      let usedTrail = false;
      for (const o of ops) {
        if (o.type === 'M') {
          seenM = true;
          for (const t of o.t) { const g = base + t; if (this.state[g] === 'p' || this.state[g] === 'skip') { this.state[g] = 'ok'; changed.push(g); } }
        } else if (o.type === 'S') {
          const g = base + o.t[0];
          this.state[g] = bad; this.heard[g] = soft ? '' : toks[o.r[0]].disp; changed.push(g);
        } else if (o.type === 'D') {
          const g = base + o.t[0];
          if (this.state[g] === 'p') {
            this.state[g] = bad;
            if (!soft && !seenM && trailText && !usedTrail) { this.heard[g] = trailText; usedTrail = true; }
            changed.push(g);
          }
        }
      }
      // الكلمات الزائدة في آخر العبارة: قد تكون خطأً لم يُحسم بعد
      const tail = [];
      for (let k = ops.length - 1; k >= 0 && ops[k].type === 'I'; k--) tail.unshift(toks[ops[k].r[0]].disp);
      this.trail = end > 0 || tail.length ? tail : this.trail;
      this.pos = base + end;
      return { changed, jumped };
    }

    /* ---------- وضع «التوقف عند الخطأ» ---------- */

    /** يعتمد كلمة صحيحة (أو تصحيح كلمة أخطأ فيها) ويتقدّم بعدها */
    _okAt(g, changed, corrected) {
      const s = this.state[g];
      if (s === 'err' && !this.fixed.has(g)) { this.fixed.add(g); this.tries.delete(g); changed.push(g); corrected.push(g); }
      else if (s === 'p' || s === 'skip') { this.state[g] = 'ok'; changed.push(g); }
      if (g >= this.pos) this.pos = g + 1;
    }
    /**
     * محاولة جديدة قريبة من الكلمة المنتظرة ولم تُقبل: بعد محاولتين قريبتين نرجّح أن الخلل في السماع
     * لا في الحفظ، فنتجاوز الكلمة دون احتسابها خطأً («لم تُتحقَّق») كي لا يعلق القارئ.
     */
    _tryRelease(g, close, changed) {
      if (!close) return false;
      const n = (this.tries.get(g) || 0) + 1;
      if (n < 2) { this.tries.set(g, n); return false; }
      this.tries.delete(g);
      this.state[g] = 'skip'; changed.push(g);
      if (g >= this.pos) this.pos = g + 1;
      return true;
    }
    /** يسجّل الخطأ ويوقف القارئ عنده */
    _errAt(g, heard, changed) {
      const s = this.state[g];
      if (s === 'p' || s === 'skip') { this.state[g] = 'err'; changed.push(g); }
      if (heard) this.heard[g] = heard;
      this.pos = g;
      this.trail = [];
    }

    /** كلمة زائدة لا تُعدّ محاولة للكلمة المنتظرة: تردّد («آه»…) أو إعادة لما قُرئ قبلها */
    _noise(n) {
      if (!n || n.length <= 1 || FILLERS.has(n)) return true;
      for (let k = Math.max(0, this.pos - 6); k < this.pos; k++) if (sim(n, this.T[k], this.lz) >= this.thr) return true;
      return false;
    }

    /**
     * عبارة في وضع التوقف: نعتمد الصحيح حتى أول خطأ، ثم نتوقف عنده وننبّه.
     * opts.interim: نتيجة مؤقتة (القارئ ما زال يقرأ) — نحكم فقط إن تجاوز القارئ الخطأ فعلاً
     * (تلته كلمة مطابقة)، أو صحّح الكلمة المنتظرة وتابع. يعيد null إن لم يكن هناك ما يُعتمد بعد.
     * النتيجة: {changed, corrected, jumped, error?, heard?, again?, quiet?, unclear?, at?, revoked?}
     *  again: لم يصحّح الكلمة المنتظرة بعد · quiet: نُبّه إليها أثناء العبارة نفسها فلا داعي لتنبيه ثانٍ
     */
    _feedStop(text, opts) {
      opts = opts || {};
      const interim = !!opts.interim;
      const all = tokenize(text);
      const quietErr = this.lastInterimErr, cut = this.cut, cutErr = this.cutErr;
      if (!interim) { this.lastInterimErr = -1; this.cut = null; this.cutErr = -1; }
      // ما اعتُمد من هذه العبارة في نتيجة مؤقتة سابقة لا يُعاد تقييمه: نبدأ بعده
      let skip = 0;
      if (cut) while (skip < cut.length && skip < all.length && all[skip].n === cut[skip]) skip++;
      const toks = skip ? all.slice(skip) : all;
      const R = toks.map((t) => t.n);
      if (!R.length || this.done) return null;
      const waiting = this.waiting, pos0 = this.pos;
      // الكلمة التي خُطّئ فيها من نتيجة مؤقتة تغيّرت في النص النهائي (خلل عابر في السماع)
      const revised = cutErr >= 0 && skip <= cutErr;
      const consume = (ri) => { if (interim && ri >= 0) this.cut = all.slice(0, skip + ri + 1).map((t) => t.n); };
      let base = this.pos;
      let { ops } = align(R, this._window(R.length), this.thr, this.lz);
      let jumped = false;
      const changed = [], corrected = [];
      const out = (x) => Object.assign({ changed, jumped, corrected }, x);

      if (!interim && !waiting && countM(ops) === 0 && R.length >= 3) {
        // القارئ في موضع آخر (ولا ننتظر منه تصحيحاً): نتابعه كما في الوضع العادي
        const j = this._find(R, this.pos + 1, Math.min(this.N, this.pos + 800), false, 4) ||
          this._find(R, Math.max(0, this.pos - 1500), this.pos, true, 3);
        if (j) {
          for (let k = this.pos; k < j.at; k++) if (this.state[k] === 'p') { this.state[k] = 'skip'; changed.push(k); }
          base = j.at; ops = j.ops; jumped = true;
          this.pos = j.at;
        }
      }

      let mN = 0, badN = 0;
      for (const o of ops) { if (o.type === 'M') mN += o.t.length; else if (o.type === 'S' || o.type === 'D') badN++; }
      const lowConf = opts.conf != null && opts.conf > 0 && opts.conf < 0.55;
      const soft = lowConf || (badN >= 2 && mN / (mN + badN) < 0.5);
      if (interim && soft) return null;

      // في النتيجة المؤقتة آخر كلمة غير مستقرة: الخطأ يتأكد بكلمة مطابقة بعده
      // (والكلمة الساقطة تحتاج كلمتين بعدها أو كلمة ليست الأخيرة)
      const confirmed = (k) => {
        let n = 0, notLast = false;
        for (let q = k + 1; q < ops.length; q++) if (ops[q].type === 'M') { n += ops[q].r.length; if (ops[q].r.some((i) => i < R.length - 1)) notLast = true; }
        return ops[k].type === 'S' ? n >= 1 : n >= 2 || notLast;
      };
      if (interim) {
        const first = ops.findIndex((o) => o.type !== 'I');
        if (first < 0) return null;
        if (waiting) {
          // التصحيح: الكلمة المنتظرة ثم كلمة بعدها
          const o = ops[first];
          if (!(o.type === 'M' && o.t[0] === 0)) return null;
          if (!(o.t.length > 1 || ops.slice(first + 1).some((x) => x.type === 'M'))) return null;
        } else {
          const e = ops.findIndex((o) => o.type === 'S' || o.type === 'D');
          if (e < 0 || !confirmed(e)) return null;
        }
      }

      let lastR = -1, released;
      for (let k = 0; k < ops.length; k++) {
        const o = ops[k];
        if (o.type === 'I') continue;
        if (o.type === 'M') { for (const t of o.t) this._okAt(base + t, changed, corrected); lastR = Math.max(lastR, ...o.r); continue; }
        // أول خطأ (كلمة مختلفة أو ساقطة): نتوقف عنده
        const g = base + o.t[0];
        if (this.fixed.has(g)) { if (g >= this.pos) this.pos = g + 1; continue; }
        if (interim && !confirmed(k)) break; // لم يتأكد بعد: نكتفي بما قبله
        if (soft) { this.pos = g; this.trail = []; return out({ unclear: true, at: g, released }); }
        const again = waiting && g === pos0;
        if (again && !interim && quietErr !== g && released == null &&
            this._tryRelease(g, o.type === 'S' && sim(R[o.r[0]], this.T[g], this.lz) >= 0.5, changed)) { released = g; continue; }
        this._errAt(g, o.type === 'S' ? o.r.map((i) => toks[i].disp).join(' ') : '', changed);
        if (interim) {
          this.lastInterimErr = g;
          if (o.type === 'S') { consume(o.r[o.r.length - 1]); this.cutErr = skip + o.r[0]; } else consume(lastR);
        }
        return out({ error: g, heard: this.heard[g], again, quiet: again && quietErr === g, released });
      }
      this.trail = [];
      if (interim) { consume(lastR); return changed.length ? out({}) : null; }
      if (released != null) return out({ released });

      // تصحيح لخطأ نُبّه إليه من نتيجة مؤقتة في العبارة نفسها، والنص النهائي غيّر الكلمة الخاطئة:
      // كان خللاً عابراً في السماع لا خطأ من القارئ، فلا يُحسب عليه
      let revoked;
      if (quietErr >= 0 && corrected.includes(quietErr) && revised) {
        {
          this.fixed.delete(quietErr); this.state[quietErr] = 'ok'; this.heard[quietErr] = '';
          corrected.splice(corrected.indexOf(quietErr), 1);
          revoked = quietErr;
        }
      }
      if (this.pos < this.N) {
        // كلمات زائدة في آخر العبارة (بعد الوقفة): محاولة للكلمة المنتظرة لم تُصب ← خطأ يُنبَّه إليه الآن
        const tail = [];
        for (let k = ops.length - 1; k >= 0 && ops[k].type === 'I'; k--) tail.unshift(ops[k].r[0]);
        const real = tail.filter((i) => !this._noise(R[i]));
        if (real.length) {
          const g = this.pos;
          const again = waiting && g === pos0;
          if (again && quietErr !== g && this._tryRelease(g, real.length <= 2 && sim(R[real[0]], this.T[g], this.lz) >= 0.5, changed)) return out({ released: g, revoked });
          // ما سُمع مكان الكلمة: أول كلمتين (وإن تابع القارئ طويلاً دون تصحيح نُبقي ما سُمع أولاً)
          this._errAt(g, again && real.length > 2 ? '' : real.slice(0, 2).map((i) => toks[i].disp).join(' '), changed);
          return out({ error: g, heard: this.heard[g], again, quiet: again && quietErr === g, revoked });
        }
      }
      return out({ revoked });
    }

    /** انتهت العبارة دون نتيجة نهائية (أُعيد تشغيل التعرّف): ننسى ما اعتُمد منها مؤقتاً */
    endPhrase() { this.cut = null; this.cutErr = -1; this.lastInterimErr = -1; this.seenErr = -1; }

    /** نتيجة مؤقتة من تعرّف المتصفح: نُنبّه إلى الخطأ فور تجاوزه دون انتظار الوقفة */
    checkInterim(text) { return this.stop ? this._feedStop(text, { interim: true }) : null; }

    /**
     * حكم جاهز في وضع التوقف (محرّك «المعلّم»): الصحيح حتى أول خطأ، ثم نتوقف عنده.
     * interim: معاينة أثناء القراءة — نحكم فقط إن تلت الخطأَ كلمةٌ صحيحة، أو صحّح المنتظرة وتابع.
     */
    _applyStop(res, interim, opts) {
      if (!res || !res.judged || !res.judged.length || this.done) return null;
      const changed = [], corrected = [];
      const waiting = this.waiting, pos0 = this.pos;
      const quietErr = this.lastInterimErr;
      if (!interim) { this.lastInterimErr = -1; this.seenErr = -1; }
      const jumped = !!res.jumped;
      const out = (x) => Object.assign({ changed, jumped, corrected }, x);
      const valid = res.judged.filter((j) => j.i >= 0 && j.i < this.N).sort((a, b) => a.i - b.i);
      let js;
      if (waiting) {
        js = valid.filter((j) => j.i >= pos0);
        if (!js.length) return interim ? null : out({}); // يعيد ما قبل الخطأ: ننتظره
        const j0 = js[0];
        if (!(j0.i === pos0 && j0.st === 'ok')) {
          if (interim) return null;
          if (j0.i === pos0 && j0.st === 'skip') return out({ unclear: true, at: pos0 });
          // حاول الكلمة نفسها (حُكم عليها) مرتين ولم تُقبل: نتجاوزها دون احتسابها، ونتابع ما بعدها
          if (quietErr !== pos0 && this._tryRelease(pos0, j0.i === pos0 && j0.st === 'err', changed)) {
            const rest = this._applyStop(Object.assign({}, res, { judged: js.slice(1) }), false);
            return Object.assign(rest || out({}), { released: pos0, changed: changed.concat(rest ? rest.changed : []) });
          }
          if (j0.i === pos0 && j0.heard) this.heard[pos0] = j0.heard;
          return out({ error: pos0, heard: this.heard[pos0], again: true, quiet: quietErr === pos0, why: j0.i === pos0 ? j0.why : undefined });
        }
        if (interim && !js.slice(1).some((j) => j.st === 'ok')) return null;
      } else {
        // انتقل القارئ إلى موضع آخر: نتابعه من أول ما قرأ
        if (jumped && valid.length) { js = valid; this.pos = Math.min(this.pos, valid[0].i); } else js = valid.filter((j) => j.i >= pos0);
        if (interim) {
          const e = js.findIndex((j) => j.st === 'err' && !this.fixed.has(j.i));
          if (e < 0 || !js.slice(e + 1).some((j) => j.st === 'ok')) return null;
        }
      }
      for (let k = 0; k < js.length; k++) {
        const j = js[k];
        if (j.st === 'ok') { this._okAt(j.i, changed, corrected); continue; }
        if (j.st === 'skip') {
          if (this.state[j.i] === 'p') { this.state[j.i] = 'skip'; changed.push(j.i); }
          if (j.i >= this.pos) this.pos = j.i + 1;
          continue;
        }
        if (j.st !== 'err') continue;
        if (this.fixed.has(j.i) || this.state[j.i] === 'ok') { if (j.i >= this.pos) this.pos = j.i + 1; continue; }
        if (interim && !js.slice(k + 1).some((x) => x.st === 'ok')) break;
        // معاينة واحدة قد تسيء السماع ثم تصحّحه التالية: لا ننبّه حتى تراه معاينتان متتاليتان (نحو ٠٫٦ ث)
        if (interim && opts && opts.twice && this.seenErr !== j.i) { this.seenErr = j.i; break; }
        this._errAt(j.i, j.heard, changed);
        if (interim) this.lastInterimErr = j.i;
        // why: سبب الخطأ إن عرفه المحرّك (مثل {vowel: {heard, want}}: حركة مختلفة)
        return out({ error: j.i, heard: this.heard[j.i], why: j.why });
      }
      this.trail = [];
      return interim && !changed.length ? null : out({});
    }
    applyInterim(res) { return this.stop ? this._applyStop(res, true, { twice: !!(res && res.twice) }) : null; }

    /**
     * اعتماد حكم جاهز على الكلمات (من محرّك «المعلّم» الذي يحكم بنفسه بالمقارنة الصوتية).
     * res.judged: [{i, st: 'ok'|'err'|'skip', heard}] · res.pos: الموضع الجديد · res.jumped
     * لا نُخطّئ كلمة قبل الموضع الحالي (القارئ يعيد ما قرأه)، ولا نغيّر «صحيحة» إلى «خطأ».
     */
    apply(res) {
      if (res && res.late) return this.late(res.late.i, res.late.heard) || { changed: [], jumped: false, corrected: [] };
      if (res && res.revoke) return this.revoke(res.revoke.i, res.revoke.st) || { changed: [], jumped: false, corrected: [] };
      if (this.stop) return this._applyStop(res, false) || { changed: [], jumped: false };
      const changed = [];
      const lim = this.pos;
      for (const j of (res && res.judged) || []) {
        const g = j.i;
        if (!(g >= 0 && g < this.N)) continue;
        const s = this.state[g];
        if (j.st === 'ok') {
          if (s === 'p' || s === 'skip') { this.state[g] = 'ok'; changed.push(g); }
        } else if (g >= lim || res.jumped) {
          if (j.st === 'err' && (s === 'p' || s === 'skip')) { this.state[g] = 'err'; this.heard[g] = j.heard || ''; changed.push(g); }
          else if (j.st === 'skip' && s === 'p') { this.state[g] = 'skip'; changed.push(g); }
        }
      }
      if (res && res.pos != null) this.pos = Math.max(0, Math.min(this.N, res.pos | 0));
      this.trail = [];
      return { changed, jumped: !!(res && res.jumped) };
    }

    /**
     * تنبيه سحبه المحرّك (تبيّن أن الكلمة قُرئت صحيحة، أو لم يكن الحكم واضحاً): تعود الكلمة صحيحة (أو «لم تُتحقَّق»)
     * دون أن تُحسب خطأً، وإن كان القارئ ينتظر عندها في وضع «التوقف» يتابع.
     */
    revoke(g, st) {
      if (!(g >= 0 && g < this.N) || this.state[g] !== 'err' || this.fixed.has(g)) return null;
      this.state[g] = st === 'skip' ? 'skip' : 'ok';
      this.heard[g] = '';
      this.tries.delete(g);
      if (this.pos === g) { this.pos = g + 1; this.trail = []; }
      return { changed: [g], jumped: false, corrected: [], revoked: g, withdrawn: true };
    }

    /**
     * خطأ حُكم عليه بعد أن اعتُمدت الكلمة (محرّك «تلاوة» قد يحسم الخطأ متأخراً): نُخطّئها،
     * وفي وضع «التوقف» نعود إليها فلا يتقدّم القارئ حتى يصحّحها (وما بعدها يُقرأ من جديد).
     */
    late(g, heard) {
      if (!(g >= 0 && g < this.N) || (this.state[g] !== 'ok' && this.state[g] !== 'skip')) return null;
      const changed = [g];
      this.state[g] = 'err';
      this.heard[g] = heard || '';
      this.fixed.delete(g);
      if (!this.stop) return { changed, jumped: false, corrected: [] };
      for (let k = g + 1; k < this.pos; k++) if (this.state[k] === 'ok' || this.state[k] === 'skip') { this.state[k] = 'p'; changed.push(k); }
      this.pos = g;
      this.trail = [];
      return { changed, jumped: false, corrected: [], error: g, heard: this.heard[g], late: true };
    }

    /**
     * من بين احتمالات التعرّف على العبارة نفسها (n-best) نختار الأقرب إلى النص المتوقَّع:
     * كثيراً ما يكون الاحتمال الأول خطأً في السماع والصحيحُ ثانياً. الأول يُفضَّل عند التساوي.
     */
    bestOf(texts) {
      const list = (texts || []).filter((t) => t && words(t).length);
      if (list.length < 2 || this.done) return list[0] || '';
      let best = list[0], bestScore = -Infinity;
      for (const t of list) {
        const R = words(t);
        const T = this._window(R.length);
        const { ops } = align(R, T, this.thr, this.lz);
        let sc = 0;
        for (const o of ops) {
          // المطابقة تُحسب بدرجة التشابه لا بمجرد تجاوز الحدّ: «اللفظ» أقرب إلى «اللفظ» من «اللحظ»
          if (o.type === 'M') sc += o.t.length * sim(o.r.map((i) => R[i]).join(''), o.t.map((j) => T[j]).join(''), this.lz);
          else if (o.type === 'S' || o.type === 'D') sc -= 1;
          else if (o.type === 'I') sc -= 0.5;
        }
        if (sc > bestScore + 1e-9) { bestScore = sc; best = t; }
      }
      return best;
    }

    _find(R, from, to, last, min) {
      const need = Math.max(min || 3, Math.ceil(R.length * 0.7));
      let found = null;
      for (let k = from; k < to; k++) {
        if (sim(R[0], this.T[k], this.lz) < this.thr && sim(R[1], this.T[k], this.lz) < this.thr) continue;
        const T = this.T.slice(k, Math.min(this.N, k + R.length * 2 + 8));
        const a = align(R, T, this.thr, this.lz);
        const first = a.ops.find((o) => o.type !== 'I');
        const n = first && first.type === 'M' && first.t[0] === 0 ? countM(a.ops) : 0;
        // الأكثر تطابقاً؛ وعند التساوي: الأقرب إلى المؤشر
        if (n >= need && (!found || n > found.n || (last && n === found.n))) found = { at: k, ops: a.ops, end: a.end, n };
      }
      return found;
    }

    hint() {
      if (this.done) return -1;
      const g = this.pos;
      this.state[g] = 'hint';
      this.fixed.delete(g);
      this.pos++;
      this.trail = [];
      return g;
    }

    stats() {
      let ok = 0, err = 0, hint = 0, skip = 0;
      for (const s of this.state) {
        if (s === 'ok') ok++; else if (s === 'err') err++; else if (s === 'hint') hint++; else if (s === 'skip') skip++;
      }
      const judged = ok + err + hint;
      return { ok, err, hint, skip, judged, total: this.N, accuracy: judged ? Math.round((ok / judged) * 100) : 0 };
    }
  }

  const api = { norm, tokenize, tokenizePair, words, lev, sim, align, Session, STRICTNESS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Matcher = api;
})(typeof window !== 'undefined' ? window : globalThis);
