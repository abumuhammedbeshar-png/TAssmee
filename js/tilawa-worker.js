/*
 * tilawa-worker.js — يشغّل محرّك «تِلاوة» داخل المتصفح:
 *   Tilawa v2 (‏@tilawa/core، رخصة MIT؛ والنموذج CC BY 4.0 من tilawa.dev).
 *   نموذج متدفّق (Zipformer) يتتبّع القارئ كلمةً كلمة داخل المقطع المعلَن، ويحكم بنفسه على أخطاء الحفظ:
 *   كلمة خاطئة، أو ناقصة، أو زائدة، أو مقطع متجاوَز.
 * الصوت يصل من الصفحة (16 ك.هرتز) على دفعات صغيرة، وتعود إليها الأحداث (الموضع والأخطاء) كما هي.
 * محرّك التشغيل (onnxruntime-web) هو نفسه الذي يستعمله «المعلّم»، فلا يُحمَّل مرتين.
 */
import { makeResumableFetch } from './resumable.js';

const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const CORE = new URL('../lib/tilawa-core-2.1.0.min.js', import.meta.url).href;
const STORE = 'tasmee-models';
const RATE = 16000;

let T = null, tilawa = null, loading = null, keeping = null;
let sess = null, sid = 0;
// ما وصل من الصوت وما عالجه النموذج (عيّنات): الفرق تأخّر الجهاز عن القارئ
let got = 0, done = 0, lastPost = 0;
const post = (m) => self.postMessage(m);
const msg = (e) => String((e && (e.stage ? e.stage + ': ' : '') + ((e.cause && e.cause.message) || e.message)) || e);

// ملف النموذج يُحمَّل على أجزاء تُحفظ أولاً بأول: إن انقطع الاتصال يُستكمل من حيث توقف
const RF = self.caches && self.fetch ? makeResumableFetch({ fetch: self.fetch.bind(self), caches: self.caches }) : null;
if (RF) self.fetch = RF.fetch;

async function loadOrt() {
  let ort = null, last = null;
  for (const f of ['ort.wasm.min.mjs', 'ort.min.mjs']) {
    try { ort = await import(ORT_BASE + f); break; } catch (e) { last = e; }
  }
  if (!ort) throw last || new Error('ort');
  return ort;
}

async function load(o) {
  post({ type: 'progress', stage: 'runtime' });
  const ort = await loadOrt().catch((e) => { throw new Error('runtime: ' + ((e && e.message) || e)); });
  self.__TILAWA_ORT__ = ort;
  T = await import(CORE).catch((e) => { throw new Error('core: ' + ((e && e.message) || e)); });
  const assets = String(o.assets || T.DEFAULTS.assetBase).replace(/\/?$/, '/');
  tilawa = await T.createTilawa({
    assetBase: assets,
    tier: o.tier || 'lite',
    wasmPaths: ORT_BASE,
    providers: ['wasm'],
    onProgress: (p) => post({ type: 'progress', stage: p.stage, loaded: p.loaded, total: p.total, fromCache: p.fromCache }),
  });
  // اكتمل النموذج وحُفظ في ذاكرة «تلاوة»: نحذف أجزاء التحميل المؤقتة
  try {
    const t = T.MODEL_REGISTRY.tiers.find((x) => x.tier === tilawa.model.tier);
    if (t && RF) RF.forget(new URL(t.base + t.manifest.file, assets).href).catch(() => {});
  } catch (e) { /* ignore */ }
  const m = tilawa.model;
  return { id: m.id, version: m.version, tier: m.tier, backend: m.backend, sdk: T.SDK_VERSION };
}

/*
 * العمل دون إنترنت: النموذج ومرجع المصحف يحفظهما «تلاوة» نفسه (ذاكرة tilawa-models)،
 * ونحفظ هنا محرّك التشغيل ومكتبة «تلاوة» في ذاكرة النماذج (لا تُمسح عند تحديث التطبيق)، فيقدّمها عامل الخدمة.
 */
const KEEP = [ORT_BASE + 'ort.wasm.min.mjs', ORT_BASE + 'ort-wasm-simd-threaded.mjs', ORT_BASE + 'ort-wasm-simd-threaded.wasm', CORE];
async function keepRuntime() {
  let store;
  try { store = await caches.open(STORE); } catch (e) { return { kept: 0, missing: 1 }; }
  const used = new Set();
  try { for (const e of performance.getEntriesByType('resource')) if (e.name.startsWith(ORT_BASE)) used.add(e.name.split('#')[0]); } catch (e) { /* ignore */ }
  let kept = 0, missing = 0;
  for (const u of new Set([...used, ...KEEP])) {
    try {
      if (await store.match(u, { ignoreSearch: true })) { kept++; continue; }
      const r = await fetch(u, { mode: u.startsWith(ORT_BASE) ? 'cors' : 'same-origin' });
      if (r.ok) { await store.put(u, r); kept++; } else missing++;
    } catch (e) { missing++; }
  }
  return { kept, missing };
}

function drop() {
  if (sess) { try { sess.dispose(); } catch (e) { /* ignore */ } }
  sess = null; sid = 0;
}

self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.type === 'load') {
    try {
      loading = loading || load(m);
      post({ type: 'ready', ...(await loading) });
      keeping = keeping || keepRuntime();
    } catch (err) {
      loading = null; tilawa = null;
      post({ type: 'fail', message: msg(err) });
    }
  } else if (m.type === 'start') {
    drop();
    try {
      if (!tilawa) throw new Error('not loaded');
      // نؤكّد الخطأ فور أن يبدأ القارئ الكلمة التالية (لا بعد ثانيتين ونصف كما هو الافتراضي)
      sess = tilawa.startMemorization({ surah: m.surah, fromAyah: m.fromAyah, toAyah: m.toAyah }, { confirm: { after: 'next-word' } });
      sid = m.sid; got = 0; done = 0; lastPost = 0;
      post({ type: 'started', sid });
    } catch (err) {
      drop();
      post({ type: 'error', sid: m.sid, message: msg(err) });
    }
  } else if (m.type === 'audio') {
    if (!sess || m.sid !== sid || sess.state !== 'active') return;
    const id = sid, n = m.pcm.length, t0 = Date.now();
    got += n;
    // الدفعات تُعالَج بالترتيب داخل الجلسة؛ لا ننتظر كل دفعة قبل التي بعدها
    sess.pushAudio(m.pcm, RATE).then((events) => {
      if (id !== sid) return;
      done += n;
      const now = Date.now();
      // نرسل الأحداث فوراً، ونرسل كل ~٠٫٢٥ ث وقت الصوت المعالَج (ولو بلا أحداث) كي يُعتمد ما تجاوزه القارئ
      if ((events && events.length) || now - lastPost >= 250) {
        lastPost = now;
        post({ type: 'events', sid: id, events: events || [], ms: done / 16, lag: (got - done) / 16, run: now - t0 });
      }
    }, (err) => {
      if (err && err.name === 'SessionEndedError') return;
      post({ type: 'error', sid: id, message: msg(err) });
    });
  } else if (m.type === 'end') {
    if (!sess || m.sid !== sid) { post({ type: 'ended', sid: m.sid, events: [] }); return; }
    const s = sess, id = sid;
    try {
      const events = await s.end();
      post({ type: 'ended', sid: id, events: events || [] });
    } catch (err) {
      post({ type: 'ended', sid: id, events: [], message: msg(err) });
    }
    if (sess === s) drop();
  } else if (m.type === 'drop') {
    if (m.sid === sid) drop();
  } else if (m.type === 'keep') {
    try { keeping = keeping || keepRuntime(); post({ type: 'kept', ...(await keeping) }); } catch (err) { keeping = null; post({ type: 'kept', kept: 0, missing: 1 }); }
  }
};
