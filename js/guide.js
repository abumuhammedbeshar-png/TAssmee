/*
 * الإرشاد: جولة تعريفية عند أول فتح للتطبيق، وتلميحات تشير إلى أزرار كل شاشة أول مرة تُفتح.
 * يُعاد عرضها من الإعدادات ← «كيف يعمل التطبيق؟».
 * لا يعتمد على app.js: يُستدعى منه عبر window.Guide.
 */
(function () {
  'use strict';
  const KEY = 'tasmee:guide';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  let G = load();
  if (!G.tips) G.tips = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(G)); } catch (e) { /* ignore */ } };
  const $ = (s, r) => (r || document).querySelector(s);
  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };
  const ico = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  const W = (t, s, extra) => `<span class="w s-${s}${extra ? ' ' + extra : ''}">${t}</span>`;

  /* ---------- الجولة التعريفية ---------- */
  const SLIDES = [
    {
      art: '<img class="tour-logo" src="icons/icon-192.png" alt="">',
      title: 'أهلاً بك في «تسميع»',
      body: '<p>راجع حفظك للقرآن الكريم أو لأي كتاب بصوتك. تقرأ من ذاكرتك، ويتابعك التطبيق كلمةً كلمة كما يفعل المعلّم.</p><p class="tour-small">جولة قصيرة تعرّفك بكل ما فيه. تستطيع تخطّيها، وتجدها دائماً في الإعدادات.</p>',
    },
    {
      art: `<div class="tour-demo">${W('الْحَمْدُ', 'ok')} ${W('لِلَّهِ', 'ok')} ${W('رَبِّ', 'ok')} ${W('الْعَالَمِينَ', 'err')} ${W('الرَّحْمَٰنِ', 'hint')} ${W('الرَّحِيمِ', 'p')}</div><div class="tour-mic">${ico('i-mic')}</div>`,
      title: 'سمّع بصوتك',
      body: `<p>افتح سورة أو كتاباً، واضغط الميكروفون، واقرأ من حفظك. تتلوّن كل كلمة بعد أن تقرأها:</p>
        <ul class="tour-legend"><li>${W('أخضر', 'ok')} قرأتها صحيحة</li><li>${W('أحمر', 'err')} أخطأت فيها</li><li>${W('برتقالي', 'hint')} كشفها التلميح</li><li>${W('منقّط', 'skip')} لم يتبيّنها من صوتك</li></ul>
        <p class="tour-small">اضغط أي كلمة لترى ما سمعه منك، أو لتبدأ التسميع منها.</p>`,
    },
    {
      art: `<div class="tour-demo">${W('الْحَمْدُ', 'ok')} ${W('لِلَّهِ', 'ok')} ${W('رَبِّ', 'err', 'wait')} ${W('الْعَالَمِينَ', 'p')}</div><div class="tour-bar">✗ أخطأت هنا · أعد قراءة الكلمة المظلّلة</div>`,
      title: 'ينبّهك عند الخطأ فوراً',
      body: '<p>إذا أخطأت لا ينتظر أن تقف: يهتز الجوال وتسمع نغمة قصيرة، ويقف عند الكلمة المظلّلة ولا يتقدّم حتى تعيدها صحيحة.</p><p>نسيتها؟ زر <b>«تلميح»</b> يكشفها لك.</p><p class="tour-small">تفضّل أن يتابع ويسجّل الخطأ فقط؟ غيّر «عند الخطأ» من الإعدادات.</p>',
    },
    {
      art: `<div class="tour-demo veil">${W('قُلْ', 'ok')} ${W('هُوَ', 'ok')} ${W('اللَّهُ', 'p', 'cur')} ${W('أَحَدٌ', 'p')} ${W('اللَّهُ', 'p')} ${W('الصَّمَدُ', 'p')}</div><div class="tour-mic eye">${ico('i-eye')}</div>`,
      title: 'وضع الحفظ: النص مخفي',
      body: '<p>زر <b>العين</b> أعلى شاشة التسميع يخفي النص، فتقرأ من ذاكرتك وتظهر كل كلمة حين تقرؤها صحيحة.</p><p class="tour-small">الكلمة التي أخطأت فيها تبقى مخفية حتى تتذكّرها بنفسك، فالتنبيه لا يكشف لك الجواب.</p>',
    },
    {
      art: `<div class="tour-demo">${W('قُلْ', 'ok')} ${W('هُوَ', 'ok')} ${W('اللَّهُ', 'ok')} <span class="tour-blank">؟</span></div><div class="tour-opts"><span>أَحَدٌ</span><span>الصَّمَدُ</span></div>`,
      title: 'تمرّن بأسئلة ممتعة',
      body: '<p>في قسم <b>«تمرّن»</b> دروس قصيرة على كل سورة: أكمل الكلمة التالية، واختر الكلمة الناقصة، ورتّب كلمات الآية، وما الآية التالية، واقرأ الآية بصوتك.</p><p class="tour-small">تجمع نقاطاً وترتقي في المستويات، ويُعاد السؤال الذي أخطأت فيه في آخر الدرس.</p>',
    },
    {
      art: `<div class="tour-mic big">${ico('i-chart')}</div>`,
      title: 'مستوى حفظك من نتائجك',
      body: '<p>لا اختبار في البداية: كلما سمّعت سورة أو تمرّنت عليها قدّر التطبيق إتقانك لها، وعرض في <b>«تقدّمي»</b> مستوى حفظك، ومحفوظك التقديري بالأجزاء، وخريطة السور الـ١١٤.</p><p class="tour-small">تُحسب السورة محفوظة إذا بلغ إتقانها ٨٥٪. وهناك أيضاً هدفك اليومي وسجلّ جلساتك، وإن خرجت في منتصف التسميع تجد «تابع من حيث توقفت» في الصفحة الرئيسية.</p>',
    },
    {
      art: `<div class="tour-mic big">${ico('i-offline')}</div>`,
      title: '«المعلّم» و«تلاوة»: بالإنترنت ودونه',
      body: '<p>محرّكان للتعرّف يعملان <b>داخل جهازك</b>: «المعلّم» يصحّح بعد كل وقفة قصيرة، و«تلاوة» (جديد) يتابعك كلمةً كلمة أثناء القراءة. يحتاج كلٌّ منهما الإنترنت مرة واحدة لتنزيله (نحو ٣٥ م.ب)، ثم يعمل بالإنترنت ودونه، ولا يغادر صوتك جهازك.</p><p class="tour-small"><b>تستطيع التبديل بينهما متى شئت</b> من زر «المحرّك» أسفل شاشة التسميع أو من الإعدادات. أما الكتب والبحث بالتلاوة فيحتاجان الإنترنت.</p><button type="button" class="btn ghost sm tour-act" data-guide-act="offline">جهّز «المعلّم» للعمل دون إنترنت</button>',
    },
    {
      art: `<div class="tour-mic big">${ico('i-listen')}</div>`,
      title: 'صفحات كالمصحف، واستمع وكرّر',
      body: '<p>كل صفحة من المصحف في شاشة وحدها، تقلّبها بالسحب. وزر <b>السمّاعة</b> يُسمعك ما تحفظه بصوت القارئ مرات تحدّدها، مع وقفة لتردّده خلفه، ثم تسمّعه من حفظك.</p><p class="tour-small">واضغط رقم أي آية لتسمعها، أو تقرأ تفسيرها الميسّر، أو تضع عندها علامة «توقفت هنا».</p>',
    },
    {
      art: `<div class="tour-mic big">${ico('i-search')}</div>`,
      title: 'ابحث بالتلاوة',
      body: '<p>لا تذكر اسم السورة؟ اضغط <b>«ابحث بالتلاوة»</b> في الصفحة الرئيسية، واقرأ بضع كلمات من أي آية، فيجد موضعها ويبدأ التسميع منها.</p>',
    },
    {
      art: `<div class="tour-mic big">${ico('i-book')}</div>`,
      title: 'سمّع من كتبك',
      body: '<p>من قسم <b>«كتبي»</b> ارفع كتاب PDF أو الصق نصاً وسمِّه. اختر صفحة البداية، ويتابع معك إلى الصفحات التالية حتى آخر الكتاب.</p><p class="tour-small">الصفحات المصوّرة يُستخرج نصّها بالتعرّف الضوئي، وتستطيع تصحيح أي صفحة يدوياً. وكتبك تبقى على جهازك.</p>',
    },
    {
      art: `<div class="tour-mic big">${ico('i-gear')}</div>`,
      title: 'اضبطه كما يناسبك',
      body: '<p>من <b>الإعدادات</b>: دقّة التصحيح، وطريقة التنبيه، ومحرّك التعرّف وتجهيز «المعلّم» للعمل دون إنترنت، والقارئ، و<b>العرض واللمس</b>: لون الصفحة والمظهر الداكن وحجم الخط، وما تفتحه النقرة والضغطة المطوّلة، والقراءة بملء الشاشة بنقرة على حافتها.</p><p class="tour-small">لا تستطيع القراءة بصوت الآن؟ زر لوحة المفاتيح في شاشة التسميع يتيح لك أن تكتب من حفظك.</p>',
    },
  ];

  let tourEl = null, tourResolve = null;
  function tour() {
    if (tourEl) return Promise.resolve();
    closeCoach(false);
    let i = 0;
    tourEl = el(`<div class="tour" role="dialog" aria-modal="true" aria-label="كيف يعمل تسميع">
      <div class="tour-card">
        <button type="button" class="tour-skip">تخطَّ</button>
        <div class="tour-slide" aria-live="polite"></div>
        <div class="tour-dots">${SLIDES.map((_, k) => `<i data-k="${k}"></i>`).join('')}</div>
        <div class="tour-nav"><button type="button" class="btn ghost tour-prev">السابق</button><button type="button" class="btn primary tour-next">التالي</button></div>
      </div></div>`);
    document.body.appendChild(tourEl);
    const slide = $('.tour-slide', tourEl), next = $('.tour-next', tourEl), prev = $('.tour-prev', tourEl);
    const show = (k, dir) => {
      i = Math.max(0, Math.min(SLIDES.length - 1, k));
      const s = SLIDES[i];
      slide.className = 'tour-slide' + (dir ? ' in-' + dir : '');
      slide.innerHTML = `<div class="tour-art">${s.art}</div><h2>${s.title}</h2><div class="tour-body">${s.body}</div>`;
      void slide.offsetWidth; slide.classList.add('on');
      tourEl.querySelectorAll('.tour-dots i').forEach((d, k) => d.classList.toggle('on', k === i));
      prev.style.visibility = i ? 'visible' : 'hidden';
      next.textContent = i === SLIDES.length - 1 ? 'ابدأ الآن' : 'التالي';
    };
    const go = (d) => { if (i + d >= SLIDES.length) return done(); if (i + d >= 0) show(i + d, d > 0 ? 'next' : 'prev'); };
    const done = (fromPop) => {
      if (!tourEl) return;
      tourEl.remove(); tourEl = null;
      document.removeEventListener('keydown', onKey, true);
      G.tour = 1; save();
      if (!fromPop) dropGuard();
      const r = tourResolve; tourResolve = null;
      if (r) r();
      setTimeout(runQueue, 300);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); done(); }
      else if (e.key === 'ArrowLeft') { e.stopPropagation(); go(1); }   // الاتجاه من اليمين إلى اليسار
      else if (e.key === 'ArrowRight') { e.stopPropagation(); go(-1); }
    };
    document.addEventListener('keydown', onKey, true);
    next.onclick = () => go(1);
    prev.onclick = () => go(-1);
    $('.tour-skip', tourEl).onclick = () => done();
    // زر داخل الشريحة (مثل «جهّزه للعمل دون إنترنت»): نغلق الجولة ونُعلم التطبيق
    slide.addEventListener('click', (e) => {
      const a = e.target.closest('[data-guide-act]');
      if (!a) return;
      const act = a.dataset.guideAct;
      done();
      setTimeout(() => dispatchEvent(new CustomEvent('guide:act', { detail: act })), 50);
    });
    $('.tour-dots', tourEl).onclick = (e) => { const d = e.target.closest('[data-k]'); if (d) show(+d.dataset.k, +d.dataset.k > i ? 'next' : 'prev'); };
    // السحب: في الواجهة العربية تأتي الشريحة التالية من اليسار، فالسحب نحو اليمين يتقدّم
    let x0 = null, y0 = 0;
    slide.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    slide.addEventListener('touchend', (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx > 0 ? 1 : -1);
    });
    pushGuard(() => done(true));
    show(0);
    next.focus({ preventScroll: true, focusVisible: false });
    return new Promise((res) => { tourResolve = res; });
  }

  /* ---------- تلميحات الشاشات (تشير إلى الأزرار نفسها) ---------- */
  const TIPS = {
    // لمن رأى إرشادات شاشة التسميع قبل إضافة «تلاوة»
    engswitch: () => [
      { sel: '#r-eng', title: 'جديد: محرّك «تلاوة»', text: 'إلى جانب «المعلّم» صار لديك «تلاوة»: يتابعك كلمةً كلمة أثناء القراءة دون أن ينتظر وقفتك. اضغط هنا لتبدّل بينهما متى شئت، واختر الأدق مع صوتك.' },
    ],
    // صفحات المصحف (لمن رأى إرشادات شاشة التسميع قبلها)
    pages: () => [
      { sel: '#r-pg', title: 'صفحات المصحف', text: 'هنا رقم الصفحة التي أنت فيها، وفي النص فاصل عند كل صفحة. اضغطه لترى صفحات السورة: الحمراء أخطأت فيها والخضراء أتقنتها، فتعود إلى أي صفحة أو تسمّعها وحدها.' },
    ],
    // الإصدار ٣٥: عرض الصفحات، والاستماع والتكرار، ونافذة الآية (لمن رأى إرشادات شاشة التسميع قبلها)
    mushaf35: (ctx) => [
      ctx && ctx.paged ? { sel: '#r-pg', title: 'صفحةً صفحة كالمصحف', text: 'اسحب يميناً ويساراً لتقليب صفحات المصحف، ويقلّبها التطبيق وحده وأنت تسمّع. وإن أردت النص متصلاً فاختره من هنا أو من الإعدادات.' } : null,
      { sel: '#r-listen', title: 'استمع وكرّر', text: 'اختر مقطعاً واسمعه بصوت القارئ مرات تحدّدها، مع وقفة لتردّده خلفه، ثم سمّعه من حفظك.' },
      { sel: '#r-text .am', title: 'اضغط رقم الآية', text: 'لتسمعها، أو تكرّرها للحفظ، أو تقرأ تفسيرها الميسّر، أو تضع عندها علامة «توقفت هنا» تجدها في الصفحة الرئيسية.' },
    ],
    // الإصدار ٣٦: العرض واللمس (لمن رأى إرشادات شاشة التسميع قبله)
    touch36: () => [
      { sel: '#reader [data-act="settings"]', title: 'جديد: العرض واللمس', text: 'انقر حافة الشاشة لتقرأ بملء الشاشة، واضغط كلمةً مطوّلاً لتفتح آيتها وتفسيرها، وقرّب إصبعيك أو باعدهما على النص لتغيير حجم الخط. وتختار ذلك كله من الإعدادات ← «العرض واللمس».' },
    ],
    reader: (ctx) => [
      { sel: '#r-mic', title: 'ابدأ من هنا', text: 'اضغط الميكروفون واقرأ من حفظك. في أول مرة يطلب المتصفح إذن الميكروفون، فاختر «سماح».' },
      { sel: '#r-text .w', title: 'ألوان الكلمات', text: `${W('أخضر', 'ok')} صحيحة · ${W('أحمر', 'err')} خطأ · ${W('برتقالي', 'hint')} تلميح · ${W('منقّط', 'skip')} لم يتبيّنها. اضغط أي كلمة لترى ما سمعه منك أو لتبدأ منها.` },
      { sel: '#r-heard', title: 'ما يسمعه منك', text: 'هنا يظهر ما يلتقطه التطبيق من صوتك. وإذا أخطأت ينبّهك فوراً، ويقف عند الكلمة حتى تعيدها صحيحة.' },
      { sel: '#r-hide', title: 'وضع الحفظ', text: 'يخفي النص لتقرأ من ذاكرتك، وتظهر كل كلمة حين تقرؤها صحيحة.' },
      { sel: '#r-hint', title: 'نسيت كلمة؟', text: '«تلميح» يكشف الكلمة التالية، ويُحسب تلميحاً لا خطأً.' },
      ctx && ctx.kind === 'quran' ? { sel: '#r-eng', title: 'بدّل المحرّك', text: 'جرّب «المعلّم» و«تلاوة» وبدّل بينهما متى شئت من هنا: «المعلّم» يصحّح بعد كل وقفة، و«تلاوة» يتابعك كلمةً كلمة أثناء القراءة.' } : null,
      ctx && ctx.kind === 'quran' ? { sel: '#r-pg', title: 'صفحات المصحف', text: 'رقم الصفحة التي أنت فيها. اضغطه لترى صفحات السورة: الحمراء أخطأت فيها والخضراء أتقنتها، فتعود إلى أي صفحة أو تسمّعها وحدها.' } : null,
      ctx && ctx.kind === 'quran' ? { sel: '#r-listen', title: 'استمع وكرّر', text: 'اختر مقطعاً واسمعه بصوت القارئ مرات تحدّدها، مع وقفة لتردّده خلفه، ثم سمّعه من حفظك.' } : null,
      ctx && ctx.kind === 'quran' ? { sel: '#r-text .am', title: 'اضغط رقم الآية', text: 'لتسمعها، أو تكرّرها للحفظ، أو تقرأ تفسيرها الميسّر، أو تضع عندها علامة «توقفت هنا».' } : null,
      { sel: '#r-finish', title: 'إنهاء الجلسة', text: 'يحفظ الجلسة ويعرض نتيجتك. وإن خرجت دون إنهاء فستجد «تابع من حيث توقفت» في الصفحة الرئيسية.' },
    ],
    book: () => [
      { sel: '#bv-from', title: 'من أين تبدأ؟', text: 'اختر الصفحة التي تبدأ منها. لا يقف التسميع عند «إلى صفحة»، بل تُلحق الصفحات التالية كلما اقتربت من آخر النص.' },
      { sel: '#bv-preview', title: 'النص الذي تُقارَن به قراءتك', text: 'هذه معاينة النص المستخرج من الصفحة. إن رأيت فيه كلمات ملتصقة أو أخطاء فصحّحها من «تعديل النص».' },
      { sel: '#bv-ocr', title: 'صفحات مصوّرة', text: 'في الكتاب صفحات هي صور بلا نص. هذا الزر يستخرج نصّها بالتعرّف الضوئي على جهازك.' },
      { sel: '#bv-flip', title: 'حروف مقلوبة؟', text: 'إن ظهرت حروف الكلمات بترتيب معكوس فاضغط هنا لتصحيح الكتاب كله.' },
      { sel: '#bv-start', title: 'ابدأ', text: 'ابدأ التسميع من الصفحة المختارة.' },
    ],
    books: () => [
      { sel: '#drop', title: 'ارفع كتاباً', text: 'اختر ملف PDF من جهازك. يبقى على جهازك ولا يُرسل إلى أي خادم.' },
      { sel: '#tab-books [data-act="paste"]', title: 'أو الصق نصاً', text: 'متن أو قصيدة أو أذكار: الصقها وسمِّها بالاسم الذي تريد.' },
      { sel: '#books [data-book]', title: 'مكتبتي', text: 'كتبك المحفوظة هنا. اضغط كتاباً لتختار صفحته وتبدأ.' },
    ],
    quizTab: () => [
      { sel: '#qz-hero .xpcard', title: 'نقاطك ومستواك', text: 'كل إجابة صحيحة تكسبك نقاطاً، والتسميع أيضاً. ومع النقاط ترتقي من مستوى إلى مستوى.' },
      { sel: '.qz-quick', title: 'تمرين سريع', text: 'يختار لك أضعف ما تمرّنت عليه أو سمّعته مؤخراً، أو يبدأ بالفاتحة وقصار السور.' },
      { sel: '#qz-body .lvlcard', title: 'مستوى حفظك', text: 'يُقدَّر من نتائجك وحدها. اضغطه لترى التفاصيل وخريطة السور.' },
      { sel: '#qz-all .qrow', title: 'اختر سورة', text: 'كل سورة مقسّمة إلى دروس قصيرة، ولكل درس نسبة إتقان.' },
    ],
    quiz: () => [
      { sel: '.qz-pbar', title: 'تقدّمك في الدرس', text: 'يمتلئ مع كل إجابة صحيحة. والسؤال الذي تخطئ فيه يعود في آخر الدرس.' },
      { sel: '#qz-xp', title: 'نقاط الدرس', text: '١٠ نقاط لكل إجابة صحيحة من أول مرة، و١٥ للقراءة بالصوت، ومكافأة عند إتمام الدرس.' },
      { sel: '#qz-check', title: 'تحقّق', text: 'اختر إجابتك ثم اضغط «تحقّق».' },
    ],
    progress: () => [
      { sel: '#today', title: 'هدف اليوم', text: 'ما سمّعته اليوم من هدفك اليومي، وأيام المراجعة المتتالية. تغيّر الهدف من الإعدادات.' },
      { sel: '#progress .stats', title: 'إحصاءاتك', text: 'مجموع ما سمّعته ومتوسط دقتك، وتحتها السور التي أتممتها وآخر جلساتك.' },
    ],
  };

  const visible = (n) => {
    if (!n || !n.getClientRects().length) return false;
    const r = n.getBoundingClientRect();
    // في عرض الصفحات تكون الصفحات الأخرى خارج الشاشة يميناً أو يساراً
    return r.width > 2 && r.height > 2 && r.right > 0 && r.left < innerWidth;
  };
  const busy = () => {
    const sh = document.getElementById('sheet'), au = document.getElementById('auth');
    return !!tourEl || !!coachEl || (sh && !sh.hidden) || (au && !au.hidden);
  };

  let coachEl = null, coachEnd = null;
  const queue = [];
  function tips(name, ctx) {
    if (G.tips[name] || !TIPS[name]) return;
    if (queue.some((q) => q[0] === name)) return;
    queue.push([name, ctx, Date.now()]);
    setTimeout(runQueue, 450);
  }
  function runQueue() {
    if (!queue.length || coachEl || tourEl) return;
    if (busy()) { setTimeout(runQueue, 600); return; }
    const [name, ctx, t0] = queue.shift();
    if (G.tips[name]) { runQueue(); return; }
    const steps = TIPS[name](ctx).filter(Boolean).map((s) => Object.assign({}, s, { node: [...document.querySelectorAll(s.sel)].find(visible) })).filter((s) => s.node);
    if (!steps.length) {
      // الشاشة لم تُرسم بعد: نحاول قليلاً ثم نتركها لمرة قادمة
      if (Date.now() - t0 < 5000) { queue.unshift([name, ctx, t0]); setTimeout(runQueue, 500); }
      return;
    }
    coach(steps, () => {
      G.tips[name] = 1;
      if (name === 'reader' && steps.some((x) => x.sel === '#r-eng')) G.tips.engswitch = 1;
      if (name === 'reader' && steps.some((x) => x.sel === '#r-pg')) G.tips.pages = 1;
      if (name === 'reader' && steps.some((x) => x.sel === '#r-listen')) G.tips.mushaf35 = 1;
      if (name === 'reader') G.tips.touch36 = 1; // الجديد يعرفه من الجولة التعريفية
      save(); setTimeout(runQueue, 300);
    });
  }

  function coach(steps, onEnd) {
    let k = 0;
    coachEnd = onEnd;
    coachEl = el(`<div class="coach" role="dialog" aria-modal="true">
      <div class="coach-hole"></div>
      <div class="coach-tip"><i class="coach-arrow"></i><b class="coach-title"></b><p class="coach-text"></p>
        <div class="coach-nav"><span class="coach-count"></span><button type="button" class="coach-skip">تخطَّ</button><button type="button" class="btn primary sm coach-next">التالي</button></div></div></div>`);
    document.body.appendChild(coachEl);
    const hole = $('.coach-hole', coachEl), tip = $('.coach-tip', coachEl), arrow = $('.coach-arrow', coachEl);
    const place = () => {
      if (!coachEl) return;
      const s = steps[k];
      if (!s.node.isConnected || !visible(s.node)) { // اختفى الهدف (أُغلقت الشاشة مثلاً)
        const nk = steps.findIndex((x, j) => j > k && x.node.isConnected && visible(x.node));
        if (nk < 0) { closeCoach(true); return; }
        k = nk; fill(); return;
      }
      const r = s.node.getBoundingClientRect(), pad = 6, vw = innerWidth, vh = innerHeight;
      const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
      const w = Math.min(vw - 8, r.right + pad) - left, h = Math.min(vh - 8, r.bottom + pad) - top;
      Object.assign(hole.style, { top: top + 'px', left: left + 'px', width: w + 'px', height: h + 'px' });
      const th = tip.offsetHeight, tw = tip.offsetWidth;
      const below = top + h + 12 + th < vh - 8 || top < th + 20;
      const ty = below ? Math.min(vh - th - 8, top + h + 12) : Math.max(8, top - th - 12);
      const cx = left + w / 2;
      const tx = Math.max(10, Math.min(vw - tw - 10, cx - tw / 2));
      Object.assign(tip.style, { top: ty + 'px', left: tx + 'px' });
      tip.classList.toggle('below', below);
      arrow.style.left = Math.max(16, Math.min(tw - 16, cx - tx)) + 'px';
    };
    const fill = () => {
      const s = steps[k];
      $('.coach-title', coachEl).textContent = s.title;
      $('.coach-text', coachEl).innerHTML = s.text;
      $('.coach-count', coachEl).textContent = steps.length > 1 ? `${(k + 1).toLocaleString('ar-EG')} من ${steps.length.toLocaleString('ar-EG')}` : '';
      $('.coach-next', coachEl).textContent = k === steps.length - 1 ? 'فهمت' : 'التالي';
      $('.coach-skip', coachEl).hidden = k === steps.length - 1;
      const r = s.node.getBoundingClientRect();
      if (r.top < 60 || r.bottom > innerHeight - 60) { try { s.node.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ } }
      requestAnimationFrame(place);
    };
    const next = () => { if (k < steps.length - 1) { k++; fill(); } else closeCoach(true); };
    $('.coach-next', coachEl).onclick = (e) => { e.stopPropagation(); next(); };
    $('.coach-skip', coachEl).onclick = (e) => { e.stopPropagation(); closeCoach(true); };
    coachEl.addEventListener('click', (e) => { if (!e.target.closest('.coach-tip')) next(); });
    coachEl._onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeCoach(true); } };
    coachEl._onResize = () => place();
    document.addEventListener('keydown', coachEl._onKey, true);
    addEventListener('resize', coachEl._onResize);
    addEventListener('scroll', coachEl._onResize, true);
    pushGuard(() => closeCoach(true, true));
    fill();
    $('.coach-next', coachEl).focus({ preventScroll: true, focusVisible: false });
  }
  function closeCoach(finished, fromPop) {
    if (!coachEl) return;
    document.removeEventListener('keydown', coachEl._onKey, true);
    removeEventListener('resize', coachEl._onResize);
    removeEventListener('scroll', coachEl._onResize, true);
    coachEl.remove(); coachEl = null;
    if (!fromPop) dropGuard();
    const f = coachEnd; coachEnd = null;
    if (finished && f) f();
  }

  /* ---------- زر الرجوع في الجوال يغلق الإرشاد بدل الشاشة التي تحته ---------- */
  // يُسجَّل قبل app.js فيُستدعى أولاً، ويوقف وصول الحدث إليه حين يكون الحدث لنا
  let guard = null, ignorePops = 0;
  function pushGuard(onBack) { try { history.pushState({ guide: 1 }, ''); guard = onBack; } catch (e) { guard = null; } }
  function dropGuard() { if (guard) { guard = null; ignorePops++; try { history.back(); } catch (e) { ignorePops--; } } }
  addEventListener('popstate', (e) => {
    if (ignorePops > 0) { ignorePops--; e.stopImmediatePropagation(); return; }
    if (guard) { const f = guard; guard = null; e.stopImmediatePropagation(); f(); }
  });

  /** أول فتح: الجولة بعد أن تختفي شاشة الدخول (إن وُجدت) */
  function maybeTour() {
    if (G.tour) return;
    const tryNow = () => {
      if (G.tour || tourEl) return;
      const au = document.getElementById('auth');
      if (au && !au.hidden) { setTimeout(tryNow, 700); return; }
      tour();
    };
    setTimeout(tryNow, 900);
  }
  function reset() { G = { tips: {}, tour: 1 }; save(); }

  window.Guide = { tour, tips, maybeTour, reset, get active() { return !!(tourEl || coachEl); } };
})();
