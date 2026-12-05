const assert = require('assert');
const M = require('../js/matcher.js');

let pass = 0;
function t(name, fn) { try { fn(); pass++; console.log('✓', name); } catch (e) { console.log('✗', name, '\n  ', e.message); process.exitCode = 1; } }

const FATIHA = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ الرَّحْمَٰنِ الرَّحِيمِ مَالِكِ يَوْمِ الدِّينِ إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ';
const mk = (txt, s) => new M.Session(M.tokenize(txt), { strictness: s || 'mid' });

t('norm strips diacritics & unifies letters', () => {
  assert.strictEqual(M.norm('ٱلرَّحْمَٰنِ'), 'الرحمن');
  assert.strictEqual(M.norm('إِيَّاكَ'), 'اياك');
  assert.strictEqual(M.norm('الصَّلَاةَ'), 'الصلاه');
  assert.strictEqual(M.norm('ۛ'), '');
  assert.strictEqual(M.norm('ﷲ'), 'الله');
  assert.strictEqual(M.norm('Hello,'), 'hello');
});

t('tokenize attaches waqf marks to previous word', () => {
  const w = M.tokenize('لَا رَيْبَ ۛ فِيهِ ۛ هُدًى');
  assert.deepStrictEqual(w.map((x) => x.n), ['لا', 'ريب', 'فيه', 'هدي']);
  assert.ok(w[1].disp.includes('ۛ'));
});

t('perfect recitation in chunks (plain text vs diacritized)', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمن الرحيم');
  s.feed('الحمد لله رب العالمين');
  s.feed('الرحمن الرحيم مالك يوم الدين');
  s.feed('اياك نعبد واياك نستعين');
  const st = s.stats();
  assert.strictEqual(st.ok, 17); assert.strictEqual(st.err, 0); assert.ok(s.done);
});

t('ASR spelling variants still count as correct', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمان الرحيم الحمد لله رب العالمين');
  assert.strictEqual(s.stats().err, 0); assert.strictEqual(s.pos, 8);
});

t('wrong word inside a phrase is flagged with what was heard', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمن الرحيم الحمد لله رب الناس الرحمن الرحيم');
  assert.strictEqual(s.state[7], 'err');
  assert.strictEqual(s.heard[7], 'الناس');
  assert.strictEqual(s.pos, 10);
});

t('wrong word at end of phrase waits, then is flagged when reader moves on', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمن الرحيم الحمد لله رب الناس');
  assert.strictEqual(s.pos, 7); assert.strictEqual(s.state[7], 'p');
  s.feed('الرحمن الرحيم مالك');
  assert.strictEqual(s.state[7], 'err'); assert.strictEqual(s.heard[7], 'الناس');
});

t('wrong word at end, then corrected → counted correct', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمن الرحيم الحمد لله رب الناس');
  s.feed('العالمين');
  assert.strictEqual(s.state[7], 'ok');
});

t('skipped word is flagged as missed', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمن الرحيم الحمد لله العالمين الرحمن');
  assert.strictEqual(s.state[6], 'err'); assert.strictEqual(s.heard[6], '');
  assert.strictEqual(s.state[7], 'ok');
});

t('repeating previous words is ignored', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمن الرحيم الحمد لله رب العالمين');
  s.feed('رب العالمين الرحمن الرحيم');
  assert.strictEqual(s.stats().err, 0); assert.strictEqual(s.pos, 10);
});

t('merged / split words from the recognizer', () => {
  const s = mk('وَإِيَّاكَ نَسْتَعِينُ يَا أَيُّهَا النَّاسُ');
  s.feed('و اياك نستعين ياايها الناس');
  assert.strictEqual(s.stats().err, 0); assert.ok(s.done);
});

t('noise does not move the cursor or add errors', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله');
  s.feed('ok google play music');
  assert.strictEqual(s.pos, 2); assert.strictEqual(s.stats().err, 0);
});

t('short phrase found later does not jump (needs 4 words)', () => {
  const s = mk(FATIHA);
  s.feed('مالك يوم الدين');
  assert.strictEqual(s.pos, 0); assert.strictEqual(s.state[0], 'p');
});

t('after jumping to the very end, reader can still go back', () => {
  const s = mk(FATIHA + ' ' + 'صراط الذين انعمت عليهم');
  s.feed('صراط الذين انعمت عليهم');
  assert.ok(s.done);
  s.feed('بسم الله الرحمن الرحيم الحمد لله');
  assert.strictEqual(s.state[0], 'ok'); assert.strictEqual(s.pos, 6); assert.ok(!s.done);
});

t('jumping ahead marks skipped words (not errors)', () => {
  const s = mk(FATIHA);
  s.feed('مالك يوم الدين اياك نعبد');
  assert.strictEqual(s.state[0], 'skip'); assert.strictEqual(s.state[9], 'skip');
  assert.strictEqual(s.state[10], 'ok'); assert.strictEqual(s.pos, 15);
  assert.strictEqual(s.stats().err, 0);
});

t('start from a chosen position', () => {
  const s = mk(FATIHA);
  s.setPos(10);
  s.feed('مالك يوم الدين');
  assert.strictEqual(s.stats().ok, 3); assert.strictEqual(s.state[0], 'p');
});

t('preview does not commit', () => {
  const s = mk(FATIHA);
  assert.deepStrictEqual(s.preview('بسم الله الرحمن'), [0, 1, 2]);
  assert.strictEqual(s.pos, 0);
});

t('hint reveals and advances', () => {
  const s = mk(FATIHA);
  s.hint();
  assert.strictEqual(s.state[0], 'hint'); assert.strictEqual(s.pos, 1);
  s.feed('الله الرحمن');
  assert.strictEqual(s.stats().accuracy, 67);
});

t('strict mode rejects near-misses, lenient accepts', () => {
  const a = mk('الْمُسْتَقِيمَ', 'high'); a.feed('المستقيمين'); a.feed('الا');
  const b = mk('الْمُسْتَقِيمَ', 'low'); b.feed('المستقيمين');
  assert.strictEqual(b.state[0], 'ok');
  assert.notStrictEqual(a.state[0], 'ok');
});

t('Uthmani model output matches standard Quran text', () => {
  assert.strictEqual(M.norm('ٱلصَّلَوٰةَ'), 'الصلاه');
  const s = mk('يَا أَيُّهَا الَّذِينَ آمَنُوا أَقِيمُوا الصَّلَاةَ وَآتُوا الزَّكَاةَ ذَٰلِكَ الْكِتَابُ');
  s.feed('يَٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُوٓا۟ أَقِيمُوا۟ ٱلصَّلَوٰةَ وَءَاتُوا۟ ٱلزَّكَوٰةَ ذَٰلِكَ ٱلْكِتَٰبُ');
  assert.strictEqual(s.stats().err, 0, JSON.stringify(s.state));
  assert.ok(s.done);
});

t('alef-only difference is rejected in strict mode (قل ≠ قال)', () => {
  const a = mk('قَالَ رَبِّ', 'high'); a.feed('قل رب');
  assert.notStrictEqual(a.state[0], 'ok');
  const b = mk('قَالَ رَبِّ', 'mid'); b.feed('قل رب');
  assert.strictEqual(b.state[0], 'ok');
});

t('reader goes back after a wrong jump → follows again', () => {
  const s = mk(FATIHA);
  s.feed('مالك يوم الدين اياك نعبد');            // jumps ahead, words 0..9 skipped
  assert.strictEqual(s.state[0], 'skip');
  s.feed('بسم الله الرحمن الرحيم الحمد لله');     // reader starts from the beginning
  assert.strictEqual(s.state[0], 'ok'); assert.strictEqual(s.state[5], 'ok');
  assert.strictEqual(s.pos, 6);
  s.feed('رب العالمين الرحمن الرحيم');
  assert.strictEqual(s.pos, 10); assert.strictEqual(s.stats().err, 0);
});

t('words split into 2–3 pieces by a PDF still match', () => {
  const s = mk('منصة معار ف التعليمي ة نبذه ع ن دور ة مراح ل');
  s.feed('منصة معارف التعليمية نبذه عن دورة مراحل');
  assert.strictEqual(s.stats().err, 0, JSON.stringify(s.state)); assert.ok(s.done);
  const s3 = mk('ال تعليمي ة الحديثة');
  s3.feed('التعليمية الحديثة');
  assert.strictEqual(s3.stats().err, 0); assert.ok(s3.done);
});

t('a poorly heard phrase does not accuse the reciter of mistakes', () => {
  const s = mk(FATIHA);
  // التعرّف سمع كلاماً بعيداً عن النص: لا تُحتسب أخطاء
  s.feed('بسم الله الرحمن الرحيم');
  s.feed('الحمد شيء آخر تماما لا يشبه');
  const st = s.stats();
  assert.strictEqual(st.err, 0, JSON.stringify(s.state));
  assert.ok(s.state.slice(5, 8).every((x) => x === 'skip' || x === 'p'), JSON.stringify(s.state));
});

t('low recogniser confidence never marks errors', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمن الرحيم الحمد لله رب الناس الرحمن', { conf: 0.3 });
  assert.strictEqual(s.stats().err, 0);
  const s2 = mk(FATIHA);
  s2.feed('بسم الله الرحمن الرحيم الحمد لله رب الناس الرحمن', { conf: 0.95 });
  assert.strictEqual(s2.stats().err, 1);
});

t('a single wrong word in a good phrase is still flagged', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحمن الرحيم الحمد لله رب الناس الرحمن الرحيم مالك');
  assert.strictEqual(s.state[7], 'err');
  assert.strictEqual(s.heard[7], 'الناس');
});

t('English book text works too', () => {
  const s = mk('The quick brown fox jumps over the lazy dog.');
  s.feed('the quick brown fox'); s.feed('jumps over a lazy dog');
  assert.strictEqual(s.state[6], 'err'); assert.ok(s.done);
});

t('long text performance', () => {
  const big = Array.from({ length: 6000 }, (_, i) => 'كلمة' + (i % 50)).join(' ');
  const s = mk(big);
  const t0 = Date.now();
  for (let k = 0; k < 200; k++) s.feed(s.T.slice(s.pos, s.pos + 12).join(' '));
  assert.ok(Date.now() - t0 < 2000, 'too slow');
});

t('n-best: يختار من احتمالات التعرّف أقربها إلى النص، ويفضّل الأول عند التساوي', () => {
  const s = mk('الكلام هو اللفظ المركب المفيد بالوضع');
  assert.strictEqual(s.bestOf(['الكلام هو اللحظ المركب المقيد بالوضع', 'الكلام هو اللفظ المركب المفيد بالوضع']), 'الكلام هو اللفظ المركب المفيد بالوضع');
  assert.strictEqual(s.bestOf(['الكلام هو', 'الكلام هم']), 'الكلام هو');
  assert.strictEqual(s.bestOf(['الكلام هو']), 'الكلام هو');
});

t('في الكتب لا يُقبل فرق الألف وحده (قال ≠ قل)، وفي القرآن يُقبل للرسم العثماني', () => {
  const book = new M.Session(M.tokenize('قل هو الله أحد'), { strictness: 'mid', uthmani: false });
  book.feed('قال هو الله أحد');
  assert.strictEqual(book.state[0], 'err');
  const quran = new M.Session(M.tokenize('قل هو الله أحد'), { strictness: 'mid' });
  quran.feed('قال هو الله أحد');
  assert.strictEqual(quran.state[0], 'ok');
});

/* ---------- وضع «التوقف عند الخطأ» ---------- */
const mkStop = (txt, extra) => new M.Session(M.tokenize(txt), Object.assign({ strictness: 'mid', stop: true }, extra || {}));

t('توقف: خطأ وسط العبارة يوقف القارئ عنده ولا يعتمد ما بعده', () => {
  const s = mkStop(FATIHA);
  const r = s.feed('بسم الله الرحيم الرحيم الحمد لله');
  assert.strictEqual(s.state[0], 'ok'); assert.strictEqual(s.state[1], 'ok');
  assert.strictEqual(s.state[2], 'err'); assert.strictEqual(r.error, 2);
  assert.strictEqual(s.pos, 2); assert.ok(s.waiting);
  assert.strictEqual(s.state[3], 'p'); assert.strictEqual(s.state[4], 'p');
});

t('توقف: لا يتجاوز الخطأ حتى يصححه، ثم يتابع', () => {
  const s = mkStop(FATIHA);
  s.feed('بسم الله الرحيم');
  assert.ok(s.waiting); assert.strictEqual(s.pos, 2);
  const r1 = s.feed('الحمد لله رب العالمين'); // تجاوز دون تصحيح
  assert.strictEqual(s.pos, 2); assert.ok(s.waiting); assert.ok(r1.again);
  assert.strictEqual(s.state[4], 'p');
  const r2 = s.feed('الرحمن الرحيم الحمد لله');
  assert.deepStrictEqual(r2.corrected, [2]);
  assert.ok(!s.waiting); assert.strictEqual(s.pos, 6);
  assert.strictEqual(s.state[2], 'err'); assert.ok(s.fixed.has(2));
  assert.strictEqual(s.state[3], 'ok');
});

t('توقف: كلمة ساقطة تُعدّ خطأ يجب الرجوع إليه', () => {
  const s = mkStop(FATIHA);
  s.feed('بسم الله الرحمن الحمد لله رب');
  assert.strictEqual(s.state[3], 'err'); assert.strictEqual(s.pos, 3);
  s.feed('الرحيم الحمد');
  assert.ok(s.fixed.has(3)); assert.strictEqual(s.pos, 5);
});

t('توقف: النتيجة المؤقتة تُنبّه فور تجاوز الخطأ دون انتظار الوقفة', () => {
  const s = mkStop(FATIHA);
  assert.strictEqual(s.checkInterim('بسم الله'), null);       // لا خطأ بعد
  assert.strictEqual(s.checkInterim('بسم الله الرحيم'), null); // ربما لم يكمل الكلمة
  const r = s.checkInterim('بسم الله الرحيم الرحيم');            // تلته كلمة مطابقة ← خطأ مؤكد
  assert.ok(r && r.error === 2);
  assert.strictEqual(s.state[0], 'ok'); assert.strictEqual(s.state[2], 'err');
  // التصحيح المؤقت: الكلمة المنتظرة ثم كلمة بعدها
  assert.strictEqual(s.checkInterim('الرحمن'), null);
  const c = s.checkInterim('الرحمن الرحيم');
  assert.deepStrictEqual(c.corrected, [2]); assert.strictEqual(s.pos, 4);
});

t('توقف: كلمة خاطئة في آخر العبارة تُنبَّه فوراً عند الوقفة', () => {
  const s = mkStop(FATIHA);
  s.feed('بسم الله الرحمن الرحيم الحمد لله رب الناس');
  assert.strictEqual(s.state[7], 'err'); assert.strictEqual(s.pos, 7);
  assert.strictEqual(s.heard[7], 'الناس');
  const r = s.feed('رب الناس'); // أعاد الخطأ نفسه
  assert.ok(r.again); assert.strictEqual(s.pos, 7);
  s.feed('العالمين');
  assert.ok(s.fixed.has(7)); assert.strictEqual(s.pos, 8);
});

t('توقف: التكرار والضجيج لا يُعدّان خطأ', () => {
  const s = mkStop(FATIHA);
  s.feed('بسم الله الرحمن الرحيم');
  const r = s.feed('الرحمن الرحيم');
  assert.strictEqual(s.stats().err, 0); assert.strictEqual(s.pos, 4); assert.ok(!r.error);
  s.feed('اه');
  assert.strictEqual(s.stats().err, 0); assert.strictEqual(s.pos, 4);
});

t('توقف: خطأ نُبّه إليه أثناء القراءة لا يُنبَّه إليه ثانيةً عند نهاية العبارة نفسها', () => {
  const s = mkStop(FATIHA);
  const a = s.checkInterim('بسم الله الرحيم الرحيم');
  assert.strictEqual(a.error, 2);
  assert.strictEqual(s.checkInterim('بسم الله الرحيم الرحيم الحمد'), null); // ما زال ينتظر التصحيح
  const f = s.feed('بسم الله الرحيم الرحيم الحمد لله');
  assert.ok(f.again && f.quiet);
  const g = s.feed('الرحمن الرحيم'); // عبارة جديدة: تصحيح حقيقي يبقى محسوباً خطأً مصحَّحاً
  assert.deepStrictEqual(g.corrected, [2]); assert.strictEqual(s.state[2], 'err');
});

t('توقف: خلل عابر في النتيجة المؤقتة صحّحه النص النهائي لا يُحسب على القارئ', () => {
  const s = mkStop(FATIHA);
  s.checkInterim('بسم الله الرحيم الرحيم');
  const f = s.feed('بسم الله الرحمن الرحيم');
  assert.strictEqual(f.revoked, 2); assert.strictEqual(s.state[2], 'ok'); assert.strictEqual(s.stats().err, 0);
  assert.strictEqual(s.pos, 4);
});

t('توقف: تصحيح وسط العبارة نفسها بعد التنبيه', () => {
  const s = mkStop(FATIHA);
  s.checkInterim('بسم الله الرحيم الرحيم');
  const c = s.checkInterim('بسم الله الرحيم الرحيم الرحمن الرحيم');
  assert.deepStrictEqual(c.corrected, [2]); assert.strictEqual(s.pos, 4);
  const f = s.feed('بسم الله الرحيم الرحيم الرحمن الرحيم الحمد لله');
  assert.ok(!f.error); assert.strictEqual(s.pos, 6); assert.strictEqual(s.state[2], 'err'); // الخطأ الحقيقي يبقى
});

t('توقف: التلقين يفكّ الانتظار', () => {
  const s = mkStop(FATIHA);
  s.feed('بسم الله الرحيم');
  assert.ok(s.waiting);
  s.hint();
  assert.ok(!s.waiting); assert.strictEqual(s.pos, 3); assert.strictEqual(s.state[2], 'hint');
});

t('توقف: حكم «المعلّم» — الصحيح حتى أول خطأ، والمؤقت لا يحكم إلا إن تلت الخطأَ كلمة صحيحة', () => {
  const s = mkStop(FATIHA);
  const J = (arr) => ({ judged: arr.map(([i, st, heard]) => ({ i, st, heard: heard || '' })) });
  assert.strictEqual(s.applyInterim(J([[0, 'ok'], [1, 'ok'], [2, 'err', 'الرحيم']])), null);
  const r = s.applyInterim(J([[0, 'ok'], [1, 'ok'], [2, 'err', 'الرحيم'], [3, 'ok']]));
  assert.strictEqual(r.error, 2); assert.strictEqual(s.pos, 2); assert.strictEqual(s.state[3], 'p');
  const again = s.apply(J([[4, 'ok'], [5, 'ok']]));
  assert.ok(again.again); assert.strictEqual(s.pos, 2); assert.strictEqual(s.state[4], 'p');
  assert.ok(s.apply(J([[0, 'ok'], [1, 'ok']])).error == null); // أعاد ما قبل الخطأ: لا تنبيه
  const fix = s.apply(J([[2, 'ok'], [3, 'ok']]));
  assert.deepStrictEqual(fix.corrected, [2]); assert.strictEqual(s.pos, 4);
});

t('بدون التوقف: السلوك القديم كما هو (يتابع ويسجّل الخطأ)', () => {
  const s = mk(FATIHA);
  s.feed('بسم الله الرحيم الرحيم الحمد لله');
  assert.strictEqual(s.state[2], 'err'); assert.strictEqual(s.pos, 6);
  assert.strictEqual(s.checkInterim('أي شيء'), null);
});

t('الأعداد: «3» من التعرّف تطابق «ثلاثة»، و«23» تطابق «ثلاثة وعشرون»', () => {
  assert.strictEqual(M.norm('3'), M.norm('ثلاثة'));
  assert.strictEqual(M.norm('٣'), M.norm('ثلاثة'));
  const s = new M.Session(M.tokenize('وأقسامه ثلاثة اسم وفعل وحرف وعمره ثلاثة وعشرون سنة'), { strictness: 'mid', uthmani: false });
  s.feed('واقسامه 3 اسم وفعل وحرف');
  s.feed('وعمره 23 سنه');
  assert.strictEqual(s.stats().err, 0, s.state.join(',')); assert.ok(s.done);
});

t('توقف: محاولتان قريبتان لم تُقبلا ← تُتجاوز الكلمة دون احتسابها (خلل في السماع)', () => {
  const s = mkStop('الكلام هو اللفظ المركب المفيد بالوضع', { strictness: 'high', uthmani: false });
  s.feed('الكلام هو اللحظ المركب');
  assert.ok(s.waiting); assert.strictEqual(s.pos, 2);
  const a = s.feed('اللحظ المركب');            // محاولة قريبة أولى
  assert.ok(a.again && a.released == null); assert.strictEqual(s.pos, 2);
  const b = s.feed('اللحظ المركب المفيد');      // الثانية: نتجاوز ونتابع ما بعدها
  assert.strictEqual(b.released, 2);
  assert.strictEqual(s.state[2], 'skip'); assert.strictEqual(s.pos, 5); assert.strictEqual(s.stats().err, 0);
});

t('توقف: محاولات بعيدة عن الكلمة لا تُتجاوز (لم يحفظها: التلقين هو المخرج)', () => {
  const s = mkStop('الكلام هو اللفظ المركب المفيد بالوضع', { uthmani: false });
  s.feed('الكلام هو القول المركب');
  s.feed('القول المركب'); s.feed('القول المركب'); s.feed('القول المركب');
  assert.ok(s.waiting); assert.strictEqual(s.pos, 2);
});

t('إلحاق الصفحة التالية أثناء التسميع', () => {
  const s = mkStop('الكلام هو اللفظ');
  s.feed('الكلام هو اللفظ');
  assert.ok(s.done);
  s.extend(M.tokenize('المركب المفيد بالوضع'));
  assert.ok(!s.done); assert.strictEqual(s.N, 6);
  s.feed('المركب المفيد بالوضع');
  assert.ok(s.done); assert.strictEqual(s.stats().ok, 6);
});

t('توقف مع «المعلّم»: محاولتان للكلمة نفسها لم تُقبلا ← تُتجاوز ويُعتمد ما بعدها', () => {
  const s = mkStop(FATIHA);
  const J = (arr) => ({ judged: arr.map(([i, st, heard]) => ({ i, st, heard: heard || '' })) });
  s.apply(J([[0, 'ok'], [1, 'ok'], [2, 'err', 'x'], [3, 'ok']]));
  assert.ok(s.waiting);
  assert.ok(s.apply(J([[2, 'err', 'y'], [3, 'ok']])).again);
  const r = s.apply(J([[2, 'err', 'z'], [3, 'ok'], [4, 'ok']]));
  assert.strictEqual(r.released, 2); assert.strictEqual(s.state[2], 'skip');
  assert.strictEqual(s.state[4], 'ok'); assert.strictEqual(s.pos, 5);
});

/* ---------- رسم مصحف المدينة مع النص الإملائي ---------- */
const HAFS = require('fs').readFileSync(require('path').join(__dirname, '../data/quran-hafs.txt'), 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('|'));
t('نص المصحف المضمَّن: ٦٢٣٦ آية، وكل كلمة عثمانية تقابل نصّها الإملائي', () => {
  assert.strictEqual(HAFS.length, 6236);
  let joined = 0;
  for (const [, , u, e] of HAFS) {
    const P = M.tokenizePair(u, e);
    assert.strictEqual(P.length, M.tokenize(u).length);
    assert.strictEqual(P.map((x) => x.n).join(''), e.split(/\s+/).map(M.norm).join(''));
    if (P.length !== e.split(/\s+/).length) joined++;
  }
  assert.ok(joined > 50 && joined < 80, joined);
  const p = M.tokenizePair('أَوَلَا يَعۡلَمُونَ أَنَّ ٱللَّهَ', 'أو لا يعلمون أن الله');
  assert.deepStrictEqual(p.map((x) => x.n), ['اولا', 'يعلمون', 'ان', 'الله']);
  assert.strictEqual(M.tokenizePair('۞ إِنَّ ٱللَّهَ', 'إن الله')[0].disp, '۞ إِنَّ');
});

t('التسميع على رسم المصحف: ما يكتبه التعرّف بالإملاء يُقبل كلمةً كلمة (سور كاملة، بدقة عالية)', () => {
  const g0 = { 2: 7, 18: 2140, 36: 3705, 67: 5241 };
  const cnt = { 2: 286, 18: 110, 36: 83, 67: 30 };
  for (const n of Object.keys(g0)) {
    const ay = HAFS.slice(g0[n], g0[n] + cnt[n]);
    const T = ay.flatMap(([, , u, e]) => M.tokenizePair(u, e));
    const s = new M.Session(T, { strictness: 'high', uthmani: true });
    const said = ay.map(([, , , e]) => e).join(' ').split(' ');
    for (let i = 0; i < said.length; i += 7) s.feed(said.slice(i, i + 7).join(' '));
    assert.ok(s.done, n);
    assert.strictEqual(s.stats().err, 0, `${n}: ${s.state.map((x, i) => (x !== 'ok' ? T[i].disp : '')).filter(Boolean).slice(0, 5)}`);
  }
});

t('توقف: معاينات «المعلّم» (twice) لا تنبّه إلى خطأ حتى تراه معاينتان متتاليتان، والنهائية تنبّه فوراً', () => {
  const J = (arr, twice) => ({ judged: arr.map(([i, st, heard]) => ({ i, st, heard: heard || '' })), twice });
  const s = mkStop(FATIHA);
  const r1 = s.applyInterim(J([[0, 'ok'], [1, 'ok'], [2, 'err', 'الرحيم'], [3, 'ok']], true));
  assert.ok(r1 && r1.error == null, JSON.stringify(r1)); assert.strictEqual(s.pos, 2); assert.ok(!s.waiting);
  // المعاينة التالية سمعتها صحيحة: سوء سماع عابر، لا تنبيه
  const r2 = s.applyInterim(J([[0, 'ok'], [1, 'ok'], [2, 'ok'], [3, 'ok'], [4, 'ok']], true));
  assert.ok(!r2 || r2.error == null); assert.ok(!s.waiting); assert.notStrictEqual(s.state[2], 'err');
  // خطأ تراه معاينتان متتاليتان: تنبيه
  const s2 = mkStop(FATIHA);
  assert.ok(!(s2.applyInterim(J([[0, 'ok'], [1, 'ok'], [2, 'err', 'الرحيم'], [3, 'ok']], true)) || {}).error);
  const r3 = s2.applyInterim(J([[0, 'ok'], [1, 'ok'], [2, 'err', 'الرحيم'], [3, 'ok'], [4, 'ok']], true));
  assert.strictEqual(r3.error, 2); assert.ok(s2.waiting);
  // النتيجة النهائية للعبارة لا تنتظر
  const s3 = mkStop(FATIHA);
  assert.strictEqual(s3.apply(J([[0, 'ok'], [1, 'ok'], [2, 'err', 'الرحيم'], [3, 'ok']])).error, 2);
});

console.log(`\n${pass} passed`);
