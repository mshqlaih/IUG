/* 🔔 إشعارات الجوال من التطبيق نفسه (FCM للويب) — 2026-12-04
   نظير ما بُني لصفحة الأولياء (guardian_app، docs/push_fcm_web): رمزٌ من Firebase
   يُسجَّل بـ push/fcm {app:'STAFF', platform:'WEB'}، والإرسال كما هو (QMC_PUSH_PKG.send
   ⇒ QMC_FCM_QUEUE). الإشعار يعرضه sw.js نفسه (مستمعا push/notificationclick).

   دروس صفحة الأولياء (12-04):
   · نافذة الإذن من لمسة المستخدم: Notification.requestPermission() أوّلَ سطرٍ في
     معالج الضغطة، قبل أيّ await — وإلا تجاهلها Safari.
   · على الآيفون لا إشعار إلا من الشاشة الرئيسية (iOS 16.4+) ⇒ خطواتها بدل الزرّ.
   · مكتبة Firebase تُحمَّل عند الحاجة وحدها (لا تُبطئ الفتح ولا تكسر العمل دون اتصال).

   المداخل: بطاقة #pushPromo أعلى الرئيسية، وقسم «إشعارات الجوال» في inbox.js
   (QmcPush.sectionHtml/wire)، والخروج (handleLogout ⇒ QmcPush.unregister). */
(function () {
  'use strict';

  // تطبيق «Safwa Web» في مشروع Firebase safwa-app-4cb40 — قيمٌ عامّة لا أسرار
  var CFG = {
    apiKey: 'AIzaSyCqkK20OJCiZUTKb3IEsVYBzsUDwLSHsAk',
    authDomain: 'safwa-app-4cb40.firebaseapp.com',
    projectId: 'safwa-app-4cb40',
    messagingSenderId: '902816265062',
    appId: '1:902816265062:web:13077143fe1f651f3a8ea7'
  };
  var VAPID = 'BIBP93V9SKdWAoODMvl_yICKplees5g0ol455pzvGH7P6A7cITn3fIjk0GKItOfHDkJr2JnLcRj7wKRhZyQPmVw';
  var SDK = 'https://www.gstatic.com/firebasejs/13.3.0/';
  var REFRESH_MS = 24 * 3600 * 1000;   // إعادة التسجيل يوميًّا (الرمز قد يتجدّد)

  function user() {
    try { return String((window.QMC && QMC.getUserName && QMC.getUserName()) || '').trim(); }
    catch (_) { return ''; }
  }
  function isIOS() {
    var ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }
  function standalone() {
    try { if (window.matchMedia && matchMedia('(display-mode: standalone)').matches) return true; } catch (_) {}
    return navigator.standalone === true;
  }
  function hasPush() {
    return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  }
  /** آيفون في Safari: الإشعارات للمضاف إلى الشاشة الرئيسية وحده */
  function needsHome() { return isIOS() && !standalone(); }
  /** من الشاشة الرئيسية ولا Notification ⇒ iOS أقدم من 16.4 */
  function tooOld() { return isIOS() && standalone() && !('Notification' in window); }
  function perm() { return 'Notification' in window ? Notification.permission : 'unsupported'; }
  function osLabel() {
    var ua = navigator.userAgent || '';
    if (isIOS()) return 'آيفون';
    if (/Android/.test(ua)) return 'أندرويد';
    if (/Windows/.test(ua)) return 'ويندوز';
    if (/Mac/.test(ua)) return 'ماك';
    return 'حاسوب';
  }
  function deniedHelp() {
    return isIOS()
      ? 'الإشعارات مرفوضة لتطبيق الصفوة. اسمح بها من الإعدادات ⇐ الإشعارات ⇐ الصفوة، ثم ارجع واضغط «تفعيل».'
      : 'الإشعارات محظورة لهذا الموقع. اضغط أيقونة القفل بجانب الرابط ⇐ الأذونات ⇐ الإشعارات ⇐ «سماح»، ثم اضغط «تفعيل».';
  }

  function readJson(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } }
  function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }

  /** مسجَّلٌ على السيرفر لهذا المستخدم من هذا المتصفّح */
  function isOn() {
    var r = readJson('fcm_reg');
    return perm() === 'granted' && !!r && r.u === user();
  }

  function installId() {
    var id = null;
    try { id = localStorage.getItem('fcm_install_id'); } catch (_) {}
    if (!id) {
      id = '';
      for (var i = 0; i < 16; i++) id += ('0' + Math.floor(Math.random() * 256).toString(16)).slice(-2);
      try { localStorage.setItem('fcm_install_id', id); } catch (_) {}
    }
    return id;
  }

  // ---------- مكتبة Firebase عند الحاجة ----------
  var sdkP = null;
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = function () { rej(new Error('تعذّر تحميل مكتبة الإشعارات — تحقّق من الإنترنت')); };
      document.head.appendChild(s);
    });
  }
  function loadSdk() {
    if (!sdkP) {
      sdkP = loadScript(SDK + 'firebase-app-compat.js')
        .then(function () { return loadScript(SDK + 'firebase-messaging-compat.js'); })
        .then(function () {
          if (!firebase.apps.length) firebase.initializeApp(CFG);
          return firebase.messaging.isSupported();
        })
        .then(function (ok) {
          if (!ok) throw new Error('هذا المتصفّح لا يستقبل الإشعارات');
          return firebase.messaging();
        });
      sdkP.catch(function () { sdkP = null; });   // تُعاد المحاولة لاحقًا
    }
    return sdkP;
  }

  function swReady() {
    return Promise.race([
      navigator.serviceWorker.ready,
      new Promise(function (_, rej) {
        setTimeout(function () { rej(new Error('عامل التطبيق لم يجهز — أعد فتح التطبيق')); }, 10000);
      })
    ]);
  }

  async function getToken() {
    var m = await loadSdk();
    var reg = await swReady();
    // العامل sw.js نفسه (نطاق التطبيق كلّه) يستقبل الإشعار ويعرضه
    var t = await m.getToken({ vapidKey: VAPID, serviceWorkerRegistration: reg });
    if (!t) throw new Error('لم يُعطِ Firebase رمزًا');
    return t;
  }

  async function register(token) {
    var u = user();
    if (!u) return { ok: false, msg: 'سجّل الدخول أوّلًا' };
    var res = await QMC.apiFetch('push/fcm', {
      method: 'POST',
      timeoutMs: 30000,
      body: {
        action: 'register', token: token, app: 'STAFF', platform: 'WEB',
        install_id: installId(),
        // «آيفون»/«أندرويد» في الاسم ⇒ السيرفر يوقف اشتراك 102 القديم على الجوال نفسه
        device: 'صفحة الصفوة · ' + osLabel()
      }
    });
    var d = await res.json().catch(function () { return {}; });
    var ok = res.status === 200 && d && d.status === 'success';
    if (ok) writeJson('fcm_reg', { u: u, t: token, at: Date.now() });
    return { ok: ok, msg: (d && d.message) || ('تعذّر التسجيل (رمز ' + res.status + ')') };
  }

  /** 🔴 يُنادى من معالج الضغطة مباشرةً: أوّل سطرٍ نافذة الإذن (لمسة المستخدم) */
  function enable() {
    if (!hasPush()) {
      return Promise.resolve({ ok: false, msg: needsHome()
        ? 'أضف التطبيق إلى الشاشة الرئيسية أوّلًا، ثم افتحه من أيقونته.'
        : (tooOld() ? 'إشعارات الآيفون تحتاج iOS 16.4 فأحدث.' : 'هذا المتصفّح لا يستقبل الإشعارات.') });
    }
    var permP;
    try { permP = Promise.resolve(Notification.requestPermission()); }
    catch (_) { permP = Promise.resolve(perm()); }
    enabling = true;
    return (async function () {
      try {
        var p = await permP;
        if (p !== 'granted') return { ok: false, denied: p === 'denied', msg: p === 'denied' ? deniedHelp() : 'لم تُمنح الإشعارات.' };
        return await register(await getToken());
      } catch (e) {
        return { ok: false, msg: 'تعذّر التفعيل: ' + ((e && e.message) || e) };
      } finally {
        enabling = false;
      }
    })();
  }

  /** بعد الدخول: مأذونٌ ⇒ يُسجَّل الرمز (يتجدّد) يوميًّا، أو فورًا لمستخدمٍ آخر */
  var enabling = false;   // الزرّ يسجّل ⇒ التحديث عند الفتح لا يكرّره
  async function refresh() {
    if (enabling || !user() || !navigator.onLine || !hasPush() || perm() !== 'granted') return;
    var r = readJson('fcm_reg');
    if (r && r.u === user() && Date.now() - (r.at || 0) < REFRESH_MS) return;
    enabling = true;
    try {
      var t = await getToken();
      await register(t);
    } catch (e) { console.warn('push_fcm#refresh:', e); }
    finally { enabling = false; }
    renderPromo();
  }

  /** قبل الخروج (والتوكن ما زال): الرمز يُحذف من السيرفر — لا يصل الخارجَ إشعارُ غيره */
  async function unregister() {
    var r = readJson('fcm_reg');
    try { localStorage.removeItem('fcm_reg'); } catch (_) {}
    if (!r || !r.t || !navigator.onLine) return;
    try {
      await QMC.apiFetch('push/fcm', { method: 'POST', timeoutMs: 4000,
                                       body: { action: 'unregister', token: r.t } });
    } catch (_) {}
  }

  // ---------- بطاقة الرئيسية ----------
  function promoKey() { return 'push_promo:' + user(); }
  function promoHidden() {
    var v = null;
    try { v = localStorage.getItem(promoKey()); } catch (_) {}
    return v === 'never' || (v && Number(v) > Date.now());
  }

  function renderPromo() {
    var host = document.getElementById('pushPromo');
    if (!host) return;
    var show = user() && !isOn() && !tooOld() && perm() !== 'denied' && !promoHidden() &&
               (hasPush() || needsHome());
    if (!show) { host.innerHTML = ''; return; }
    var home = needsHome();
    // 🎨 (12-04) بارزة: كانت زرقاء باهتة فلم يلحظها المستخدم على الآيفون إلا بعد
    //    عناء ⇒ تعبئة بلون الثيم + خيطٌ ذهبيّ (هويّة safwa.css) + جرسٌ يهتزّ مرّة
    host.innerHTML =
      '<style data-no-remap>@keyframes qpRing{0%,100%{transform:rotate(0)}15%{transform:rotate(16deg)}' +
      '30%{transform:rotate(-14deg)}45%{transform:rotate(10deg)}60%{transform:rotate(-6deg)}75%{transform:rotate(3deg)}}' +
      '#pushPromo .qp-bell{animation:qpRing 1.4s ease-in-out .6s 2}</style>' +
      '<div style="margin:12px 0 8px;padding:14px 16px;border-radius:16px;color:#fff;' +
      'background:linear-gradient(135deg,var(--primary-dark,#0d47a1),var(--primary,#1a73e8));' +
      'border-inline-start:5px solid var(--gold,#b38b2c);box-shadow:0 6px 18px rgba(0,0,0,.18);' +
      'display:flex;gap:12px;align-items:flex-start">' +
        '<div class="qp-bell" style="flex:none;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.18);' +
          'display:flex;align-items:center;justify-content:center"><i class="fas fa-bell" style="font-size:22px;color:#fff"></i></div>' +
        '<div style="flex:1;min-width:0">' +
          '<div style="font-weight:800;font-size:16px">' + (home ? 'لتصلك الإشعارات على الآيفون' : 'فعّل الإشعارات على هذا الجوال') + '</div>' +
          '<div style="font-size:13px;opacity:.92;margin-top:3px;line-height:1.6">' +
            (home ? 'أضف التطبيق إلى الشاشة الرئيسية مرّةً واحدة، ثم فعّلها من أيقونته.'
                  : 'تصلك الرسائل والإعلانات ومواعيدك لحظتها، ولو كان التطبيق مغلقًا.') + '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px">' +
            '<button type="button" id="pushPromoGo" style="padding:8px 16px;border-radius:999px;border:0;' +
              'background:#fff;color:var(--primary-dark,#0d47a1);font-weight:800;font-size:15px">' +
              '<i class="fas fa-bell"></i> ' + (home ? 'كيف؟' : 'فعّلها الآن') + '</button>' +
            '<button type="button" id="pushPromoLater" style="padding:8px 6px;font-size:13px;border:0;background:none;color:#fff;opacity:.9">لاحقًا</button>' +
            '<button type="button" id="pushPromoNever" style="padding:8px 6px;font-size:13px;border:0;background:none;color:#fff;opacity:.7">لا تذكّرني</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.getElementById('pushPromoGo').onclick = function () {
      if (home) { if (window.openPushSettings) openPushSettings(); return; }
      var p = enable();            // نافذة الإذن من هذه اللمسة نفسها — أوّلًا
      // ثم تختفي الأزرار فورًا (طلب المستخدم 12-04): التسجيل يأخذ ثوانيَ بعد «سماح»
      // فكان يضغط «لاحقًا» أو «لا تذكّرني» والبطاقة ما زالت
      host.innerHTML =
        '<div style="margin:12px 0 8px;padding:14px 16px;border-radius:16px;color:#fff;font-weight:700;' +
        'background:linear-gradient(135deg,var(--primary-dark,#0d47a1),var(--primary,#1a73e8));' +
        'border-inline-start:5px solid var(--gold,#b38b2c)"><i class="fas fa-spinner fa-spin"></i> جارٍ تفعيل الإشعارات على هذا الجهاز…</div>';
      p.then(function (r) {
        if (window.showToast) showToast(r.ok ? '✅ فُعّلت الإشعارات على هذا الجهاز' : ('❌ ' + r.msg));
        renderPromo();
        if (window.QMC_INBOX && QMC_INBOX.refreshUi) try { QMC_INBOX.refreshUi(); } catch (_) {}
      });
    };
    document.getElementById('pushPromoLater').onclick = function () {
      try { localStorage.setItem(promoKey(), String(Date.now() + 3 * 24 * 3600 * 1000)); } catch (_) {}
      renderPromo();
    };
    document.getElementById('pushPromoNever').onclick = function () {
      try { localStorage.setItem(promoKey(), 'never'); } catch (_) {}
      renderPromo();
    };
  }

  // ---------- قسم «إشعارات الجوال» في الصندوق (inbox.js) ----------
  /** المباشر متاحٌ هنا (أو يحتاج الشاشة الرئيسية) ⇒ زرّ 102 القديم يصير ثانويًّا */
  function direct() { return hasPush() || needsHome() || tooOld(); }

  function sectionHtml() {
    if (needsHome()) {
      return '<div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:var(--primary-wash,#e8f0fe)">' +
        '<b>على الآيفون: أضف التطبيق إلى الشاشة الرئيسية أوّلًا</b>' +
        '<div style="font-size:13px;color:#5f6368;margin-top:2px">Apple لا تسمح بالإشعارات لصفحةٍ مفتوحة في Safari.</div>' +
        '<ol class="is-steps">' +
          '<li>اضغط زرّ المشاركة <i class="fas fa-arrow-up-from-bracket"></i> في شريط Safari.</li>' +
          '<li>اختر «إضافة إلى الشاشة الرئيسية» ثم «إضافة».</li>' +
          '<li>افتح «الصفوة» من أيقونتها الجديدة، ثم ارجع إلى هنا واضغط «تفعيل».</li>' +
        '</ol><div style="font-size:12px;color:#80868b">تحتاج iOS 16.4 فأحدث.</div></div>';
    }
    if (tooOld()) {
      return '<div style="margin-top:10px;color:#5f6368">إشعارات الآيفون تحتاج iOS 16.4 فأحدث. حدّث النظام من الإعدادات ⇐ عام ⇐ تحديث البرامج.</div>';
    }
    if (!hasPush()) return '';
    if (isOn()) {
      return '<div style="margin-top:10px;color:#188038;font-weight:700"><i class="fas fa-circle-check"></i> الإشعارات مفعّلة على هذا الجهاز</div>';
    }
    if (perm() === 'denied') {
      return '<div style="margin-top:10px;color:#b3261e">' + deniedHelp() + '</div>' +
        '<div class="btnrow"><button type="button" id="pushDirectBtn"><i class="fas fa-bell"></i> تفعيل الإشعارات على هذا الجهاز</button></div>';
    }
    return '<div class="btnrow"><button type="button" id="pushDirectBtn"><i class="fas fa-bell"></i> تفعيل الإشعارات على هذا الجهاز</button></div>';
  }

  function wire(rerender) {
    var b = document.getElementById('pushDirectBtn');
    if (!b) return;
    b.onclick = function () {
      var p = enable();            // نافذة الإذن من هذه اللمسة نفسها
      b.disabled = true;
      p.then(function (r) {
        if (window.showToast) showToast(r.ok ? '✅ فُعّلت الإشعارات على هذا الجهاز' : ('❌ ' + r.msg));
        renderPromo();
        if (rerender) rerender(r);
      });
    };
  }

  // البطاقة فور رسم الصفحة (كانت بعد 2.5 ث فيبدأ المستخدم عمله قبلها)، والتسجيل بعدها
  document.addEventListener('DOMContentLoaded', function () { try { renderPromo(); } catch (_) {} });
  window.addEventListener('load', function () { setTimeout(refresh, 2500); });
  window.addEventListener('online', function () { refresh(); });

  window.QmcPush = {
    enable: enable, refresh: refresh, unregister: unregister, isOn: isOn, direct: direct,
    sectionHtml: sectionHtml, wire: wire, renderPromo: renderPromo
  };
})();
