const CACHE_NAME = 'quran-app-v2.78';

// كود التطبيق: يتغيّر مع كل تحديث ⇒ الشبكة أولاً حتى يصل الجديد فوراً
// ✅ exam.html (الاختبار الإلكتروني): مخزَّنةٌ مع الصفحات كي تفتح بلا شبكة بعد
//    البدء — وإلا ردّ cacheFallback بـindex.html فيضيع على الطالب اختبارُه.
// ✅ exam_cq.js (2026-10-08): دروس الدورات واختبارها داخل exam.html — مخزَّنٌ معها
// ✅ mushaf.js (2026-10-20): المصحف في شاشة النشاط — نصّه في IndexedDB (QmcMushaf)
//    وخطّه mushaf/QuranFont.ttf في ASSETS
// ✅ inbox.js (2026-10-25): صندوق الرسائل (Inbox/getMessages) + إشعارات الجوال (push/*)
// ✅ appearance.js (2026-10-27): المظهر — الثيم والليليّ والخطّ، ويتبع الحساب
//    وخطّاه fonts/*.ttf: تجوّل في ASSETS (صغير)، وأميري في OPTIONAL (420 ك.ب)
// ✅ help.js (2026-10-27): ❔ شرح الشاشة بدل سطر الشرح تحت العنوان
// ✅ safwa.css (2026-10-28): تصميم «الصفوة» — طبقة شكلٍ فوق app.css
// ✅ account.js (2026-10-28): تأكيد البريد الإلكتروني (user/account/*)
// ✅ schedule.js (2026-11-02): موعد الحلقة + الوصول والانصراف + PDF (org/circle-schedule)
// ✅ harvest.js (2026-11-02): حصاد الشهر لمعلّم الحلقة («طلابي») ومعلّم الدورة («دوراتي») (org/harvest)
// ✅ ontime.js (2026-12-01): «الرصد بيومه» يومًا يومًا — تقويم الشهر (org/harvest/days)
// ✅ adm_record.js (2026-11-08): سجلّي الإداريّ والردّ على الإجراءات (org/adm-mine · POST org/adm)
// ✅ welcome.js (2026-11-09): 🏠 الرئيسية — التحية ومواعيدي والاختصارات و«يحتاج تدخّلك»
//    (org/welcome · org/branding · org/agenda · org/insights)
// ✅ adhkar.js (2026-11-23): 📿 أذكار الصباح والمساء + 🕌 الجمعة في الرئيسية (على الجهاز وحده)
// ✅ insight_share.js (2026-11-23): بطاقة «يحتاج تدخّلك» صورةً وورقة PDF (بلا شبكة)
// ✅ teacher_day.js (2026-11-13): يوم المحفّظ — «لن أحضر» والنيابة (org/teacher-day)
// ✅ status_req.js (2026-11-13): حالات الطلاب وطلبات تغييرها (org/students · org/status-request*)
// ✅ share_card.js (2026-11-13): مشاركة النشاط بطاقةً ونصًّا منسّقًا (بلا شبكة)
// ✅ shell.css (2026-11-14): الشريط الرباعيّ · صفّ الطالب · لوحة الرصد · «المزيد»
// ✅ claims.js (2026-11-14): مصروفاتي (sv/claims · sv/ledger/receipt) بطابورٍ بلا اتصال
// ✅ dark.css (2026-11-14): الوضع الليليّ الحقيقيّ (مع محوّل الألوان في appearance.js)
// ✅ partial_days.js (2026-11-17): «أيامٌ ناقصة التسجيل» ⇒ أكمل التسجيل (بلا شبكة)
// ✅ row_entry.js (2026-11-18): الرصد في صفّ الطالب — تسميع/مراجعة/سرد بلا لوحة
// ✅ reports.js (2026-11-20): تقارير الحلقة كما في Flutter (sv/placement · sv/recitationReport ·
//    sv/monthlyReport · sv/report/students · sv/report/exams-summary)
// ✅ exams_done.js (2026-12-02): الاختبارات المنجزة لمعلّم الحلقة (sv/exams/done ·
//    sv/certificate/view · sv/exams/done/photo) + بطاقة التهنئة ولوحة الناجحين
const SHELL_FILES = ['index.html', 'login.html', 'exam.html', 'exam_cq.js', 'app.js', 'api.js', 'courses.js',
                     'course_roles.js', 'course_extras.js', 'mushaf.js', 'inbox.js', 'push_fcm.js', 'appearance.js', 'help.js',
                     'account.js', 'claims.js', 'schedule.js', 'harvest.js', 'ontime.js', 'adm_record.js', 'welcome.js',
                     'teacher_day.js', 'status_req.js', 'share_card.js', 'partial_days.js', 'row_entry.js',
                     'reports.js', 'exams_done.js', 'adhkar.js', 'insight_share.js', 'app.css', 'safwa.css', 'shell.css', 'dark.css'];
const SHELL = ['./', './index.html', './login.html', './exam.html', './exam_cq.js', './app.css', './safwa.css', './shell.css', './dark.css', './app.js', './api.js',
               './courses.js', './course_roles.js', './course_extras.js', './mushaf.js', './inbox.js', './push_fcm.js',
               './appearance.js', './help.js', './account.js', './claims.js', './schedule.js', './harvest.js', './ontime.js', './adm_record.js', './welcome.js',
               './teacher_day.js', './status_req.js', './share_card.js', './partial_days.js', './row_entry.js',
               './reports.js', './exams_done.js', './adhkar.js', './insight_share.js'];

// ثابت لا يتغيّر عملياً ⇒ الكاش أولاً (أسرع وأخفّ على الشبكة)
// Font Awesome محلي وضروري: بدونه تتحوّل كل الأيقونات إلى مربّعات دون اتصال.
const ASSETS = ['./quran_data.js', './STATIC_LOOKUP.json', './manifest.json',
                './app-icon.png', './app-icon-192.png', './app-icon-512.png', './favicon.ico', './mushaf/QuranFont.ttf', './mushaf/hafs_lines.json',
                './fonts/Tajawal-Regular.ttf', './fonts/QmcDigits.ttf',
                './vendor/fontawesome/css/all.min.css',
                './vendor/fontawesome/webfonts/fa-solid-900.woff2'];

// ثقيل — يُخزَّن في الخلفية ولا يُفشّل التثبيت.
// لم تعد تُحمَّل مع الصفحة، بل عند أول تصدير — لكن تخزينها يُبقي التصدير يعمل offline.
const OPTIONAL = ['./xlsx.full.min.js', './html2pdf.bundle.min.js', './fonts/Amiri-Regular.ttf',
                  './vendor/eruda/eruda.min.js'];

// تجاوز كاش المتصفح عند التخزين.
// بدونه قد يسلّم المتصفحُ الـ SW نسخةً قديمة من app.js فتُخزَّن تحت اسم
// الكاش الجديد — فيرى المستخدم رقم نسخة جديداً وسلوكاً قديماً، ولا ينحلّ
// الأمر إلا بـ «تحديث كامل». هذا كان سبب المشكلة.
function freshRequest(url) {
  try {
    return new Request(url, { cache: 'reload' });
  } catch (_) {
    return url;   // متصفح قديم لا يدعم خيار cache
  }
}

// بديل Promise.allSettled (غير متوفّر قبل Chrome 76).
// استخدامه مباشرة كان يُفشِل تثبيت الـ SW كلياً على أجهزة أندرويد القديمة
// فلا يعمل التطبيق دون اتصال إطلاقاً.
function allDone(promises) {
  return Promise.all(promises.map((p) => Promise.resolve(p).catch(() => null)));
}

// 🛟 (2026-11-20) نسخة الملفّ من كاشٍ سابق — قبل أن يحذفه activate.
// كان فشل تنزيل ملفٍّ أثناء التحديث (شبكة ضعيفة) يُتجاوز بصمت ثم يُحذف الكاش
// القديم كلّه ⇒ ضاع fa-solid-900.woff2 على J7 فصارت كل الأيقونات مربّعات دون اتصال.
async function keepOld(cache, u) {
  try {
    if (await cache.match(u, { ignoreSearch: true })) return;
    const old = await caches.match(u, { ignoreSearch: true });
    if (old) await cache.put(u, old);
  } catch (_) {}
}

// الجديد من الشبكة، وإلا يبقى القديم
async function addOrKeep(cache, u) {
  try {
    await cache.add(freshRequest(u));
  } catch (_) {
    await keepOld(cache, u);
  }
}

// تثبيت الملفات في الذاكرة (مرن: فشل ملف لا يكسر الكل، ولا يُضيّع نسخته القديمة)
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await allDone(SHELL.concat(ASSETS).map((u) => addOrKeep(cache, u)));
    // الثقيلة: نسختها القديمة تُنسخ الآن (سريع، قبل الحذف)، والجديدة في الخلفية
    await allDone(OPTIONAL.map((u) => keepOld(cache, u)));
    allDone(OPTIONAL.map((u) => cache.add(freshRequest(u))));
  })());
});

// تفعيل النسخة الجديدة وحذف الكاش القديم
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // الكاش للأصل كلّه (safwa-staff.github.io يجمع /web/ و/app/) ⇒ لا يُحذف
    // إلا كاشنا القديم بالبادئة، لا كاش تطبيقٍ آخر على الأصل نفسه (11-21)
    await Promise.all(keys.filter((k) => k !== CACHE_NAME && k.startsWith('quran-app-'))
      .map((k) => caches.delete(k)));
    await self.clients.claim();
    // إبلاغ الصفحة بآخر تحديث (مستخدم في app.js)
    const clients = await self.clients.matchAll();
    clients.forEach((client) => {
      client.postMessage({
        type: 'LAST_UPDATE',
        date: new Date().toLocaleString("ar-EG")
      });
    });
  })());
});

// 🔔 (2026-12-04) إشعارات FCM — push_fcm.js يشترك بهذا العامل نفسه. العرض هنا
//    دائمًا، لكلّ إشعار (لا مكتبة Firebase: تلك لا تعرض والصفحة ظاهرة، والآيفون
//    يُوقف الإشعارات عن تطبيقٍ يصله إشعارٌ لا يُعرض — درس صفحة الأولياء).
//    الشكل من QMC_FCM_PKG: { notification:{title,body}, data:{url}, fcmMessageId }
//    والضغط يفتح التطبيق نفسه (نطاق هذا العامل — يعمل على الأصلين).
self.addEventListener('push', (event) => {
  let p = {};
  try {
    p = event.data ? event.data.json() : {};
  } catch (_) {
    p = { notification: { body: event.data ? event.data.text() : '' } };
  }
  const n = p.notification || {};
  const icon = new URL('./app-icon-192.png', self.registration.scope).href;
  event.waitUntil(self.registration.showNotification(n.title || 'الصفوة', {
    body: n.body || '',
    icon: icon,
    badge: icon,
    dir: 'rtl',
    lang: 'ar',
    tag: p.fcmMessageId || undefined,
    data: { url: (p.data && p.data.url) || '' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const home = self.registration.scope;   // …/web/ أو …/IUG/
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.indexOf(home) === 0 && 'focus' in c) {
        await c.focus();
        // الرسائل تُحدَّث عند العودة (visibilitychange في inbox.js)
        return;
      }
    }
    await self.clients.openWindow(home);
  })());
});

// الرد على استفسار الصفحة عن رقم النسخة (المصدر الوحيد: CACHE_NAME أعلاه)
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'GET_VERSION' && e.source) {
    e.source.postMessage({ type: 'APP_VERSION', version: CACHE_NAME });
  }
});

// هل الطلب لكود التطبيق (صفحة/سكربت/تنسيق) أم لأصل ثابت؟
function isShellRequest(req, url) {
  if (req.mode === 'navigate') return true;
  const name = url.pathname.split('/').pop();
  return name === '' || SHELL_FILES.indexOf(name) !== -1;
}

// جلب بمهلة: لا ننتظر شبكة بطيئة أكثر من ثوانٍ قليلة ثم نرجع للكاش
async function fetchWithTimeout(req, ms) {
  // بلا AbortController (متصفحات قديمة) نجلب بلا مهلة بدل أن نُسقط الطلب
  if (typeof AbortController === 'undefined') return fetch(req);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(req, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function cacheFallback(cache, req) {
  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  // 🛟 ثم أيّ كاشٍ على الجهاز (نسخةٌ سابقة لم تُحذف بعد)
  try {
    const any = await caches.match(req, { ignoreSearch: true });
    if (any) return any;
  } catch (_) {}
  if (req.mode === 'navigate') {
    return (await cache.match('./index.html', { ignoreSearch: true })) || Response.error();
  }
  return Response.error();
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url; try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;            // مرّر طلبات API الخارجية للشبكة

  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    // كود التطبيق: الشبكة أولاً ⇒ إعادة تحميل عادية تكفي لرؤية الجديد،
    // ومع انقطاع الشبكة يعمل من الكاش كالمعتاد.
    if (isShellRequest(req, url)) {
      try {
        const fresh = await fetchWithTimeout(req, 4000);
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      } catch (_) {
        return cacheFallback(cache, req);
      }
    }

    // الأصول الثابتة: الكاش أولاً مع تحديث صامت في الخلفية
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) {
      fetch(req).then((r) => { if (r && r.ok) cache.put(req, r.clone()); }).catch(() => {});
      return cached;
    }

    try {
      const r = await fetch(req);
      if (r && r.ok && r.type === 'basic') cache.put(req, r.clone());
      return r;
    } catch (_) {
      return cacheFallback(cache, req);
    }
  })());
});


// جسم saveActivity — نسخة مطابقة لِما في api.js (الـ SW لا يستطيع استيراده).
// أي تعديل هنا يجب أن يُطبَّق في buildSaveActivityBody داخل api.js والعكس.
// 🔴 الجزء ⇒ أوّل آيةٍ فيه وآخر آية (TAGNO) كما في api.js — لا رقم الجزء نفسه
const JUZ_FIRST_AYA = [0, 1, 149, 260, 386, 517, 641, 751, 900, 1042, 1201, 1328, 1479, 1649, 1803,
  2030, 2215, 2484, 2674, 2876, 3215, 3386, 3564, 3733, 4090, 4265, 4511, 4706, 5105, 5242, 5673, 6237];
function juzAya(part, last) {
  const p = Number(part);
  if (!(p >= 1 && p <= 30)) return part;
  return last ? JUZ_FIRST_AYA[p + 1] - 1 : JUZ_FIRST_AYA[p];
}
function buildSaveActivityBody(record) {
  const type = Number(record.type);
  const isPartMode = (type === 6 || type === 7);

  const from = isPartMode ? juzAya(record.partFrom, false) : record.fromRange;
  const to   = isPartMode ? juzAya(record.partTo, true)    : record.toRange;

  const num = (v) => (v === "" || v === null || v === undefined) ? null : Number(v);
  const numOr0 = (v) => { const n = num(v); return n === null ? 0 : n; };

  // 🔁 22 = المراجعة الثانية على الجهاز ⇐ على السيرفر النوع 2 ورقم المرّة '2'
  const isSecond = (type === 22);

  return {
    action          : "SAVE",
    user_name       : String(record.teacher || ""),
    student_no      : String(record.student),
    attendance_type : String(isSecond ? 2 : type),
    activity_type_kind: isSecond ? "2" : "1",
    activity_date   : String(record.date),
    from_aya_no     : String(numOr0(from)),
    to_aya_no       : String(numOr0(to)),
    num_errors      : String(numOr0(record.errors)),
    recitation_grade: num(record.rating),
    student_mark    : num(record.mark),
    notes           : record.notes || "",
    tagno           : record.tagNo ? Number(record.tagNo) : null,
    // 🕓 وقت التسجيل على الجهاز (docs/entry_audit/) — الغائب لا يُرسَل
    client_at       : record.clientAt || undefined,
  };
}

// دالة المزامنة مع Debug + postMessage
function syncRecords() {
  return new Promise((resolve, reject) => {
    console.log("🔄 بدأ تشغيل syncRecords");

    // بلا رقم إصدار: نفتح القاعدة كما هي دائماً.
    // تثبيت رقم هنا يجعل الـ SW يفشل (VersionError) كلما رقّت الصفحة القاعدة،
    // أو — أسوأ — يرقّيها بنفسه بلا مخازن جديدة قبل أن تفتحها الصفحة.
    const request = indexedDB.open("QuranProjectDB");

    request.onsuccess = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains("settings") || !db.objectStoreNames.contains("records")) {
        console.warn("⚠️ القاعدة غير مهيأة بعد، تخطّي المزامنة");
        return resolve();
      }

      // 1. جلب كائن الإعدادات من مخزن settings
      const settingsTx = db.transaction("settings", "readonly");
      const settingsStore = settingsTx.objectStore("settings");
      const getSettings = settingsStore.getAll(); // جلب كافة السجلات (عادة يكون سجل واحد)

      getSettings.onsuccess = () => {
        const settingsList = getSettings.result;
        
        // التأكد من وجود بيانات الجهاز
        if (!settingsList || settingsList.length === 0) {
          console.error("❌ لا يمكن المزامنة: بيانات الجهاز غير موجودة في IndexedDB");
          return resolve(); 
        }

        // استخراج device_id من أول سجل متاح
        const dbDeviceId = settingsList[0].device_id;
        console.log("🆔 تم جلب معرف الجهاز للمزامنة:", dbDeviceId);

        // 2. البدء في جلب السجلات غير المزامنة من مخزن records
        const tx = db.transaction("records", "readonly");
        const store = tx.objectStore("records");
        const getAllRecords = store.getAll();

        getAllRecords.onsuccess = () => {
          const unsynced = getAllRecords.result.filter(r => !r.synced);
          console.log("📦 عدد السجلات غير المزامنة:", unsynced.length);

          if (unsynced.length === 0) return resolve();

          // أربعةٌ معًا لا الكلّ دفعةً (نظير runLimited في app.js)
          let cursor = 0;
          const upload = (record) =>
              fetch("https://g0a3378e3bd0d3a-dbcpc2023.adb.me-abudhabi-1.oraclecloudapps.com/ords/cpcws/qmc/saveActivity", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-Device-Id": dbDeviceId,
                  "X-Platform": "web"
                },
                body: JSON.stringify(buildSaveActivityBody(record))
              })
              .then(async res => {
                // فتح قاعدة البيانات مرة أخرى للتحديث (لضمان سياق المعاملة)
                const dbUpdate = event.target.result;

                // النجاح يتطلّب status = success/ok صراحةً؛ ORDS قد يعيد 200
                // ومعها خطأ في الجسم فيُحسب السجل "مزامَناً" وهو لم يُحفظ.
                const bodyText = await res.clone().text().catch(() => "");
                let payload = null;
                try { payload = JSON.parse(bodyText); } catch (_) {}

                const st = (payload && typeof payload === "object")
                  ? String(payload.status || "").toLowerCase() : "";
                const succeeded = res.ok && (st === "success" || st === "ok");

                if (succeeded) {
                  if (payload.tagno != null) record.tagNo = Number(payload.tagno);
                  if (payload.numPages != null) record.amount = Number(payload.numPages);
                }

                if (succeeded) {
                  // ✅ نجاح الرفع للسيرفر
                  const txUpdate = dbUpdate.transaction("records", "readwrite");
                  const storeUpdate = txUpdate.objectStore("records");
                  record.synced = true;
                  record.syncError = null;
                  storeUpdate.put(record);

                  console.log("✅ نجاح المزامنة للسجل:", record.id);

                  // إرسال إشعار للصفحة النشطة
                  self.clients.matchAll().then(clients => {
                    clients.forEach(client => {
                      client.postMessage({
                        type: 'SYNC_LOG',
                        message: "✅ تم رفع النشاط بنجاح."
                      });
                    });
                  });
                } else {
                  // ❌ فشل من السيرفر (حالة HTTP أو خطأ داخل جسم الاستجابة)
                  const errorText = bodyText || ("HTTP " + res.status);
                  console.log("❌ فشل السيرفر:", errorText);

                  const txUpdate = dbUpdate.transaction("records", "readwrite");
                  const storeUpdate = txUpdate.objectStore("records");
                  record.synced = false;
                  record.syncError = errorText;
                  storeUpdate.put(record);
                }
              })
              .catch(err => {
                // ⚠️ خطأ شبكة أو انقطاع اتصال
                console.error("⚠️ خطأ اتصال أثناء المزامنة:", err);
                const dbErr = event.target.result;
                const txUpdate = dbErr.transaction("records", "readwrite");
                const storeUpdate = txUpdate.objectStore("records");
                record.synced = false;
                // 🌐 (2026-11-18) الشبكة لا السيرفر: لا خطأ أحمر كأنه رُفض
                record.syncError = "";
                storeUpdate.put(record);
              });
          const pump = () => (cursor < unsynced.length)
            ? upload(unsynced[cursor++]).then(pump, pump) : null;
          const pumps = [];
          for (let k = 0; k < Math.min(4, unsynced.length); k++) pumps.push(pump());
          // (2026-11-17) الصفحة تحدّث شارة «N للرفع» بعد الدفعة — نجحت أو فشلت
          const done = () => self.clients.matchAll().then(cs =>
              cs.forEach(c => c.postMessage({ type: 'SYNC_DONE' }))).catch(() => {});
          Promise.all(pumps).then(() => done().then(resolve)).catch(reject);
        };
      };
    };

    request.onerror = (err) => {
      console.error("❌ فشل فتح قاعدة البيانات في SW:", err);
      reject(err);
    };
  });
}


// حدث المزامنة
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-records') {
    event.waitUntil(syncRecords());
  }
});
