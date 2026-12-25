/* مفكرتي 2027 — Service Worker
   © 2026–2027 مفكرتي 2027. جميع الحقوق محفوظة.
   يحفظ ملفات المفكرة والخطوط فقط لتعمل بدون إنترنت من أول فتح. لا يقرأ بياناتكِ ولا يرسلها؛
   بياناتكِ تبقى في متصفحكِ (localStorage وIndexedDB).
   عند نشر إصدار جديد غيّري رقم CACHE حتى تُحذف النسخة القديمة من الذاكرة المؤقتة. */
const CACHE = 'mofakirati-2027-v55';
const FONTS = 'mofakirati-fonts-v1';
const CORE = ['./index.html', './manifest.json', './icon-v2-180.png', './icon-v2-512.png', './manifest-en.json']; // الرسومات مدمجة داخل index.html
const isFont = u => /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u);

self.addEventListener('install', e => {
  // ملفات المفكرة الأساسية تُحفظ فور التثبيت؛ أي ملف غير موجود (مثلًا بعد تغيير الاسم) لا يوقف التثبيت
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== FONTS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// يستخرج من CSS خطوط Google ملفات woff2 لمجموعتي arabic وlatin لعائلات معيّنة ويحفظها
async function cacheFaces(c, css, families) {
  const want = new Set(['Noto Naskh Arabic', ...families]);
  const re = /\/\*\s*(arabic|latin)\s*\*\/\s*@font-face\s*{([^}]*)}/g;
  const urls = [];
  for (let m; (m = re.exec(css));) {
    const fam = (/font-family:\s*'([^']+)'/.exec(m[2]) || [])[1];
    const src = (/url\((https:[^)]+)\)/.exec(m[2]) || [])[1];
    if (fam && src && want.has(fam)) urls.push(src);
  }
  await Promise.all(urls.slice(0, 40).map(async f => {
    if (await c.match(f)) return;
    try { const r = await fetch(f, { mode: 'cors' }); if (r.ok) await c.put(f, r); } catch (_) {}
  }));
}
// الصفحة ترسل قائمة ما حمّلته في أول فتح (الصفحة نفسها والخطوط)، فيُحفظ كله للعمل بدون إنترنت
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type !== 'precache' || !Array.isArray(d.urls)) return;
  e.waitUntil(Promise.all(d.urls.slice(0, 200).map(async raw => {
    try {
      const u = new URL(raw, self.registration.scope);
      u.hash = '';
      if (isFont(u.href)) {
        const c = await caches.open(FONTS);
        let r = await c.match(u.href);
        if (!r) { r = await fetch(u.href, { mode: 'cors' }); if (r.ok) await c.put(u.href, r.clone()); }
        // ملف CSS للخطوط: نحفظ ملفات الخط العربية واللاتينية للخط الأساسي والخط المختار
        if (u.hostname === 'fonts.googleapis.com' && r.ok) await cacheFaces(c, await r.text(), d.families || []);
      } else if (u.origin === self.location.origin) {
        const c = await caches.open(CACHE);
        if (!(await c.match(u.href, { ignoreSearch: true }))) await c.add(u.href);
      }
    } catch (_) { /* ملف واحد فشل لا يوقف البقية */ }
  })));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return; // نموذج الرأي وغيره يمرّ كما هو
  const url = new URL(req.url);

  // الخطوط: من الذاكرة أولًا ثم الشبكة
  if (isFont(url.href)) {
    e.respondWith(caches.open(FONTS).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }).catch(() => hit || Response.error()))));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // ملفات المفكرة: الشبكة أولًا (مع مهلة قصيرة) حتى تصل التحديثات، والذاكرة فورًا عند انقطاع الإنترنت أو بطئه
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await cache.match('./index.html') : undefined);
    const net = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; });
    if (!hit) return net.catch(() => Response.error());
    // تبديل اللغة (?sw=c): النسخة المحفوظة فورًا بلا انتظار، والتحديث يكمل في الخلفية
    if (url.searchParams.get('sw') === 'c') { net.catch(() => {}); return hit; }
    // توجد نسخة محفوظة: ننتظر الشبكة ٤ ثوانٍ كحد أقصى ثم نعرض المحفوظة (والتحديث يكتمل في الخلفية)
    return Promise.race([net, new Promise(r => setTimeout(() => r(hit), 4000))]).catch(() => hit);
  })());
});

// الضغط على إشعار يفتح المفكرة (أو ينقل إليها إن كانت مفتوحة)
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow ? self.clients.openWindow('./index.html') : undefined;
  }));
});
