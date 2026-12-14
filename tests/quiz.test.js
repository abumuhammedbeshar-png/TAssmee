// اختبارات التمارين التفاعلية ومستوى الحفظ: node tests/quiz.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../js/matcher.js');
globalThis.Matcher = M;
const Q = require('../js/quiz.js');
let pass = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('✓', name); } catch (e) { console.log('✗', name, '\n   ', e.message); process.exitCode = 1; } };
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/quran-sample.json'), 'utf8')).surahs;
const mk = (n) => ({ n: +n, name: 'سورة ' + n, ayahs: FX[n].map((a) => ({ k: a.k, g: a.g, text: a.text })) });

t('الدروس تغطي آيات السورة كلها بالترتيب؛ ونص بلا أرقام صفحات يُقسَّم بنحو خمس صفحات من الكلمات', () => {
  for (const n of Object.keys(FX)) {
    const s = mk(n), sg = Q.segments(s.ayahs);
    assert.deepStrictEqual(sg.flatMap((x) => x.ayahs.map((a) => a.k)), s.ayahs.map((a) => a.k));
    assert.ok(sg.every((x) => x.ayahs.length === 1 || x.words <= 5 * 128), n + ' ' + sg.map((x) => x.words));
    assert.ok(sg.every((x) => !x.p0));
  }
});

t('كل سؤال سليم: إجابة واحدة صحيحة بين بدائل مختلفة، وتحقّق صحيح وخاطئ', () => {
  let total = 0;
  const types = {};
  for (const n of Object.keys(FX)) {
    const s = mk(n);
    for (const seg of Q.segments(s.ayahs)) {
      for (let seed = 1; seed <= 12; seed++) {
        const L = Q.buildLesson(s, seg, { seed, level: seed % 3, voice: seed % 2 === 0 });
        assert.ok(L.length >= 8, `${n}:${seg.from} lesson too short ${L.length}`);
        assert.strictEqual(new Set(L.map((q) => q.key)).size, L.length, 'duplicate question');
        for (const q of L) {
          total++; types[q.type] = (types[q.type] || 0) + 1;
          if (q.choices) {
            const ns = q.choices.map((c) => c.n);
            assert.strictEqual(new Set(ns).size, ns.length, 'choices not distinct ' + JSON.stringify(ns));
            assert.strictEqual(ns.filter((x) => x === q.answer).length, 1, 'answer not exactly once');
            assert.ok(q.choices.length >= 3);
            assert.ok(Q.check(q, q.answer));
            assert.ok(!Q.check(q, ns.find((x) => x !== q.answer)));
          } else if (q.type === 'arrange') {
            assert.deepStrictEqual(q.bank.map((b) => b.n).sort(), q.answer.slice().sort());
            assert.ok(Q.check(q, q.answer));
            assert.ok(!Q.check(q, q.bank.map((b) => b.n)) || q.bank.map((b) => b.n).join() === q.answer.join());
          } else if (q.type === 'recite') {
            assert.ok(Q.check(q, { ok: q.answer.length, total: q.answer.length }));
            assert.ok(!Q.check(q, { ok: 1, total: 4 }));
          }
        }
      }
    }
  }
  for (const k of ['next', 'missing', 'arrange', 'nextAyah', 'recite']) assert.ok(types[k] > 20, k + ' ' + types[k]);
  console.log('    ', total, 'سؤالاً', JSON.stringify(types));
});

t('البديل لا يصلح مكان الكلمة في سياقها (المتشابهات)', () => {
  const s = mk('55'); // «فبأي آلاء ربكما تكذبان» تتكرر
  for (let seed = 1; seed <= 40; seed++) {
    const L = Q.buildLesson(s, Q.segments(s.ayahs)[0], { seed });
    for (const q of L) {
      if (q.type === 'nextAyah') assert.ok(!/^فباي الاء ربكما تكذبان$/.test(M.words(q.prompt).join(' ')), 'repeated ayah as prompt');
      if (q.type === 'next' && q.before.length >= 2 && M.norm(q.before[q.before.length - 1]) === 'ربكما') assert.ok(q.choices.filter((c) => c.n === 'تكذبان').length === 1);
    }
  }
});

t('المستويات: ١٠٠ نقطة للمستوى الثاني ثم تزيد ٥٠', () => {
  assert.strictEqual(Q.levelOf(0).level, 1);
  assert.strictEqual(Q.levelOf(99).level, 1);
  assert.strictEqual(Q.levelOf(100).level, 2);
  assert.strictEqual(Q.levelOf(250).level, 3);
  assert.strictEqual(Q.levelOf(249).level, 2);
  for (let x = 0; x < 5000; x += 37) { const l = Q.levelOf(x); assert.ok(l.cur >= 0 && l.cur < l.need && l.pct >= 0 && l.pct <= 100); }
});

t('النقاط: التمارين + التسميع (المخفي أكثر)، ونقاط اليوم', () => {
  const now = Date.now();
  const ss = [{ kind: 'quran', ok: 30, hidden: true, date: now }, { kind: 'quran', ok: 50, hidden: false, date: now - 3 * 86400000 }, { kind: 'quiz', ok: 0, date: now }];
  const x = Q.xpTotals(ss, { xp: 120, days: { [Q.dayKey(now)]: 40 } });
  assert.strictEqual(x.total, 120 + 10 + 10);
  assert.strictEqual(x.today, 40 + 10);
});

t('الإتقان من النتائج: التسميع المخفي الكامل يرفعه، والجزئي أو الظاهر أقل، والتمارين وحدها حتى ٩٠', () => {
  const now = Date.now();
  const m1 = Q.mastery([{ kind: 'quran', ref: 112, total: 15, judged: 15, accuracy: 100, hidden: true, date: now }], {}, now);
  assert.strictEqual(m1[112].score, 100);
  const m2 = Q.mastery([{ kind: 'quran', ref: 67, total: 337, judged: 60, accuracy: 100, hidden: true, date: now }], {}, now);
  assert.ok(m2[67].score < 25, m2[67].score);
  const m3 = Q.mastery([{ kind: 'quran', ref: 112, total: 15, judged: 15, accuracy: 100, hidden: false, date: now }], {}, now);
  assert.strictEqual(m3[112].score, 70);
  const st = { sw: { 112: 15 } };
  for (let i = 0; i < 10; i++) Q.record(st, '112:1-4', true, 15);
  const m4 = Q.mastery([], st, now);
  assert.strictEqual(m4[112].score, 90);
  for (let i = 0; i < 10; i++) Q.record(st, '112:1-4', false, 15);
  assert.ok(Q.mastery([], st, now)[112].score < 50);
  assert.strictEqual(Q.memoLabel(90), 'محفوظة');
});

t('مستوى الحفظ: جزء عمّ كاملاً ≈ جزء واحد، ولا شيء = لم يُحدَّد', () => {
  const mast = {};
  for (let n = 78; n <= 114; n++) mast[n] = { score: 95 };
  const s = Q.summary(mast);
  assert.ok(Math.abs(s.juz - 1) < 0.05, s.juz);
  assert.strictEqual(s.memorized, 37);
  assert.strictEqual(s.tier, 'متوسط');
  assert.ok(s.perJuz[29] > 0.99 && s.perJuz[0] === 0);
  assert.strictEqual(Q.summary({}).tier, 'لم يُحدَّد بعد');
  const all = {}; for (let n = 1; n <= 114; n++) all[n] = { score: 100 };
  assert.ok(Math.abs(Q.summary(all).juz - 30) < 0.01);
  assert.strictEqual(Q.summary(all).tier, 'حافظ للقرآن');
});

t('بيانات الأجزاء: ٣٠ جزءاً متقاربة الحجم، ومجموع السور = المجموع', () => {
  const js = Q.JUZ_SIZE.slice(1);
  assert.strictEqual(js.length, 30);
  assert.ok(Math.max(...js) / Math.min(...js) < 1.25);
  assert.strictEqual(Q.SIZE.length, 114);
  assert.strictEqual(js.reduce((a, b) => a + b, 0), Q.TOTAL);
});

t('دروس على رسم مصحف المدينة: عرض عثماني ومقارنة إملائية، وأسئلة سليمة', () => {
  const H = fs.readFileSync(path.join(__dirname, '../data/quran-hafs.txt'), 'utf8').split('\n');
  const names = [], ay = [];
  for (const l of H) { if (l.startsWith('#S|')) { const p = l.split('|'); names[+p[1]] = +p[4]; } else if (l && l[0] !== '#') ay.push(l.split('|')); }
  const start = []; for (let n = 1, g = 0; n <= 114; n++) { start[n] = g; g += names[n]; }
  const sur = (n) => ({ n, name: 'س' + n, ayahs: Array.from({ length: names[n] }, (_, i) => ({ k: i + 1, g: start[n] + i + 1, text: ay[start[n] + i][2], plain: ay[start[n] + i][3] })) });
  // كل درس خمس صفحات من مصحف المدينة (والأخير ما بقي)، متتابعة، والسورة الأقصر درس واحد
  const surP = (n) => { const x = sur(n); x.ayahs.forEach((a, i) => { a.page = +ay[start[n] + i][0]; }); return x; };
  const pages = (seg) => new Set(seg.ayahs.map((a) => a.page)).size;
  const b = Q.segments(surP(2).ayahs);
  assert.deepStrictEqual(b.map((g) => g.p0), [2, 7, 12, 17, 22, 27, 32, 37, 42, 47]);
  assert.deepStrictEqual(b.map(pages), [5, 5, 5, 5, 5, 5, 5, 5, 5, 3]);
  assert.strictEqual(b[0].from, 1); assert.strictEqual(b[9].to, 286);
  for (const n of [18, 36, 67, 78, 112]) {
    const sg = Q.segments(surP(n).ayahs);
    assert.deepStrictEqual(sg.flatMap((x) => x.ayahs.map((a) => a.k)), surP(n).ayahs.map((a) => a.k));
    assert.ok(sg.every((g, i) => pages(g) === 5 || i === sg.length - 1), n + ' ' + sg.map(pages));
    if (n >= 67) assert.strictEqual(sg.length, 1, n);
  }
  assert.strictEqual(Q.segName(b[0], String), 'الصفحات 2–6');
  // إتقان الدروس القديمة (بضع آيات) يُضمّ إلى الدرس الجديد ولا يُحسب مرتين
  const st = { seg: { '2:1-5': { h: [true, true, false], w: 90, at: 5 }, '2:6-10': { h: [true], w: 80, at: 9 }, '2:30-33': { h: [false, false], w: 70, at: 3 }, '3:1-9': { h: [true], w: 90, at: 1 } }, sw: { 2: 6117 } };
  assert.ok(Q.migrate(st, 2, b));
  assert.strictEqual(b[0].to, 37); // الصفحات ٢–٦ = الآيات ١–٣٧
  assert.deepStrictEqual(Object.keys(st.seg).sort(), ['2:1-37', '3:1-9']);
  assert.deepStrictEqual(st.seg['2:1-37'].h, [true, true, false, true, false, false]);
  assert.strictEqual(st.seg['2:1-37'].at, 9);
  assert.strictEqual(st.seg['2:1-37'].w, b[0].words);
  assert.ok(!Q.migrate(st, 2, b), 'مرة واحدة');
  let total = 0;
  for (const n of [1, 2, 18, 36, 55, 67, 78, 112, 114]) {
    const s = sur(n), segs = Q.segments(s.ayahs);
    for (const seg of segs.slice(0, 4)) {
      for (let seed = 1; seed <= 3; seed++) {
        const L = Q.buildLesson(s, seg, { seed, voice: true, level: seed - 1 });
        assert.ok(L.length >= 8, n + ':' + seg.from);
        for (const q of L) {
          total++;
          if (q.choices) { assert.strictEqual(q.choices.filter((c) => c.n === q.answer).length, 1); assert.strictEqual(new Set(q.choices.map((c) => c.n)).size, q.choices.length); }
          if (q.type === 'arrange') assert.ok(Q.check(q, q.answer));
          // ما يُعرض بالرسم العثماني (فيه علامات الرسم مثل ٱ ۡ ٰ)
          if (q.type === 'next' || q.type === 'missing') assert.ok(/[ٱَٰۡ]/.test(q.choices.map((c) => c.t).join('') + q.show), q.show);
        }
      }
    }
  }
  console.log('    ', total, 'سؤالاً من رسم المدينة');
});

console.log(`\n${pass} passed`);
