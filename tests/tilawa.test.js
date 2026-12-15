// اختبارات ربط محرّك «تلاوة» بالقارئ: node tests/tilawa.test.js
// أحداث «تلاوة» هنا مكتوبة يدوياً بصيغة @tilawa/core 2.1.0 (docs/api.md: position / checker)،
// وتمرّ بالمحوّل (js/tilawa.js) ثم بجلسة التسميع نفسها (js/matcher.js) كما في التطبيق.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../js/matcher.js');
const TL = require('../js/tilawa.js');
let pass = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('✓', name); } catch (e) { console.log('✗', name, '\n   ', e.stack.split('\n').slice(0, 3).join('\n    ')); process.exitCode = 1; } };

// نص مصحف المدينة كما يبنيه التطبيق (data/quran-hafs.txt + tokenizePair)
const TXT = fs.readFileSync(path.join(__dirname, '../data/quran-hafs.txt'), 'utf8').split('\n');
const COUNT = [], AY = [];
for (const l of TXT) {
  if (!l) continue;
  if (l.startsWith('#S|')) { const p = l.split('|'); COUNT[+p[1]] = +p[4]; continue; }
  if (l[0] !== '#') AY.push(l.split('|'));
}
function surah(n) {
  let s0 = 0;
  for (let i = 1; i < n; i++) s0 += COUNT[i];
  const words = [], ayahs = [];
  for (let k = 1; k <= COUNT[n]; k++) {
    const p = AY[s0 + k - 1];
    ayahs.push({ start: words.length, k, g: s0 + k });
    words.push(...M.tokenizePair(p[2], p[3]));
  }
  return { surah: n, words, ayahs };
}

// أحداث بصيغة «تلاوة»
const W = (s, a, w) => ({ surah: s, ayah: a, word: w });
const pos = (s, a, w, from, ms) => ({ type: 'position', v: 1, timeMs: ms || 0, referenceVersion: 'ref-v3', state: 'locked', expected: W(s, a, w), observed: [{ word: W(s, a, w), span: { start: from || W(s, a, 1), end: W(s, a, w) }, confidence: 0.9, cost: 0, per: 0 }] });
const chk = (id, state, cls, s, a, w, observed, due, ms) => Object.assign({ type: 'checker', v: 1, id, timeMs: ms || 0, state, errorClass: cls, location: W(s, a, w), observed: observed || '', confidence: 0.9 }, due ? { due: true } : {});

// خط التسميع: أحداث ← محوّل ← جلسة (كما يفعل Listener.handle مع onFinal في app.js)
function rig(n, stop) {
  const ctx = surah(n);
  const map = TL.makeMap(ctx);
  const A = new TL.Adapter(map);
  const S = new M.Session(ctx.words, { strictness: 'mid', uthmani: true, stop });
  const log = [];
  const run = (events, o, clock) => {
    A.feed(events);
    if (clock) A.tick(clock);
    const r = A.batch({ pos: S.pos, stop: S.stop, final: o === 'final', settle: o === 'settle', wait: S.waiting });
    for (const x of r.late || []) S.apply({ late: x });
    if (!r.judged.length) return null;
    const res = S.apply({ judged: r.judged, pos: r.pos, text: '' });
    log.push(res);
    return res;
  };
  const g = (a, w) => map(W(n, a, w));
  return { ctx, map, A, S, run, g, log };
}
const states = (S, from, to) => S.state.slice(from, to).join(',');

t('الربط بين كلمات «تلاوة» وكلمات مصحف المدينة، ومنها الآيات الثلاث المدموجة', () => {
  const s = surah(36);
  const map = TL.makeMap(s);
  const a22 = s.ayahs.find((a) => a.k === 22).start;
  assert.strictEqual(map(W(36, 22, 1)), a22);      // وَمَا
  assert.strictEqual(map(W(36, 22, 2)), a22);      // لِىَ ← «وَمَالِيَ»
  assert.strictEqual(map(W(36, 22, 3)), a22 + 1);  // لَآ
  assert.strictEqual(s.words[a22 + 1].disp, 'لَآ');
  assert.strictEqual(map(W(36, 22, 8)), a22 + 6);  // تُرْجَعُونَ آخر الآية
  assert.strictEqual(map(W(36, 22, 9)), a22 + 6);  // لا نتجاوز حدود الآية
  assert.strictEqual(map(W(2, 1, 1)), -1);         // سورة أخرى
  const f = surah(1), mf = TL.makeMap(f);
  assert.strictEqual(mf(W(1, 2, 1)), 4);
  assert.strictEqual(mf.ayahAt(5), 2);
  assert.strictEqual(mf.lastAyah, 7);
  const h = surah(15), mh = TL.makeMap(h), a7 = h.ayahs.find((a) => a.k === 7).start;
  assert.strictEqual(mh(W(15, 7, 3)), a7 + 1);
  assert.strictEqual(h.words[a7 + 1].disp, 'تَأۡتِينَا');
});

t('ما سُمع: رموز «تلاوة» الصوتية إلى كتابة عربية', () => {
  assert.strictEqual(TL.heardText('قuل|هuوa'), 'قُل هُوَ');
  assert.strictEqual(TL.heardText('لAهu'), 'لَاهُ');
  assert.strictEqual(TL.heardText(''), '');
});

t('قراءة صحيحة: تُعتمد كل كلمة حين يتجاوزها القارئ، والكلمة الأخيرة عند الإيقاف', () => {
  for (const stop of [false, true]) {
    const r = rig(112, stop);
    const N = r.ctx.words.length;
    r.ctx.ayahs.forEach((a, i) => {
      const n = (i + 1 < r.ctx.ayahs.length ? r.ctx.ayahs[i + 1].start : N) - a.start;
      for (let w = 1; w <= n; w++) r.run([pos(112, a.k, w)]);
    });
    assert.ok(r.S.pos >= N - 2, 'تتأخر كلمة واحدة فقط أثناء القراءة: ' + r.S.pos);
    assert.ok(!r.S.state.includes('err'));
    r.run([], 'final');
    assert.strictEqual(r.S.pos, N);
    assert.ok(r.S.state.every((x) => x === 'ok'), r.S.state.join(','));
  }
});

t('وقفة القارئ: يُعتمد كل ما قبل الكلمة التي توقف عندها', () => {
  const r = rig(112, true);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3)]);
  assert.strictEqual(r.S.pos, 1);
  r.run([], 'settle');
  assert.strictEqual(r.S.pos, 2);
  assert.strictEqual(states(r.S, 0, 3), 'ok,ok,p');
});

t('وضع التوقف: خطأ في كلمة ← تنبيه فوري عند بدء التالية، ولا تقدّم حتى يعيدها صحيحة', () => {
  const r = rig(112, true);
  const x = r.g(2, 1); // «ٱللَّهُ» في الآية الثانية
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3), pos(112, 1, 4)]);
  r.run([pos(112, 2, 1, W(112, 1, 1)), chk('e1', 'suspected', 'wrong_word', 112, 2, 1, 'رaحمAن')]);
  assert.strictEqual(r.S.waiting, false);
  const res = r.run([pos(112, 2, 2, W(112, 1, 1)), chk('e1', 'confirmed', 'wrong_word', 112, 2, 1, 'رaحمAن')]);
  assert.ok(res && res.error === x, JSON.stringify(res));
  assert.strictEqual(res.heard, 'رَحمَان');
  assert.strictEqual(r.S.waiting, true);
  assert.strictEqual(states(r.S, 0, x + 2), 'ok,ok,ok,ok,err,p');
  // يتابع دون أن يصحّح: لا جديد، ويبقى عند الخطأ
  assert.strictEqual(r.run([pos(112, 3, 1, W(112, 1, 1)), pos(112, 3, 2, W(112, 1, 1))]), null);
  assert.strictEqual(r.S.pos, x);
  // يعود إلى الكلمة ويقرؤها صحيحة ويتجاوزها
  assert.strictEqual(r.run([pos(112, 2, 1, W(112, 2, 1))]), null);
  assert.strictEqual(r.run([pos(112, 2, 2, W(112, 2, 1))]), null);
  const ok = r.run([pos(112, 3, 1, W(112, 2, 1))]);
  assert.deepStrictEqual(ok.corrected, [x]);
  assert.strictEqual(r.S.waiting, false);
  assert.ok(r.S.fixed.has(x));
  r.run([], 'settle');
  assert.strictEqual(r.S.pos, x + 2);
});

t('وضع التوقف: يعيدها خطأً مرة أخرى ← تنبيه «ما زلت عندها»، ثم نتجاوزها بعد محاولتين', () => {
  const r = rig(112, true);
  const x = r.g(2, 1);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3), pos(112, 1, 4), pos(112, 2, 1), chk('e1', 'suspected', 'wrong_word', 112, 2, 1, 'رaب')]);
  r.run([pos(112, 2, 2), chk('e1', 'confirmed', 'wrong_word', 112, 2, 1, 'رaب')]);
  assert.strictEqual(r.S.pos, x);
  r.run([pos(112, 2, 1, W(112, 2, 1)), chk('e2', 'suspected', 'wrong_word', 112, 2, 1, 'رaب')]);
  const again = r.run([pos(112, 2, 2, W(112, 2, 1)), chk('e2', 'confirmed', 'wrong_word', 112, 2, 1, 'رaب')]);
  assert.ok(again && again.error === x && again.again, JSON.stringify(again));
  r.run([pos(112, 2, 1, W(112, 2, 1)), chk('e3', 'suspected', 'wrong_word', 112, 2, 1, 'رaب')]);
  const rel = r.run([pos(112, 2, 2, W(112, 2, 1)), chk('e3', 'confirmed', 'wrong_word', 112, 2, 1, 'رaب')]);
  assert.strictEqual(rel.released, x);
  assert.strictEqual(r.S.state[x], 'skip');
  assert.ok(r.S.pos > x);
});

t('خطأ مشتبه صحّحه القارئ بنفسه (resolved) لا يُحتسب، ولا تُعتمد الكلمة قبل حسمه', () => {
  const r = rig(112, false);
  r.run([pos(112, 1, 1), pos(112, 1, 2), chk('s1', 'suspected', 'wrong_word', 112, 1, 2, 'هAء')]);
  r.run([pos(112, 1, 3), pos(112, 1, 4), pos(112, 2, 1)]);
  assert.strictEqual(r.S.pos, 1, 'تنتظر حسم الكلمة المشتبهة');
  r.run([chk('s1', 'resolved', 'wrong_word', 112, 1, 2), pos(112, 2, 2)]);
  assert.ok(r.S.pos >= 4);
  assert.ok(!r.S.state.includes('err'));
});

t('تابع وسجّل: كلمة ناقصة مشتبهة تحبس ما بعدها حتى يتأكد «تلاوة» (due)، ثم تُسجَّل خطأً', () => {
  const r = rig(112, false);
  const x = r.g(1, 3);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 4, W(112, 1, 1)), chk('o1', 'suspected', 'omitted_word', 112, 1, 3)]);
  r.run([pos(112, 2, 1, W(112, 1, 1)), pos(112, 2, 2, W(112, 1, 1))]);
  assert.strictEqual(r.S.pos, x, 'لا نتجاوز كلمة ناقصة مشتبهة ولا نُخطّئها قبل أن يتأكد');
  assert.ok(!r.S.state.includes('err'));
  r.run([chk('o1', 'suspected', 'omitted_word', 112, 1, 3, '', true), pos(112, 3, 1, W(112, 1, 1))]);
  assert.strictEqual(r.S.state[x], 'err');
  r.run([chk('o1', 'confirmed', 'omitted_word', 112, 1, 3)], 'final');
  assert.strictEqual(r.S.stats().err, 1);
  assert.strictEqual(r.S.state.filter((s) => s === 'ok').length, r.S.pos - 1);
});

t('وضع التوقف: كلمة ناقصة «مستحقة» ← تنبيه، ثم يعود فيقولها ← صحّحها', () => {
  const r = rig(112, true);
  const x = r.g(1, 3);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 4, W(112, 1, 1)), chk('o1', 'suspected', 'omitted_word', 112, 1, 3)]);
  const res = r.run([pos(112, 2, 1, W(112, 1, 1)), pos(112, 2, 2, W(112, 1, 1)), chk('o1', 'suspected', 'omitted_word', 112, 1, 3, '', true)]);
  assert.strictEqual(res.error, x);
  assert.strictEqual(res.heard, '');
  // يعود فيقولها: «تلاوة» يحسمها resolved
  assert.strictEqual(r.run([pos(112, 1, 3, W(112, 1, 3)), chk('o1', 'resolved', 'omitted_word', 112, 1, 3), pos(112, 1, 4, W(112, 1, 3))]), null);
  const fix = r.run([pos(112, 2, 1, W(112, 1, 3))]);
  assert.deepStrictEqual(fix.corrected, [x]);
  assert.strictEqual(r.S.waiting, false);
});

t('مقطع متجاوَز: خطأ عند أول كلمة متجاوزة، وما بعدها «لم تُتحقَّق» حتى موضع العودة', () => {
  const r = rig(112, false);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3), pos(112, 1, 4)]);
  r.run([pos(112, 3, 1, W(112, 3, 1)), chk('j1', 'suspected', 'skipped_passage', 112, 2, 1)]);
  r.run([pos(112, 3, 2, W(112, 3, 1)), pos(112, 3, 3, W(112, 3, 1)), chk('j1', 'confirmed', 'skipped_passage', 112, 2, 1)]);
  const a2 = r.g(2, 1), a3 = r.g(3, 1);
  assert.strictEqual(r.S.state[a2], 'err');
  for (let k = a2 + 1; k < a3; k++) assert.strictEqual(r.S.state[k], 'skip');
  assert.strictEqual(r.S.state[a3], 'ok');
});

t('كلمة زائدة: ملاحظة لا تمنع التقدّم ولا تُخطّئ كلمة صحيحة', () => {
  const r = rig(112, true);
  r.A.feed([pos(112, 1, 1), pos(112, 1, 2), chk('a1', 'suspected', 'added_word', 112, 1, 2, 'يAرab')]);
  let b = r.A.batch({ pos: r.S.pos, stop: true });
  r.A.feed([pos(112, 1, 3), chk('a1', 'confirmed', 'added_word', 112, 1, 2, 'يAرab'), pos(112, 1, 4)]);
  b = r.A.batch({ pos: r.S.pos, stop: true });
  assert.deepStrictEqual(b.notes.map((n) => n.type), ['added']);
  assert.ok(b.judged.every((j) => j.st === 'ok'));
  assert.ok(b.judged.length >= 2);
});

t('خطأ مشتبه لم يُحسم وتجاوزه القارئ كثيراً لا يحبس ما بعده', () => {
  const r = rig(1, false);
  r.run([pos(1, 1, 1), chk('z', 'suspected', 'wrong_word', 1, 1, 2, 'x')]);
  for (let a = 1; a <= 7; a++) for (let w = 1; w <= 4; w++) r.run([pos(1, a, w)]);
  assert.ok(r.S.pos > 15, String(r.S.pos));
});

t('خطأ «مستحق» ثم «غير واضح» (uncertain) يُرفع: لا يُرسل ولا يحبس ما بعده', () => {
  const r = rig(112, false);
  const x = r.g(1, 3);
  r.A.feed([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 4, W(112, 1, 1)), chk('o1', 'suspected', 'omitted_word', 112, 1, 3), pos(112, 2, 1, W(112, 1, 1))]);
  r.A.feed([chk('o1', 'uncertain', 'omitted_word', 112, 1, 3), pos(112, 2, 2, W(112, 1, 1))]);
  const b = r.A.batch({ pos: 0, stop: false });
  assert.ok(!b.judged.some((j) => j.st === 'err'));
  assert.strictEqual(b.judged.find((j) => j.i === x).st, 'skip'); // لم يُسمع فلا يُحسب صحيحاً
  assert.ok(b.pos > x + 1);
});

t('معاينة الكلمات الجارية (ما لم يُعتمد بعد) تتبع القارئ', () => {
  const r = rig(112, false);
  r.A.feed([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3)]);
  const b = r.A.batch({ pos: 0, stop: false });
  assert.deepStrictEqual(b.judged.map((j) => j.i), [0]);
  assert.deepStrictEqual(b.preview, [1, 2]);
});

t('التأخير: الخطأ يُنبَّه إليه فور تأكيده ولو بقي المتتبّع عند الكلمة الخاطئة (misfit hold)', () => {
  const r = rig(112, true);
  const x = r.g(2, 1);
  r.run([pos(112, 1, 1, null, 100), pos(112, 1, 2, null, 400), pos(112, 1, 3, null, 700), pos(112, 1, 4, null, 1000)]);
  // المتتبّع ما زال عند آخر الآية الأولى، و«تلاوة» أكّد الخطأ في أول الثانية
  const res = r.run([chk('e1', 'suspected', 'wrong_word', 112, 2, 1, 'رaب', false, 1500), chk('e1', 'confirmed', 'wrong_word', 112, 2, 1, 'رaب', false, 1700)]);
  assert.ok(res && res.error === x, JSON.stringify(res));
  assert.strictEqual(states(r.S, 0, x + 1), 'ok,ok,ok,ok,err');
  const d = r.A.diag[0];
  assert.strictEqual(d.tConf - d.tSusp, 200);
});

t('التأخير: تُعتمد الكلمة بعد ثانية من الصوت على تجاوزها، أو حين يتجاوزها بكلمة كاملة', () => {
  const r = rig(112, false);
  r.run([pos(112, 1, 1, null, 0), pos(112, 1, 2, null, 500)]);
  assert.strictEqual(r.S.pos, 0);
  r.run([], null, 1200);
  assert.strictEqual(r.S.pos, 0, 'لم تمضِ ثانية بعد');
  r.run([], null, 1550);
  assert.strictEqual(r.S.pos, 1);
  r.run([pos(112, 1, 3, null, 1600)], null, 1700);
  assert.strictEqual(r.S.pos, 1);
  // وقفة: لم يتغيّر موضعه ثانية من الصوت ← يُعتمد ما قبل الكلمة الجارية فقط
  r.run([], null, 2650);
  assert.strictEqual(r.S.pos, 2);
  r.run([], null, 4000);
  assert.strictEqual(r.S.pos, 2, 'الكلمة التي وقف عندها لا تُعتمد قبل أن يتجاوزها أو ينهي');
  r.run([], 'final');
  assert.strictEqual(r.S.pos, 3);
});

t('التأخير: «أحسنت، صحّحتها» بعد ثانية من تجاوز الكلمة المعادة أو حين يتجاوز التي بعدها', () => {
  const r = rig(112, true);
  const x = r.g(2, 1);
  r.run([pos(112, 1, 1, null, 100), pos(112, 1, 2, null, 400), pos(112, 1, 3, null, 700), pos(112, 1, 4, null, 1000), pos(112, 2, 1, null, 1300)]);
  r.run([pos(112, 2, 2, null, 1600), chk('e1', 'suspected', 'wrong_word', 112, 2, 1, 'رaب', false, 1600), chk('e1', 'confirmed', 'wrong_word', 112, 2, 1, 'رaب', false, 1650)]);
  assert.strictEqual(r.S.waiting, true);
  r.run([pos(112, 2, 1, W(112, 2, 1), 2600)]);
  assert.strictEqual(r.run([pos(112, 2, 2, W(112, 2, 1), 3000)], null, 3500), null, 'لم يمضِ وقت كافٍ بعد');
  const ok = r.run([], null, 4050);
  assert.deepStrictEqual(ok.corrected, [x]);
});

t('وضع التوقف: الكلمة الناقصة يُنبَّه إليها حين يتأكد «تلاوة» (due)، لا عند مجرد الاشتباه', () => {
  const r = rig(112, true);
  const x = r.g(1, 3);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 4, W(112, 1, 1)), chk('o1', 'suspected', 'omitted_word', 112, 1, 3)]);
  assert.strictEqual(r.run([pos(112, 2, 1, W(112, 1, 1)), pos(112, 2, 2, W(112, 1, 1))]), null);
  assert.strictEqual(r.S.waiting, false);
  const res = r.run([chk('o1', 'suspected', 'omitted_word', 112, 1, 3, '', true), pos(112, 3, 1, W(112, 1, 1))]);
  assert.ok(res && res.error === x, JSON.stringify(res));
  assert.strictEqual(r.run([chk('o1', 'confirmed', 'omitted_word', 112, 1, 3), pos(112, 3, 2, W(112, 1, 1))]), null, 'لا تنبيه مكرّر');
});

t('سجلّ المستخدم (صفحة ٣٣): استعاذة وبسملة قبل القراءة يطابقها «تلاوة» بكلمات بعيدة ← لا يُعتمد شيء ولا خطأ', () => {
  // كان المحوّل يعتمد ١٣١ كلمة لم تُقرأ ويخطّئ الكلمة ١٣١ لأن «تلاوة» أكّد خطأً فيها قبل أن يقفل على موضع القارئ
  const ctx = (() => { const s = surah(2); const from = s.ayahs[210].start, to = s.ayahs[215].start; return { surah: 2, words: s.words.slice(from, to), ayahs: s.ayahs.slice(210, 215).map((a) => Object.assign({}, a, { start: a.start - from })) }; })();
  const map = TL.makeMap(ctx);
  const A = new TL.Adapter(map);
  const S = new M.Session(ctx.words, { strictness: 'mid', uthmani: true, stop: true });
  const amb = (s, a, w, ms) => ({ type: 'position', timeMs: ms, state: 'ambiguous', observed: [{ word: W(s, a, w), span: { start: W(s, a, w), end: W(s, a, w) } }] });
  const step = (evs) => { A.feed(evs); const r = A.batch({ pos: S.pos, stop: true, wait: S.waiting }); if (r.judged.length) S.apply({ judged: r.judged, pos: r.pos, text: '' }); return r; };
  step([amb(1, 1, 2, 3000), { type: 'position', timeMs: 4000, state: 'acquiring', observed: [] }]);
  step([chk('2:211:3#1', 'suspected', 'added_word', 2, 211, 3, 'iرaج', false, 4760)]);
  const r = step([chk('2:215:13#4', 'suspected', 'wrong_word', 2, 215, 13, 'رaجIiبiسمiلAه', false, 8640), chk('2:215:13#4', 'confirmed', 'wrong_word', 2, 215, 13, 'رaجIiبiسمiلAه', false, 8640)]);
  assert.strictEqual(r.judged.length, 0, JSON.stringify(r.judged.slice(0, 3)));
  assert.strictEqual(S.pos, 0); assert.ok(!S.state.includes('err'));
  assert.strictEqual(r.notes.length, 0, 'ولا «زيادة» من الاستعاذة');
  // ثم يقرأ الصفحة من أولها: يتابعه كالعادة ولا خطأ عند ٢١٥:١٣
  let t = 9000;
  for (const a of ctx.ayahs) {
    const n = (ctx.ayahs[ctx.ayahs.indexOf(a) + 1] || { start: ctx.words.length }).start - a.start;
    for (let w = 1; w <= n; w++) { t += 400; step([pos(2, a.k, w, W(2, a.k, Math.max(1, w - 6)), t)]); }
  }
  A.tick(t + 1200);
  const end = A.batch({ pos: S.pos, stop: true, final: true });
  S.apply({ judged: end.judged, pos: end.pos, text: '' });
  assert.ok(!S.state.includes('err'), S.state.join(','));
  assert.ok(S.done, S.pos + '/' + S.N);
});

t('سجلّ المستخدم: اشتباه بكلمة ناقصة لم يُحسم لا يحبس التسميع (كان ٣١ ثانية): يُعتمد ما بعده بعد أربع كلمات، ويُخطّأ متأخراً إن أكّده', () => {
  const r = rig(112, true);
  const x = r.g(2, 1);
  r.run([pos(112, 1, 1, null, 300), pos(112, 1, 2, null, 600), pos(112, 1, 3, null, 900), pos(112, 1, 4, null, 1200), pos(112, 2, 1, null, 1500)]);
  r.run([pos(112, 2, 2, W(112, 2, 1), 1800), chk('o1', 'suspected', 'omitted_word', 112, 2, 1, '', false, 1800)]);
  // يتابع: ٣:١ … ٤:٢ (ست كلمات بعد الاشتباه) دون حسم
  let t = 1800;
  for (const [a, w] of [[3, 1], [3, 2], [3, 3], [3, 4], [4, 1], [4, 2]]) { t += 350; r.run([pos(112, a, w, W(112, 2, 1), t)]); }
  assert.ok(r.S.pos > x + 2, 'تقدّم التسميع رغم الاشتباه: ' + r.S.pos);
  assert.ok(!r.S.state.includes('err'));
  // ثم حسمه «تلاوة»: خطأ متأخر يعود إليه القارئ (وضع التوقف)
  r.run([chk('o1', 'suspected', 'omitted_word', 112, 2, 1, '', true, t + 400), pos(112, 4, 3, W(112, 2, 1), t + 400)]);
  assert.strictEqual(r.S.state[x], 'err');
  assert.strictEqual(r.S.pos, x);
});

t('سجلّ المستخدم: ينتظر تصحيح كلمة والقارئ تابع بعدها في الجلسة الجديدة ← لا خطأ جديد عندها حتى يعود إليها', () => {
  const r = rig(112, true);
  const k = r.g(2, 1);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3), pos(112, 1, 4), pos(112, 2, 1), pos(112, 2, 2), chk('e', 'confirmed', 'wrong_word', 112, 2, 1, 'لaه', false)]);
  assert.strictEqual(r.S.pos, k); assert.ok(r.S.waiting);
  const tries = r.S.tries.get(k) || 0;
  // جلسة جديدة (كما بعد التوقف): المتتبّع يقفل بعيداً بعد الكلمة (القارئ لم ينتبه للتنبيه بعد)
  const A2 = new TL.Adapter(r.map);
  const step = (evs, o) => { A2.feed(evs); const b = A2.batch(Object.assign({ pos: r.S.pos, stop: true, wait: r.S.waiting }, o)); if (b.judged.length) r.S.apply({ judged: b.judged, pos: b.pos, text: '' }); return b; };
  let b = step([pos(112, 4, 2, W(112, 4, 1), 900), pos(112, 4, 3, W(112, 4, 1), 1300)]);
  b = step([pos(112, 4, 4, W(112, 4, 1), 1800)], { settle: true });
  assert.strictEqual(b.judged.length, 0, JSON.stringify(b.judged));
  assert.strictEqual(r.S.tries.get(k) || 0, tries, 'لا محاولة خاطئة جديدة');
  assert.ok(r.S.waiting);
  // يعود فيقرأها صحيحة ويتابع
  step([pos(112, 2, 1, W(112, 2, 1), 4000), pos(112, 2, 2, W(112, 2, 1), 4400), pos(112, 3, 1, W(112, 2, 1), 4800)]);
  A2.tick(6000); step([], { settle: true });
  assert.ok(!r.S.waiting, r.S.state.join(','));
  assert.ok(r.S.fixed.has(k));
});

t('حكم «غير واضح» على كلمة أمام القارئ بعيدة لا يجعلها «لم تُتحقَّق» حين يبلغها', () => {
  const r = rig(112, false);
  r.run([pos(112, 1, 1, null, 300), pos(112, 1, 2, null, 600), chk('u', 'suspected', 'wrong_word', 112, 4, 2, 'x', false, 600), chk('u', 'uncertain', 'wrong_word', 112, 4, 2, 'x', false, 700)]);
  let t = 700;
  for (const [a, w] of [[1, 3], [1, 4], [2, 1], [2, 2], [3, 1], [3, 2], [3, 3], [3, 4], [4, 1], [4, 2], [4, 3], [4, 4]]) { t += 350; r.run([pos(112, a, w, W(112, 1, 1), t)]); }
  r.A.tick(t + 1500); r.run([], 'final');
  assert.strictEqual(r.S.state[r.g(4, 2)], 'ok', r.S.state.join(','));
});

t('سجلّ المستخدم (البقرة ١٧٣): قفزة خاطئة للمتتبّع إلى آية بعدها ثم عودة ← لا يُعتمد ما بينهما («لم تُتحقَّق»)، ويُتابَع القارئ', () => {
  // كان المحوّل يعتمد ٣٠ كلمة «لم تُتحقَّق» لأن المتتبّع قفز لحظةً من ١٧٣:١ إلى ١٧٤:٦ ثم عاد
  const r = rig(2, true);
  let t = 0;
  const go = (evs) => { t += 400; return r.run(evs.map((e) => Object.assign(e, { timeMs: t }))); };
  r.S.pos = r.g(172, 1); for (let i = 0; i < r.S.pos; i++) r.S.state[i] = 'ok';
  for (let w = 1; w <= 14; w++) go([pos(2, 172, w, W(2, 172, 1))]);
  go([pos(2, 173, 1, W(2, 172, 7)), pos(2, 174, 6, W(2, 174, 6))]);
  go([pos(2, 173, 12, W(2, 173, 12))]);
  go([pos(2, 174, 7, W(2, 174, 6))]);
  r.A.tick(t + 1500); r.run([], 'settle');
  assert.ok(r.S.pos <= r.g(173, 2), 'لم يقفز التطبيق: ' + r.S.pos);
  assert.strictEqual(r.S.state.slice(r.g(173, 2), r.g(174, 6)).filter((x) => x !== 'p').length, 0);
  // القارئ يقرأ ١٧٣ كلها ثم ١٧٤
  for (let w = 2; w <= 25; w++) go([pos(2, 173, w, W(2, 172, 7))]);
  for (let w = 1; w <= 8; w++) go([pos(2, 174, w, W(2, 172, 7))]);
  r.A.tick(t + 1500); r.run([], 'settle');
  const seg = r.S.state.slice(r.g(173, 1), r.g(174, 6));
  assert.strictEqual(seg.filter((x) => x === 'ok').length, seg.length, seg.join(','));
  assert.ok(r.A.jumps >= 3);
});

t('قفزة حقيقية (ترك سطراً ثم تابع) تثبت بكلمتين بعدها، فيُنبَّه إلى المتروك', () => {
  const r = rig(112, true);
  const a2 = r.g(2, 1);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3), pos(112, 1, 4)]);
  let res = r.run([pos(112, 4, 1, W(112, 4, 1))]);
  assert.ok(!res, 'قفزة واحدة لا تكفي');
  res = r.run([pos(112, 4, 2, W(112, 4, 1)), pos(112, 4, 3, W(112, 4, 1))]);
  assert.ok(res && res.error === a2, JSON.stringify(res));
});

t('سجلّ المستخدم (البقرة ١٧٤): إيقاف التسميع لا يُخطّئ الكلمة التالية التي لم يبلغها', () => {
  // عند الإنهاء يؤكد «تلاوة» ما بعد موضع القارئ «ناقصاً»
  for (const user of [true, false]) {
    const r = rig(112, true);
    r.run([pos(112, 1, 1, null, 300), pos(112, 1, 2, null, 600), pos(112, 1, 3, null, 900)]);
    r.run([chk('o', 'suspected', 'omitted_word', 112, 1, 4, '', false, 1000)]);
    r.A.feed([{ type: 'position', state: 'lost', observed: [], timeMs: 1100 }, chk('o', 'confirmed', 'omitted_word', 112, 1, 4, '', false, 1100)]);
    r.A.tick(1200);
    const b = r.A.batch({ pos: r.S.pos, stop: true, final: true, user });
    r.S.apply({ judged: b.judged, pos: b.pos, text: '' });
    if (user) assert.ok(!r.S.state.includes('err'), r.S.state.join(','));
    else assert.strictEqual(r.S.state[r.g(1, 4)], 'err', 'في نهاية السورة (لا بإيقاف القارئ) يبقى حكم «تلاوة»');
  }
});

t('سطر متروك (skipped_passage) لا يمرّ دون تنبيه: يحبس ما بعده حتى يتأكد «تلاوة»، ثم يُخطَّأ', () => {
  // الإخلاص: يقرأ الآية ١ ثم يقفز إلى الآية ٤ (يترك الآيتين ٢ و٣)
  for (const stop of [true, false]) {
    const r = rig(112, stop);
    const a2 = r.g(2, 1), a4 = r.g(4, 1);
    r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3), pos(112, 1, 4)]);
    r.run([pos(112, 4, 1, W(112, 4, 1)), chk('j1', 'suspected', 'skipped_passage', 112, 2, 1)]);
    r.run([pos(112, 4, 2, W(112, 4, 1)), pos(112, 4, 3, W(112, 4, 1))]);
    assert.ok(r.S.state.slice(a2).every((x) => x === 'p'), 'لا يُعتمد شيء بعد السطر المشتبه قبل حسمه');
    const res = r.run([chk('j1', 'suspected', 'skipped_passage', 112, 2, 1, '', true), pos(112, 4, 4, W(112, 4, 1))]);
    assert.strictEqual(r.S.state[a2], 'err', stop + ' ' + r.S.state.join(','));
    if (stop) { assert.strictEqual(res.error, a2); assert.strictEqual(r.S.pos, a2); }
    else for (let k = a2 + 1; k < a4; k++) assert.notStrictEqual(r.S.state[k], 'ok');
  }
});

t('قفز عن سطر دون أي حكم من «تلاوة»: نعدّه مقطعاً متروكاً، إلا إن كان المتتبّع فاقداً للموضع', () => {
  const r = rig(112, true);
  const a2 = r.g(2, 1);
  r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3), pos(112, 1, 4)]);
  const res = r.run([pos(112, 4, 1, W(112, 4, 1)), pos(112, 4, 2, W(112, 4, 1)), pos(112, 4, 3, W(112, 4, 1))]);
  assert.ok(res && res.error === a2, JSON.stringify(res));
  // المتتبّع فقد الموضع ثم عاد: لا نتّهم القارئ بما لم يُسمع
  const q = rig(112, true);
  q.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 3), pos(112, 1, 4)]);
  q.run([{ type: 'position', v: 1, timeMs: 0, state: 'lost', observed: [], expected: null }]);
  q.run([pos(112, 4, 1, W(112, 4, 1)), pos(112, 4, 2, W(112, 4, 1)), pos(112, 4, 3, W(112, 4, 1))]);
  assert.ok(!q.S.state.includes('err'), q.S.state.join(','));
});

t('خطأ حسمه «تلاوة» بعد اعتماد الكلمة: يُخطّأ متأخراً، وفي وضع التوقف يعود القارئ إليه', () => {
  for (const stop of [true, false]) {
    const r = rig(112, stop);
    const x = r.g(1, 2);
    r.run([pos(112, 1, 1, null, 0), pos(112, 1, 2, null, 300), pos(112, 1, 3, null, 600), pos(112, 1, 4, null, 900), pos(112, 2, 1, null, 1200)]);
    assert.ok(r.S.pos > x);
    r.A.feed([chk('L1', 'confirmed', 'wrong_word', 112, 1, 2, 'هAء', false, 1300)]);
    const b = r.A.batch({ pos: r.S.pos, stop });
    assert.deepStrictEqual(b.late.map((l) => l.i), [x]);
    const res = r.S.apply({ judged: [], late: b.late[0] });
    assert.strictEqual(r.S.state[x], 'err');
    if (stop) { assert.strictEqual(res.error, x); assert.strictEqual(r.S.pos, x); assert.strictEqual(r.S.waiting, true); assert.strictEqual(r.S.state[x + 1], 'p'); }
    else assert.ok(r.S.pos > x);
  }
});

t('الأخطاء المتأخرة لا تشمل ما قُرئ قبل موضع البدء (يبدأ «تلاوة» من أول الآية وقد يعدّه متروكاً)', () => {
  const r = rig(112, true);
  r.S.setPos(r.g(1, 3)); // بدأ التسميع من منتصف الآية الأولى
  r.run([pos(112, 1, 3, W(112, 1, 3)), pos(112, 1, 4, W(112, 1, 3)), chk('s0', 'suspected', 'skipped_passage', 112, 1, 1), chk('s0', 'confirmed', 'skipped_passage', 112, 1, 1)]);
  r.run([pos(112, 2, 1, W(112, 1, 3)), pos(112, 2, 2, W(112, 1, 3))]);
  assert.ok(!r.S.state.includes('err'), r.S.state.join(','));
});

t('اشتباهات يسحبها «تلاوة» بنفسه (resolved) لا تترك أي علامة خطأ (كانت تظهر خطوطاً حمراء تحت كلمات صحيحة)', () => {
  for (const stop of [true, false]) {
    const r = rig(112, stop);
    const N = r.ctx.words.length;
    const open = []; // [id, ayah, word]
    let id = 0;
    r.ctx.ayahs.forEach((a, i) => {
      const n = (i + 1 < r.ctx.ayahs.length ? r.ctx.ayahs[i + 1].start : N) - a.start;
      for (let w = 1; w <= n; w++) {
        const ev = [pos(112, a.k, w)];
        // يشتبه في الكلمة السابقة ثم يسحب اشتباهه بعد كلمة
        if (w > 1) { open.push(['s' + ++id, a.k, w - 1]); ev.push(chk('s' + id, 'suspected', 'omitted_word', 112, a.k, w - 1)); }
        while (open.length > 1) { const [q, qa, qw] = open.shift(); ev.push(chk(q, 'resolved', 'omitted_word', 112, qa, qw)); }
        r.run(ev);
      }
    });
    r.run(open.map(([q, qa, qw]) => chk(q, 'resolved', 'omitted_word', 112, qa, qw)), 'final');
    assert.ok(!r.S.state.includes('err'), r.S.state.join(','));
    assert.strictEqual(r.S.stats().err, 0);
    assert.strictEqual(r.S.pos, N);
  }
});

t('تنبيه سحبه «تلاوة» والقارئ لم يعد إليه: يُلغى ولا يُحسب خطأً، ويتابع القارئ', () => {
  for (const stop of [true, false]) {
    const r = rig(112, stop);
    const x = r.g(1, 3);
    r.run([pos(112, 1, 1), pos(112, 1, 2), pos(112, 1, 4, W(112, 1, 1)), chk('o1', 'suspected', 'omitted_word', 112, 1, 3)]);
    r.run([pos(112, 2, 1, W(112, 1, 1)), pos(112, 2, 2, W(112, 1, 1)), chk('o1', 'suspected', 'omitted_word', 112, 1, 3, '', true)]);
    assert.strictEqual(r.S.state[x], 'err');
    const b = r.A.batch({ pos: r.S.pos, stop });
    assert.deepStrictEqual(b.revoke, []);
    r.A.feed([chk('o1', 'resolved', 'omitted_word', 112, 1, 3), pos(112, 3, 1, W(112, 1, 1))]);
    const b2 = r.A.batch({ pos: r.S.pos, stop });
    assert.deepStrictEqual(b2.revoke, [{ i: x, st: 'ok' }]);
    assert.ok(!b2.judged.some((j) => j.i === x), 'لا يُرسل «صحيحة» للكلمة نفسها فتُعدّ «صحّحها»');
    const res = r.S.apply({ judged: [], revoke: b2.revoke[0] });
    assert.ok(res.withdrawn && res.revoked === x);
    r.S.apply({ judged: b2.judged, pos: b2.pos });
    assert.strictEqual(r.S.state[x], 'ok');
    assert.ok(!r.S.fixed.has(x));
    assert.strictEqual(r.S.stats().err, 0);
    assert.strictEqual(r.S.waiting, false);
    assert.ok(r.S.pos > x);
  }
});

t('اشتباه في سطر متروك لم يُحسم بعد ٢٥ كلمة: يمرّ «لم يُتحقَّق»، ثم يُخطَّأ متأخراً إن أكّده «تلاوة»', () => {
  const r = rig(2, false);
  r.run([pos(2, 1, 1), pos(2, 2, 1, W(2, 2, 1)), pos(2, 2, 2, W(2, 2, 1)), chk('j', 'suspected', 'skipped_passage', 2, 2, 3)]);
  const x = r.g(2, 3);
  for (let a = 2; a <= 5; a++) for (let w = 1; w <= 9; w++) r.run([pos(2, a, w, W(2, 2, 1))]);
  assert.ok(r.S.pos > x + 5, String(r.S.pos));
  assert.notStrictEqual(r.S.state[x], 'err');
  r.A.feed([chk('j', 'confirmed', 'skipped_passage', 2, 2, 3)]);
  const b = r.A.batch({ pos: r.S.pos, stop: false });
  assert.deepStrictEqual(b.late.map((l) => l.i), [x]);
});

// نهاية السورة: المستمع ينهي جلسة «تلاوة» بنفسه بعد وقفة عند آخر كلمة، فيكتمل النص ويتوقف
async function endTests() {
  const E = TL.Engine;
  const real = { end: E.end, drop: E.drop, start: E.start, audio: E.audio };
  const calls = [];
  E.end = async (sid) => { calls.push('end:' + sid); return []; };
  E.drop = () => {}; E.audio = () => {};
  E.start = async (p) => { calls.push('start:' + p.fromAyah); return 7; };
  const atest = async (name, fn) => { try { await fn(); pass++; console.log('✓', name); } catch (e) { console.log('✗', name, '\n   ', e.stack.split('\n').slice(0, 3).join('\n    ')); process.exitCode = 1; } };
  const mkL = (stop) => {
    const ctx = surah(112);
    const S = new M.Session(ctx.words, { strictness: 'mid', uthmani: true, stop });
    const st = { stopped: false };
    const L = new TL.Listener({
      context: () => Object.assign({}, ctx, { pos: S.pos, stop: S.stop, sess: S }),
      onFinal: (r) => { S.apply(r); if (S.done) { st.stopped = true; L.stop(); } },
    });
    L.active = true; L.sid = 1; L.adapter = new TL.Adapter(TL.makeMap(ctx)); L.sess0 = S;
    return { ctx, S, L, st, g: (a, w) => TL.makeMap(ctx)(W(112, a, w)) };
  };
  const readAll = (x, upto) => {
    let t = 0;
    for (const a of x.ctx.ayahs) {
      const n = (a.k < 4 ? x.ctx.ayahs[a.k].start : x.ctx.words.length) - a.start;
      for (let w = 1; w <= n; w++) { t += 300; x.L.message({ type: 'events', events: [pos(112, a.k, w, null, t)], ms: t }); if (upto && a.k === upto[0] && w === upto[1]) return t; }
    }
    return t;
  };
  await atest('نهاية السورة: وقفة ثانية بعد آخر كلمة ← تُعتمد ويكتمل النص ويتوقف تلقائياً', async () => {
    for (const stop of [true, false]) {
      calls.length = 0;
      const x = mkL(stop);
      const t = readAll(x);
      assert.ok(!x.S.done && !x.st.stopped);
      x.L.message({ type: 'events', events: [], ms: t + 600 });
      assert.ok(!x.st.stopped, 'لم يقف بعد ثانية');
      x.L.message({ type: 'events', events: [], ms: t + 1300 });
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(x.S.done, x.S.state.join(','));
      assert.ok(x.st.stopped);
      assert.deepStrictEqual(calls, ['end:1']);
      assert.ok(!x.S.state.includes('err'));
    }
  });
  await atest('نهاية السورة وخطأ ينتظر التصحيح: تُنهى الجلسة وتبدأ أخرى من آية الخطأ، والميكروفون مفتوح', async () => {
    calls.length = 0;
    const x = mkL(true);
    const k = x.g(2, 1);
    readAll(x, [2, 1]);
    x.L.message({ type: 'events', events: [pos(112, 2, 2, null, 2000), chk('e', 'confirmed', 'wrong_word', 112, 2, 1, 'رaب', false, 2000)], ms: 2000 });
    assert.strictEqual(x.S.pos, k); assert.ok(x.S.waiting);
    let t = 2000;
    for (const [a, w] of [[3, 1], [3, 2], [3, 3], [3, 4], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]]) { t += 300; x.L.message({ type: 'events', events: [pos(112, a, w, null, t)], ms: t }); }
    await new Promise((r) => setTimeout(r, 20));
    assert.deepStrictEqual(calls, ['start:1'], 'وقف عند الخطأ: جلسة جديدة من الآية التي قبل آيته');
    // القارئ لم يعد إلى الخطأ وتابع إلى آخر السورة
    t = 0;
    for (const [a, w] of [[2, 1], [2, 2], [3, 1], [3, 2], [3, 3], [3, 4], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5]]) { if (a === 2 && w === 1) continue; t += 300; x.L.message({ type: 'events', events: [pos(112, a, w, W(112, 2, 2), t)], ms: t }); }
    x.L.message({ type: 'events', events: [], ms: t + 1300 });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepStrictEqual(calls, ['start:1', 'end:7', 'start:2']);
    assert.ok(!x.st.stopped); assert.strictEqual(x.L.sid, 7); assert.ok(x.S.waiting);
  });
  await atest('وضع التوقف: بعد كل توقف جلسة جديدة، فلا تتسلسل أخطاء «لم أسمعها» على الكلمات التالية', async () => {
    calls.length = 0;
    const x = mkL(true);
    const k = x.g(1, 3);
    // يقرأ ١:١ و١:٢، ثم «تلاوة» يؤكد خطأً في ١:٣
    x.L.message({ type: 'events', events: [pos(112, 1, 1, null, 300), pos(112, 1, 2, null, 600), pos(112, 1, 3, null, 900), pos(112, 1, 4, null, 1200), chk('e', 'confirmed', 'wrong_word', 112, 1, 3, 'هAء', false, 1200)], ms: 1200 });
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(x.S.pos, k); assert.ok(x.S.waiting);
    assert.deepStrictEqual(calls, ['start:1']);
    // أحداث الجلسة القديمة بعد التوقف (كانت تعدّ ما بعدها ناقصاً) لا تصل: المستمع على الجلسة الجديدة
    assert.strictEqual(x.L.sid, 7);
    // الجلسة الجديدة: يعيد من أول الآية، ويتابع كلمةً كلمة
    let t = 0;
    for (const [a, w] of [[1, 1], [1, 2], [1, 3], [1, 4], [2, 1], [2, 2], [3, 1]]) { t += 400; x.L.message({ type: 'events', events: [pos(112, a, w, W(112, 1, 1), t)], ms: t }); }
    x.L.message({ type: 'events', events: [], ms: t + 1100 });
    assert.ok(!x.S.waiting);
    assert.deepStrictEqual([...x.S.fixed], [k]);
    assert.strictEqual(x.S.state.filter((s) => s === 'err').length, 1, x.S.state.join(','));
    assert.ok(x.S.pos > k + 2);
    assert.ok(TL.Engine.trace.some((e) => e.e === 'reopen' && e.why === 'stop'));
  });
  await atest('وضع التوقف: يعيد الكلمة وحدها (من وسط الآية)، و«تلاوة» يلتقطها متأخراً بعد كلمتين', async () => {
    calls.length = 0;
    const x = mkL(true);
    const k = x.g(1, 3);
    x.L.message({ type: 'events', events: [pos(112, 1, 1, null, 300), pos(112, 1, 2, null, 600), pos(112, 1, 3, null, 900), pos(112, 1, 4, null, 1200), chk('e', 'confirmed', 'wrong_word', 112, 1, 3, 'هAء', false, 1200)], ms: 1200 });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(x.S.waiting); assert.strictEqual(x.L.sid, 7);
    // الجلسة الجديدة: «تلاوة» يقفل أول مرة عند ٢:١ ونافذته تبدأ من ١:٣ (الكلمة المعادة)
    let t = 400;
    x.L.message({ type: 'events', events: [{ type: 'position', state: 'acquiring', observed: [], timeMs: t }], ms: t });
    for (const [a, w] of [[2, 1], [2, 2], [3, 1]]) { t += 400; x.L.message({ type: 'events', events: [pos(112, a, w, W(112, 1, 3), t)], ms: t }); }
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(!x.S.waiting, 'صُحّحت');
    assert.deepStrictEqual([...x.S.fixed], [k]);
    assert.strictEqual(x.S.state.filter((s) => s === 'err').length, 1, x.S.state.join(','));
    assert.strictEqual(calls[0], 'start:1', 'جلسة واحدة بعد التوقف');
    // صحّح وبلغ آخر المقطع القصير (آيتان بعد آية الخطأ): تتّسع الجلسة إلى آخر السورة من آية موضعه
    assert.deepStrictEqual(calls.slice(1), ['start:3'], JSON.stringify(calls));
    assert.ok(TL.Engine.trace.some((e) => e.e === 'reopen' && e.why === 'widen' && e.to === 4));
    // الجلسة الواسعة تقفل بعد كلمتين من موضعه: ما بينهما سُمع في الجلسة السابقة، فلا يُعدّ «لم تُتحقَّق»
    await new Promise((r) => setTimeout(r, 20));
    const h = x.S.pos;
    assert.strictEqual(x.L.sid, 7);
    assert.ok(h >= x.g(3, 1), 'اعتُمد ما قبل موضعه: ' + h);
    let t2 = 0;
    // تسمع الجلسة الجديدة من ٣:٢ (ما قاله القارئ بعد بدئها)؛ و٣:١ سمعتها الجلسة السابقة
    for (const [a, w] of [[3, 2], [3, 3], [3, 4], [4, 1]]) { t2 += 400; x.L.message({ type: 'events', events: [pos(112, a, w, W(112, 3, 2), t2)], ms: t2 }); }
    x.L.message({ type: 'events', events: [], ms: t2 + 1100 });
    assert.ok(x.S.pos > h + 2, h + ' → ' + x.S.pos);
    assert.ok(!x.S.state.includes('skip'), x.S.state.join(','));
  });
  await atest('سجلّ المستخدم (البقرة ١٧٠): ينتظر تصحيح كلمة والقارئ انتقل إلى آية تشبهها (٩١) ← تنبيه واحد: أين هو وإلى أين يعود؛ والجلسة بعد التوقف مقطع قصير', async () => {
    calls.length = 0;
    const ctx = surah(2);
    const S = new M.Session(ctx.words, { strictness: 'mid', uthmani: true, stop: true });
    const notes = [];
    const L = new TL.Listener({ context: () => Object.assign({}, ctx, { pos: S.pos, stop: S.stop, sess: S }), onFinal: (r) => S.apply(r), onNote: (n) => notes.push(n) });
    const map = TL.makeMap(ctx);
    const P = map(W(2, 170, 4));
    for (let i = 0; i < P; i++) S.state[i] = 'ok';
    S.pos = P;
    L.active = true; L.sid = 1; L.adapter = new TL.Adapter(map); L.sess0 = S;
    let t = 0;
    for (let w = 1; w <= 5; w++) { t += 300; L.message({ type: 'events', events: [pos(2, 170, w, W(2, 170, 1), t)], ms: t }); }
    L.message({ type: 'events', events: [chk('e', 'confirmed', 'wrong_word', 2, 170, 4, 'AمiنUبi', false, t)], ms: t });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(S.waiting && S.pos === P);
    const ro = TL.Engine.trace.filter((e) => e.e === 'reopen').pop();
    assert.ok(ro && ro.why === 'stop' && ro.from === 169 && ro.to === 172, JSON.stringify(ro));
    // الجلسة الجديدة: القارئ يقرأ من الآية ٩١ («وإذا قيل لهم آمنوا بما أنزل الله…»)
    t = 0;
    for (let w = 5; w <= 10; w++) { t += 400; L.message({ type: 'events', events: [pos(2, 91, w, W(2, 91, 1), t)], ms: t }); }
    assert.strictEqual(notes.filter((n) => n.type === 'elsewhere').length, 1, JSON.stringify(notes));
    assert.deepStrictEqual(notes.find((n) => n.type === 'elsewhere'), { type: 'elsewhere', ayah: 91, want: 170 });
    assert.ok(S.waiting && S.pos === P, 'لا حكم على كلماته هناك');
  });

  await atest('الصوت أثناء بدء الجلسة الجديدة لا يضيع: يُرسل إليها بعد بدئها', async () => {
    calls.length = 0;
    const x = mkL(true);
    const sent = [];
    const oa = E.audio, os = E.start;
    let go;
    E.audio = (sid, pcm) => sent.push(sid + ':' + pcm[0]);
    E.start = (p) => new Promise((r) => { calls.push('start:' + p.fromAyah); go = () => r(9); });
    x.L.pcm(new Float32Array([1]));
    const rs = x.L.restart('stop');
    x.L.pcm(new Float32Array([2])); x.L.pcm(new Float32Array([3]));
    await new Promise((r) => setTimeout(r, 5));
    go(); await rs;
    x.L.pcm(new Float32Array([4]));
    assert.deepStrictEqual(sent, ['1:1', '9:2', '9:3', '9:4']);
    E.audio = oa; E.start = os;
  });
  Object.assign(E, real);
}
endTests().then(() => console.log(`\n${pass} passed`));
