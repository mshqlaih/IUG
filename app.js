// استدعاء ملف Service Worker للعمل أوفلاين
// --- 1. تسجيل الـ Service Worker وإدارة التحديثات ---

// معالج تغيير حالة الاتصال (Online/Offline)
window.addEventListener('online', () => {
    console.log('✔ عاد الاتصال بالإنترنت');
    const deviceId = localStorage.getItem("device_id");
    const userName = localStorage.getItem("user_name");
    // إذا لم تكن هناك بيانات محفوظة بعد عودة الاتصال، انقل إلى صفحة الدخول
    if (!deviceId || deviceId === "null" || !userName || userName === "null") {
        console.log('🔄 لا توجد بيانات محفوظة، الانتقال إلى صفحة الدخول...');
        window.location.replace("login.html");
    }
});

window.addEventListener('offline', () => {
    console.log('❌ فُقد الاتصال بالإنترنت، يعمل التطبيق offline الآن');
});

let _swRegistration = null;

// فحص وجود تحديث (بلا إزعاج): عند العودة للتطبيق وعند عودة الشبكة
function checkForAppUpdate() {
    if (_swRegistration) _swRegistration.update().catch(() => {});
}

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(reg => {
        console.log("نظام العمل أوفلاين نشط");
        _swRegistration = reg;

        reg.onupdatefound = () => {
            const installingWorker = reg.installing;
            if (!installingWorker) return;
            installingWorker.onstatechange = () => {
                if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                    // لافتة غير معطِّلة بدل confirm
                    const b = document.getElementById('updateBanner');
                    if (b) b.style.display = 'flex';
                }
            };
        };

        // افحص التحديث كلما عاد المستخدم للتطبيق أو عادت الشبكة
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') checkForAppUpdate();
        });
        window.addEventListener('online', checkForAppUpdate);

    
        // استقبال الرسائل من الـ SW (تاريخ آخر تحديث + رقم النسخة)
        navigator.serviceWorker.addEventListener('message', (event) => {
            const data = event.data || {};

            if (data.type === 'LAST_UPDATE') {
                // تُخزَّن ليعرضها حقل «آخر تحديث للملفات» في شاشة الإعدادات
                localStorage.setItem("lastUpdate", data.date);
                const settingsLabel = document.getElementById("settingsLastUpdate");
                if (settingsLabel) settingsLabel.textContent = data.date;
            }

            if (data.type === 'APP_VERSION') {
                localStorage.setItem("appVersion", data.version);
                const el = document.getElementById("appVersion");
                if (el) el.textContent = formatAppVersion(data.version);
            }
        });

    }).catch(err => {
        console.log("خطأ في تسجيل الـ SW:", err);
        reportOfflineUnavailable(err);
    });
} else {
    reportOfflineUnavailable(new Error("المتصفح لا يدعم Service Worker"));
}

/* فشل تسجيل Service Worker يعني: لا عمل دون اتصال، ولا تثبيت سليم للتطبيق.
   أشهر سبب على الأجهزة القديمة: الاتصال غير موثوق (سياق غير آمن) بسبب
   تاريخ/وقت خاطئ في الجهاز أو مخزن شهادات جذرية قديم. كان الخطأ يُسجَّل في
   الكونسول فقط فيبقى المستخدم لا يدري لماذا لا يعمل التطبيق. */
function reportOfflineUnavailable(err) {
    const msg = String((err && err.message) || err || '');
    localStorage.setItem('qmc_sw_error', msg);

    if (typeof window.__qmcRecordError === 'function') {
        window.__qmcRecordError('sw', msg, 'isSecureContext=' + window.isSecureContext);
    }

    const banner = document.getElementById('offlineUnavailableBanner');
    const text   = document.getElementById('offlineUnavailableText');
    if (!banner || !text) return;

    // خطأ الشهادة: الجهاز لا يملك الجذر المطلوب (أندرويد أقدم من 7.1.1 مع
    // شهادات Let's Encrypt) أو تاريخه خاطئ. الحل عند المستخدم لا في الكود.
    const sslProblem = /SSL|certificate|شهادة/i.test(msg);
    const insecure = (typeof window.isSecureContext !== 'undefined') && !window.isSecureContext;

    if (sslProblem || insecure) {
        text.innerHTML =
            '<b>التطبيق يعمل، لكن دون حفظ للعمل بلا إنترنت.</b>' +
            '<br>سبب ذلك أن جهازك لا يستطيع التحقق من شهادة أمان الموقع.' +
            '<br>الحل: تأكّد أن <b>تاريخ ووقت الجهاز تلقائيان</b>، وإن استمرّت المشكلة فجهازك ' +
            'يحتاج تحديث شهادات الأمان (الإصدارات الأقدم من أندرويد 7.1). ' +
            'راجع مسؤول النظام.';
    } else {
        text.innerHTML =
            '<b>التطبيق يعمل، لكن دون حفظ للعمل بلا إنترنت.</b>' +
            '<br>متصفحك لا يدعم هذه الخاصية — حدّثه ثم أعد المحاولة.';
    }

    banner.style.display = 'flex';
}

// --- مزامنة احتياطية للصفحة (iOS لا يدعم Background Sync) ---
// هل Background Sync مدعوم؟ (متوفر في Chrome/Android، غير متوفر في Safari/iOS)
const SUPPORTS_BG_SYNC = ('serviceWorker' in navigator) && ('SyncManager' in window);

let _syncInProgress = false;

// موزِّع المزامنة: يستخدم Background Sync إن وُجد، وإلا يزامن من الصفحة مباشرة
// (يستدعي syncRecordsFromPage المعرّفة أدناه — النسخة المعتمدة على db العام)
function requestSync() {
    if (_syncInProgress || !navigator.onLine) return;   // منع التشغيل المتزامن / لا فائدة بدون اتصال
    // 🧹 لا رفع قبل التحقّق من صاحب البيانات (ensureLocalDataOwner): عمل غيره لا يُرفع بتوكنه
    if (!_localOwnerReady) {
        if (typeof db !== 'undefined' && db) {
            ensureLocalDataOwner().then(() => {
                if (_localOwnerReady) { refreshAll(); requestSync(); }
            }).catch(() => {});
        }
        return;
    }
    if (SUPPORTS_BG_SYNC) {
        // ⚠️ (2026-11-14) serviceWorker.ready لا يُحسم أبدًا إن لم يُسجَّل الـSW (شهادةٌ
        //    مرفوضة، وضعٌ خاصّ) فكان الرفع التلقائيّ لا يقع إطلاقًا ⇒ مهلة 3 ث ثم الصفحة.
        //    ومع الـSW تُرفع الأنشطة وحدها، فنتائج الدورات والترشيحات تُرفع من الصفحة دائمًا.
        const ready = Promise.race([
            navigator.serviceWorker.ready,
            new Promise((_, rej) => setTimeout(() => rej(new Error('لا Service Worker')), 3000)),
        ]);
        ready
            .then(reg => reg.sync.register('sync-records'))
            .then(syncQueuesFromPage)
            .catch(err => {
                console.warn("⚠️ فشل تسجيل Background Sync، التحويل للمزامنة الصفحية:", err);
                runPageSync();
            });
    } else {
        // iOS / متصفحات بلا Background Sync
        runPageSync();
    }
}

// طابورا الدورات والترشيحات — لا يرفعهما الـSW، فيُرفعان من الصفحة بعد تسجيل مزامنته
function syncQueuesFromPage() {
    if (_syncInProgress) return;
    _syncInProgress = true;
    Promise.resolve()
        .then(() => (typeof syncCourseResults === 'function') ? syncCourseResults() : null)
        .then(() => (typeof syncExamRequests === 'function') ? syncExamRequests() : null)
        .catch(err => console.warn("تعذّر رفع طوابير الدورات/الترشيحات:", err))
        .finally(() => { _syncInProgress = false; });
}

// غلاف يرفع علم التقدّم حول المزامنة الصفحية ثم يُنزله مهما كانت النتيجة
function runPageSync() {
    _syncInProgress = true;
    Promise.resolve(syncRecordsFromPage())
        // الترشيحات المعلّقة تُرفع مع الأنشطة في نفس الدورة
        .then(() => (typeof syncCourseResults === 'function') ? syncCourseResults() : null)
        .then(() => (typeof syncExamRequests === 'function') ? syncExamRequests() : null)
        .then(result => {
            if (result && (result.ok || result.fail)) {
                console.log(`ترشيحات: نجح ${result.ok}، فشل ${result.fail}`);
                if (typeof renderExamRequests === 'function') {
                    getAllExamRequests().then(list => {
                        _examRequests = list;
                        renderExamRequests();
                    });
                }
            }
        })
        .catch(err => console.error("❌ خطأ أثناء المزامنة:", err))
        .finally(() => { _syncInProgress = false; refreshAfterUpload(); });
}

// ⚠️ (2026-11-17) «1 للرفع» بقيت والشبكة متاحة حتى ضغطها المستخدم. السببان:
//   1) الرفع التلقائيّ محاولةٌ واحدة عند الحفظ أو حدث online؛ إن فشلت (شبكةٌ متقطّعة
//      و navigator.onLine صادقٌ فلا يأتي online بعدها) لا تُعاد أبدًا، والـSW يُنهي
//      حدث sync بنجاحٍ دائمًا فلا يعيده المتصفّح أيضًا.
//   2) رفعُ الـSW الناجح لا يُحدّث الواجهة (لا مستمع لرسائله) فتبقى الشارة قديمة.
//   ⇒ إعادةٌ من الصفحة كل دقيقة ما دام شيءٌ معلّقًا، وعند العودة للتطبيق (لكل المنصّات)،
//     وتحديث الواجهة بعد كل رفعٍ من الـSW أو الصفحة.
const PENDING_RETRY_MS = 60000;
let _refreshAfterUploadTimer = null;
function refreshAfterUpload() {
    clearTimeout(_refreshAfterUploadTimer);
    _refreshAfterUploadTimer = setTimeout(() => {
        if (typeof db === 'undefined' || !db) return;
        refreshAll();
        if (typeof refreshSettingsInfo === 'function') refreshSettingsInfo();
    }, 400);
}
function retryPendingUploads() {
    if (typeof db === 'undefined' || !db || _syncInProgress || !navigator.onLine) return;
    if (document.visibilityState !== 'visible') return;
    if (!_localOwnerReady) return requestSync();   // يفحص الصاحب أوّلًا
    countPendingRecords().then(n => {
        if (n && !_syncInProgress && navigator.onLine) runPageSync();
    }).catch(() => {});
}
setInterval(retryPendingUploads, PENDING_RETRY_MS);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (SUPPORTS_BG_SYNC) setTimeout(retryPendingUploads, 1500);
    else requestSync();   // iOS: لا Background Sync
});
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
        const t = (event.data || {}).type;
        if (t === 'SYNC_LOG' || t === 'SYNC_DONE') refreshAfterUpload();
    });
}

// --- لافتة iPhone «إضافة إلى الشاشة الرئيسية» (iOS لا يدعم beforeinstallprompt) ---
function isIos() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent || navigator.platform || "");
}
function isInStandalone() {
    return window.navigator.standalone === true ||
           window.matchMedia('(display-mode: standalone)').matches;
}
function maybeShowIosBanner() {
    const banner = document.getElementById('iosInstallBanner');
    if (!banner) return;
    if (isIos() && !isInStandalone() &&
        localStorage.getItem('iosBannerDismissed') !== '1') {
        banner.style.display = 'flex';
    }
}
function dismissIosBanner() {
    const banner = document.getElementById('iosInstallBanner');
    if (banner) banner.style.display = 'none';
    localStorage.setItem('iosBannerDismissed', '1');
}

// --- حالة الاتصال في الترويسة: نقطةٌ خضراء وحدها متّصلًا، وشارةٌ «دون اتصال» إن انقطع ---
function updateStatusBanner() {
    const chip = document.getElementById('netChip');
    const text = document.getElementById('netChipText');
    if (!chip || !text) return;
    const online = navigator.onLine;
    chip.classList.toggle('offline', !online);
    text.textContent = online ? '' : 'دون اتصال';
    chip.title = online ? 'متّصل' : 'دون اتصال';
}
function showNetInfo() {
    showToast(navigator.onLine
        ? 'متّصل — يمكنك المزامنة وسحب البيانات الآن.'
        : 'دون اتصال — التطبيق يعمل ويحفظ بياناتك على الجهاز حتى تعود الشبكة.');
}

// CACHE_NAME «quran-app-v2.04» ⇒ «2.04»
function formatAppVersion(v) {
    const m = String(v || '').match(/v?(\d+(?:\.\d+)*)\s*$/);
    return m ? m[1] : (v || '-');
}
function onConnectivityChange() {
    updateStatusBanner();
    if (typeof refreshSettingsInfo === 'function') refreshSettingsInfo();
}
window.addEventListener('online', onConnectivityChange);
window.addEventListener('offline', onConnectivityChange);
window.addEventListener('DOMContentLoaded', () => {
    updateStatusBanner();
    maybeShowIosBanner();
});
// --- 2. إدارة ظهور أيقونة (زر) تثبيت التطبيق PWA ---
let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {
    // منع المتصفح من إظهار النافذة التلقائية
    e.preventDefault();
    // حفظ الحدث لاستخدامه عند النقر
    deferredPrompt = e;

    // ابحث عن زر التثبيت في الـ HTML الخاص بك (تأكد أن id="installBtn")
    const installBtn = document.getElementById('installBtn');
    
    if (installBtn) {
        // إظهار الزر للمستخدم
        installBtn.style.display = 'block';

        installBtn.onclick = async () => {
            if (deferredPrompt) {
                // إظهار نافذة التثبيت الأصلية للمتصفح
                deferredPrompt.prompt();
                
                const { outcome } = await deferredPrompt.userChoice;
                console.log(`قرار المستخدم: ${outcome}`);
                
                // تنظيف المتغير وإخفاء الزر
                deferredPrompt = null;
                installBtn.style.display = 'none';
            }
        };
    }
});

// إخفاء الزر إذا تم تثبيت التطبيق بالفعل
window.addEventListener('appinstalled', () => {
    console.log('تم تثبيت التطبيق بنجاح');
    const installBtn = document.getElementById('installBtn');
    if (installBtn) installBtn.style.display = 'none';
});

const DB_NAME = "QuranProjectDB";
let db;
window.AYAH_REVERSE = {};
let STATIC_LOOKUP = [];
// 1. تشغيل النظام عند التحميل
// هوية المسمّع = اسم المستخدم الذي سجّل الدخول (لا يُدخل يدوياً)
// teacherID مُبقاة كاحتياط للتثبيتات القديمة التي سجّلت الدخول قبل هذا التغيير.
function getCurrentUser() {
    return String(
        localStorage.getItem("user_name") ||
        localStorage.getItem("teacherID") ||
        ""
    ).trim();
}

window.onload = () => {
    fillAyatSearchList();
    initDB();
    // ⚠️ (2026-11-14) valueAsDate وtoISOString بتوقيت UTC: بعد منتصف الليل بتوقيت غزة
    //    كان التاريخ الافتراضيّ أمس. اليوم المحلّيّ من ymdLocal في كل موضع.
    document.getElementById('activityDate').value = ymdLocal(new Date());
    requestAppVersion();
    refreshSettingsInfo();
};

/* =========================================================
   صلاحيات المستخدم (getUserAccess) — تحقّق واجهةٍ فقط.
   ⚠️ الفرض الحقيقي على السيرفر: QMC_CAN_MANAGE_COURSES وأخواتها.
      إخفاء التبويب يمنع الالتباس، ولا يمنع من يتحايل — والسيرفر يردّه.
   ========================================================= */

let USER_ACCESS = null;

function userRoleName() {
    return String((USER_ACCESS && USER_ACCESS.role_name) || '').toLowerCase();
}

// نفس قائمة الأدوار في canManageCourses بتطبيق Flutter — لا تتفرّع عنها.
// ✅ وهي مرآة QMC_CAN_MANAGE_COURSES بعد تحويله إلى المسمّى الوظيفي
//    (docs/ords_courses_guard.sql): tajw_supervisor و super_admin — ونصُّ
//    tajw_supervisor لا يحتوي memo_supervisor، فبدونه تختفي الإدارة عن مشرف التجويد.
function canManageCourses() {
    const r = userRoleName();
    return r.indexOf('contributor') !== -1 ||
           r.indexOf('administrator') !== -1 ||
           r.indexOf('programmer') !== -1 ||
           r.indexOf('memo_supervisor') !== -1 ||
           r.indexOf('tajw_supervisor') !== -1 ||
           r.indexOf('super_admin') !== -1;
}

/* هل هو **معلّم دورة** فيُعرض له تبويب «دوراتي»؟
   🔑 ملكيّةٌ لا رتبة — بخلاف كل حارسٍ آخر: الشرط أن يكون TEACHER_ID_NO لدورةٍ
   ما، ومعلّم الدورة قد لا يكون موظفًا مسجّلًا أصلًا. فيأتي جوابًا من السيرفر
   (is_course_teacher في getUserAccess) لا اشتقاقًا هنا. وغيابُه = لا (كما في
   Flutter): تبويبٌ يفتح على قائمةٍ فارغة أسوأ من تبويبٍ مؤجَّل. */
function isCourseTeacher() {
    const v = String((USER_ACCESS && USER_ACCESS.is_course_teacher) || '').trim().toUpperCase();
    return v === 'Y' || v === '1' || v === 'TRUE';
}

/* هل يُعرض له «إشراف الدورات»؟
   ⚠️ حارس واجهةٍ **أوسع من السيرفر عمدًا**: QMC_CAN_SUPERVISE_COURSES_N يشترط
   مقعدًا في دائرة التجويد أو الإدارة العامة، والعميل لا يعرف تصنيف المقعد —
   فتضييقُه هنا يحجب مشرفًا مأذونًا. ومن ليس مأذونًا يرى المدخل ويُردّ برسالة. */
function canSuperviseCourses() {
    if (allowedScreens().indexOf('courseSupervision') !== -1) return true;
    const role = String((USER_ACCESS && USER_ACCESS.role_name) || '');
    if (role.indexOf('مشرف') !== -1 || role.indexOf('مدير') !== -1) return true;
    return canManageCourses();
}

/* هل يُعرض له تبويب الدورات؟ سببٌ واحد يكفي: إدارة الدورات أو إشرافها
   (والتبويب يحمل «إشراف الدورات» أيضًا)، أو قائمة شاشاتٍ تذكر `courses`،
   أو أنه **عضو لجنةٍ أعطته دورات** — والأخير لا تعرفه الصلاحيات، بل جوابُ
   getCourses: يُحفظ في `courses_any` باسم صاحبه (probeCoursesAny / loadCourses).
   ⚠️ عضوٌ جديد لم يُجلب له شيء بعد يراه بعد أوّل probe متّصل.
   والبيانات محميّة على السيرفر لا هنا: getCourses تُصفّى بعضوية اللجنة. */
function hasCoursesReason(screens) {
    if (canManageCourses() || canSuperviseCourses()) return true;
    if (screens.indexOf('courses') !== -1) return true;
    try { return localStorage.getItem('courses_any') === String(getCurrentUser()); }
    catch (_) { return false; }
}

// يحفظ «له دوراتٌ أم لا» من قائمة getCourses — ويعيد رسم التبويبات إن تغيّر
function setCoursesAny(list) {
    const user = String(getCurrentUser());
    let before = null;
    try { before = localStorage.getItem('courses_any'); } catch (_) {}
    const has = Array.isArray(list) && list.length > 0;
    try {
        if (has) localStorage.setItem('courses_any', user);
        else localStorage.removeItem('courses_any');
    } catch (_) {}
    if ((before === user) !== has) applyAccessToTabs();
}

// سؤالٌ في الخلفية بعد الصلاحيات — لمن لا سبب آخر له يُظهر التبويب
async function probeCoursesAny() {
    if (!navigator.onLine) return;
    if (canManageCourses() || canSuperviseCourses()) return;
    try {
        const list = await QMC.getCourses(getCurrentUser());
        setCoursesAny(list);
    } catch (err) { console.warn("تعذّر فحص الدورات:", err); }
}

// الشاشات المسموح بها من السيرفر — قائمة فارغة تعني «الكل» (كما في Flutter)
function allowedScreens() {
    const s = USER_ACCESS && USER_ACCESS.screens;
    if (Array.isArray(s)) return s.map(x => String(x));
    // قد تصل نصاً مفصولاً بفواصل
    if (typeof s === 'string' && s.trim()) {
        return s.split(/[,:;]/).map(x => x.trim()).filter(Boolean);
    }
    return [];
}

// ربط تبويبات الويب برموز الشاشات في Flutter
const TAB_SCREEN_CODES = {
    activityTab: 'activity',
    studentsTab: 'students',
    logsTab    : 'reports',
    requestsTab: 'requests',
    coursesTab : 'courses',
    myCoursesTab: 'myCourses',
};

/* يُظهر/يُخفي التبويبات حسب الصلاحية — نفس منطق _applyAccess في Flutter:
   قائمة الشاشات الفارغة تعني الكل، والدورات مرهونة بالدور فوق ذلك.
   ⚠️ حارس: إن أدّت التصفية إلى شريط فارغ نعرض الكل بدل أن يعلق المستخدم. */
function applyAccessToTabs() {
    const screens = allowedScreens();
    const buttons = Array.from(document.querySelectorAll('.tab-btn[data-tab]'));

    /* ⚠️⚠️ **تبويب الدورات مرهونٌ بسببٍ لرؤيته** (hasCoursesReason) — لا
       بالدور وحده ولا مفتوحًا للجميع. كان مفتوحًا للجميع (2026-09) لأن
       حجبه بـ`canManageCourses` أخفاه عن عضو اللجنة الذي يرصد، فصار المحفّظ
       بلا دوراتٍ يرى تبويبًا فارغًا في الشريط (2026-10-24). */
    // «دوراتي» مرهونةٌ بالملكيّة (is_course_teacher) لا بالدور
    const teacher = isCourseTeacher();
    const roleAllows = (tabId) => {
        if (tabId === 'myCoursesTab') return teacher;
        if (tabId === 'coursesTab') return hasCoursesReason(screens);
        return true;
    };

    const screenAllows = (tabId) => {
        // الإعدادات دائماً ظاهرة: منها التشخيص والمزامنة وإعادة الضبط
        // والرئيسية (welcome.js) لكل مستخدم كأندرويد
        // و«المزيد» (2026-11-14): منها الإعدادات والخروج
        if (tabId === 'settingsTab' || tabId === 'homeTab' || tabId === 'moreTab') return true;

        // «دوراتي» لا تُصفّى بقائمة الشاشات: إذنُها ملكيّة (roleAllows أعلاه)
        if (tabId === 'myCoursesTab') return true;

        /* Flutter (_applyAccess): قائمةٌ فارغة تعني «الكل» — **إلّا لمعلّم الدورة**:
           فارغةٌ عنده تعني أنه بلا دورٍ وظيفيّ، فيرى «دوراتي» وحدها لا تبويباتِ
           حلقاتٍ ولجانٍ ليست له. */
        if (!screens.length && teacher) return false;

        /* ⚠️⚠️ **والدورات لا تُصفّى بقائمة الشاشات وحدها.** قائمةٌ لا تذكر
           `courses` — وهي حال كل مستخدمٍ لم تُحدَّث صلاحياته بعد إضافة
           الميزة — كانت تُخفي التبويب حتى عن `Memo_SuperVisor`.
           فحارسُها `hasCoursesReason` في roleAllows أعلاه. */
        if (tabId === 'coursesTab') return true;

        const code = TAB_SCREEN_CODES[tabId];
        return !screens.length || (code && screens.indexOf(code) !== -1);
    };

    /* 📊 «التقارير» (تقرير الأنشطة) أُخفي من الشريط (2026-11-13، كالصفوة): نشاط اليوم
       ومشاركته وتعديله وحذفه في «طلابي»، والمزامنة في الإعدادات. الشاشة باقيةٌ في الكود. */
    const RETIRED_TABS = ['logsTab'];
    const byRole = buttons.filter(b => roleAllows(b.dataset.tab) && RETIRED_TABS.indexOf(b.dataset.tab) === -1);
    let visible = byRole.filter(b => screenAllows(b.dataset.tab));

    /* ⚠️ الحارس يقيس شاشات العمل لا العدد الكلي: «الإعدادات» ظاهرة دائماً،
       فقائمة صلاحيات لا تُطابق شيئاً كانت تترك المستخدم أمامها وحدها. */
    const hasWorkTab = visible.some(b => ['settingsTab', 'homeTab', 'moreTab'].indexOf(b.dataset.tab) === -1);
    if (!hasWorkTab) visible = byRole;

    buttons.forEach(b => {
        b.style.display = (visible.indexOf(b) !== -1) ? '' : 'none';
    });
    applyNavLayout();

    // 🏠 اختصارات الرئيسية والاسم والمسمّى تتبع الصلاحيات
    if (window.QmcWelcome) QmcWelcome.refreshIfActive();

    // لو كانت الشاشة المفتوحة قد أُخفيت، انتقل لأول شاشة متاحة
    const activeBtn = document.querySelector('.tab-btn.active');
    if (activeBtn && activeBtn.style.display === 'none') {
        const first = visible[0];
        if (first) openTab(first.dataset.tab, first);
    }
}

/* =========================================================
   🧭 الشريط الرباعيّ (2026-11-14): الرئيسية · الحلقة · الدورات · المزيد.
   الأزرار القديمة كلّها باقيةٌ في DOM — عليها تقوم الصلاحيات (style.display أعلاه)
   والرئيسية والتنبيهات — والصنف `nav-secondary` يُخرج بعضها من الشريط وحده:
   · النشاط: صار لوحةً من صفّ الطالب (يعود تبويبًا إن حُجبت «الحلقة» عن المستخدم)
   · الطلبات والإعدادات: من «المزيد»
   · «الدورات» و«دوراتي» زرٌّ واحد، ولمن له الاثنتان مفتاحٌ أعلى الشاشتين
   ========================================================= */
function tabAllowed(tabId) {
    const b = document.querySelector('.tab-btn[data-tab="' + tabId + '"]');
    return !!(b && b.style.display !== 'none');
}

function applyNavLayout() {
    const btn = (id) => document.querySelector('.tab-btn[data-tab="' + id + '"]');
    const sec = (id, on) => { const b = btn(id); if (b) b.classList.toggle('nav-secondary', !!on); };

    sec('activityTab', tabAllowed('studentsTab'));
    sec('requestsTab', true);
    sec('settingsTab', true);

    const both = tabAllowed('myCoursesTab') && tabAllowed('coursesTab');
    sec('coursesTab', both);
    document.querySelectorAll('.courses-role-bar').forEach(el => { el.style.display = both ? '' : 'none'; });
    if (typeof renderMoreMenu === 'function') renderMoreMenu();
}

// الزرّ الظاهر في الشريط الذي يُضاء لتبويبٍ خرج زرّه منه
function navProxyFor(tabId) {
    const b = document.querySelector('.tab-btn[data-tab="' + tabId + '"]');
    if (!b || !b.classList.contains('nav-secondary')) return null;
    const to = tabId === 'coursesTab' ? 'myCoursesTab' : tabId === 'activityTab' ? 'studentsTab' : 'moreTab';
    return document.querySelector('.tab-btn[data-tab="' + to + '"]');
}

// قائمة «المزيد»: كل بندٍ يتبع صلاحية تبويبه
function renderMoreMenu() {
    const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
    const circle = tabAllowed('studentsTab');
    show('moreRequests', tabAllowed('requestsTab'));
    show('moreSchedule', circle);
    show('moreStatus', circle);
    show('moreReport', circle);
    // 📊 تقارير الحلقة (reports.js): حلقةٌ على الجهاز وتقريرٌ ممنوحٌ واحدٌ على الأقل
    const reps = !!(window.QmcReports && QmcReports.anyVisible());
    show('moreCircleReports', reps);
    // 🏁 الاختبارات المنجزة (exams_done.js): معلّم حلقةٍ على الجهاز
    show('moreExamsDone', circle && !!(window.QmcExamsDone && QmcExamsDone.anyVisible()));
    show('moreCircleGroup', circle || tabAllowed('requestsTab') || reps);
    // 🚌 مصروفاتي لمن يملك LEDGER_CLAIM — ومن له مطالباتٌ لم تُرسل يراها ولو سُحبت القدرة
    const pendClaims = window.QmcClaims ? QmcClaims.pendingCount() : 0;
    show('moreClaims', hasCapability('LEDGER_CLAIM') || pendClaims > 0);
    const cs = document.getElementById('moreClaimsSub');
    if (cs) cs.textContent = pendClaims ? pendClaims + ' لم تُرسل بعد' : 'المواصلات والاتصالات التي دفعتها للعمل';
    const who = document.getElementById('moreWho');
    if (who) {
        const nm = (USER_ACCESS && USER_ACCESS.name_ar) || getCurrentUser() || '';
        who.textContent = String(nm);
    }
    countPendingRecords().then(n => {
        const el = document.getElementById('moreSyncSub');
        if (el) el.textContent = n ? (n + ' بانتظار الرفع') : 'كل شيءٍ مرفوع';
    }).catch(() => {});
    // سطرا «عن التطبيق» و«البريد» من خلايا صفحتيهما (refreshSettingsInfo · account.js)
    const ver = (document.getElementById('appVersion') || {}).textContent || '';
    const ab = document.getElementById('moreAboutSub');
    if (ab) ab.textContent = ver && ver !== '-' ? 'الإصدار ' + ver + ' · إعادة التحميل' : 'الإصدار وإعادة التحميل';
    const em = ((document.getElementById('settingsEmail') || {}).textContent || '').trim();
    const es = document.getElementById('moreEmailSub');
    if (es && em && em !== '-') es.textContent = em;
}

/* 🗂 صفحات الإعدادات (2026-11-14): كل بطاقةٍ في #settingsTab صفحةٌ وحدها (data-page)
   تُفتح من «المزيد» — كقائمة «حسابي» في أندرويد. العناصر نفسها (refreshSettingsInfo
   وaccount.js وappearance.js تكتب فيها كما كانت)، والعرض بـ#settingsTab[data-page]. */
const SETTINGS_PAGES = {
    account: 'حسابي وحلقاتي', sync: 'المزامنة', appearance: 'المظهر',
    about: 'عن التطبيق', advanced: 'الدعم الفنّي',
    access: 'صلاحياتي', claims: 'مصروفاتي',          // (2026-11-14) account.js · claims.js
};
// شرح ❔ لكل صفحة (help.js) — وما لا موضوع له يأخذ شرح الإعدادات العامّ
const SETTINGS_HELP = { access: 'access', claims: 'claims' };

function openSettingsPage(page) {
    if (!SETTINGS_PAGES[page]) page = 'account';
    const tab = document.getElementById('settingsTab');
    if (!tab) return;
    tab.dataset.page = page;
    const t = document.getElementById('settingsTitle');
    if (t) t.textContent = SETTINGS_PAGES[page];
    const hb = tab.querySelector('.section-head .help-btn');
    if (hb) hb.dataset.help = SETTINGS_HELP[page] || 'settings';
    // الدعم الفنّي صفحتُه: تُفتح مبسوطة (كانت مطويّةً أسفل الإعدادات كي لا تُضغط خطأً)
    const adv = tab.querySelector('.settings-advanced');
    if (adv) adv.open = (page === 'advanced');
    openTab('settingsTab', document.querySelector('.tab-btn[data-tab="settingsTab"]'));
    if (typeof _helpMarkDots === 'function') { try { _helpMarkDots(); } catch (_) {} }
    // الصفحات الحيّة تُجلب عند فتحها
    if (page === 'access' && window.QmcAccount) QmcAccount.loadAccess();
    if (page === 'claims' && window.QmcClaims) QmcClaims.open();
}

// قدرةٌ من getUserAccess (QMC_CAN على السيرفر) — والسيرفر هو الحارس
function hasCapability(code) {
    const caps = (USER_ACCESS && Array.isArray(USER_ACCESS.capabilities)) ? USER_ACCESS.capabilities : [];
    return caps.some(x => String(x).toUpperCase() === code);
}

// إجراءات الحلقة (من رأس «الحلقة»): موعدها · حالات طلابها · تقرير الأنشطة
function openCircleActions() {
    const old = document.getElementById('circleActsModal');
    if (old) old.remove();
    const o = document.createElement('div');
    o.id = 'circleActsModal';
    o.className = 'modal-overlay';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.style.display = 'flex';
    const row = (act, icon, title, sub) =>
        `<button type="button" class="act-menu-row" data-do="${act}"><i class="fas ${icon}" style="color:var(--primary)"></i>` +
        `<span>${title}<small style="color:#6b7280">${sub}</small></span></button>`;
    o.innerHTML = '<div class="modal-box" style="text-align:start;max-width:440px"><h4 class="modal-title">إجراءات الحلقة</h4>' +
        row('schedule', 'fa-calendar-days', 'موعد الحلقة', 'وصلتُ · انصرفتُ · مواعيد الأسبوع') +
        row('status', 'fa-id-card', 'حالات الطلاب', 'طلب «منقطع» أو تغيير التصنيف') +
        row('report', 'fa-chart-simple', 'تقرير الأنشطة', 'Excel · PDF · مشاركة') +
        (window.QmcReports && QmcReports.anyVisible()
            ? row('reports', 'fa-file-lines', 'تقارير الحلقة', 'كشف نشاط طالب · التسكين · الحضور والتسميع · الشهري') : '') +
        (window.QmcExamsDone && QmcExamsDone.anyVisible()
            ? row('done', 'fa-award', 'الاختبارات المنجزة', 'الأسبوع · الشهر · الفصل — الشهادات والتهنئة') : '') +
        row('add', 'fa-user-plus', 'طالب جديد', 'برقم الهوية ويُجلب الاسم') +
        '<div class="modal-actions"><button type="button" class="modal-btn modal-cancel" data-close>إغلاق</button></div></div>';
    o.addEventListener('click', ev => {
        if (ev.target === o || ev.target.closest('[data-close]')) { o.remove(); return; }
        const b = ev.target.closest('[data-do]');
        if (!b) return;
        o.remove();
        const d = b.dataset.do;
        if (d === 'schedule' && typeof openCircleSchedule === 'function') openCircleSchedule();
        else if (d === 'status' && typeof openCircleStatus === 'function') openCircleStatus();
        else if (d === 'report') openActivityReport();
        else if (d === 'reports' && typeof openCircleReports === 'function') openCircleReports();
        else if (d === 'done' && typeof openExamsDone === 'function') openExamsDone();
        else if (d === 'add') toggleAddStudentForm();
    });
    document.body.appendChild(o);
}

// 🔐 جلسة الجهاز انتهت (401 من أيّ نداء — api.js): لافتةٌ واحدة، بلا خروجٍ تلقائيّ
window.addEventListener('qmc:unauthorized', () => {
    const el = document.getElementById('sessionBanner');
    if (el) el.style.display = 'flex';
});

async function loadUserAccess() {
    // المخزون أولاً ليعمل دون اتصال.
    // ⚠️ وبشرط أن يكون **لهذا المستخدم**: كانت الصلاحيات المخزّنة تبقى بعد
    //    الخروج، فيبدأ الحساب التالي على الجهاز بصلاحيات من قبله (تبويباتٍ
    //    وأزرار إدارة) حتى يصل الجديد — وإلى الأبد إن دخل بلا اتصال.
    USER_ACCESS = null;
    try {
        const raw = localStorage.getItem('user_access');
        const owner = localStorage.getItem('user_access_user');
        if (raw && owner && owner === String(getCurrentUser())) USER_ACCESS = JSON.parse(raw);
    } catch (_) { USER_ACCESS = null; }
    applyAccessToTabs();

    if (!navigator.onLine) return;

    try {
        const cfg = await QMC.getUserAccess(getCurrentUser());
        if (cfg) {
            USER_ACCESS = cfg;
            localStorage.setItem('user_access', JSON.stringify(cfg));
            localStorage.setItem('user_access_user', String(getCurrentUser()));
            console.log("✔ صلاحية المستخدم:", cfg.role_name);
            // 🎨 مظهر الحساب يصل مع الصلاحيات (appearance.js) — بلا طلبٍ زائد
            if (window.QmcAppearance) {
                QmcAppearance.fromServer(String(getCurrentUser()),
                    Object.prototype.hasOwnProperty.call(cfg, 'appearance'), cfg.appearance);
            }
        }
    } catch (err) {
        console.warn("تعذّر جلب صلاحيات المستخدم:", err);
    }
    applyAccessToTabs();
    refreshSettingsInfo();
    probeCoursesAny();
}

/* تحميل مكتبة عند الطلب.
   مكتبتا التصدير تزنان ~1.8 ميغابايت؛ تحميلهما مع كل إقلاع كان يستهلك ذاكرة
   التطبيق المثبَّت (WebAPK) على الأجهزة الضعيفة فينهار قبل أن يظهر. */
const _loadedScripts = {};

function loadScriptOnce(src) {
    if (_loadedScripts[src]) return _loadedScripts[src];

    _loadedScripts[src] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => {
            delete _loadedScripts[src];       // اسمح بإعادة المحاولة لاحقاً
            reject(new Error("تعذّر تحميل " + src));
        };
        document.head.appendChild(s);
    });

    return _loadedScripts[src];
}

/* =========================================================
   الثوابت (Lookups): مصدرها السيرفر عبر getLookup وتُخزَّن في IndexedDB.
   ملف STATIC_LOOKUP.json صار بذرة أولى فقط لأول تشغيل دون اتصال —
   فأي قيمة تُضاف على السيرفر تصل تلقائياً بلا تحديث للتطبيق.
   ========================================================= */

let LOOKUPS = {};        // { MEANING_CODE: [{ value, name, sort }] }
let lookupMap = {};      // { MEANING_CODE: { value: name } } — للترجمة السريعة

// يبني الصيغ المشتقّة ويحدّث الواجهات التي تعتمد عليها
function applyLookups(list) {
    LOOKUPS = {};
    lookupMap = {};
    STATIC_LOOKUP = [];

    list.forEach(it => {
        const code = it.code;
        if (!code) return;

        (LOOKUPS[code] = LOOKUPS[code] || []).push({
            value: String(it.value), name: it.name, sort: Number(it.sort) || 0,
        });

        if (!lookupMap[code]) lookupMap[code] = {};
        lookupMap[code][String(it.value)] = it.name;

        // الصيغة القديمة يعتمدها ترتيب النشاط واسمه
        STATIC_LOOKUP.push({
            LOOKUP_MEANING_CODE: code,
            LOOKUP_VALUE: String(it.value),
            LOOKUP_A_NAME: it.name,
            SORT_ORDER: Number(it.sort) || 0,
        });
    });

    Object.keys(LOOKUPS).forEach(k => LOOKUPS[k].sort((a, b) => a.sort - b.sort));

    // أعِد بناء ما يُشتق من الثوابت مباشرة
    populateSelectFromLookups("activityType", "RECITATION_ATTENDANCE_TYPE");
    populateSelectFromLookups("rating", "ACTIVITY_GRADE");
    redrawActivityIcons();
    redrawRatingOptions();
}

// توحيد شكل العنصر أياً كان مصدره (السيرفر أو الملف البذرة)
function normalizeLookupItem(it) {
    const code  = it.lookup_meaning_code || it.LOOKUP_MEANING_CODE || '';
    const value = it.lookup_value        || it.LOOKUP_VALUE        || '';
    const name  = it.lookup_a_name       || it.LOOKUP_A_NAME       || String(value);
    const sort  = it.sort_order          || it.SORT_ORDER          || 0;
    return { key: code + '_' + value, code: code, value: String(value), name: name, sort: Number(sort) || 0 };
}

function readLookupsFromDb() {
    return new Promise((resolve) => {
        if (!db || !db.objectStoreNames.contains("lookups")) return resolve([]);
        try {
            const req = db.transaction("lookups").objectStore("lookups").getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror   = () => resolve([]);
        } catch (_) { resolve([]); }
    });
}

function writeLookupsToDb(list) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("lookups", "readwrite");
        const store = tx.objectStore("lookups");
        store.clear();
        list.forEach(it => store.put(it));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

// البذرة المرفقة — تُستخدم فقط إن كان المخزن فارغاً ولا اتصال
function seedLookupsFromFile() {
    return fetch('./STATIC_LOOKUP.json')
        .then(r => r.json())
        .then(data => (data || []).map(normalizeLookupItem))
        .catch(err => { console.warn("تعذّر قراءة ملف الثوابت البذرة:", err); return []; });
}

async function loadAllLookups() {
    // 1) المخزون المحلي أولاً ليعمل التطبيق فوراً ودون اتصال
    let stored = await readLookupsFromDb();
    if (stored.length) applyLookups(stored);

    // 2) التحديث من السيرفر (المصدر المعتمد)
    if (navigator.onLine) {
        try {
            const items = await QMC.getLookups();
            if (items.length) {
                const list = items.map(normalizeLookupItem).filter(x => x.code);
                await writeLookupsToDb(list);
                applyLookups(list);
                console.log(`✅ تم تحديث ${list.length} ثابتاً من السيرفر`);
                return;
            }
        } catch (err) {
            console.warn("تعذّر جلب الثوابت من السيرفر:", err);
        }
    }

    // 3) أول تشغيل دون اتصال ولا مخزون ⇒ البذرة المرفقة
    if (!stored.length) {
        const seed = await seedLookupsFromFile();
        if (seed.length) {
            applyLookups(seed);
            console.log("ℹ️ استُخدمت الثوابت المرفقة (بذرة أولى)");
        }
    }
}

/* ⚠️⚠️ (2026-11-17) **الطلاب والأنشطة على الجهاز مِلكُ حسابٍ لا جهاز.**
   الخروج كان يمحو مخزن settings وحده، والسحب يدمج ولا يحذف ⇒ من دخل بعد غيره
   على المتصفّح نفسه رأى في «تقرير الأنشطة» أنشطة حلقة من قبله (محمود الهندي
   رأى سجلّات معتصم بركات — حلقتان في مركزين لا صلة بينهما)، وأسوأ: ما لم يُرفع
   من عمل السابق يُرفع بتوكن اللاحق.
   ⇒ يُختم المخزون بصاحبه (`local_data_owner`)؛ إن تغيّر يُمحى الطلاب والحلقات
     وبيانات الموظّف والمرفوعُ من الأنشطة والترشيحات (السحب يعيد ما للداخل)،
     وما لم يُرفع من أنشطة غيره **يُنحّى لا يُحذف** إلى `orphan_records:<هويّته>`
     ويعود إليه حين يدخل على هذا الجهاز. الترشيحات غير المرفوعة تبقى (كطوابير
     الدورات في ensureCoursesOwner؛ السيرفر يحرسها بهويّة الرافع).
   ℹ️ بلا ختم (أوّل فتحٍ بعد التحديث): لا يُعرف الصاحب والجهاز قد يكون مصابًا ⇒
      التنظيف نفسه، لكن متّصلًا فقط كي يعيد السحب ما للداخل فورًا. */
let _localOwnerReady = false;
async function ensureLocalDataOwner() {
    const user = getCurrentUser();
    if (!user || !db) return;
    let owner = null;
    try { owner = localStorage.getItem('local_data_owner'); } catch (_) {}
    if (owner === user) { _localOwnerReady = true; return; }
    if (owner === null && !navigator.onLine) return;   // يُعاد في الفتح التالي متّصلًا

    const me = String(parseInt(user, 10));
    const has = (s) => db.objectStoreNames.contains(s);
    const all = (s) => new Promise(res => {
        const q = db.transaction(s, 'readonly').objectStore(s).getAll();
        q.onsuccess = () => res(q.result || []);
        q.onerror = () => res([]);
    });

    const records = await all('records');
    const orphans = {};   // هويّة المسمّع ⇐ سجلّاته غير المرفوعة
    records.forEach(r => {
        const t = String(r.teacher == null ? '' : r.teacher).replace(/[\\"]/g, '').trim();
        if (!r.synced && t !== me) (orphans[t] = orphans[t] || []).push(r);
    });
    Object.keys(orphans).forEach(t => {
        try {
            const key = 'orphan_records:' + t;
            const prev = JSON.parse(localStorage.getItem(key) || '[]');
            localStorage.setItem(key, JSON.stringify(prev.concat(orphans[t].map(r => {
                const c = Object.assign({}, r); delete c.id; return c;
            }))));
        } catch (err) { console.warn('تعذّر تنحية سجلّات غير مرفوعة لـ' + t, err); }
    });

    const stores = ['records', 'students', 'circles', 'empdata', 'examRequests'].filter(has);
    await new Promise(resolve => {
        const tx = db.transaction(stores, 'readwrite');
        records.forEach(r => {
            const t = String(r.teacher == null ? '' : r.teacher).replace(/[\\"]/g, '').trim();
            if (r.synced || t !== me) tx.objectStore('records').delete(r.id);
        });
        ['students', 'circles', 'empdata'].filter(has).forEach(s => tx.objectStore(s).clear());
        if (has('examRequests')) {
            const cur = tx.objectStore('examRequests').openCursor();
            cur.onsuccess = () => {
                const c = cur.result;
                if (!c) return;
                if (c.value && c.value.synced !== false) c.delete();
                c.continue();
            };
        }
        tx.oncomplete = resolve;
        tx.onerror = resolve;
        tx.onabort = resolve;
    });

    // عملُ الداخل غير المرفوع الذي نُحّي يومًا عن هذا الجهاز يعود إليه
    try {
        const key = 'orphan_records:' + me;
        const mine = JSON.parse(localStorage.getItem(key) || '[]');
        if (mine.length) {
            await new Promise(resolve => {
                const tx = db.transaction('records', 'readwrite');
                const st = tx.objectStore('records');
                mine.forEach(r => {
                    const chk = st.index('student_date_type').getKey([r.student, r.date, r.type]);
                    chk.onsuccess = () => { if (chk.result === undefined) st.add(r); };
                });
                tx.oncomplete = resolve;
                tx.onerror = resolve;
                tx.onabort = resolve;
            });
            localStorage.removeItem(key);
        }
    } catch (err) { console.warn('تعذّر إعادة السجلّات المنحّاة', err); }

    try {
        localStorage.setItem('local_data_owner', user);
        localStorage.removeItem('circles_synced_user');
    } catch (_) {}
    _localOwnerReady = true;
    console.log('🧹 بيانات الجهاز صارت للمستخدم ' + user + ' (كانت: ' + (owner || 'غير معروف') + ')');
}

// 2. تهيئة قاعدة البيانات
function initDB() {
    const request = indexedDB.open(DB_NAME, 16); // 16: مخزنا الدورات ومخطّطات التقييم
    request.onupgradeneeded = (e) => {
        db = e.target.result;

        if (!db.objectStoreNames.contains("students")) {
            db.createObjectStore("students", { keyPath: "id" });
        }

        let store;
        
        if (!db.objectStoreNames.contains("records")) {
            store = db.createObjectStore("records", { keyPath: "id", autoIncrement: true });
        } else {
            store = e.target.transaction.objectStore("records");
        }

        if (!store.indexNames.contains("student_date_type")) {
            store.createIndex("student_date_type", ["student", "date", "type"], { unique: true });
        }
        
        if (!store.indexNames.contains("sortOrderIndex")) {
            store.createIndex("sortOrderIndex", "sortOrder", { unique: false });
        }
        
        let empStore;
        if (!db.objectStoreNames.contains("empdata")) {
            empStore = db.createObjectStore("empdata", { keyPath: "idno"});
        } else {
            empStore = e.target.transaction.objectStore("empdata");
        }

        let settingStore;
        if (!db.objectStoreNames.contains("settings")) {
            settingStore = db.createObjectStore("settings", { keyPath: "device_id"});
        } else {
            settingStore = e.target.transaction.objectStore("settings");
        }

        // حلقات المستخدم (قد تكون أكثر من حلقة) — مصدرها getUserCircles
        if (!db.objectStoreNames.contains("circles")) {
            db.createObjectStore("circles", { keyPath: "circleNo" });
        }

        // طلبات الاختبار: تحمل نسخة السيرفر والترشيحات المحلية بانتظار الرفع
        if (!db.objectStoreNames.contains("examRequests")) {
            db.createObjectStore("examRequests", { keyPath: "key" });
        }

        // الثوابت من السيرفر (getLookup) — تُغني عن تحديث ملف ثابت يدوياً
        if (!db.objectStoreNames.contains("lookups")) {
            db.createObjectStore("lookups", { keyPath: "key" });
        }

        // الدورات: القائمة والكشوف وطابور الرصد — حمولات JSON خام بمفتاح نصّي
        if (!db.objectStoreNames.contains("courses")) {
            db.createObjectStore("courses", { keyPath: "key" });
        }

        // مخطّطات التقييم (رؤوس/بنود/فئات) — مصدر ورقة درجات الدورة
        if (!db.objectStoreNames.contains("grading")) {
            db.createObjectStore("grading", { keyPath: "key" });
        }


    };

    request.onsuccess = (e) => {
        db = e.target.result;
        // 🧹 بيانات الجهاز لصاحبها أوّلًا (قبل أيّ رسمٍ أو رفع)
        ensureLocalDataOwner().catch(err => console.warn("تعذّر فحص صاحب البيانات:", err))
        .finally(() => {
        // الثوابت أولاً: تعتمدها أسماء الأنشطة والتقديرات وأنواع الاختبار
        // ثم سحب الطلاب والأنشطة تلقائيًّا: كان لا يقع إلا بزرّ «سحب البيانات»
        // ⇒ بعد الخروج والدخول تبقى «طلابي» فارغة حتى يضغطه المستخدم
        loadAllLookups().then(refreshAll).finally(autoPullOnOpen);
        fetchAndStoreEmpData(getCurrentUser());
        fetchAndStoreCircles();
        loadUserAccess();
        refreshSettingsInfo();
        });

         if (!window._syncOnlineListenerAdded) {
        window._syncOnlineListenerAdded = true;
        window.addEventListener("online", () => {
            console.log("📶 الإنترنت عاد، تسجيل المزامنة...");
            requestSync();
        });
    }

    };
}

/* =========================================================
   تطبيع النص العربي + فهرس السور (لتصفية "الآية من/إلى")
   ========================================================= */

// إزالة التشكيل والتطويل وتوحيد الهمزات والألف المقصورة والتاء المربوطة
function normalizeAr(txt) {
    return String(txt || '')
        .replace(/[ً-ْٰـ]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/\s+/g, ' ')
        .trim();
}

// حذف "ال" التعريف من بداية الكلمة فقط (وليس من داخلها كما كان يحدث سابقاً)
function stripAl(word) {
    return String(word || '').replace(/^ال/, '');
}

// فهرس السور: { s, name, n (مُطبّع), nb (بدون ال), words, firstId, lastId }
function buildSurahIndex() {
    if (window.SURAH_INDEX) return window.SURAH_INDEX;
    if (typeof QURAN_DATA === 'undefined') return [];

    const map = {};
    QURAN_DATA.forEach(item => {
        if (!item.s) return; // تجاهل السجل الصفري (id:0) المستخدم كقيمة فارغة
        if (!map[item.s]) {
            const m = /^سورة\s+(.+?)\s+آية\s/.exec(item.l);
            const name = m ? m[1] : ('سورة ' + item.s);
            const n = normalizeAr(name);
            map[item.s] = {
                s: item.s,
                name: name,
                n: n,
                nb: stripAl(n),
                words: n.split(' ').map(stripAl),
                firstId: item.id,
                lastId: item.id
            };
        }
        map[item.s].lastId = item.id;
    });

    window.SURAH_BY_NUM = map;
    window.SURAH_INDEX = Object.keys(map)
        .map(k => map[k])
        .sort((a, b) => a.s - b.s);

    console.log("تم بناء فهرس السور ✅ (" + window.SURAH_INDEX.length + " سورة)");
    return window.SURAH_INDEX;
}

// تعبئة قائمة السور المنسدلة
function fillSurahSelect() {
    const sel = document.getElementById('surahFilter');
    if (!sel || sel.options.length > 1) return; // الخيار الأول "كل السور" موجود دائماً

    const frag = document.createDocumentFragment();
    buildSurahIndex().forEach(su => {
        const o = document.createElement('option');
        o.value = su.s;
        o.textContent = su.s + '. ' + su.name;
        frag.appendChild(o);
    });
    sel.appendChild(frag);
}

// عند تغيير السورة: نحصر قائمة الآيات فيها ونحدّث الحقل النشط
function onSurahFilterChange() {
    const sel = document.getElementById('surahFilter');
    window.CURRENT_SURAH = (sel && sel.value) ? Number(sel.value) : null;

    const active = document.activeElement;
    const target = (active && (active.id === 'rangeFromText' || active.id === 'rangeToText'))
        ? active
        : document.getElementById('rangeFromText');

    if (target) handleSmartSearch(target);
}

function fillAyatSearchList() {
    const list = document.getElementById('ayatList');
    if (!list) return; // تأكد أن العنصر موجود

    if (typeof QURAN_DATA === 'undefined') return;

    // فهرس السور + قائمة السور المنسدلة (خفيفة، وتُبنى مرة واحدة داخلياً)
    buildSurahIndex();
    fillSurahSelect();

    // 2. بناء PAGE_MAX_LINES و AYAH_REVERSE مرة واحدة فقط
    if (typeof window.PAGE_MAX_LINES === 'undefined') {
        window.PAGE_MAX_LINES = QURAN_DATA.reduce((acc, curr) => {
            acc[curr.p] = Math.max(acc[curr.p] || 0, curr.le);
            return acc;
        }, {});

        // بناء مصفوفة الأسماء (ترجمة IDs إلى نصوص) + عكسها (نص ← ID)
        // نستثني السجل الصفري (id:0, l:"سورة  آية 0 ص 0 ج 0") وإلا ظهر نصاً
        // مضحكاً في أي نشاط بلا آيات (الحضور والغياب).
        window.AYAH_BY_LABEL = {};
        QURAN_DATA.forEach(item => {
            if (!item.id || !item.s) return;
            window.AYAH_REVERSE[item.id] = item.l;
            window.AYAH_BY_LABEL[item.l] = item.id;
        });
        console.log("تم تجهيز بيانات المساعدة بنجاح ✅");
    }

    // ملاحظة أداء حرجة: لا نبني قائمة الاقتراحات كاملة (6236 خياراً).
    // بناء آلاف عناصر DOM عند كل إقلاع كان يُنهك محرّك العرض على الأجهزة
    // الضعيفة حتى يُقتل — وهو ما يظهر للمستخدم كـ«تم إيقاف التطبيق».
    // الاقتراحات تُبنى عند الكتابة فقط عبر handleSmartSearch (≤ 300 خيار).
}

// حدّ أقصى لعدد الاقتراحات المعروضة دفعةً واحدة
const AYAT_SUGGESTION_LIMIT = 40;

// تمرير آمن: المتصفحات القديمة تعتبر الكائن قيمةً صادقة فتقفز لأعلى الصفحة
function scrollElementIntoView(el) {
    if (!el) return;
    try {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (_) {
        el.scrollIntoView();
    }
}

// أيقونات وألوان الأنشطة — مطابقة لـ StudentsScreen في تطبيق Flutter
// (record_voice_over / refresh / person / mail / close / emoji_events / menu_book)
const activityStyles = {
    "1":  { fa: "fa-microphone-lines", color: "var(--primary)" }, // تسميع
    "2":  { fa: "fa-arrows-rotate",    color: "#4CAF50" }, // مراجعة
    "3":  { fa: "fa-user",             color: "#009688" }, // حضور بدون تسميع
    "4":  { fa: "fa-envelope",         color: "#3F51B5" }, // غياب بعذر
    "5":  { fa: "fa-xmark",            color: "#F44336" }, // غياب بدون عذر
    "6":  { fa: "fa-trophy",           color: "#FF9800" }, // اختبار جزء
    "7":  { fa: "fa-book-open",        color: "#9C27B0" }, // سرد
    "8":  { fa: "fa-lightbulb",        color: "#E67E22" },
    "22": { fa: "fa-repeat",           color: "#8BC34A" }, // مراجعة ثانية
    "99": { fa: "fa-minus",            color: "#BDC3C7" }
};

/* 🔁 المراجعة الثانية في اليوم (2026-10-07) — على الجهاز نوعٌ مستقلّ 22 فيبقى
   الفهرس الفريد (الطالب، التاريخ، النوع) كما هو بلا ترحيل مخطّط. وعلى السيرفر:
   النوع 2 و activity_type_kind '2' (buildSaveActivityBody)، وعند السحب يعود 22.
   بلا تصنيف: التقارير تعدّها «مراجعة». يظهر زرّها متى سُجّلت الأولى. */
const SECOND_REVIEW_TYPE = 22;
const SECOND_REVIEW_NAME = "مراجعة ثانية";

const DEFAULT_ACTIVITY_STYLE = { fa: "fa-circle-question", color: "#95A5A6" };

function activityStyle(type) {
    return activityStyles[String(type)] || DEFAULT_ACTIVITY_STYLE;
}

// وسم أيقونة النشاط جاهزاً للإدراج في HTML
function activityIconHtml(type, extraClass) {
    const st = activityStyle(type);
    return `<i class="fas ${st.fa} ${extraClass || ''}" style="color:${st.color}"></i>`;
}

// تُستدعى بعد كل تحديث للثوابت — أوضح وأضمن من مراقب التغيّر
function redrawActivityIcons() {
    const select = document.getElementById('activityType');
    const container = document.getElementById('iconsContainer');
    if (select && container && select.options.length) drawIcons(select, container);
}

function drawIcons(select, container) {
    container.innerHTML = '';
    Array.from(select.options).forEach(opt => {
        if (!opt.value) return;

        const style = activityStyle(opt.value);
        const item = document.createElement('div');
        item.className = "icon-card";
        item.dataset.value = opt.value;   // يتيح اختيار النوع برمجياً من بطاقات الطلبة
        item.innerHTML = `<span class="emoji">${activityIconHtml(opt.value)}</span>` +
                         `<span class="text">${escapeHtml(opt.text)}</span>`;
        item.style.borderBottom = `3px solid ${style.color}`;

        item.onclick = () => selectActivityType(opt.value);

        container.appendChild(item);
    });
    bindSecondReviewWatchers();
    refreshSecondReviewCard();
}

// زرّ «مراجعة ثانية»: ظاهرٌ متى كان للطالب مراجعةٌ أولى في التاريخ المختار
// (أو كان هو النوع المختار — سجلٌّ يُعدَّل)، وإلا مخفيّ فلا يراه من لا يحتاجه
function refreshSecondReviewCard() {
    const card = document.querySelector(`#iconsContainer .icon-card[data-value="${SECOND_REVIEW_TYPE}"]`);
    if (!card) return;
    const sel = document.getElementById('activityType');
    // بلا ?. — متصفحات أندرويد القديمة ترفض الملف كلّه
    const sEl = document.getElementById('studentSelect');
    const dEl = document.getElementById('activityDate');
    const student = Number((sEl && sEl.value) || 0);
    const date = (dEl && dEl.value) || '';
    const show = (on) => { card.style.display = on ? '' : 'none'; };
    if (sel && String(sel.value) === String(SECOND_REVIEW_TYPE)) return show(true);
    if (!db || !student || !date) return show(false);
    try {
        const req = db.transaction("records", "readonly").objectStore("records")
            .index("student_date_type").getKey([student, date, 2]);
        req.onsuccess = () => show(req.result !== undefined);
        req.onerror = () => show(false);
    } catch (e) {
        show(false);
    }
}

let _secondReviewBound = false;
function bindSecondReviewWatchers() {
    if (_secondReviewBound) return;
    const s = document.getElementById('studentSelect');
    const d = document.getElementById('activityDate');
    if (!s || !d) return;
    s.addEventListener('change', refreshSecondReviewCard);
    d.addEventListener('change', refreshSecondReviewCard);
    _secondReviewBound = true;
}

// إلغاء تمييز نوع النشاط (بعد الحفظ السريع مثلاً)
function clearActivityTypeSelection() {
    const select = document.getElementById('activityType');
    if (select) select.value = '';
    const container = document.getElementById('iconsContainer');
    if (container) {
        container.querySelectorAll('.icon-card').forEach(c => c.classList.remove('active'));
    }
}

// اختيار نوع النشاط برمجياً أو بالنقر.
// silent = لا تُشغّل الحفظ السريع (تُستخدم عند تحميل نشاط للتعديل)
function selectActivityType(value, options) {
    const silent = !!(options && options.silent);

    const select = document.getElementById('activityType');
    if (select) select.value = String(value);

    const container = document.getElementById('iconsContainer');
    if (container) {
        container.querySelectorAll('.icon-card').forEach(card => {
            card.classList.toggle('active', String(card.dataset.value) === String(value));
        });
    }

    handleActivityTypeChange(value, { silent: silent });

    if (select) select.dispatchEvent(new Event('change'));
}

/* ===== التقييم كأزرار اختيار (radio) بدل القائمة المنسدلة ===== */

// لون لكل تقدير: ممتاز ← جيد جداً ← جيد ← مقبول
const RATING_COLORS = { "1": "#137333", "2": "#1967d2", "3": "#e8710a", "4": "#5f6368" };

// تُستدعى بعد كل تحديث للثوابت — أوضح وأضمن من مراقب التغيّر
function redrawRatingOptions() {
    const select = document.getElementById('rating');
    const container = document.getElementById('ratingOptions');
    if (select && container && select.options.length) drawRatingOptions(select, container);
}

function drawRatingOptions(select, container) {
    container.innerHTML = '';

    Array.from(select.options).forEach(opt => {
        if (!opt.value) return;

        const color = RATING_COLORS[String(opt.value)] || "#5f6368";

        const label = document.createElement('label');
        label.className = 'rating-chip';
        label.style.setProperty('--chip-color', color);
        label.innerHTML =
            `<input type="radio" name="ratingRadio" value="${escapeHtml(opt.value)}">` +
            `<span>${escapeHtml(opt.text)}</span>`;

        label.querySelector('input').addEventListener('change', function () {
            select.value = this.value;
            syncRatingSelection();          // بدونها تتغيّر القيمة ولا يتغيّر المظهر
            select.dispatchEvent(new Event('change'));
        });

        container.appendChild(label);
    });

    syncRatingSelection();
}

// يعكس قيمة الـ select على أزرار الاختيار (بعد التصفير أو تحميل نشاط للتعديل)
function syncRatingSelection() {
    const select = document.getElementById('rating');
    const container = document.getElementById('ratingOptions');
    if (!select || !container) return;

    const value = String(select.value || '');
    container.querySelectorAll('input[type="radio"]').forEach(input => {
        input.checked = (input.value === value);
        input.closest('.rating-chip').classList.toggle('checked', input.checked);
    });
}

// 3. محرك البحث الذكي (بقرة 155 / ق 3 / ص 20 / احقاف ج 26)

// تحليل نص البحث إلى: اسم سورة + رقم آية + صفحة + جزء
function parseAyahQuery(raw) {
    let t = normalizeAr(raw).replace(/سوره/g, ' ').replace(/ايه/g, ' ')
        // ١٢ من لوحة المفاتيح العربية = 12
        .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));

    let page = null, juz = null;
    // "ص" و "ج" تُحسبان صفحة/جزء فقط إذا كانتا كلمة مستقلة (حتى لا تتأثر "قصص 5" أو "حج 5")
    t = t.replace(/(^|\s)ص\s*(\d+)/, function (m, p1, d) { page = Number(d); return ' '; });
    t = t.replace(/(^|\s)ج\s*(\d+)/, function (m, p1, d) { juz  = Number(d); return ' '; });

    const nums  = (t.match(/\d+/g) || []).map(Number);
    const words = t.replace(/\d+/g, ' ').split(/\s+/).filter(w => w.length > 0).map(stripAl);

    return {
        page: page,
        juz : juz,
        num : nums.length ? nums[nums.length - 1] : null,
        words: words
    };
}

// درجة تطابق كلمة مع اسم السورة: 3 = تطابق تام، 2 = بداية الاسم/إحدى كلماته، 1 = احتواء، 0 = لا شيء
function surahWordScore(word, su) {
    if (su.n === word || su.nb === word) return 3;
    if (su.n.indexOf(word) === 0 || su.nb.indexOf(word) === 0) return 2;
    for (let i = 0; i < su.words.length; i++) {
        if (su.words[i].indexOf(word) === 0) return 2;
    }
    return su.n.indexOf(word) !== -1 ? 1 : 0;
}

// البحث الفعلي؛ surahScope = رقم السورة المختارة من القائمة (أو null)
function searchAyat(raw, surahScope) {
    if (typeof QURAN_DATA === 'undefined') return [];
    buildSurahIndex();

    const q = parseAyahQuery(raw);
    let surahScore = null;

    if (q.words.length) {
        surahScore = {};
        window.SURAH_INDEX.forEach(su => {
            let min = 3;
            for (let i = 0; i < q.words.length; i++) {
                const sc = surahWordScore(q.words[i], su);
                if (sc === 0) { min = 0; break; }
                if (sc < min) min = sc;
            }
            if (min > 0) surahScore[su.s] = min;
        });

        const keys = Object.keys(surahScore);
        if (!keys.length) return [];

        // عند وجود تطابق قوي نستبعد الضعيف:
        // "ق" ⇒ سورة ق فقط، وليس الأحقاف/البقرة/الفرقان
        let best = 0;
        keys.forEach(k => { if (surahScore[k] > best) best = surahScore[k]; });
        if (best >= 2) keys.forEach(k => { if (surahScore[k] < best) delete surahScore[k]; });
    }

    const matchedSurahs = surahScore ? Object.keys(surahScore).length : 0;
    const limit = (surahScope || (surahScore && matchedSurahs <= 2)) ? 300 : 40;

    const out = [];
    for (let i = 0; i < QURAN_DATA.length; i++) {
        const it = QURAN_DATA[i];

        if (!it.s) continue; // السجل الصفري
        if (surahScope && it.s !== surahScope) continue;
        if (surahScore && !surahScore[it.s]) continue;
        if (q.page !== null && it.p !== q.page) continue;
        if (q.juz  !== null && it.j !== q.juz)  continue;

        if (q.num !== null) {
            if (q.words.length || q.page !== null || q.juz !== null || surahScope) {
                if (it.a !== q.num) continue;                 // الرقم = رقم الآية
            } else if (it.a !== q.num && it.p !== q.num) {
                continue;                                     // رقم مجرد: آية أو صفحة
            }
        }

        out.push(it);
        if (out.length >= limit) break;
    }
    return out;
}

// إعادة القائمة لوضعها الكامل (كل المصحف) — تُستدعى عند مسح البحث بلا سورة مختارة
// عند إفراغ البحث: نعرض عيّنة صغيرة فقط — لا المصحف كاملاً
function rebuildFullAyatList() {
    const list = document.getElementById('ayatList');
    if (!list || typeof QURAN_DATA === 'undefined') return;
    renderOptions(QURAN_DATA.slice(0, AYAT_SUGGESTION_LIMIT));
}

function handleSmartSearch(inputEl) {
    if (typeof QURAN_DATA === 'undefined') return;

    const val   = String(inputEl.value || '').replace(/^\s+|\s+$/g, '');
    const scope = window.CURRENT_SURAH || null;

    // لا نص ولا سورة مختارة ⇒ أعد القائمة كاملة (وإلا بقيت مفلترة على بحث سابق)
    if (val.length < 1 && !scope) { rebuildFullAyatList(); return; }

    let res = searchAyat(val, scope);

    // لا نتيجة داخل السورة المختارة ⇒ ابحث في كل المصحف (حتى لا يصل المستخدم لطريق مسدود)
    if (!res.length && scope && val.length) res = searchAyat(val, null);

    renderOptions(res);
}

function renderOptions(data) {
    const list = document.getElementById('ayatList');
    // window.AYAH_REVERSE = {}; // ❌ احذف هذا السطر فوراً! يسبب مسح البيانات
    
    list.innerHTML = "";

    data.forEach(item => {
        const opt = document.createElement('option');
        opt.value = item.l;
        opt.setAttribute('data-id', item.id); // تخزين الـ ID للبحث
        
        // لا نحتاج لتعبئة AYAH_REVERSE هنا لأنها تعبأت عند تحميل الصفحة
        list.appendChild(opt);
    });
}

// 5. حساب المقدار الدقيق (أرباع وصفحات)

// دالة الحساب وإرجاع القيمة الرقمية
// 1. الدالة المساعدة للحساب للأمام (Forward) - أساس كل الحسابات
// 1. الدالة المساعدة للحساب (Forward) مع مراقبة كاملة
function getForwardPages(id1, id2) {
    console.log(`--- بدء حساب Forward من ID: ${id1} إلى ID: ${id2} ---`);
    
    const s = QURAN_DATA.find(i => i.id === id1);
    const e = QURAN_DATA.find(i => i.id === id2);
    
    if (!s || !e) {
        console.error("خطأ: لم يتم العثور على بيانات الآيات في المصفوفة لهذه المعرفات.");
        return 0;
    }

    // فحص PAGE_MAX_LINES
    if (!window.PAGE_MAX_LINES || Object.keys(window.PAGE_MAX_LINES).length === 0) {
        console.warn("تنبيه: PAGE_MAX_LINES غير معرفة أو فارغة، سيتم استخدام 15 افتراضياً.");
    }

    let startL = (s.a === 1 && (s.ls === 2 || s.ls === 3)) ? 1 : (s.ls || 1);
    let maxLinesInPage = (window.PAGE_MAX_LINES && window.PAGE_MAX_LINES[e.p]) ? window.PAGE_MAX_LINES[e.p] : 15;
    let endL = (e.le === maxLinesInPage) ? 15 : (e.le || 15);

    console.log(`الصفحة: ${s.p} -> ${e.p} | الأسطر: ${startL} -> ${endL}`);

    let total = 0;
    let pCount = (e.p - s.p) + 1;

    for (let i = 1; i <= pCount; i++) {
        if (i === 1 && pCount === 1) total += (endL - startL + 1) / 15;
        else if (i === 1)           total += (15 - startL + 1) / 15;
        else if (i === pCount)       total += (endL / 15);
        else                        total += 1;
    }
    
    console.log(`النتيجة الجزئية لهذه السورة: ${total.toFixed(2)}`);
    return total || 0;
}

// 2. الدالة الرئيسية (تطابق منطق أوراكل)
function calculateExactProgress() {
    console.clear(); // تنظيف الكونسول لرؤية الحساب الجديد بوضوح
    
    const fID = parseInt(document.getElementById('rangeFrom').value);
    const tID = parseInt(document.getElementById('rangeTo').value);
    const display = document.getElementById('calcResult');

    console.log(`محاولة الحساب النهائية: من ${fID} إلى ${tID}`);

    if (!fID || !tID) {
        console.warn("تنبيه: أحد المعرفات (IDs) مفقود أو صفر.");
        if(display) display.innerText = "0";
        return;
    }

    const fObj = QURAN_DATA.find(i => i.id === fID);
    const tObj = QURAN_DATA.find(i => i.id === tID);

    if (!fObj || !tObj) {
        console.error("خطأ: تعذر العثور على كائنات الآيات المختارة.");
        return;
    }

    let finalPages = 0;

    // الحالة العكسية (المرسلات -> الإنسان)
    if (fID > tID) {
        console.log("المنطق المكتشف: تسميع عكسي (Backwards)");
        
        // سورة البدء
        const sFromAyahs = QURAN_DATA.filter(i => i.s === fObj.s);
        const lastAFrom = sFromAyahs[sFromAyahs.length - 1];
        console.log(`حساب سورة البدء (${fObj.s}): من آية ${fObj.a} لنهاية السورة`);
        finalPages += getForwardPages(fID, lastAFrom.id);

        // سورة النهاية والسور البينية
        if (fObj.s !== tObj.s) {
            const firstATo = QURAN_DATA.find(i => i.s === tObj.s);
            console.log(`حساب سورة النهاية (${tObj.s}): من بداية السورة لآية ${tObj.a}`);
            finalPages += getForwardPages(firstATo.id, tID);

            // السور البينية
            let minS = Math.min(fObj.s, tObj.s);
            let maxS = Math.max(fObj.s, tObj.s);
            for (let s = minS + 1; s < maxS; s++) {
                const sItems = QURAN_DATA.filter(i => i.s === s);
                if (sItems.length > 0) {
                    console.log(`حساب سورة كاملة بينهما: سورة رقم ${s}`);
                    finalPages += getForwardPages(sItems[0].id, sItems[sItems.length - 1].id);
                }
            }
        }
    } else {
        console.log("المنطق المكتشف: تسميع للأمام (Forward)");
        finalPages = getForwardPages(fID, tID);
    }

    const result = Number(finalPages || 0).toFixed(1);
    console.log(`النتيجة النهائية المجمعة: ${result} صفحة`);
    
    if (display) display.innerText = result;
    return result;
}

// دالة مساعدة لحساب الأسطر بدقة بين أي آيتين في نفس السورة
function getLinesBetween(obj1, obj2) {
    const start = (obj1.id <= obj2.id) ? obj1 : obj2;
    const end   = (obj1.id <= obj2.id) ? obj2 : obj1;
    
    if (start.p === end.p) return (end.le - start.ls) + 1;
    
    let lines = (PAGE_MAX_LINES[start.p] - start.ls + 1);
    for (let p = start.p + 1; p < end.p; p++) {
        lines += (PAGE_MAX_LINES[p] || 15);
    }
    lines += end.le;
    return lines;
}

/* 📏 (2026-12-01) تسميعٌ بهذا العدد من الصفحات فأكثر في يومٍ يُسأل عنه قبل
   الحفظ — في نموذج النشاط هنا وفي row_entry.js (نظير kTasmeeDayPagesWarn في
   Flutter). كان نموذج النشاط بلا سؤال: «الشرح 8 ← الأعراف 1» (آيةٌ خاطئة) =
   381 صفحة رفعت حلقةً إلى المرتبة الثانية في ملخّص مركزها. يُسأل ولا يُمنع،
   ونصّه يذكر المدى فتظهر الآية الخاطئة. */
var BIG_TASMEE_PAGES = 20;

function tasmeeRangeText(fromId, toId) {
    const R = (typeof AYAH_REVERSE !== 'undefined') ? AYAH_REVERSE : {};
    const f = String(R[fromId] || '').trim(), t = String(R[toId] || '').trim();
    if (!f || !t) return '';
    return f === t ? f : f + ' ← ' + t;
}

/* 📖 (2026-12-02) حارس التسميع — نظير TasmeeGuard في Flutter: السيرفر يعرف
   ما سُمّع قبل اليوم (org/student/tasmee-check، docs/tasmee_check/):
   1) «سُمّعت من قبل»: أكثر من نصف المدى، وصفحةٌ فأكثر (TASMEE_COVERED_PAGES).
   2) «تسميعٌ كبير» بالجديد لا الخام: «الحديد 24 ← قاف 14» بعد قاف والحديد
      = 19 خامًا و0 جديدًا. بلا اتصال ⇒ الخام كما كان. رسالةٌ واحدة للسجلّ. */
var TASMEE_COVERED_PAGES = 1;

async function tasmeeCheck(student, fromId, toId, date, skipTag) {
    try {
        const q = 'org/student/tasmee-check?sid=' + encodeURIComponent(student) +
                  '&from_tag=' + encodeURIComponent(fromId) +
                  '&to_tag=' + encodeURIComponent(toId) +
                  '&day=' + encodeURIComponent(String(date || '').slice(0, 10)) +
                  (Number(skipTag) > 0 ? '&skip_tag=' + encodeURIComponent(skipTag) : '');
        const r = await QMC.apiFetch(q, { timeoutMs: 5000 });
        const d = await r.json().catch(() => null);
        if (d && d.status === 'success') {
            return { raw: Number(d.raw) || 0, fresh: Number(d.fresh) || 0,
                     recent: Array.isArray(d.recent) ? d.recent : [] };
        }
    } catch (_) {}
    return null;
}

function tasmeePagesText(v) {
    const n = Math.round((Number(v) || 0) * 10) / 10;
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/* pages: المقدار على الجهاز (calculateExactProgress / amountOf) — احتياطٌ بلا اتصال.
   يعيد true للحفظ تسميعًا، false للرجوع. */
async function tasmeeGuard(pages, fromId, toId, student, date, skipTag) {
    const c = (student && fromId && toId)
        ? await tasmeeCheck(student, fromId, toId, date, skipTag) : null;
    const raw = c ? c.raw : (Number(pages) || 0);
    const fresh = c ? c.fresh : raw;
    const covered = Math.max(0, raw - fresh);
    if (c && covered >= TASMEE_COVERED_PAGES && covered > raw / 2) {
        const all = fresh < 0.1;
        const range = tasmeeRangeText(fromId, toId);
        const prev = c.recent.map(x => {
            const d = String(x.date || '').split('-');
            return '• ' + tasmeeRangeText(x.from, x.to) +
                   (d.length === 3 ? ' · ' + d[2] + '-' + d[1] + '-' + d[0] : '');
        }).join('\n');
        return !!(await showConfirm({
            title: all ? 'هذه الآيات سُمّعت من قبل' : 'أكثر هذه الآيات سُمّع من قبل',
            message: (range ? range + '\n' : '') +
                     (all ? 'سُمّعت كلّها' : 'سُمّع منها نحو ' + tasmeePagesText(covered) +
                            ' صفحة من ' + tasmeePagesText(raw)) +
                     ' في تسميعٍ سابق' + (prev ? ':\n' + prev : '.') + '\n\n' +
                     'التسميع للحفظ الجديد وحده، فما أعاده الطالب اختر له «مراجعة» أو «سرد».' +
                     (all ? '' : ' وإن حفظته تسميعًا فيُحسب له الجديد وحده (' +
                                 tasmeePagesText(fresh) + ' صفحة).'),
            confirmText: 'هو تسميع، احفظ',
            cancelText: 'رجوع للتعديل',
            icon: '📖',
        }));
    }
    return confirmBigTasmee(fresh, fromId, toId);
}

/* pages: الجديد (من tasmeeGuard) */
async function confirmBigTasmee(pages, fromId, toId) {
    const n = Number(pages) || 0;
    if (n < BIG_TASMEE_PAGES) return true;
    const range = tasmeeRangeText(fromId, toId);
    return !!(await showConfirm({
        title: 'تسميعٌ كبير في يومٍ واحد',
        message: 'سجّلتَ نحو ' + Math.round(n) + ' صفحة حفظٍ جديد في يومٍ واحد' +
                 (range ? ':\n' + range : '.') + '\n\n' +
                 'تأكّد أوّلًا من الآيتين: آيةٌ خاطئة تصنع مئات الصفحات.\n' +
                 'والتسميع للحفظ الجديد وحده. فإن كان قراءةً لما حُفظ من قبل فاختر له «مراجعة» أو «سرد».',
        confirmText: 'هو حفظٌ جديد، احفظ',
        cancelText: 'رجوع للتعديل',
        icon: '📏',
    }));
}

// 6. حفظ النشاط
async function saveActivity() {

    // 🧠 الآيات المكتوبة تُفهم قبل الحساب (الملتبسة تُسأل، الناقصة يُشار إليها)
    const _t = Number(document.getElementById('activityType').value) || 0;
    if ((_t === 1 || _t === 2 || _t === SECOND_REVIEW_TYPE) && !(await ensureAyahFields())) return;

    const prog = calculateExactProgress();

    const rawDate = document.getElementById('activityDate').value;
    if (!rawDate) {
        return showAlert("يجب إدخال تاريخ النشاط");
    }

    const onlyDate = String(rawDate).slice(0, 10);   // حقل date يعطي YYYY-MM-DD محلّيًّا

    // هوية المسمّع تأتي من اسم المستخدم المسجَّل، لا من إدخال يدوي
    const { teacher, teacherName } = await getTeacherIdentity();

    const student   = clean(parseInt(document.getElementById('studentSelect').value), 0);
    const type      = clean(parseInt(document.getElementById('activityType').value), 0);
    const rating    = clean(parseInt(document.getElementById('rating').value), 0);

    const fromRange = clean(parseInt(document.getElementById('rangeFrom').value), 0);
    const toRange   = clean(parseInt(document.getElementById('rangeTo').value), 0);

    const mark      = clean(parseInt(document.getElementById('mark').value), "");
    const partFrom  = clean(parseInt(document.getElementById('partFrom').value), 0);
    const partTo    = clean(parseInt(document.getElementById('partTo').value), 0);

    const errors    = clean(parseInt(document.getElementById('errors').value), 0);

    // ✅ تحقق أساسي
    if (!teacher) {
        return showAlert("تعذّر التعرّف على المسمّع. يرجى تسجيل الخروج ثم الدخول من جديد.");
    }

    if (!student || !type) {
        return showAlert("يجب اختيار الطالب ونوع النشاط");
    }

    if ((type === 1 || type === 2 || type === SECOND_REVIEW_TYPE) && (!fromRange || !toRange)) {
        return showAlert("يجب اختيار آيات صحيحة من القائمة");
    }

   if ((type === 7 || type === 6) && (!partFrom || !partTo)) {
    return showAlert("يجب إدخال الجزء من وإلى");
}

    // 📏 تسميعٌ بجزءٍ فأكثر في يوم ⇒ يُسأل (كأندرويد وrow_entry)، ولا يُمنع
    //    📖 (12-02) ومعه «سُمّعت من قبل» — tasmeeGuard (الجديد لا الخام)
    if (type === 1 && !(await tasmeeGuard(prog, fromRange, toRange, student, onlyDate,
                                           _editingRecordId ? _editingTagNo : 0))) return;

    const record = buildActivityRecord({
        teacher, teacherName, student, type,
        date      : onlyDate,
        fromRange : fromRange || "",
        toRange   : toRange   || "",
        amount    : prog || 0,
        errors    : errors,
        rating    : rating || "",
        mark      : mark,
        partFrom  : partFrom || "",
        partTo    : partTo   || "",
        tagNo     : _editingRecordId ? _editingTagNo : 0,
    });

    if (_editingRecordId) {
        const editedId = _editingRecordId;
        // 🔑 (2026-11-17) سجلٌّ مرفوع بلا مفتاح السيرفر: تغيير تاريخه أو نوعه كان
        //    يُضيف سجلًّا جديدًا ويُبقي القديم (السيرفر يعرف السجلّ بـtagno وحده)
        const old = await getRecordById(editedId);
        if (old && old.synced && !Number(old.tagNo)
            && (old.date !== record.date || Number(old.type) !== Number(record.type))) {
            return showAlert({
                title: "اسحب البيانات أوّلًا",
                message: "هذا النشاط لم يصل رقمه من السيرفر بعد، فتغيير تاريخه أو نوعه يكرّره.\n" +
                         "اسحب البيانات من الإعدادات ثم أعد التعديل.",
                icon: "⚠️",
            });
        }
        updateExistingRecord(editedId, record, () => {
            _editingRecordId = null;
            _editingTagNo = 0;
            setEditingMode(false);
            resetActivityForm();
            closeActivitySheet();
        });
        return;
    }

    persistRecord(record, () => {
        resetActivityForm();
        // من اللوحة: تُغلق ويُفتح صفّ الطالب التالي الذي لم يُرصد
        if (activitySheetOpen()) { advanceStudentRow(student); closeActivitySheet(); }
    });
}

/* =========================================================
   📥 لوحة الرصد (2026-11-14): نموذج النشاط نفسه يصعد لوحةً فوق قائمة «الحلقة»
   بدل الانتقال إلى تبويبٍ آخر — الطالب والنوع من الصفّ، و«من» معبّأة كما كانت.
   النموذج واحد (حقوله ومنطقه كما هما)، والاختلاف صنف `as-sheet` على #activityTab.
   ========================================================= */
function activitySheetOpen() {
    const t = document.getElementById('activityTab');
    return !!(t && t.classList.contains('as-sheet'));
}

function openActivitySheet() {
    const t = document.getElementById('activityTab');
    if (!t) return;
    t.classList.add('as-sheet');
    document.body.classList.add('sheet-open');
    const card = t.querySelector('.card');
    if (card) card.scrollTop = 0;
    if (window.QmcTeacherDay) { try { QmcTeacherDay.paintActivity(); } catch (_) {} }
}

function closeActivitySheet() {
    if (!activitySheetOpen()) return;
    document.getElementById('activityTab').classList.remove('as-sheet');
    document.body.classList.remove('sheet-open');
    if (_editingRecordId) {
        _editingRecordId = null;
        _editingTagNo = 0;
        setEditingMode(false);
    }
    resetActivityForm();
}

// رأس اللوحة: الطالب والنوع وآخر نشاطه — بدل حقل الطالب وبلاطات النوع
function paintSheetHead(studentId, type) {
    const el = document.getElementById('sheetHead');
    if (!el) return;
    const s = _studentsCache.find(x => Number(x.id) === Number(studentId));
    const act = _lastActivityByStudent[Number(studentId)];
    // 👤 (11-19) الثلاثيّ كصفّ الطالب في تبويب الحلقة (لا الرباعيّ)
    const name = tripleStudentName(s) || fullStudentName(s) || ('الطالب ' + studentId);
    el.innerHTML = `<span class="st-av">${escapeHtml(name.charAt(0))}</span>` +
        `<div class="sheet-head-text"><b>${escapeHtml(activityTypeName(type))} · ${escapeHtml(name)}</b>` +
        `<span>${escapeHtml(act ? 'آخر نشاط: ' + formatActivitySummary(act) : 'لا يوجد نشاط مسجّل')}</span></div>` +
        '<button type="button" class="sheet-close" onclick="closeActivitySheet()" aria-label="إغلاق"><i class="fas fa-xmark"></i></button>';
}

document.addEventListener('DOMContentLoaded', () => {
    const t = document.getElementById('activityTab');
    // لمس ما حول اللوحة يغلقها
    if (t) t.addEventListener('click', (e) => { if (e.target === t) closeActivitySheet(); });
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activitySheetOpen() && !_modalResolve) closeActivitySheet();
});

/* =========================================================
   تعديل نشاط مسجَّل: تحميله في شاشة النشاط ثم تحديثه
   ========================================================= */

let _editingRecordId = null;   // معرّف السجل المحلي قيد التعديل
let _editingTagNo    = 0;      // مفتاحه على السيرفر (ليُحدَّث لا يُضاف)

function setEditingMode(on) {
    const banner = document.getElementById('editingBanner');
    const label  = document.getElementById('saveActivityLabel');
    if (banner) banner.style.display = on ? 'flex' : 'none';
    if (label)  label.textContent = on ? 'تحديث النشاط' : 'حفظ النشاط';
}

// مسح حقول شاشة النشاط (وإلغاء وضع التعديل إن كان مفعّلاً)
async function clearActivityForm() {
    const ok = await showConfirm({
        title: "مسح الحقول",
        message: _editingRecordId
            ? "سيُلغى التعديل وتُمسح كل الحقول المدخلة.\nلن يُحذف السجل المحفوظ."
            : "سيتم مسح كل الحقول المدخلة في هذه الشاشة.",
        confirmText: "مسح",
        icon: '<i class="fas fa-eraser" style="color:#5f6368"></i>',
    });
    if (!ok) return;

    _editingRecordId = null;
    _editingTagNo = 0;
    setEditingMode(false);

    resetActivityForm();
    clearActivityTypeSelection();
    handleActivityTypeChange('', { silent: true });

    const dateEl = document.getElementById('activityDate');
    if (dateEl) dateEl.value = ymdLocal(new Date());

    showToast("تم مسح الحقول");
}

function cancelEditActivity() {
    _editingRecordId = null;
    _editingTagNo = 0;
    setEditingMode(false);
    resetActivityForm();
    showToast("أُلغي التعديل");
}

async function editRecord(id) {
    const rec = await getRecordById(id);
    if (!rec) return showAlert("لم يُعثر على السجل");

    // لوحةٌ فوق الشاشة الحاليّة (الحلقة أو تقرير الأنشطة) — لا انتقال
    openActivitySheet();
    paintSheetHead(rec.student, rec.type);

    _editingRecordId = Number(id);
    _editingTagNo = Number(rec.tagNo || 0);
    setEditingMode(true);

    // 1) الطالب
    // ⚠️ سجل قديم قد يخصّ طالباً خارج نطاق حلقاتك اليوم (تغيّر دورك فيها).
    //    نُضيف خياراً مؤقتاً له كي يبقى السجل قابلاً للتعديل بدل أن يُفرَّغ.
    const sel = document.getElementById('studentSelect');
    if (sel) {
        ensureStudentOption(sel, rec.student);
        sel.value = String(rec.student);
        syncStudentPickerText();
        sel.dispatchEvent(new Event('change'));
    }

    // 2) التاريخ
    const dateEl = document.getElementById('activityDate');
    if (dateEl) dateEl.value = rec.date;

    // 3) نوع النشاط — silent حتى لا يُشغّل الحفظ السريع للحضور/الغياب
    selectActivityType(rec.type, { silent: true });

    // 4) بقية الحقول — بعد handleActivityTypeChange لأنها قد تُصفّر الآيات
    const setVal = (elId, value) => {
        const el = document.getElementById(elId);
        if (el) el.value = (value === null || value === undefined) ? '' : value;
    };

    setVal('rangeFrom', rec.fromRange);
    setVal('rangeTo', rec.toRange);
    setVal('rangeFromText', AYAH_REVERSE[rec.fromRange] || '');
    setVal('rangeToText', AYAH_REVERSE[rec.toRange] || '');
    setVal('partFrom', rec.partFrom);
    setVal('partTo', rec.partTo);
    setVal('mark', rec.mark);
    setVal('errors', rec.errors || 0);
    setVal('rating', rec.rating);
    syncRatingSelection();

    calculateExactProgress();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast("جاهز للتعديل — عدّل ثم اضغط «تحديث النشاط»");
}

// تحديث سجل قائم: يبقى tagNo ليعرف السيرفر أنه تعديل، ويُعاد رفعه
function updateExistingRecord(id, record, onSaved) {
    const tx = db.transaction("records", "readwrite");
    const store = tx.objectStore("records");
    const check = store.index("student_date_type").get([record.student, record.date, record.type]);

    check.onsuccess = () => {
        // التكرار مسموح إن كان السجل نفسه
        if (check.result && Number(check.result.id) !== Number(id)) {
            showAlert({
                title: "نشاط مكرر",
                message: "يوجد نشاط بنفس الطالب والتاريخ والنوع.",
                icon: "⚠️",
            });
            return;
        }

        record.id = Number(id);
        record.synced = false;       // يحتاج إعادة رفع بعد التعديل
        record.syncError = "";

        // 🕓 وقت التسجيل الأوّل يبقى — التعديل ليس إدخالًا جديدًا
        const old = store.get(Number(id));
        old.onsuccess = () => {
            if (old.result && old.result.clientAt) record.clientAt = old.result.clientAt;
            store.put(record).onsuccess = () => {
                refreshAll();
                showToast("تم تحديث النشاط");
                if (typeof onSaved === "function") onSaved();
                requestSync();
            };
        };
    };
}

/* =========================================================
   بناء/حفظ سجل النشاط — مشترك بين شاشة النشاط وأزرار بطاقات الطلبة
   ========================================================= */

// هوية المسمّع واسمه (من اسم المستخدم المسجَّل + مخزن empdata)
async function getTeacherIdentity() {
    const teacher = clean(parseInt(getCurrentUser()), 0);
    let teacherName = String(teacher); // قيمة افتراضية في حال لم يجد الاسم

    try {
        const empStore = db.transaction("empdata", "readonly").objectStore("empdata");
        const emp = await new Promise((resolve) => {
            const req = empStore.get(String(teacher));
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        });
        if (emp && emp.EMP_NAME) teacherName = emp.EMP_NAME;
    } catch (e) {
        console.warn("تعذر جلب اسم المعلم من empdata", e);
    }

    return { teacher, teacherName };
}

// «2026-11-17T14:05:09» بساعة الجهاز — لا toISOString (UTC)
function localStamp(d) {
    const p = (n) => String(n).padStart(2, '0');
    return ymdLocal(d) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

// سجل نشاط بالحقول الافتراضية؛ ما يُمرَّر في opts يطغى عليها
function buildActivityRecord(opts) {
    const type = Number(opts.type);
    // المراجعة الثانية تُرتَّب كالمراجعة (لا صفّ لها في الثوابت)
    const lookupType = (type === SECOND_REVIEW_TYPE) ? 2 : type;
    const activityInfo = STATIC_LOOKUP.find(
        i => i.LOOKUP_MEANING_CODE === "RECITATION_ATTENDANCE_TYPE"
          && parseInt(i.LOOKUP_VALUE) === lookupType
    );

    return Object.assign({
        teacher    : 0,
        teacherName: "",
        student    : 0,
        date       : ymdLocal(new Date()),
        type       : type,
        fromRange  : "",
        toRange    : "",
        amount     : 0,
        errors     : 0,
        rating     : "",
        mark       : "",
        partFrom   : "",
        partTo     : "",
        notes      : "",
        tagNo      : 0,          // مفتاح السجل على السيرفر؛ 0 = إضافة جديدة
        // 🕓 وقت التسجيل على الجهاز بتوقيته المحلّيّ (docs/entry_audit/، كـclient_at
        //    في الصفوة) — السيرفر يكتبه للإدخال الجديد وحده
        clientAt   : localStamp(new Date()),
        synced     : false,
        syncError  : "",
        sortOrder  : (activityInfo && activityInfo.SORT_ORDER != null) ? activityInfo.SORT_ORDER : 999,
    }, opts, { type });
}

// حفظ السجل مع منع التكرار (نفس الطالب/التاريخ/النوع) ثم تحديث الواجهة والمزامنة
// opts (2026-11-14): quiet = بلا رسالة «تم الحفظ» (للمستدعي رسالته)،
//   deferSyncMs = يؤخّر الرفع (مهلة «تراجع» في التسجيل الفوريّ)
function persistRecord(record, onSaved, opts) {
    const o = opts || {};
    const tx = db.transaction("records", "readwrite");
    const store = tx.objectStore("records");
    const check = store.index("student_date_type").get([record.student, record.date, record.type]);

    check.onsuccess = async () => {
        if (check.result) {
            // 🔁 مراجعةٌ أولى مسجّلة اليوم ⇒ هل هذه ثانية؟ (بدل «نشاط مكرر»)
            if (Number(record.type) === 2) {
                return offerSecondReview(record, check.result, onSaved);
            }
            showAlert({ title: "نشاط مكرر", message: "هذا النشاط مسجل مسبقًا لهذا الطالب في هذا التاريخ.", icon: "⚠️" });
            return;
        }
        store.add(record).onsuccess = (ev) => {
            record.id = ev.target.result;
            if (typeof onSaved === "function") onSaved(record);   // قبل الرسم: يحدّد الصفّ التالي
            refreshAll();
            refreshSecondReviewCard();   // مراجعةٌ أولى حُفظت ⇒ يظهر زرّ الثانية
            if (!o.quiet) showToast("تم حفظ النشاط بنجاح");
            if (o.deferSyncMs) setTimeout(requestSync, o.deferSyncMs);
            else requestSync();
        };
    };
}

// المراجعة الأولى موجودة ⇒ تُعرض «مراجعة ثانية»، وإن وُجدت الثانية أيضًا فلا ثالثة.
// (المعاملة الأولى تُغلق مع الحوار، فالحفظ في معاملةٍ جديدة عبر persistRecord)
async function offerSecondReview(record, first, onSaved) {
    const second = await new Promise((resolve) => {
        const req = db.transaction("records", "readonly").objectStore("records")
            .index("student_date_type").getKey([record.student, record.date, SECOND_REVIEW_TYPE]);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
    });
    if (second !== undefined) {
        return showAlert({ title: "لا ثالثة", message: "سُجّلت للطالب مراجعتان في هذا اليوم.", icon: "⚠️" });
    }
    const range = (first.fromRange && first.toRange)
        ? `\n${ayahRangeLabel(first.fromRange, first.toRange, ' — ')}`
        : '';
    const ok = await showConfirm({
        title: "مراجعة ثانية؟",
        message: `للطالب مراجعةٌ مسجّلة في هذا اليوم${range}\n\nهل تحفظ هذه مراجعةً ثانية؟`,
        confirmText: "حفظ مراجعةً ثانية",
        icon: activityIconHtml(SECOND_REVIEW_TYPE),
    });
    if (!ok) return;
    record.type = SECOND_REVIEW_TYPE;
    persistRecord(record, onSaved);
}

/* =========================================================
   8. شاشة الطلبة: بطاقات + بحث + آخر نشاط + أزرار سريعة
   (نفس فكرة StudentsScreen في تطبيق Flutter)
   ========================================================= */

let _studentsCache = [];          // كل الطلبة من IndexedDB
let _lastActivityByStudent = {};  // رقم الطالب ← آخر نشاط له
let _circlesCache = [];           // حلقات المستخدم بأدواره فيها
let _recordsCache = [];           // كل سجلات النشاط على الجهاز (لسطر «نشاط اليوم»)
let _actDay = null;               // اليوم المعروض في «طلابي» (YYYY-MM-DD)؛ null = اليوم
let _dayActsCache = {};           // نشاط ذلك اليوم لكل طالب — يُبنى في renderStudentCards

/* شاشة الطلبة فقط: تُعرض حلقات المحفّظ الذي دوره فيها M (أساسي) أو A (مساعد).
   ⚠️ Q (استعلام فقط) يُستبعد — لا يُسجَّل نشاط لطالب حلقةٍ لا تُدرّسها.
      ولا نفلتر إلا إذا وصلت بيانات الأدوار أصلاً، وإلا أخفينا كل الطلبة
      على من لم تُحدَّث حلقاته بعد. (نفس _restrictByRole في Flutter) */
/* هل جرت مزامنةٌ ناجحة لحلقات هذا المستخدم من قبل؟
   ⚠️ يفرّق بين حالتين كانتا واحدة: «الأدوار لم تصل بعد» و«السيرفر قال:
      لا حلقات لك». الأولى لا يُصفّى فيها شيء، والثانية يجب أن تُصفّى إلى
      لا أحد. وبلا هذا التمييز يبقى طلابُ حلقةٍ رُفع عنها المستخدم ظاهرين
      إلى الأبد — يُمحى سجلّ الحلقة ولا يُمحى أثرُه. */
function circlesEverSynced() {
    try { return localStorage.getItem('circles_synced_user') === getCurrentUser(); }
    catch (_) { return false; }
}

function circleRoleRestrictionActive() {
    if (_circlesCache.some(c => String(c.empRole || '').trim() !== '')) return true;
    /* لا أدوار في المخزون. نُصفّي **فقط** إن كانت المزامنة قد جرت وأعادت
       قائمةً فارغة — أي «لا حلقات له» يقيناً. أمّا حلقاتٌ موجودة بلا أدوار
       (حمولة قديمة) فتبقى بلا تصفية كما كانت، وإلّا أُخفي كل الطلبة. */
    return circlesEverSynced() && _circlesCache.length === 0;
}

function allowedCircleNos() {
    const set = {};
    _circlesCache.forEach(c => {
        const r = String(c.empRole || '').trim().toUpperCase();
        // S = بديلٌ عن محفّظٍ غائب (يوم المحفّظ 2026-11-12): حلقته هنا ما دام التكليف ساريًا
        if (r === 'M' || r === 'A' || r === 'S') set[Number(c.circleNo)] = true;
    });
    return set;
}

// الطلبة الذين يحقّ للمستخدم العمل عليهم في شاشة الطلبة — وفي «الحلقة الحالية» إن اختارها
function studentsInMyCircles() {
    let list = _studentsCache;
    if (circleRoleRestrictionActive()) {
        const allowed = allowedCircleNos();
        list = list.filter(s => s.circleNo != null && allowed[Number(s.circleNo)] === true);
    }
    const scope = currentCircleScope();
    return scope == null ? list : list.filter(s => Number(s.circleNo) === scope);
}

/* =========================================================
   🕌 الحلقة الحالية (2026-11-13) — نظير CircleScope في أندرويد (circle_scope.dart):
   لمن يحفّظ في أكثر من حلقة اختيارٌ واحد «الحلقة: …» أعلى النشاط والطلبة
   والتقارير والطلبات تتبعه كلُّها (ومعها بطاقة المشاركة). لا يظهر لمن له
   حلقةٌ واحدة. يُتذكَّر في localStorage `circle_filter:<user>`، وحلقةٌ محفوظة
   لم تعد من حلقاته تُعامَل «كل الحلقات».
   ========================================================= */
const SCOPE_TABS = ['activityTab', 'studentsTab', 'logsTab', 'requestsTab'];

// الحلقات التي يحفّظ فيها (M · A · S)، وكلّها إن لم تصل الأدوار بعد
function scopeChoices() {
    const byRole = _circlesCache.some(c => String(c.empRole || '').trim() !== '');
    return _circlesCache.filter(c => {
        const r = String(c.empRole || '').trim().toUpperCase();
        return !byRole || r === 'M' || r === 'A' || r === 'S';
    }).sort((a, b) => String(a.circleName || '').localeCompare(String(b.circleName || ''), 'ar'));
}

function currentCircleScope() {
    let no = null;
    try { no = parseInt(localStorage.getItem('circle_filter:' + getCurrentUser()), 10); } catch (_) {}
    if (!no || isNaN(no)) return null;
    const list = scopeChoices();
    if (list.length < 2 || !list.some(c => Number(c.circleNo) === no)) return null;
    return no;
}

// طالبٌ في الحلقة الحالية (أو لا حلقة مختارة)
function inCircleScope(studentNo) {
    const scope = currentCircleScope();
    if (scope == null) return true;
    const s = _studentsCache.find(x => Number(x.id) === Number(studentNo));
    return !!s && Number(s.circleNo) === scope;
}

function scopeCircleLabel(c, multiCenter) {
    const n = c.circleName || ('حلقة ' + c.circleNo);
    return multiCenter && c.centerName ? n + ' · ' + c.centerName : n;
}

function renderCircleScopeBars() {
    const list = scopeChoices();
    const show = list.length > 1;
    const no = currentCircleScope();
    const multi = new Set(list.map(c => c.centerNo)).size > 1;
    const sel = list.find(c => Number(c.circleNo) === no);
    const name = sel ? scopeCircleLabel(sel, multi) : 'كل الحلقات';
    SCOPE_TABS.forEach(id => {
        const tab = document.getElementById(id);
        if (!tab) return;
        let bar = tab.querySelector(':scope > .circle-scope-bar');
        if (!show) { if (bar) bar.remove(); return; }
        if (!bar) {
            bar = document.createElement('div');
            bar.className = 'circle-scope-bar';
            tab.insertBefore(bar, tab.firstChild);
        }
        bar.innerHTML = '<button type="button" class="circle-scope-chip' + (sel ? ' on' : '') +
            '" onclick="openCircleScopePicker()"><i class="fas fa-mosque"></i><span>الحلقة: ' +
            escapeHtml(name) + '</span><i class="fas fa-caret-down"></i></button>';
    });
}

function openCircleScopePicker() {
    const list = scopeChoices();
    if (list.length < 2) return;
    const cur = currentCircleScope();
    const multi = new Set(list.map(c => c.centerNo)).size > 1;
    const old = document.getElementById('circleScopeModal');
    if (old) old.remove();
    const o = document.createElement('div');
    o.id = 'circleScopeModal';
    o.className = 'modal-overlay';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.style.display = 'flex';
    const row = (no, label) => `<button type="button" class="circle-scope-row${(no === cur) ? ' on' : ''}" data-no="${no == null ? '' : no}">` +
        `<i class="fas fa-mosque"></i><span>${escapeHtml(label)}</span>${no === cur ? '<i class="fas fa-check"></i>' : ''}</button>`;
    o.innerHTML = '<div class="modal-box" style="text-align:start;max-width:440px">' +
        '<h4 class="modal-title">اختر الحلقة</h4>' +
        '<p style="font-size:13px;color:#6b7280;margin:0 0 8px">تتبع الحلقةَ المختارة كلُّ التبويبات: النشاط والطلبة والتقارير والطلبات.</p>' +
        row(null, 'كل الحلقات') +
        list.map(c => row(Number(c.circleNo), scopeCircleLabel(c, multi))).join('') +
        '<div class="modal-actions"><button type="button" class="modal-btn modal-cancel" data-close>إغلاق</button></div></div>';
    o.addEventListener('click', ev => {
        if (ev.target === o || ev.target.closest('[data-close]')) { o.remove(); return; }
        const b = ev.target.closest('.circle-scope-row');
        if (!b) return;
        o.remove();
        selectCircleScope(b.dataset.no ? Number(b.dataset.no) : null);
    });
    document.body.appendChild(o);
}

/* 🎯 (2026-11-29) «الحلقة» على طالبٍ ويومٍ بعينهما — من بنود «يحتاج تدخّلك»:
   «تسميع 21.3 صفحة في يومٍ واحد (9/11)» كان يفتح الحلقة على اليوم وكل الطلاب،
   فيُبحث يدويًّا ويُغيَّر اليوم يدويًّا. الحلقة المختارة لا تحجبه: إن كان من
   حلقةٍ أخرى من حلقاته عُرضت كلّها. صفّه مفتوحٌ بأزراره. */
function openStudentOnDay(o) {
    o = o || {};
    const cur = currentCircleScope();
    if (cur != null && o.circleNo && Number(o.circleNo) !== cur) selectCircleScope(null);
    openTab('studentsTab', document.querySelector('.tab-btn[data-tab="studentsTab"]'));
    const se = document.getElementById('studentSearch');
    // البحث جزءٌ من الاسم الكامل، والبند يحمل المختصر («جهاد رجب» لا يطابق
    // «جهاد شادي رجب») ⇒ الاسم الكامل من صفّه على الجهاز
    const stu = o.studentNo
        ? (_studentsCache || []).find(x => Number(x.id) === Number(o.studentNo)) : null;
    if (se) se.value = stu ? fullStudentName(stu) : (o.studentNo ? String(o.studentNo) : (o.name || ''));
    _dayFilter = 'all';
    _openStudentRow = o.studentNo ? Number(o.studentNo) : null;
    showActDay(o.day || null);
}

function selectCircleScope(circleNo) {
    try {
        const k = 'circle_filter:' + getCurrentUser();
        if (circleNo == null) localStorage.removeItem(k); else localStorage.setItem(k, String(circleNo));
    } catch (_) {}
    renderCircleScopeBars();
    refreshAll();                                    // النشاط والطلبة والتقارير
    if (typeof renderExamRequests === 'function') renderExamRequests();
}

function fullStudentName(s) {
    if (!s) return "";
    return `${s.fName || ''} ${s.pName || ''} ${s.gName || ''} ${s.lName || ''}`
        .replace(/\s+/g, ' ').trim();
}

function escapeHtml(v) {
    return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// أيّ النشاطين أحدث: بالتاريخ أولاً ثم بترتيب الإدخال (id تصاعدي)
function isLaterActivity(a, b) {
    const ad = String(a.date || ''), bd = String(b.date || '');
    if (ad !== bd) return ad > bd;
    return Number(a.id || 0) > Number(b.id || 0);
}

// تحميل الطلبة + بناء خريطة آخر نشاط لكل طالب
function loadStudentsAndActivities() {
    return new Promise((resolve) => {
        if (!db) { _studentsCache = []; _lastActivityByStudent = {}; return resolve(); }

        const tx = db.transaction(["students", "records"], "readonly");
        const sReq = tx.objectStore("students").getAll();
        const rReq = tx.objectStore("records").getAll();

        tx.oncomplete = () => {
            _studentsCache = sReq.result || [];
            _recordsCache = rReq.result || [];   // 📅 نشاط اليوم المختار في «طلابي»
            _lastActivityByStudent = {};
            (rReq.result || []).forEach(r => {
                const key = Number(r.student);
                if (!key) return;
                const prev = _lastActivityByStudent[key];
                if (!prev || isLaterActivity(r, prev)) _lastActivityByStudent[key] = r;
            });

            // الحلقات تلزم تصفية الطلبة بدور المستخدم فيها — ننتظرها قبل الرسم
            // وإلا ظهر الكشف كاملاً للحظة ثم انكمش.
            getCirclesFromDb().then(list => {
                _circlesCache = list || [];
                resolve();
            });
        };
        tx.onerror = () => resolve();
    });
}

// اسم آية مختصر: "سورة البقرة آية 155" بدل التسمية الكاملة بالصفحة والجزء
function shortAyahLabel(id) {
    if (!id) return "";                       // 0 أو فارغ ⇒ لا آية
    const label = AYAH_REVERSE[id];
    if (!label) return "";
    return label.replace(/\s*ص\s*\d+\s*ج\s*\d+\s*$/, '').trim();
}

// أنواع الحضور/الغياب: لا آيات ولا أجزاء لها — التاريخ والاسم فقط
const ATTENDANCE_ONLY_TYPES = [3, 4, 5];

// ملخّص آخر نشاط (نفس تركيب _formatActivitySummary في Flutter)
function formatActivitySummary(r) {
    const type = Number(r.type);
    const typeName = translateLookup("RECITATION_ATTENDANCE_TYPE", type);
    const isPartMode = (type === 6 || type === 7);

    let range = "";
    if (ATTENDANCE_ONLY_TYPES.indexOf(type) !== -1) {
        range = "";                            // حضور/غياب: بلا مدى إطلاقاً
    } else if (isPartMode) {
        // جزءٌ واحد ⇒ يُذكر مرّةً (11-18)
        if (r.partFrom && r.partTo && Number(r.partFrom) === Number(r.partTo)) range = `الجزء ${r.partFrom}`;
        else if (r.partFrom && r.partTo) range = `من الجزء ${r.partFrom} إلى الجزء ${r.partTo}`;
        else if (r.partFrom)        range = `من الجزء ${r.partFrom}`;
    } else {
        // السورة نفسها ⇒ «المطففين (1-9)»، وإلا «من … إلى …»
        range = ayahRangeLabel(r.fromRange, r.toRange, ' إلى ');
        if (range && range.indexOf(' إلى ') !== -1) range = 'من ' + range;
    }

    const grade = r.rating ? `تقدير: ${translateLookup("ACTIVITY_GRADE", r.rating)}` : "";
    const mark  = (Number(r.mark) > 0) ? `علامة: ${r.mark}` : "";

    const parts = [typeName, range, grade, mark].filter(p => p && String(p).trim());
    return `${r.date} — ${parts.join(' • ')}`;
}

// الأنواع التي تفتح شاشة النشاط (تحتاج آيات/أجزاء) وتلك التي تُحفظ فوراً
const OPEN_ACTIVITY_TYPES  = [1, 2, 6, 7];
const QUICK_ACTIVITY_TYPES = [3, 4, 5];

function activityTypeName(type) {
    if (Number(type) === SECOND_REVIEW_TYPE) return SECOND_REVIEW_NAME;
    const found = STATIC_LOOKUP.find(
        i => i.LOOKUP_MEANING_CODE === "RECITATION_ATTENDANCE_TYPE"
          && parseInt(i.LOOKUP_VALUE) === Number(type)
    );
    return found ? found.LOOKUP_A_NAME : `نوع ${type}`;
}

function actionButtonHtml(type, studentId, quick) {
    const name = escapeHtml(activityTypeName(type));
    const fn   = quick ? 'quickSaveActivity' : 'openActivityForStudent';
    return `<button class="act-btn" title="${name}" aria-label="${name}" ` +
           `onclick="${fn}(${studentId}, ${type})">${activityIconHtml(type)}</button>`;
}

/* =========================================================
   📅 نشاط اليوم في «طلابي» (2026-11-13) — نظير _todayStrip/_todayChip في
   students_screen.dart: ما كان يُرى في «تقرير الأنشطة» صار هنا، والتبويب أُخفي
   من الشريط. اليوم المعروض قابلٌ للتغيير، فنشاط يومٍ مضى يُراجَع ويُشارَك.
   ========================================================= */
function ymdLocal(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function actDay() { return _actDay || ymdLocal(new Date()); }
function isActToday() { return !_actDay || _actDay === ymdLocal(new Date()); }

function actDayLabel(ymd) {
    const today = ymdLocal(new Date());
    if (ymd === today) return 'اليوم';
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (ymd === ymdLocal(y)) return 'أمس';
    const p = ymd.split('-').map(Number);
    const d = new Date(p[0], p[1] - 1, p[2]);
    const W = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return W[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
}

// نشاط اليوم المعروض لكل طالب
function dayActsByStudent() {
    const day = actDay(), out = {};
    _recordsCache.forEach(r => {
        if (String(r.date) !== day) return;
        const k = Number(r.student);
        (out[k] = out[k] || []).push(r);
    });
    return out;
}

/* 🗣 (11-19، كـFlutter _chipLabel) جملةٌ تُقرأ لا عنوانٌ ونقطتان، والفعل بجنس
   الطالب: «سمّع سبأ من 23 إلى 54»، «راجعت …»، «اُختبر في الجزء الثلاثون»،
   «غاب بعذر»، «حضرت بدون تسميع». الجنس من الطالب إن عُرف، وإلا من حلقته
   (getUserCircles.gender)؛ المختلطة والمجهولة ⇒ المذكّر. */
function isFemaleStudent(studentId) {
    const s = _studentsCache.find(x => Number(x.id) === Number(studentId));
    const g = String((s && s.gender) || '').toUpperCase();
    if (g === 'F' || g === 'M') return g === 'F';
    const c = s && _circlesCache.find(x => Number(x.circleNo) === Number(s.circleNo));
    return !!c && c.gender === 'F';
}

// (11-19، كـFlutter ae04981) أرقام الآيات بين قوسين:
// «سبأ (23-54)»، «سبأ (23)»، «المرسلات (40) إلى الإنسان (10)» (نظير ayaRangeSentence)
function ayahRangeSentence(fromId, toId) {
    const parse = id => {
        const m = /^سورة\s+(.+?)\s+آية\s+(\d+)/.exec(AYAH_REVERSE[id] || '');
        return m ? { s: m[1].trim(), a: m[2] } : null;
    };
    const f = parse(fromId), t = parse(toId);
    if (f && (!t || (f.s === t.s && f.a === t.a))) return `${f.s} (${f.a})`;
    if (f && t) return f.s === t.s ? `${f.s} (${f.a}-${t.a})` : `${f.s} (${f.a}) إلى ${t.s} (${t.a})`;
    const a = compactAyahLabel(fromId), b = compactAyahLabel(toId);
    if (a && b) return a === b ? a : `${a} إلى ${b}`;
    return a || b || '';
}

function actChipLabel(r) {
    const t = Number(r.type);
    const g = (m, f) => isFemaleStudent(r.student) ? f : m;
    if (t === 3) return g('حضر بدون تسميع', 'حضرت بدون تسميع');
    if (t === 4) return g('غاب بعذر', 'غابت بعذر');
    if (t === 5) return g('غاب بدون عذر', 'غابت بدون عذر');
    let range = '';
    if (t === 6 || t === 7) {
        const from = JUZ_NAMES[r.partFrom] || '', to = JUZ_NAMES[r.partTo] || '';
        range = (!to || to === from) ? from : (from ? `${from} إلى ${to}` : to);
    } else if ([1, 2, SECOND_REVIEW_TYPE].indexOf(t) !== -1) {
        range = ayahRangeSentence(r.fromRange, r.toRange);
    } else {
        return activityTypeName(t);
    }
    const verb = t === 1 ? g('سمّع', 'سمّعت')
        : t === 2 ? g('راجع', 'راجعت')
        : t === SECOND_REVIEW_TYPE ? g('راجع مراجعةً ثانية', 'راجعت مراجعةً ثانية')
        : t === 6 ? g('اُختبر', 'اُختبرت')
        : g('سرد', 'سردت');
    if (!range) return verb;
    return t === 6 ? `${verb} في ${range}` : `${verb} ${range}`;
}

function actChipHtml(r) {
    const failed = !r.synced && String(r.syncError || '').trim() !== '';
    const cloud = r.synced ? '' : `<i class="fas ${failed ? 'fa-circle-exclamation' : 'fa-cloud-arrow-up'}" style="color:${failed ? '#c62828' : '#e67e22'}"></i>`;
    // (2026-11-18 طلب المستخدم) الحذف على الشارة نفسها، واللمس تعديلٌ مباشرةً
    //   بلا نافذة «تعديل أم حذف»؛ القائمة لما لم يُرفع وحده (المزامنة).
    //   الحذف سلّة لا ✕ — ✕ أيقونة «غائب» نفسها فتلتبس بها (كـFlutter).
    const id = Number(r.id);
    return `<span class="act-chip"><button type="button" class="act-chip-main" title="${r.synced ? 'عرض / تعديل' : 'لم يُرفع بعد'}" ` +
        `onclick="${r.synced ? 'editActChip' : 'openActChipMenu'}(${id})">${activityIconHtml(r.type)}<span>${escapeHtml(actChipLabel(r))}</span>${cloud}</button>` +
        // ✏️ (11-19، كـFlutter) التعديل ظاهرٌ بجانب السلّة — لمس الشارة لا يدلّ عليه
        `<button type="button" class="act-chip-del act-chip-edit" title="تعديل" aria-label="تعديل" onclick="editActChip(${id})"><i class="fas fa-pen"></i></button>` +
        `<button type="button" class="act-chip-del" title="حذف" aria-label="حذف" onclick="deleteRecord(${id})"><i class="fas fa-trash-can"></i></button></span>`;
}

// ✍️ التسميع والمراجعة والسرد تُعدَّل في صفّ الطالب نفسه، وغيرها في نافذة النشاط
async function editActChip(id) {
    const r = await getRecordById(id);
    if (!r) return showAlert('لم يُعثر على السجل');
    if (window.QmcRowEntry && QmcRowEntry.canEdit(r) && document.getElementById('stRow' + Number(r.student))) QmcRowEntry.edit(r);
    else editRecord(id);
}

async function openActChipMenu(id) {
    const r = await getRecordById(id);
    if (!r) return showAlert('لم يُعثر على السجل');
    const student = _studentsCache.find(s => Number(s.id) === Number(r.student));
    const failed = !r.synced && String(r.syncError || '').trim() !== '';
    const old = document.getElementById('actChipModal');
    if (old) old.remove();
    const o = document.createElement('div');
    o.id = 'actChipModal';
    o.className = 'modal-overlay';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.style.display = 'flex';
    o.innerHTML = '<div class="modal-box" style="text-align:start;max-width:440px">' +
        `<h4 class="modal-title">${escapeHtml(tripleStudentName(student) || fullStudentName(student) || ('الطالب ' + r.student))}</h4>` +
        `<div style="font-size:13.5px;color:#475569;margin-bottom:8px">${escapeHtml(formatActivitySummary(r))}</div>` +
        (r.synced
            ? '<div class="act-menu-row off"><i class="fas fa-cloud" style="color:#2e7d32"></i><span>مرفوعٌ إلى السيرفر</span></div>'
            : `<button type="button" class="act-menu-row" data-do="sync"><i class="fas ${failed ? 'fa-circle-exclamation' : 'fa-cloud-arrow-up'}" style="color:${failed ? '#c62828' : '#e67e22'}"></i>` +
              `<span>لم يُرفع بعد — مزامنة${failed ? '<small>' + escapeHtml(extractArabicError(r.syncError) || r.syncError) + '</small>' : ''}</span></button>`) +
        '<button type="button" class="act-menu-row" data-do="edit"><i class="fas fa-pen" style="color:var(--primary)"></i><span>عرض / تعديل</span></button>' +
        '<button type="button" class="act-menu-row" data-do="delete"><i class="fas fa-trash" style="color:#c5221f"></i><span>حذف</span></button>' +
        '<div class="modal-actions"><button type="button" class="modal-btn modal-cancel" data-close>إغلاق</button></div></div>';
    o.addEventListener('click', ev => {
        if (ev.target === o || ev.target.closest('[data-close]')) { o.remove(); return; }
        const b = ev.target.closest('[data-do]');
        if (!b) return;
        o.remove();
        if (b.dataset.do === 'sync') uploadUnsyncedFromStudents();
        else if (b.dataset.do === 'edit') editActChip(id);
        else if (b.dataset.do === 'delete') deleteRecord(id);
    });
    document.body.appendChild(o);
}

// رفع ما لم يُرفع (الكلّ، كزرّ المزامنة) والنتيجة رسالةً هنا لا في التقرير المخفيّ
async function uploadUnsyncedFromStudents() {
    if (!navigator.onLine) return showToast('لا اتصال — يُرفع حين يعود');
    showToast('جارٍ الرفع…');
    try {
        await syncRecordsFromPage();
        const left = (await new Promise(res => {
            const q = db.transaction('records').objectStore('records').getAll();
            q.onsuccess = () => res(q.result || []);
            q.onerror = () => res([]);
        })).filter(x => !x.synced).length;
        showToast(left ? `بقي ${left} لم يُرفع — المس الشارة الحمراء لترى السبب` : '✅ رُفع كل النشاط');
    } catch (e) {
        showToast('تعذّر الرفع');
    }
    refreshAll();
    if (typeof refreshSettingsInfo === 'function') refreshSettingsInfo();
}

// آخر يومٍ قبل المعروض فيه نشاطٌ لطلاب القائمة (على الجهاز)
function previousActiveDay(students) {
    const nos = {};
    students.forEach(s => { nos[Number(s.id)] = 1; });
    const day = actDay();
    let best = null;
    _recordsCache.forEach(r => {
        const d = String(r.date);
        if (!nos[Number(r.student)] || d >= day) return;
        if (!best || d > best) best = d;
    });
    return best;
}

function showActDay(ymd) {
    _actDay = (!ymd || ymd === ymdLocal(new Date())) ? null : ymd;
    renderStudentCards();
    // 📅 (11-29) يومٌ أقدم من نافذة السحب ⇒ نشاطه من السيرفر، وإلا «لا نشاط له» كاذب
    const d = actDay();
    pullRangeFromServer(d, d).then(changed => {
        if (changed && actDay() === d && typeof refreshAll === 'function') refreshAll();
    });
}

// المتصفّحات المكتبية لا تفتح المنتقي بلمس الحقل كلّه ⇒ showPicker حيث وُجد
function pickActDay(ev) {
    const inp = ev && ev.target;
    if (inp && typeof inp.showPicker === 'function') { try { inp.showPicker(); } catch (_) {} }
}

/* 📊 تقرير الأنشطة صفحةً من رأس «طلابي» (كأيقونة شريط الطلبة في أندرويد):
   التبويب مخفيٌّ من الشريط، والطلبة يبقى مضيئًا فيه ما دام التقرير مفتوحًا.
   يُفتح على اليوم المعروض في سطر «نشاط اليوم». */
function openActivityReport() {
    setReportRange(actDay(), actDay());
    openTab('logsTab', document.querySelector('.tab-btn[data-tab="studentsTab"]'));
    displayRecords();
    if (typeof _helpMarkDots === 'function') { try { _helpMarkDots(); } catch (_) {} }
}

function closeActivityReport() {
    openTab('studentsTab', document.querySelector('.tab-btn[data-tab="studentsTab"]'));
}

// المشاركة بأشكالها الأربعة لنشاط اليوم المعروض (share_card.js)
async function shareActDay() {
    const scoped = {};
    studentsInMyCircles().forEach(s => { scoped[Number(s.id)] = 1; });
    const day = actDay();
    const recs = _recordsCache.filter(r => String(r.date) === day && scoped[Number(r.student)])
        .sort((a, b) => Number(a.sortOrder || 999) - Number(b.sortOrder || 999));
    if (!recs.length) return showToast('لا نشاط مسجَّل ' + actDayLabel(day));
    if (typeof openActivityShare === 'function') return openActivityShare(recs, day);
    const msg = await buildClassicReportText(recs, day);
    if (msg) shareTextSafely(msg);
}

// ⛶ (2026-11-18) التركيز على الرصد: يُطوى رأس الشاشة والبحث وسطر اليوم إلى
//    سطرٍ واحد بالعدد والمرشّح — كتكبير خطة الإنجاز في الصفوة. يُتذكَّر على الجهاز.
function rasdFocus() {
    try { return localStorage.getItem('rasd_focus:' + getCurrentUser()) === '1'; } catch (_) { return false; }
}
function toggleRasdFocus() {
    const on = !rasdFocus();
    try { localStorage.setItem('rasd_focus:' + getCurrentUser(), on ? '1' : '0'); } catch (_) {}
    renderStudentCards();
}

/* 📋 (11-19، كـFlutter _todayGaps) الباقون بلا تسجيل اليوم في حلقةٍ انعقدت:
   حلقةٌ سُجّل اليوم لبعض طلابها ⇒ من لم يُسجَّل له شيءٌ فيها. */
function todayGaps(students) {
    if (!isActToday()) return [];
    const byStu = _dayActsCache || dayActsByStudent();
    const met = {};
    students.forEach(s => { if ((byStu[Number(s.id)] || []).length) met[Number(s.circleNo)] = 1; });
    return students.filter(s => met[Number(s.circleNo)] && !(byStu[Number(s.id)] || []).length);
}

function recordRemainingToday() {
    const list = todayGaps(studentsInMyCircles());
    if (!list.length) return showToast('لا أحد بقي بلا تسجيل اليوم');
    if (window.QmcPartialDays && QmcPartialDays.remaining) QmcPartialDays.remaining(ymdLocal(new Date()), list);
}

// ⋮ قائمة سطر اليوم — تُغلق بلمسٍ خارجها
function toggleDayMenu(ev) {
    if (ev) ev.stopPropagation();
    const m = document.getElementById('dayMenu');
    if (!m) return;
    const show = m.hidden;
    m.hidden = !show;
    if (show) setTimeout(() => document.addEventListener('click', function close(e) {
        if (!m.contains(e.target)) m.hidden = true;
        document.removeEventListener('click', close);
    }), 0);
}

function pickOtherActDay() {
    const m = document.getElementById('dayMenu');
    if (m) m.hidden = true;
    const inp = document.getElementById('actDayInput');
    if (inp && typeof inp.showPicker === 'function') { try { inp.showPicker(); return; } catch (_) {} }
    if (inp) { try { inp.focus(); inp.click(); } catch (_) {} }
}

/* 📅 رأس اليوم (11-19، كـFlutter a2a4fbb «نصف الشاشة امتلأ برصدٍ واحد»):
   شكلٌ واحد ثابت في كل الأحوال وفي التركيز أيضًا — شريط تقدّمٍ رفيع، وسطرٌ:
   اليوم وكم رُصد · رابطٌ واحد بحسب الحال · ⛶ · ⋮، ثم ثلاثة مرشّحاتٍ متساوية.
   «حضر (سمّعوا…)» في بطاقة المشاركة، والمشاركة واختيار اليوم والرفع في ⋮
   — والمشاركة تعود ظاهرةً متى اكتمل. */
function renderDayStrip(students) {
    const el = document.getElementById('dayStrip');
    if (!el) return;
    const tab = document.getElementById('studentsTab');
    const focus = rasdFocus();
    if (tab) tab.classList.toggle('rasd-focus', focus);
    if (!students.length) { el.innerHTML = ''; el.style.display = 'none'; return; }
    el.style.display = '';
    const byStu = dayActsByStudent();
    const day = actDay(), label = actDayLabel(day);
    let done = 0, unsynced = 0, any = 0;
    students.forEach(s => {
        const acts = byStu[Number(s.id)] || [];
        if (!acts.length) return;
        done++;
        any += acts.length;
        unsynced += acts.filter(a => !a.synced).length;
    });
    const total = students.length, none = total - done;
    const remaining = todayGaps(students);
    const prev = any ? null : previousActiveDay(students);

    // رابطٌ واحد في طرف السطر — الأهمّ في الحال الحاضرة
    let action = '';
    if (!isActToday()) action = '<button type="button" class="day-act" onclick="showActDay(null)"><i class="fas fa-calendar-day"></i> عودة إلى اليوم</button>';
    else if (remaining.length) action = '<button type="button" class="day-act warn" onclick="recordRemainingToday()"><i class="fas fa-list-check"></i> سجّل الباقين</button>';
    else if (any && !none) action = '<button type="button" class="day-act ok" onclick="shareActDay()"><i class="fas fa-circle-check"></i> اكتمل · مشاركة</button>';
    else if (prev) action = `<button type="button" class="day-act" onclick="showActDay('${prev}')"><i class="fas fa-clock-rotate-left"></i> آخر يوم: ${escapeHtml(actDayLabel(prev))}</button>`;
    else if (_pullInFlight) action = '<span class="day-none">جارٍ الجلب…</span>';

    const focusLbl = focus ? 'إظهار البحث وعنوان الشاشة' : 'التركيز على الرصد';
    const menu = (any ? '<button type="button" onclick="toggleDayMenu();shareActDay()"><i class="fas fa-share-nodes"></i> مشاركة نشاط ' + escapeHtml(label) + '</button>' : '') +
        '<button type="button" onclick="pickOtherActDay()"><i class="fas fa-calendar-days"></i> نشاط يومٍ آخر</button>' +
        (unsynced ? `<button type="button" class="warn" onclick="toggleDayMenu();uploadUnsyncedFromStudents()"><i class="fas fa-cloud-arrow-up"></i> رفع ${unsynced} لم يُرفع</button>` : '');

    el.innerHTML = `<div class="day-strip${isActToday() ? '' : ' past'}">` +
        `<div class="day-prog" title="رُصد ${done} من ${total}"><i style="width:${total ? Math.round(done / total * 100) : 0}%"></i></div>` +
        '<div class="day-strip-top">' +
        // حقل التاريخ شفّافٌ فوق الزرّ نفسه: اللمس يفتح منتقي النظام (iOS لا يفتحه برمجيًّا)
        `<span class="day-pick-wrap"><span class="day-pick"><i class="fas fa-calendar-days"></i> ${escapeHtml(label)}&nbsp; ` +
        `<b class="${total && !none ? 'all-done' : ''}">${done}/${total}</b></span>` +
        `<input type="date" id="actDayInput" class="day-input" value="${day}" max="${ymdLocal(new Date())}" ` +
        'onclick="pickActDay(event)" onchange="showActDay(this.value)" aria-label="نشاط أيّ يوم؟"></span>' +
        `<span class="day-act-slot">${action}</span>` +
        `<button type="button" class="focus-btn" onclick="toggleRasdFocus()" title="${focusLbl}" aria-label="${focusLbl}"><i class="fas ${focus ? 'fa-compress' : 'fa-expand'}"></i></button>` +
        '<span class="day-menu-wrap"><button type="button" class="day-more" onclick="toggleDayMenu(event)" title="المزيد" aria-label="المزيد"><i class="fas fa-ellipsis-vertical"></i></button>' +
        `<div id="dayMenu" class="day-menu" hidden>${menu}</div></span>` +
        '</div>' +
        // المرشّحات أجزاءٌ متساوية بعرض الشاشة — لا تنكسر إلى سطرٍ ثانٍ
        '<div class="day-filter seg">' +
        [['all', 'الكل', total], ['none', 'بقي', none], ['rec', 'رُصد', done]].map(f =>
            `<button type="button" class="${_dayFilter === f[0] ? 'on' : ''}" aria-pressed="${_dayFilter === f[0]}" onclick="setDayFilter('${f[0]}')">${f[1]} ${f[2]}</button>`).join('') +
        '</div>' +
        (window.QmcRowEntry
            ? `<button type="button" class="row-next-switch" role="switch" aria-checked="${QmcRowEntry.autoNext()}" onclick="toggleRowAutoNext()">` +
              '<i aria-hidden="true"></i>بعد الحفظ افتح الطالب التالي</button>'
            : '') +
        '</div>';
}

function studentCardHtml(s) {
    const id   = Number(s.id);
    const act  = _lastActivityByStudent[id];
    const dayActs = (_dayActsCache && _dayActsCache[id]) || [];

    /* (2026-11-14) صفٌّ مختصر بدل بطاقةٍ بثماني أيقوناتٍ بلا أسماء (كانت 250px للطالب):
       الاسم وسطرٌ واحد وحالة اليوم، والأزرار بأسمائها للصفّ المفتوح وحده. */
    const st = dayStateOf(dayActs);
    // العرض القديم (الرصد في الصفّ موقوف): كل صفٍّ مفتوحٌ بأزراره، ولا طيّ
    const classic = rowClassic();
    const open = classic || _openStudentRow === id;
    // 👤 (2026-11-18) الاسم الثلاثيّ من حقوله (الأول والأب والعائلة)، يلتفّ ولا يُقصّ
    const name = tripleStudentName(s) || fullStudentName(s) || ('الطالب ' + id);
    // ✍️ الرصد في الصفّ نفسه (row_entry.js) — «تسميع/مراجعة/سرد» لا تفتح اللوحة
    const inline = open && window.QmcRowEntry ? QmcRowEntry.bodyHtml(id) : null;
    const recFn = window.QmcRowEntry ? 'QmcRowEntry.open' : 'openActivityForStudent';
    // في العرض القديم شارات اليوم ظاهرةٌ تحته — لا تُكرَّر نصًّا
    const sub = dayActs.length ? (classic ? '' : dayActs.map(actChipLabel).join(' · '))
        : !isActToday() ? 'لا نشاط له ' + actDayLabel(actDay())
        : act ? 'آخر نشاط ' + actDayLabel(String(act.date)) + ' · ' + actChipLabel(act)
        : 'لا يوجد نشاط مسجّل';

    let body = '';
    if (inline) {
        body = (dayActs.length ? '<div class="st-more">' + dayActs.map(actChipHtml).join('') + '</div>' : '') + inline;
    } else if (open) {
        /* 🔘 (11-19، المستخدم بعد تجربة الإخفاء: «الشاشة قرعاء والترشيح ممتدّ وحده»)
           الأزرار في أماكنها دائمًا — يد المعلّم تعرف موضعها. ما سُجّل «مُنجَز»
           (✓ خضراء) وما لا ينطبق «معطَّل» (رماديّ)، ولمسُهما يشرح ولا يُدخل. */
        const isFem = isFemaleStudent(id);
        const doneMsg = (t) => `سُجّل ${isFem ? 'لها' : 'له'} «${activityTypeName(t)}» ${actDayLabel(actDay())} — عدّله من ✏️ على شارته`;
        const statusRec = dayActs.find(a => [3, 4, 5].indexOf(Number(a.type)) !== -1);
        const offMsg = statusRec
            ? `${isFem ? 'حالتها' : 'حالته'} ${actDayLabel(actDay())} «${actChipLabel(statusRec)}» — لتغييرها عدّل شارتها`
            : `${isFem ? 'حضرت' : 'حضر'} ${actDayLabel(actDay())} — ${isFem ? 'لها' : 'له'} نشاطٌ مسجَّل، فلا حضور ولا غياب يُضاف`;
        const dimAttr = (state, msg) => state
            ? ` is-${state}" aria-disabled="true" data-msg="${escapeHtml(msg)}" onclick="showToast(this.dataset.msg)`
            : '';
        const btn = (t, cls, icon, text, quick, state, msg) =>
            `<button type="button" class="st-act ${cls}${state ? dimAttr(state, msg) : ''}" title="${escapeHtml(activityTypeName(t))}" ` +
            (state ? '>' : `onclick="${quick ? 'quickSaveActivity' : recFn}(${id}, ${t})">`) +
            `<i class="fas ${state === 'done' ? 'fa-circle-check' : icon}"></i><span>${escapeHtml(text)}</span></button>`;
        // لا نعرض «رقم الطالب» إن كان هو نفسه رقم الهوية — تكرار بلا معنى
        const ids = [];
        if (s.idNo) ids.push('الهوية ' + s.idNo);
        if (s.idNo && String(s.idNo) !== String(id)) ids.push('رقم الطالب ' + id);
        // (2026-11-18 طلب المستخدم) ما سُجّل له اليوم سطرٌ وحده فوق الأزرار، ثم
        //   الأزرار الخمسة، ثم اختبار الجزء والسرد والترشيح معًا في سطرٍ واحد
        /* 🙈 (11-19، كـFlutter _actionsRow) ما سُجّل في اليوم المعروض لا يُعرض
           زرّه ثانيةً (يُعدَّل من شارته): لا يتكرّر نوعٌ للطالب في يومٍ واحد
           البتّة (فُحص الحيّ: صفر تكرار). المراجعة الأولى ⇒ الزرّ «مراجعة ثانية»
           (النوع 22 مباشرةً في اللوحة)، وبعد الثانية يختفي. والحالة واحدةٌ في
           اليوم: أيّ نشاطٍ مسجَّل ⇒ تختفي حاضر/بعذر/غائب. */
        const has = t => dayActs.some(a => Number(a.type) === t);
        const firstRev = has(2), secondRev = has(SECOND_REVIEW_TYPE);
        // الرصد في الصفّ يحوّل 2 إلى الثانية وحده؛ اللوحة تُعطى النوع صريحًا
        const revBtn = firstRev && secondRev
            ? btn(SECOND_REVIEW_TYPE, 'rec', 'fa-repeat', SECOND_REVIEW_NAME, false, 'done', doneMsg(SECOND_REVIEW_TYPE))
            : firstRev && !window.QmcRowEntry
            ? `<button type="button" class="st-act rec" title="${escapeHtml(SECOND_REVIEW_NAME)}" onclick="openActivityForStudent(${id}, ${SECOND_REVIEW_TYPE})">` +
              `<i class="fas fa-repeat"></i><span>${escapeHtml(SECOND_REVIEW_NAME)}</span></button>`
            : btn(2, 'rec', firstRev ? 'fa-repeat' : 'fa-rotate', firstRev ? SECOND_REVIEW_NAME : activityTypeName(2));
        // الحالة واحدةٌ في اليوم: المسجَّلة «مُنجَزة»، وأخواتها معطَّلة
        const stState = t => has(t) ? 'done' : dayActs.length ? 'off' : '';
        const stMsg = t => has(t) ? doneMsg(t) : offMsg;
        const tool = (t, icon, fn) => {
            const st = has(t) ? 'done' : '';
            return `<button type="button" class="st-chip${st ? dimAttr(st, doneMsg(t)) : ''}"` +
                (st ? '>' : ` onclick="${fn}(${id}, ${t})">`) +
                `<i class="fas ${st ? 'fa-circle-check' : icon}"></i> ${escapeHtml(activityTypeName(t))}</button>`;
        };
        body = (dayActs.length
                // شارات نشاط اليوم: لمسُها يعدّل، والسلّة تحذف، والسحابة: لم يُرفع
                ? '<div class="st-more st-day">' + dayActs.map(actChipHtml).join('') + '</div>'
                : '') +
            '<div class="st-acts">' +
            btn(1, 'rec', 'fa-microphone', activityTypeName(1), false, has(1) ? 'done' : '', doneMsg(1)) +
            revBtn +
            btn(3, 'ok', 'fa-user-check', 'حاضر', true, stState(3), stMsg(3)) +
            btn(4, 'warn', 'fa-envelope', 'بعذر', true, stState(4), stMsg(4)) +
            btn(5, 'bad', 'fa-xmark', 'غائب', true, stState(5), stMsg(5)) +
            '</div><div class="st-tools">' +
            tool(6, 'fa-trophy', 'openActivityForStudent') +
            tool(7, 'fa-book-open', recFn) +
            `<button type="button" class="st-chip" onclick="nominateStudentForExam(${id})"><i class="fas fa-clipboard-check"></i> ترشيح للاختبار</button>` +
            '</div>' +
            (ids.length ? `<div class="st-more"><span class="st-ids">${escapeHtml(ids.join(' · '))}</span></div>` : '');
    }

    return `
    <div class="st-row${open ? ' open' : ''}${classic ? ' classic' : ''}${inline ? ' entering' : ''}" id="stRow${id}">
        ${classic ? '<div class="st-main">' : `<button type="button" class="st-main" aria-expanded="${open}" onclick="toggleStudentRow(${id})">`}
            <span class="st-av">${escapeHtml(name.charAt(0))}</span>
            <span class="st-text"><span class="st-name">${escapeHtml(name)}</span>${sub ? `<span class="st-sub">${escapeHtml(sub)}</span>` : ''}</span>
            <span class="st-pill ${st[1]}">${escapeHtml(st[0])}</span>
        ${classic ? '</div>' : '</button>'}${body}
    </div>`;
}

// حالة الطالب في اليوم المعروض: [النصّ، الصنف]
function dayStateOf(acts) {
    if (!acts || !acts.length) return ['لم يُرصد', 'mute'];
    const types = acts.map(a => Number(a.type));
    const has = (t) => types.indexOf(t) !== -1;
    // (11-19) بجنس الطالب كالشارات
    const fem = isFemaleStudent(acts[0].student);
    const g = (m, f) => fem ? f : m;
    if (has(1)) return [g('سمّع', 'سمّعت'), 'ok'];
    if (has(2) || has(SECOND_REVIEW_TYPE)) return [g('راجع', 'راجعت'), 'ok'];
    if (has(6)) return [g('اُختبر', 'اُختبرت'), 'ok'];
    if (has(7)) return [g('سرد', 'سردت'), 'ok'];
    if (has(3)) return [g('حضر بدون تسميع', 'حضرت بدون تسميع'), 'brand'];
    if (has(4)) return [g('غاب بعذر', 'غابت بعذر'), 'warn'];
    return [g('غاب', 'غابت'), 'bad'];
}

// مجموعة المرشّح: none لم يُرصد · done حضر (سمّع أو لم يُسمّع) · abs غاب
function dayGroupOf(acts) {
    if (!acts || !acts.length) return 'none';
    return acts.some(a => [4, 5].indexOf(Number(a.type)) === -1) ? 'done' : 'abs';
}

// الترتيب كما في Flutter: من لا نشاط له أولاً، ثم الأقدم نشاطاً (الأولى بالمتابعة)
function compareStudentsByFollowUp(a, b) {
    const aAct = _lastActivityByStudent[Number(a.id)];
    const bAct = _lastActivityByStudent[Number(b.id)];
    if (!aAct && !bAct) return 0;
    if (!aAct) return -1;
    if (!bAct) return 1;
    if (isLaterActivity(aAct, bAct)) return 1;
    if (isLaterActivity(bAct, aAct)) return -1;
    return 0;
}

function renderStudentCards() {
    const wrap  = document.getElementById('studentsCards');
    const empty = document.getElementById('studentsEmpty');
    if (!wrap) return;

    const searchEl = document.getElementById('studentSearch');
    const q = normalizeAr(searchEl ? searchEl.value : '').toLowerCase();

    // طلبة الحلقات التي يحقّ للمستخدم العمل عليها فقط
    const scoped = studentsInMyCircles();
    let list = scoped.slice();

    if (q) {
        list = list.filter(s =>
            normalizeAr(fullStudentName(s)).toLowerCase().indexOf(q) !== -1 ||
            String(s.id || '').indexOf(q) !== -1 ||
            String(s.idNo || '').indexOf(q) !== -1
        );
    }

    list.sort(compareStudentsByFollowUp);

    // 📅 سطر «نشاط اليوم» وشاراته (بديل «تقرير الأنشطة»)
    _dayActsCache = dayActsByStudent();
    // (11-19) المرشّحات ثلاثة كـFlutter — «حضر/غاب» أُزيلا
    if (['all', 'none', 'rec'].indexOf(_dayFilter) === -1) _dayFilter = 'all';
    renderDayStrip(scoped);
    // مرشّح حالة اليوم (شرائح سطر «نشاط اليوم»)
    if (_dayFilter !== 'all') {
        // rec (11-18) = من رُصد له شيء: حضر أو غاب
        list = list.filter(s => {
            const g = dayGroupOf(_dayActsCache[Number(s.id)]);
            return _dayFilter === 'rec' ? g !== 'none' : g === _dayFilter;
        });
    }
    // الصفّ الذي يُرصد فيه يبقى ظاهرًا وإن خرج من المرشّح (لا يختفي تحت اليد)
    const entering = window.QmcRowEntry ? QmcRowEntry.active() : null;
    if (entering && !list.some(s => Number(s.id) === entering)) {
        const s = scoped.find(x => Number(x.id) === entering);
        if (s) list.unshift(s); else QmcRowEntry.close();
    }
    _shownStudentIds = list.map(s => Number(s.id));
    const focus = window.QmcRowEntry ? QmcRowEntry.focusMark() : null;
    wrap.innerHTML = list.map(studentCardHtml).join('');
    if (focus) QmcRowEntry.focusRestore(focus);
    updatePendingPill();

    if (empty) {
        empty.style.display = list.length ? 'none' : 'block';
        if (scoped.length) {
            empty.textContent = q ? 'لا نتائج مطابقة لبحثك'
                : _dayFilter === 'none' ? 'رُصد الجميع — بارك الله فيك'
                : _dayFilter === 'rec' ? 'لم يُرصد أحدٌ بعد'
                : 'لا أحد في هذا التصنيف';
        } else if (_studentsCache.length) {
            // عنده طلبة لكن لا حلقة يُدرّسها — الفرق يستحق التوضيح
            empty.textContent = 'لا طلبة في حلقاتك — دورك في حلقاتك «استعلام فقط»، ' +
                                'ولا يُسجَّل نشاط إلا لحلقة تُدرّسها.';
        } else {
            // 👥 (2026-11-10) دعوةٌ للإضافة لا نصٌّ وحده. «ليس فيها طلاب» بتأكيد
            //    السيرفر (T_EMPTY في الرئيسية) لا بمخزن الجهاز الفارغ.
            const ec = (window.QmcWelcome && QmcWelcome.emptyCircles) ? QmcWelcome.emptyCircles() : [];
            const title = !ec.length ? 'لا يوجد طلاب لعرضهم حالياً'
                : ec.length === 1 ? 'حلقة «' + ec[0].name + '» ليس فيها طلاب بعد'
                : 'حلقاتك ليس فيها طلاب بعد';
            const sub = ec.length ? 'ابدأ بإضافتهم برقم الهوية، ويُجلب الاسم وحده'
                : 'اسحب البيانات من الإعدادات، أو أضف طالبًا جديدًا';
            const circle = ec.length === 1 ? ec[0].circle_no : '';
            empty.innerHTML = '<div class="empty-invite"><i class="fas fa-user-plus big"></i>' +
                '<b>' + escapeHtmlLite(title) + '</b><span>' + escapeHtmlLite(sub) + '</span>' +
                '<button type="button" class="empty-invite-btn" onclick="openAddStudentForm(' +
                (circle ? Number(circle) : '') + ')"><i class="fas fa-user-plus"></i> ' +
                (ec.length ? 'أضف طلاب حلقتك' : 'إضافة طالب') + '</button></div>';
        }
    }
}

// فتح شاشة النشاط بالطالب والنوع محدَّدين مسبقاً (مثل DailyActivityScreen في Flutter)
function openActivityForStudent(studentId, type) {
    // تعديلٌ لم يُكمَل لا يُحمَل إلى طالبٍ آخر
    if (_editingRecordId) { _editingRecordId = null; _editingTagNo = 0; setEditingMode(false); }
    openActivitySheet();
    paintSheetHead(studentId, type);

    const sel = document.getElementById('studentSelect');
    if (sel) {
        ensureStudentOption(sel, studentId);
        sel.value = String(studentId);
        syncStudentPickerText();
        sel.dispatchEvent(new Event('change'));
    }

    // اليوم المعروض في القائمة هو يوم الرصد
    const dateEl = document.getElementById('activityDate');
    if (dateEl) dateEl.value = actDay();

    // ضبط النوع والتمييز واستدعاء handleActivityTypeChange
    selectActivityType(type);
}

/* صفّ الطالب (2026-11-14): مطويٌّ بحالته اليوم، والمفتوح وحده يعرض الأزرار بأسمائها */
let _openStudentRow = null;    // رقم الطالب المفتوحة أزراره
let _dayFilter = 'all';        // all | none | done | abs
let _shownStudentIds = [];     // ترتيب المعروض — لاختيار «التالي»

/* ⏸️ (2026-11-18 ليلًا، كـFlutter _classic) الرصد في الصفّ موقوف (row_entry.js
   ENABLED = false) ⇒ العرض القديم: كل صفٍّ مفتوح، التسميع والمراجعة والسرد في
   لوحة الرصد، حاضر/بعذر/غائب بسؤال، ولا «افتح التالي». */
function rowClassic() { return !window.QmcRowEntry; }

function toggleStudentRow(studentId) {
    if (rowClassic()) return;
    const id = Number(studentId);
    _openStudentRow = (_openStudentRow === id) ? null : id;
    // الرصد المضمَّن يُغلق بإغلاق صفّه أو فتح غيره
    if (window.QmcRowEntry && QmcRowEntry.active() !== null) QmcRowEntry.close();
    renderStudentCards();
    const el = document.getElementById('stRow' + id);
    if (el && _openStudentRow === id && el.scrollIntoView) {
        try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
    }
}

function setDayFilter(f) {
    _dayFilter = f;
    _openStudentRow = null;
    if (window.QmcRowEntry) QmcRowEntry.close();
    renderStudentCards();
}

// ⏭ (2026-11-18) مفتاح المعلّم: بعد الحفظ يُفتح التالي، أو يُغلق الصفّ ويختار بنفسه
function toggleRowAutoNext() {
    if (!window.QmcRowEntry) return;
    const on = !QmcRowEntry.autoNext();
    QmcRowEntry.setAutoNext(on);
    renderStudentCards();
    showToast(on ? 'بعد الحفظ يُفتح الطالب التالي' : 'بعد الحفظ يُغلق الصفّ، وتختار الطالب بنفسك');
}

// بعد رصد طالب: يُفتح التالي في القائمة ممّن لم يُرصد له شيء في اليوم المعروض
function advanceStudentRow(studentId) {
    const ids = _shownStudentIds, at = ids.indexOf(Number(studentId));
    _openStudentRow = null;
    if (rowClassic()) return; // العرض القديم: الصفوف كلّها مفتوحة، ولا «التالي»
    if (!QmcRowEntry.autoNext()) return;
    for (let k = 1; k <= ids.length; k++) {
        const id = ids[(Math.max(at, 0) + k) % ids.length];
        if (id !== Number(studentId) && !((_dayActsCache[id] || []).length)) { _openStudentRow = id; return; }
    }
}

// ترشيح الطالب للاختبار من بطاقته (مثل ActionIcon assignment_turned_in في Flutter)
async function nominateStudentForExam(studentId) {
    openTab('requestsTab', document.querySelector('.tab-btn[data-tab="requestsTab"]'));

    await openExamRequestForm(null);

    const s = _studentsCache.find(st => Number(st.id) === Number(studentId));
    const hidden = document.getElementById('reqStudentNo');
    const input  = document.getElementById('reqStudentPicker');
    if (hidden) hidden.value = String(studentId);
    if (input)  input.value = s ? studentPickerLabel(s) : '';
    fillReqExamTypes(); // 🏫 لجان مركز الطالب

    loadExamRequests();
}

// حفظ فوري للحضور/الغياب بعد تأكيد (مثل _confirmAndSaveQuick في Flutter)
async function quickSaveActivity(studentId, type) {
    const student = _studentsCache.find(s => Number(s.id) === Number(studentId));
    const name = fullStudentName(student) || `الطالب ${studentId}`;
    const title = activityTypeName(type);

    const day = actDay();
    const mine = (_dayActsCache[Number(studentId)] || []);

    // حضورٌ أو غيابٌ مسجَّل في اليوم نفسه ⇒ لا حالتان متناقضتان لطالبٍ واحد
    const other = mine.find(a => ATTENDANCE_ONLY_TYPES.indexOf(Number(a.type)) !== -1 && Number(a.type) !== Number(type));
    if (other) {
        return showAlert({
            title: "مسجَّلٌ له «" + activityTypeName(other.type) + "»",
            message: "لتغييرها: احذفها بالسلّة على شارتها في صفّ الطالب، ثم سجّل الحالة الجديدة.",
            icon: "ℹ️",
        });
    }

    /* (2026-11-14) اليوم: يُسجَّل فورًا بلا نافذة تأكيد، ومعه «تراجع» خمس ثوانٍ
       (الرفع مؤجَّلٌ خلالها، فالتراجع حذفٌ محلّيّ). يومٌ مضى: سؤالٌ بالتاريخ كما كان.
       (11-18 ليلًا) العرض القديم يُسأل دائمًا كـFlutter، و«تراجع» باقٍ بعده. */
    if (rowClassic() || !isActToday()) {
        const ok = await showConfirm({
            title: title,
            message: `تسجيل "${title}" للطالب ${name}\nبتاريخ ${actDayLabel(day)} (${day})؟`,
            confirmText: "تأكيد",
            icon: activityIconHtml(type),
        });
        if (!ok) return;
    }

    const { teacher, teacherName } = await getTeacherIdentity();
    if (!teacher) {
        return showAlert("تعذّر التعرّف على المسمّع. يرجى تسجيل الخروج ثم الدخول من جديد.");
    }

    persistRecord(buildActivityRecord({
        teacher, teacherName,
        student: Number(studentId),
        type: Number(type),
        date: day,
    }), (rec) => {
        advanceStudentRow(studentId);
        showToast(`سُجّل «${title}» لـ${String(name).split(' ')[0]}`, {
            ms: 5000, actionLabel: 'تراجع', onAction: () => undoQuickSave(rec),
        });
    }, { quiet: true, deferSyncMs: 5200 });
}

// «تراجع» عن تسجيلٍ فوريّ: لم يُرفع بعد ⇒ حذفٌ محلّيّ؛ رُفع ⇒ الحذف المعتاد بتأكيده
async function undoQuickSave(rec) {
    const cur = rec && rec.id != null ? await getRecordById(rec.id) : null;
    if (!cur) return;
    if (cur.synced) return deleteRecord(cur.id);
    await deleteRecordLocally(cur.id);
    _openStudentRow = Number(cur.student);
    refreshAll();
    showToast("أُلغي التسجيل");
}

/* ===== مربع بحث الطالب في شاشة النشاط (بديل القائمة الطويلة) ===== */

// نص العرض في مربع البحث؛ يتضمّن الرقم ليبقى فريداً عند تشابه الأسماء
function studentPickerLabel(s) {
    return `${fullStudentName(s)} — ${s.id}`;
}

// يبني قائمة الاقتراحات حسب ما كُتب، ويضبط الطالب المختار عند التطابق
function handleStudentSearch(inputEl) {
    const list = document.getElementById('studentsDataList');
    const sel  = document.getElementById('studentSelect');
    if (!list || !sel) return;

    const raw = String(inputEl.value || '').trim();
    const q   = normalizeAr(raw).toLowerCase();

    // لا يُسجَّل نشاط إلا لطالب حلقةٍ يُدرّسها المستخدم (M أو A)
    const scoped = studentsInMyCircles();

    let matches = scoped;
    if (q) {
        matches = scoped.filter(s =>
            normalizeAr(fullStudentName(s)).toLowerCase().indexOf(q) !== -1 ||
            String(s.id || '').indexOf(q) !== -1 ||
            String(s.idNo || '').indexOf(q) !== -1
        );
    }

    const frag = document.createDocumentFragment();
    matches.slice(0, 50).forEach(s => {
        const o = document.createElement('option');
        o.value = studentPickerLabel(s);
        frag.appendChild(o);
    });
    list.innerHTML = '';
    list.appendChild(frag);

    // تحديد الطالب: تطابق تام مع نص الاقتراح، أو نتيجة وحيدة
    let chosen = scoped.find(s => studentPickerLabel(s) === raw);
    if (!chosen && q && matches.length === 1) chosen = matches[0];

    const newValue = chosen ? String(chosen.id) : '';
    if (sel.value !== newValue) {
        sel.value = newValue;
        sel.dispatchEvent(new Event('change'));
    }
}

/* يضمن وجود خيار للطالب في القائمة ولو كان خارج نطاق الحلقات الحالي.
   يلزم لتعديل سجل قديم بعد تغيّر دور المستخدم في حلقة الطالب. */
function ensureStudentOption(sel, studentId) {
    if (!sel || !studentId) return;
    const id = String(studentId);
    const exists = Array.from(sel.options).some(o => o.value === id);
    if (exists) return;

    const s = _studentsCache.find(st => String(st.id) === id);
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = (s ? fullStudentName(s) : ('الطالب ' + id)) + ' (خارج حلقاتك)';
    sel.appendChild(opt);
}

// يعكس اختيار الـ select على نص مربع البحث (عند التعديل أو الفتح من بطاقة طالب)
function syncStudentPickerText() {
    const sel   = document.getElementById('studentSelect');
    const input = document.getElementById('studentPicker');
    if (!sel || !input) return;

    const s = _studentsCache.find(st => String(st.id) === String(sel.value));
    input.value = s ? studentPickerLabel(s) : '';
}

function clearStudentPicker() {
    const input = document.getElementById('studentPicker');
    const sel   = document.getElementById('studentSelect');
    if (input) input.value = '';
    if (sel && sel.value !== '') {
        sel.value = '';
        sel.dispatchEvent(new Event('change'));
    }
}

function refreshAll() {
    const sel = document.getElementById('studentSelect');
    const previous = sel ? sel.value : '';
    if (sel) sel.innerHTML = '<option value="">-- اختر --</option>';

    loadStudentsAndActivities()
        .then(() => {
            if (sel) {
                // شاشة النشاط أيضاً: طلبة الحلقات التي يُدرّسها المستخدم فقط
                const scoped = studentsInMyCircles();
                scoped.forEach(s => {
                    const opt = document.createElement('option');
                    opt.value = s.id;
                    opt.textContent = fullStudentName(s);
                    sel.appendChild(opt);
                });
                // أعِد الاختيار السابق إن كان الطالب ما زال ضمن النطاق
                if (previous && scoped.some(s => String(s.id) === String(previous))) {
                    sel.value = previous;
                }
                syncStudentPickerText();
            }
            renderCircleScopeBars();
            renderStudentCards();
            displayRecords();
        })
        .catch(err => console.error("❌ خطأ في تحديث الواجهة:", err));
}

/* 📅 (2026-11-17) فترة تقرير الأنشطة «من – إلى». التاريخ يُعرض في زرٍّ بأرقامٍ
   عربية (17/11/2026)، والحقل الأصليّ شفّافٌ فوقه — حقل المتصفّح يكتبه بالأرقام
   الهندية في صفحةٍ lang="ar". الفارغ = بلا حدّ. */
function fmtDmy(ymd) {
    if (!ymd) return '';
    const p = String(ymd).split('-');
    return p.length === 3 ? Number(p[2]) + '/' + Number(p[1]) + '/' + p[0] : String(ymd);
}
function reportRange() {
    const f = (document.getElementById('filterDateFrom') || {}).value || '';
    const t = (document.getElementById('filterDateTo') || {}).value || '';
    return { from: f, to: t };
}
function paintReportRange() {
    const r = reportRange();
    const a = document.getElementById('filterDateFromTxt');
    const b = document.getElementById('filterDateToTxt');
    if (a) a.textContent = fmtDmy(r.from);
    if (b) b.textContent = fmtDmy(r.to);
}
function setReportRange(from, to) {
    const a = document.getElementById('filterDateFrom');
    const b = document.getElementById('filterDateTo');
    if (a) a.value = from || '';
    if (b) b.value = to || '';
    paintReportRange();
}
// «من» بعد «إلى» ⇒ يُسحب الطرف الآخر إليه (لا فترة مقلوبة)
function onReportRange(which) {
    const r = reportRange();
    if (r.from && r.to && r.from > r.to) {
        if (which === 'from') r.to = r.from; else r.from = r.to;
    }
    setReportRange(r.from, r.to);
    displayRecords();
    pullReportRange();
}
// 📅 (11-29) فترة التقرير خارج نافذة السحب ⇒ من السيرفر ثم يُعاد الرسم.
//    حتى 31 يومًا (الشهر) — الأطول ثقيلٌ على الشبكة الضعيفة
function pullReportRange() {
    const r = reportRange();
    if (!r.from || !r.to) return;
    const a = new Date(r.from), b = new Date(r.to);
    if ((b - a) / 86400000 > 31) return;
    pullRangeFromServer(r.from, r.to).then(changed => {
        if (!changed) return;
        const now = reportRange();
        if (now.from !== r.from || now.to !== r.to) return;
        loadStudentsAndActivities().then(() => displayRecords());
    });
}
// الأسبوع يبدأ بالسبت
function setReportPreset(kind) {
    const now = new Date(), today = ymdLocal(now);
    let from = today;
    if (kind === 'week') {
        const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 1) % 7));
        from = ymdLocal(d);
    } else if (kind === 'month') {
        from = ymdLocal(new Date(now.getFullYear(), now.getMonth(), 1));
    }
    setReportRange(from, today);
    displayRecords();
    pullReportRange();
}
// يومٌ واحد إن كانت الفترة يومًا (للنصّ المعتاد)، وإلا null
function reportSingleDay() {
    const r = reportRange();
    return r.from && r.from === r.to ? r.from : null;
}

setReportRange(ymdLocal(new Date()), ymdLocal(new Date()));

function translateLookup(code, value) {
    if (value === null || value === undefined) return "";
    const key = String(value).trim();

    // إذا كانت القيمة نصية (ليست رقم) → أعرضها كما هي
    if (isNaN(Number(key))) {
        return key;
    }

    // المراجعة الثانية نوعٌ محلّيّ (22) لا صفّ له في الثوابت
    if (code === "RECITATION_ATTENDANCE_TYPE" && Number(key) === SECOND_REVIEW_TYPE) {
        return SECOND_REVIEW_NAME;
    }

    // إذا كانت رقمية → ابحث في الخريطة
    return (lookupMap[code] && lookupMap[code][key]) || key;
}

let lastDisplayedData = [];    // البيانات المعروضة بصيغة نصية (لتصدير إكسل)
let lastDisplayedRecords = []; // السجلات الخام لنفس الصفوف (لبناء التقرير النصي)

const JUZ_NAMES = {
    1: "الجزء الأول", 2: "الجزء الثاني", 3: "الجزء الثالث",
    4: "الجزء الرابع", 5: "الجزء الخامس", 6: "الجزء السادس",
    7: "الجزء السابع", 8: "الجزء الثامن", 9: "الجزء التاسع",
    10: "الجزء العاشر", 11: "الجزء الحادي عشر", 12: "الجزء الثاني عشر",
    13: "الجزء الثالث عشر", 14: "الجزء الرابع عشر", 15: "الجزء الخامس عشر",
    16: "الجزء السادس عشر", 17: "الجزء السابع عشر", 18: "الجزء الثامن عشر",
    19: "الجزء التاسع عشر", 20: "الجزء العشرون", 21: "الجزء الحادي والعشرون",
    22: "الجزء الثاني والعشرون", 23: "الجزء الثالث والعشرون", 24: "الجزء الرابع والعشرون",
    25: "الجزء الخامس والعشرون", 26: "الجزء السادس والعشرون", 27: "الجزء السابع والعشرون",
    28: "الجزء الثامن والعشرون", 29: "الجزء التاسع والعشرون", 30: "الجزء الثلاثون"
};

// شارة حالة المزامنة: مزامَن / بانتظار / خطأ (التفاصيل تظهر عند الضغط/المرور)
function syncStatusBadge(r) {
    if (r.synced) return '<span class="sync-badge sync-ok">✅ مزامَن</span>';
    const err = (extractArabicError(r.syncError) || "").trim();
    if (err) {
        const safe = escapeHtml(err);
        return `<span class="sync-badge sync-err" title="${safe}" data-err="${safe}" ` +
               `onclick="showSyncErrorDetails(this.dataset.err)">⚠️ خطأ</span>`;
    }
    return '<span class="sync-badge sync-wait">⏳ بانتظار</span>';
}

// قيمة صالحة للعرض: null/undefined/"null" تصير فراغاً بدل أن تُطبع حرفياً
function cellValue(v) {
    if (v === null || v === undefined) return "";
    const s = String(v).trim();
    return (s === "null" || s === "undefined" || s === "NaN") ? "" : s;
}

// سبب فشل المزامنة عند الضغط على الشارة
function showSyncErrorDetails(msg) {
    showAlert({
        title: "سبب عدم المزامنة",
        message: msg || "لم يُرجع السيرفر سبباً واضحاً.",
        icon: "⚠️",
    });
}

function displayRecords() {
    const tbody = document.getElementById('logTable');
    tbody.innerHTML = '';

    // تصفير حصيلة العرض، وإلا تراكمت السجلات مع كل استدعاء
    // فتتضاعف في تصدير إكسل وفي المشاركة النصية.
    lastDisplayedData = [];
    lastDisplayedRecords = [];

    const fRange = reportRange();
    const fID   = document.getElementById('filterStudentID').value;

    // أولاً: جلب الطلاب
    db.transaction("students").objectStore("students").getAll().onsuccess = (e) => {
        const studentsMap = {};
        const studentsCircle = {};
        const scopeNo = currentCircleScope();
        e.target.result.forEach(s => {
            const fullName = `${s.fName} ${s.pName} ${s.gName} ${s.lName}`.replace(/\s+/g, ' ').trim();
            studentsMap[s.id] = fullName;
            studentsCircle[s.id] = s.circleNo == null ? null : Number(s.circleNo);
        });

        // ثانياً: جلب بيانات المحفظين
        db.transaction("empdata").objectStore("empdata").getAll().onsuccess = (empEvent) => {
    const teachersMap = {};
    empEvent.target.result.forEach(emp => {
        // 💡 توحيد المفتاح ليكون نصاً نظيفاً لضمان التطابق
        const cleanId = String(emp.idno).trim();
        teachersMap[cleanId] = emp.EMP_NAME;
    });

            // ثالثاً: جلب السجلات
            db.transaction("records").objectStore("records").index("sortOrderIndex").openCursor(null, "next").onsuccess = (recEvent) => {
                const cursor = recEvent.target.result;
                if (cursor) {
                    const r = cursor.value;
                   const studentName = studentsMap[r.student] || r.student || "غير مدخل";
                   const currentTeacherId = String(r.teacher).replace(/[\\"]/g, '').trim();
                   const teacherName = r.teacherName || teachersMap[currentTeacherId] || currentTeacherId;
                    // r.date «YYYY-MM-DD» ⇒ المقارنة النصّية مقارنة تاريخ
                    const rd = String(r.date || '');
                    const matchesDate = (!fRange.from || rd >= fRange.from) &&
                                        (!fRange.to   || rd <= fRange.to);
                    // r.student رقم وليس نصاً — التحويل ضروري وإلا انهار الفلتر
                    const matchesID   = !fID || String(r.student).includes(fID) ||
                                        studentName.indexOf(fID) !== -1;
                    // 🕌 الحلقة الحالية (والمشاركة تتبعها: صورةٌ لحلقتها وحدها)
                    const matchesCircle = scopeNo == null || studentsCircle[r.student] === scopeNo;

                    if (matchesDate && matchesID && matchesCircle) {
                        let fromText = "";
                        let toText   = "";

                        if (ATTENDANCE_ONLY_TYPES.indexOf(Number(r.type)) !== -1) {
                            // حضور/غياب: لا مدى — يبقى العمودان فارغين
                            fromText = "";
                            toText   = "";
                        } else if (r.type == 6 || r.type == 7) {
                            fromText = JUZ_NAMES[r.partFrom] || "";
                            toText   = JUZ_NAMES[r.partTo]   || "";
                        } else {
                            fromText = AYAH_REVERSE[r.fromRange] || r.fromRange || "";
                            toText   = AYAH_REVERSE[r.toRange]   || r.toRange   || "";
                        }

                        const activityName = translateLookup("RECITATION_ATTENDANCE_TYPE", r.type);
                        const ratingName   = translateLookup("ACTIVITY_GRADE", r.rating);
                        const errorText    = !r.synced ? extractArabicError(r.syncError) : "";

                        lastDisplayedData.push({
                            "التاريخ": r.date,
                            "المعلّم": teacherName,
                            "اسم الطالب": studentName,
                            "رقم الطالب": r.student,
                            "النوع": activityName,
                            "من": fromText,
                            "إلى": toText,
                            "عدد الصفحات": cellValue(r.amount),
                            "التقييم": cellValue(ratingName),
                            "الأخطاء": cellValue(r.errors),
                            "العلامة": cellValue(r.mark),
                            "الحالة": r.synced
                                ? "✔ تم الرفع"
                                : "✘ لم يُرفع" + (errorText && errorText.trim() !== "" ? "\n" + errorText : "")
                        });

                        lastDisplayedRecords.push(r);

                        tbody.innerHTML += `
                            <tr>
                                <td class="no-pdf">
                                    <div class="row-actions">
                                        <button class="row-btn row-edit" title="تعديل النشاط" onclick="editRecord(${r.id})"><i class="fas fa-pen"></i></button>
                                        <button class="row-btn row-del" title="حذف النشاط" onclick="deleteRecord(${r.id})"><i class="fas fa-trash"></i></button>
                                    </div>
                                </td>
                                <td class="no-pdf">${syncStatusBadge(r)}</td>
                                <td>${r.date}</td>
                                <td>${teacherName}</td>
                                <td><b>${studentName}</b></td>
                                <td><span class="badge">${activityIconHtml(r.type)} ${activityName}</span></td>
                                <td style="font-size:11px">${fromText}</td>
                                <td style="font-size:11px">${toText}</td>
                                <td style="color:var(--secondary); font-weight:bold">${cellValue(r.amount)}</td>
                                <td>${cellValue(ratingName)}</td>
                                <td>${cellValue(r.mark)}</td>
                                <td class="no-pdf">${cellValue(r.errors)}</td>
                            </tr>`;
                    }
                    cursor.continue();
                }
            };
        };
    };
}


function resetFilters() {
    setReportRange(ymdLocal(new Date()), ymdLocal(new Date()));
    document.getElementById('filterStudentID').value = "";
    displayRecords();
}

function getRecordById(id) {
    return new Promise((resolve) => {
        if (!db) return resolve(null);
        const req = db.transaction("records").objectStore("records").get(Number(id));
        req.onsuccess = () => resolve(req.result || null);
        req.onerror   = () => resolve(null);
    });
}

function deleteRecordLocally(id) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("records", "readwrite");
        tx.objectStore("records").delete(Number(id));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

// حذف النشاط: إن كان مرفوعاً وجب حذفه من السيرفر أولاً، وإلا بقيت نسخة هناك
async function deleteRecord(id) {
    const rec = await getRecordById(id);
    if (!rec) return showAlert("لم يُعثر على السجل");

    const student = _studentsCache.find(s => Number(s.id) === Number(rec.student));
    const name = fullStudentName(student) || `الطالب ${rec.student}`;
    const typeName = activityTypeName(rec.type);

    const onServer = !!rec.synced;

    // 🔑 السيرفر يحذف بـtagno وحده — بلاه يُرفض بـ«ليس من إدخالك»
    if (onServer && !Number(rec.tagNo)) {
        return showAlert({
            title: "اسحب البيانات أوّلًا",
            message: "هذا النشاط لم يصل رقمه من السيرفر بعد.\nاسحب البيانات من الإعدادات ثم احذفه.",
            icon: "⚠️",
        });
    }

    const ok = await showConfirm({
        title: "حذف النشاط",
        message: `${typeName} — ${name}\nبتاريخ ${rec.date}\n\n` +
                 (onServer ? "سيُحذف من السيرفر ومن هذا الجهاز معاً."
                           : "لم يُرفع بعد، فسيُحذف من هذا الجهاز فقط."),
        confirmText: "حذف",
        danger: true,
        icon: "🗑️",
    });
    if (!ok) return;

    if (onServer) {
        if (!navigator.onLine) {
            return showAlert({
                title: "لا يوجد اتصال",
                message: "هذا النشاط مرفوع على السيرفر، ولا يمكن حذفه دون إنترنت.\nحاول بعد عودة الاتصال.",
                icon: "📡",
            });
        }

        const res = await QMC.deleteActivity(rec);
        if (!res.ok) {
            console.error("❌ فشل الحذف من السيرفر:", res.raw);
            return showAlert({
                title: "تعذّر الحذف من السيرفر",
                message: extractArabicError(res.error) || res.error || "خطأ غير معروف",
                icon: "⚠️",
            });
        }
    }

    await deleteRecordLocally(id);
    refreshAll();
    showToast("تم حذف النشاط");
}
// 9. النسخ الاحتياطي
async function exportBackup() {
    const data = { students: await getAll("students"), records: await getAll("records"),settings : await getAll("settings"), teacherID: getCurrentUser() };
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `Backup_${new Date().toLocaleDateString()}.json`; a.click();
}

function getAll(s) { return new Promise(res => { db.transaction(s).objectStore(s).getAll().onsuccess = e => res(e.target.result); }); }

function importBackup(input) {
    const reader = new FileReader();
    reader.onload = e => {
        const d = JSON.parse(e.target.result);
        const tx = db.transaction(["students", "records"], "readwrite");

        if (d.students) {
            d.students.forEach(s => {
                // ✅ تحويل المعرف إلى رقم قبل الحفظ
                if (s.id) {
                    s.id = Number(s.id); 
                }
                tx.objectStore("students").put(s);
            });
        }

        if (d.records) {
            d.records.forEach(r => {
                // ✅ تحويل المعرف ومعرف الطالب المرتبط به إلى أرقام
                if (r.id) r.id = Number(r.id);
                if (r.studentId) r.studentId = Number(r.studentId);
                
                tx.objectStore("records").put(r);
            });
        }

        tx.oncomplete = () => {
            showImportMessage(`✅ تم الاستيراد بنجاح وتحويل البيانات لنوع رقمي`);
            setTimeout(() => location.reload(), 2000);
        };
        // ... باقي الكود (onerror)
    };
    reader.readAsText(input.files[0]);
}

// دالة لعرض الرسالة داخل الصفحة
function showImportMessage(msg, isError=false) {
    let box = document.getElementById("importMessage");
    if(!box) {
        box = document.createElement("div");
        box.id = "importMessage";
        box.style.position = "fixed";
        box.style.bottom = "20px";
        box.style.right = "20px";
        box.style.padding = "15px";
        box.style.borderRadius = "10px";
        box.style.boxShadow = "0 2px 8px rgba(0,0,0,0.2)";
        box.style.zIndex = "2000";
        document.body.appendChild(box);
    }
    box.style.background = isError ? "#f8d7da" : "#d4edda";
    box.style.color = isError ? "#721c24" : "#155724";
    box.innerHTML = msg;
}

async function exportArrayToExcel(data, fileName = "records.xlsx") {
  if (!data || data.length === 0) {
    showAlert("لا توجد بيانات للتصدير");
    return;
  }

  try {
    await loadScriptOnce('xlsx.full.min.js');
  } catch (err) {
    console.error(err);
    return showAlert("تعذّر تحميل مكتبة إكسل — تأكّد من الاتصال ثم أعد المحاولة.");
  }

  // تحويل البيانات إلى ورقة عمل
  const worksheet = XLSX.utils.json_to_sheet(data);

  // إنشاء مصنف جديد وإضافة الورقة
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Records");

  // حفظ الملف
  XLSX.writeFile(workbook, fileName);
}

function exportToExcel() {
    // ✨ تصدير نفس البيانات المعروضة
    exportArrayToExcel(lastDisplayedData,"نشاط التسميع.xlsx");
}

/* =========================================================
   نموذج إضافة/تعديل طالب (نفس فكرة AddStudentScreen في Flutter):
   رقم الهوية ← جلب تلقائي من السجل المدني ← إرسال addNewStudent ←
   السيرفر يُصدر رقم الطالب (studentno) وهو مفتاح التخزين المحلي.
   ========================================================= */

const STUDENT_FORM_FIELDS = ['stuIdNo', 'fName', 'pName', 'gName', 'lName', 'stuMobile', 'stuBirthDate'];
let _lastCivilLookupId = null;

function setStudentStatus(msg, color) {
    const el = document.getElementById('addStudentStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = color || '';
}

// تحويل الأرقام العربية-الهندية (٠١٢…) إلى إنجليزية، لأن لوحة المفاتيح العربية تُدخلها
function toAsciiDigits(text) {
    return String(text == null ? '' : text)
        .replace(/[٠-٩]/g, d => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 48))
        .replace(/[۰-۹]/g, d => String.fromCharCode(d.charCodeAt(0) - 0x06F0 + 48));
}

// حقل أرقام فقط بطول أقصى (مقابل FilteringTextInputFormatter.digitsOnly في Flutter)
function onlyDigits(el, maxLen) {
    if (!el) return;
    let v = toAsciiDigits(el.value).replace(/\D+/g, '');
    if (maxLen) v = v.slice(0, maxLen);
    if (el.value !== v) el.value = v;
}

function clearStudentForm() {
    STUDENT_FORM_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.value = ''; el.readOnly = false; }
    });
    const g = document.getElementById('stuGender');
    if (g) g.value = '';
    const c = document.getElementById('stuCircle');
    if (c) c.value = '';
    setStudentStatus('', '');
    _lastCivilLookupId = null;
}

// 👥 (2026-11-10) الإضافة المتتابعة — نظير add_student_form.dart: بعد الحفظ
//    يبقى النموذج للطالب التالي مع عدّادٍ بمن أُضيف، و«انتهيت» يُغلقه.
let _addedStudents = [];

function _countStudentsAr(n) {
    if (n === 1) return 'طالبٌ واحد';
    if (n === 2) return 'طالبان';
    if (n <= 10) return n + ' طلاب';
    return n + ' طالبًا';
}

function renderAddedStudents() {
    const box = document.getElementById('addStudentDone');
    const n = _addedStudents.length;
    if (box) {
        if (!n) { box.style.display = 'none'; box.innerHTML = ''; }
        else {
            const names = _addedStudents.slice(-3).reverse().join(' · ') + (n > 3 ? ' …' : '');
            box.style.display = 'block';
            box.innerHTML = '<b><i class="fas fa-circle-check"></i> أُضيف ' + _countStudentsAr(n) + '</b>' +
                '<div>' + escapeHtmlLite(names) + '</div>' +
                '<div>أدخل هويّة الطالب التالي، أو اضغط «انتهيت».</div>';
        }
    }
    const sub = document.getElementById('submitStudentBtn');
    if (sub) sub.innerHTML = '<i class="fas fa-check"></i> ' + (n ? 'حفظ الطالب التالي' : 'حفظ الطالب');
    const cancel = document.getElementById('cancelStudentBtn');
    if (cancel) cancel.textContent = n ? 'انتهيت — أُضيف ' + _countStudentsAr(n) : 'إلغاء';
}

function escapeHtmlLite(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** circleNo: الحلقة مختارةً مسبقًا (من دعوة الحلقة الفارغة في الرئيسية) */
async function openAddStudentForm(circleNo) {
    clearStudentForm();
    _addedStudents = [];
    renderAddedStudents();
    const t = document.getElementById('addStudentTitle');
    if (t) t.textContent = 'إضافة طالب جديد';
    const note = document.getElementById('addStudentNote');
    if (note) note.style.display = 'block';

    const card = document.getElementById('addStudentCard');
    if (card) card.style.display = 'block';

    await populateCircleSelect(circleNo);

    const idEl = document.getElementById('stuIdNo');
    if (idEl) idEl.focus();
    if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeAddStudentForm() {
    const card = document.getElementById('addStudentCard');
    if (card) card.style.display = 'none';
    clearStudentForm();
    if (_addedStudents.length) {
        _addedStudents = [];
        renderAddedStudents();
        // أُضيف طالب ⇒ لم تعد الحلقة فارغة: تُحدَّث الرئيسية
        if (window.QmcWelcome && QmcWelcome.studentsAdded) QmcWelcome.studentsAdded();
    }
}

/** مقيَّدٌ في حلقةٍ أخرى ⇒ لمعلّم الحلقة رسالةٌ وحدها «راجع الإدارة» (قرار
 *  المستخدم 2026-11-10)، ومن يدير الحلقات يبقى له نصّ السيرفر «انقله…». */
function enrolledElsewhereMsg(msg) {
    const head = 'مقيَّدٌ في حلقة:';
    const i = String(msg || '').indexOf(head);
    if (i < 0) return false;
    const caps = (USER_ACCESS && Array.isArray(USER_ACCESS.capabilities))
        ? USER_ACCESS.capabilities.map(x => String(x).toUpperCase()) : [];
    if (caps.indexOf('CIRCLES_MANAGE') !== -1) return false;
    let where = msg.substring(i + head.length).trim();
    const cut = where.lastIndexOf(' — انقله');
    if (cut > 0) where = where.substring(0, cut).trim();
    const o = document.createElement('div');
    o.className = 'modal-overlay';
    o.style.display = 'flex';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.innerHTML = '<div class="modal-box" style="text-align:start">' +
        '<h4 class="modal-title"><i class="fas fa-circle-info" style="color:#92400E"></i> هذا الطالب مسجَّلٌ في حلقةٍ أخرى</h4>' +
        '<p style="line-height:1.8">' + (where ? 'مسجَّلٌ في «' + escapeHtmlLite(where) + '».<br>' : '') +
        'الطالب لا يُسجَّل في حلقتين — راجع إدارة المركز بهذا الخصوص.</p>' +
        '<div class="modal-actions"><button type="button" class="modal-btn modal-confirm" data-close>حسنًا</button></div></div>';
    o.addEventListener('click', ev => { if (ev.target === o || ev.target.closest('[data-close]')) o.remove(); });
    document.body.appendChild(o);
    setStudentStatus('', '');
    return true;
}

function toggleAddStudentForm() {
    const card = document.getElementById('addStudentCard');
    if (!card) return;
    if (card.style.display === 'none' || !card.style.display) openAddStudentForm();
    else closeAddStudentForm();
}

// عند الخروج من حقل الهوية: تفريغ الحقول ثم الجلب من السجل المدني (كما في Flutter)
async function onStudentIdBlur() {
    const el = document.getElementById('stuIdNo');
    if (!el) return;

    const id = String(el.value || '').trim();
    if (!/^\d{9}$/.test(id)) return;   // ناقص → تجاهل
    if (id === _lastCivilLookupId) return; // لم يتغيّر → لا تفريغ ولا جلب
    _lastCivilLookupId = id;

    ['fName', 'pName', 'gName', 'lName', 'stuBirthDate'].forEach(k => {
        const e = document.getElementById(k);
        if (e) e.value = '';
    });
    const g = document.getElementById('stuGender');
    if (g) g.value = '';

    if (!navigator.onLine) {
        return setStudentStatus('⚠️ لا يوجد اتصال — أكمل البيانات يدوياً.', '#e67e22');
    }

    setStudentStatus('🔄 جارٍ الجلب من السجل المدني…', 'var(--primary)');

    try {
        const data = await QMC.lookupCivilRecord(id);
        if (!data) {
            return setStudentStatus('لا توجد بيانات لهذا الرقم في السجل المدني — أكمل يدوياً.', '#5f6368');
        }

        const setVal = (elId, value) => {
            const e = document.getElementById(elId);
            if (e) e.value = value || '';
        };
        setVal('fName', data.first_name);
        setVal('pName', data.father_name);
        setVal('gName', data.gfather_name);
        setVal('lName', data.family_name);

        if (data.gender === 'M' || data.gender === 'F') {
            if (g) g.value = data.gender;
        }
        if (data.birth_date) {
            setVal('stuBirthDate', String(data.birth_date).split('T')[0]);
        }

        setStudentStatus('✅ تم جلب البيانات من السجل المدني.', '#27ae60');
    } catch (err) {
        console.warn('تعذّر الجلب من السجل المدني:', err);
        setStudentStatus('تعذّر الجلب من السجل المدني — أكمل البيانات يدوياً.', '#5f6368');
    }
}

// سجل الموظف الحالي من مخزن empdata
function getEmpRecord() {
    return new Promise((resolve) => {
        if (!db) return resolve(null);
        try {
            const req = db.transaction("empdata").objectStore("empdata").get(getCurrentUser());
            req.onsuccess = () => resolve(req.result || null);
            req.onerror   = () => resolve(null);
        } catch (_) {
            resolve(null);
        }
    });
}

// رقم حلقة المسمّع من empdata — يُستخدم كاحتياط فقط إن لم تُجلب قائمة الحلقات
async function getCurrentCircleNo() {
    const emp = await getEmpRecord();
    return emp ? Number(emp.CIRCLE_NO) : null;
}

// حلقات المستخدم المخزّنة محلياً
function getCirclesFromDb() {
    return new Promise((resolve) => {
        if (!db || !db.objectStoreNames.contains("circles")) return resolve([]);
        try {
            const req = db.transaction("circles").objectStore("circles").getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror   = () => resolve([]);
        } catch (_) {
            resolve([]);
        }
    });
}

// جلب حلقات المستخدم من السيرفر وتخزينها (نفس فكرة UserCirclesService في Flutter)
async function fetchAndStoreCircles() {
    const user = getCurrentUser();
    if (!user || !db || !navigator.onLine) return [];

    try {
        const items = await QMC.getUserCircles(user);

        /* ⚠️⚠️ **القائمة الفارغة تُكتب ولا يُخرَج قبلها.** كان هنا خروجٌ
           مبكّر عند `!items.length` — فلم يصل التنفيذ إلى `store.clear()`
           أبداً في الحالة الوحيدة التي يلزم فيها المحو: من رُفع اسمه من
           حلقاته يبقى المخزون المحلّي على حاله، فتظهر له الحلقة وطلابها
           إلى الأبد ومعها شارة «محفّظ أساسي» — وهي بيانات لم يعد يملكها.
           و`getUserCircles` ترمي عند أيّ عطبٍ أو جسمٍ غير مفهوم، فوصولُ
           مصفوفةٍ فارغة إلى هنا **جوابٌ من السيرفر** لا إخفاق. */
        if (!items.length) {
            console.warn("⚠️ لم تُرجع الخدمة أي حلقة لهذا المستخدم — يُمحى المخزون");
        }

        await new Promise((resolve, reject) => {
            const tx = db.transaction("circles", "readwrite");
            const store = tx.objectStore("circles");
            store.clear();
            items.forEach(it => store.put({
                circleNo  : Number(it.circle_no),
                circleName: it.circle_name || '',
                centerNo  : (it.center_no != null) ? Number(it.center_no) : null,
                centerName: it.center_name || '',
                empRole   : (it.emp_role != null) ? String(it.emp_role) : '',
                // (11-19) M | F | B — لصياغة الفعل بجنس الطالب («سمّعت»، «غابت»)
                gender    : String(it.gender || '').trim().toUpperCase(),
            }));
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });

        console.log(`✅ تم تخزين ${items.length} حلقة`);
        // علامةُ «جرت مزامنة لهذا المستخدم» — عليها تقوم التصفية حين تعود
        // القائمة فارغة (راجع circleRoleRestrictionActive). وتُربط بالمستخدم
        // كي لا ترث حسابٌ آخر على نفس الجهاز مزامنةَ من قبله.
        try { localStorage.setItem('circles_synced_user', user); } catch (_) {}

        // الأدوار وصلت ⇒ أعِد تصفية الطلبة ورسم القوائم
        _circlesCache = await getCirclesFromDb();
        renderCirclesList();
        renderCircleScopeBars();
        renderStudentCards();
        return items;
    } catch (err) {
        console.warn("تعذّر جلب حلقات المستخدم:", err);
        return [];
    }
}

// تعبئة قائمة الحلقات في نموذج الطالب
async function populateCircleSelect(selectedNo) {
    const sel = document.getElementById('stuCircle');
    if (!sel) return;

    const circles = await getCirclesFromDb();
    sel.innerHTML = '<option value="">-- اختر الحلقة --</option>';

    circles
        .sort((a, b) => Number(a.circleNo) - Number(b.circleNo))
        .forEach(c => {
            const o = document.createElement('option');
            o.value = c.circleNo;
            o.textContent = c.circleName || ('حلقة ' + c.circleNo);
            sel.appendChild(o);
        });

    // احتياط: لم تُجلب الحلقات بعد → استخدم حلقة المسمّع من empdata
    if (!circles.length) {
        const emp = await getEmpRecord();
        if (emp && emp.CIRCLE_NO) {
            const o = document.createElement('option');
            o.value = Number(emp.CIRCLE_NO);
            o.textContent = emp.CIRCLE_NAME || ('حلقة ' + emp.CIRCLE_NO);
            sel.appendChild(o);
        }
    }

    if (selectedNo !== undefined && selectedNo !== null && selectedNo !== '') {
        sel.value = String(selectedNo);
    } else if (sel.options.length === 2) {
        sel.selectedIndex = 1;   // حلقة واحدة فقط → اخترها تلقائياً
    }
}

// يقرأ ويتحقق من حقول النموذج؛ يُرجع الكائن أو null مع رسالة خطأ
function readStudentForm(requireAll) {
    const val = id => String((document.getElementById(id) || {}).value || '').trim();

    const idNo   = val('stuIdNo');
    const fName  = val('fName');
    const pName  = val('pName');
    const gName  = val('gName');
    const lName  = val('lName');
    const gender = val('stuGender');
    const mobile = val('stuMobile');
    const birthDate = val('stuBirthDate');
    const circleNo = val('stuCircle');

    const idCheck = checkIDNumber(idNo);
    if (idCheck !== "Y") {
        setStudentStatus("❌ " + idCheck, '#c0392b');
        return null;
    }

    if (!fName || !pName || !gName || !lName) {
        setStudentStatus("❌ يجب إدخال الاسم رباعياً (الأول، الأب، الجد، العائلة)", '#c0392b');
        return null;
    }

    if (requireAll) {
        if (!gender) {
            setStudentStatus("❌ يجب اختيار الجنس", '#c0392b');
            return null;
        }
        if (!/^\d{9,10}$/.test(mobile)) {
            setStudentStatus("❌ رقم الجوال يجب أن يكون 9 أو 10 أرقام", '#c0392b');
            return null;
        }
        if (!circleNo) {
            setStudentStatus("❌ يجب اختيار الحلقة", '#c0392b');
            return null;
        }
    }

    if (birthDate && birthDate > ymdLocal(new Date())) {
        setStudentStatus("❌ تاريخ الميلاد لا يكون في المستقبل", '#c0392b');
        return null;
    }

    return {
        idNo, fName, pName, gName, lName, gender, mobile, birthDate,
        circleNo: circleNo ? Number(circleNo) : null,
    };
}

// بيانات الطالب مصدرها السيرفر — لا تعديل محلي، الإضافة فقط
function submitStudentForm() {
    return addNewStudentOnline();
}

// إضافة طالب جديد: السيرفر يُصدر رقم الطالب ثم نحفظه محلياً بذلك الرقم
async function addNewStudentOnline() {
    const form = readStudentForm(true);
    if (!form) return;

    if (!navigator.onLine) {
        return setStudentStatus('❌ إضافة طالب جديد تتطلب اتصالاً بالإنترنت، لأن السيرفر هو من يُصدر رقم الطالب.', '#c0392b');
    }

    const btn = document.getElementById('submitStudentBtn');
    if (btn) btn.disabled = true;
    setStudentStatus('🔄 جارٍ إضافة الطالب على السيرفر…', 'var(--primary)');

    try {
        // الحلقة المختارة من القائمة؛ وإن غابت القائمة نرجع لحلقة المسمّع من empdata
        const circleNo = form.circleNo || await getCurrentCircleNo();

        // ✅ (2026-11-10) org/student/save كأندرويد (QMC_ORG_PKG.student_save_json):
        //    هويّة من يضيف من التوكن لا من الجسم، وقيدٌ واحد للطالب في المؤسسة،
        //    وسقف المعتمدين. كان addNewStudent القديم يُصدّق USER_ID_NO_IN.
        const r = await QMC.apiFetch('org/student/save', {
            method: 'POST',
            timeoutMs: 30000,
            body: {
                student_no  : null,
                circle_no   : Number(circleNo),
                nat_iso     : 'PS',
                id_no       : form.idNo,
                first_name  : form.fName,
                father_name : form.pName,
                gfather_name: form.gName,
                family_name : form.lName,
                gender      : form.gender,
                birth_date  : form.birthDate || null,   // <input type=date> ⇒ YYYY-MM-DD
                mobile      : form.mobile,
                status      : '1',
            },
        });
        const d = await r.json().catch(() => null);
        if (!d || d.status !== 'success') {
            throw new Error((d && d.message) || (r.status === 404
                ? 'الخدمة لم تُفعَّل على الخادم بعد' : 'تعذّر إضافة الطالب (رمز ' + r.status + ')'));
        }
        const studentNo = Number(d.student_no || d.studentno);
        if (!studentNo) throw new Error('لم يُستلم رقم الطالب من السيرفر');

        const student = {
            id       : studentNo,     // المفتاح = رقم الطالب من السيرفر
            idNo     : form.idNo,
            fName    : form.fName,
            pName    : form.pName,
            gName    : form.gName,
            lName    : form.lName,
            gender   : form.gender,
            mobile   : form.mobile,
            birthDate: form.birthDate,
            circleNo : circleNo,
        };

        db.transaction("students", "readwrite").objectStore("students").put(student).onsuccess = () => {
            refreshAll();
            // رسالة السيرفر تقول «إضافيًّا» متى اكتمل معتمدو الحلقة
            showToast('✅ ' + (d.message || 'أُضيف الطالب') + ` — رقمه ${studentNo}`);
            // يبقى النموذج للطالب التالي: الحلقة كما هي والحقول فارغة
            _addedStudents.push([form.fName, form.lName].filter(Boolean).join(' ') || 'طالب');
            STUDENT_FORM_FIELDS.forEach(id => {
                const el = document.getElementById(id);
                if (el) { el.value = ''; el.readOnly = false; }
            });
            const g = document.getElementById('stuGender');
            if (g) g.value = '';
            _lastCivilLookupId = null;
            setStudentStatus('', '');
            renderAddedStudents();
            const idEl = document.getElementById('stuIdNo');
            if (idEl) idEl.focus();
        };
    } catch (err) {
        console.error("❌ تعذّر إضافة الطالب:", err);
        const m = err && err.name === 'AbortError' ? 'انتهت المهلة — أعد المحاولة'
            : (err && err.message) || 'تعذّر إضافة الطالب';
        if (!enrolledElsewhereMsg(m)) setStudentStatus('❌ ' + m, '#c0392b');
    } finally {
        if (btn) btn.disabled = false;
    }
}


function checkIDNumber(id) {
    const idStr = id.toString();

    // يجب أن يكون 9 خانات
    if (idStr.length !== 9) {
        return "رقم الهوية يجب أن يتكون من 9 خانات";
    }

    let sum = 0;
    for (let i = 0; i < 8; i++) {
        let digit = parseInt(idStr[i], 10);
        if ((i + 1) % 2 === 0) {
            let doubled = digit * 2;
            sum += Math.floor(doubled / 10) + (doubled % 10);
        } else {
            sum += digit;
        }
    }

    let checkDigit = (10 - (sum % 10)) % 10;
    if (parseInt(idStr[8], 10) !== checkDigit) {
        return "تأكد من رقم الهوية المدخل";
    }

    return "Y";
}


function formatAyah(id) {
    return AYAH_REVERSE[id] || id;
}

/* 🧠 (2026-11-17) الآية المكتوبة تُفهم ولا يُطلب اختيارها من القائمة —
   معلّمٌ كتب «الممتحنة 12» و«الممتحنة 13» فرُفض الحفظ بـ«يجب اختيار آيات
   صحيحة من القائمة»: كان الحقل لا يقبل إلا نصّ القائمة حرفًا بحرف
   («سورة الممتحنة آية 12 ص 550 ج 28»). الآن:
     · اسم السورة (أو بعضه) والرقم بأيّ ترتيب يُعرف، والرقم وحده من السورة
       المختارة أعلاه، وإلا من سورة الحقل الآخر («إلى: 13» بعد «من: الممتحنة 12»).
     · عند مغادرة الحقل يُكتب النصّ كاملًا فيرى المعلّم ما فُهم، أو سطرٌ تحته
       يقول ما الناقص (رقم الآية، رقمٌ أكبر من آيات السورة…).
     · عند الحفظ: أكثر من آيةٍ تطابق ⇒ «أيّها تقصد؟» بأزرارها، لا رفض. */
const AYAH_FIELDS = {
    rangeFrom: { text: 'rangeFromText', other: 'rangeTo',   label: 'الآية من'  },
    rangeTo:   { text: 'rangeToText',   other: 'rangeFrom', label: 'الآية إلى' },
};

function ayahById(id) {
    id = Number(id);
    if (!id || typeof QURAN_DATA === 'undefined') return null;
    const g = QURAN_DATA[id];
    if (g && g.id === id) return g;
    return QURAN_DATA.find(i => i.id === id) || null;
}

// ⇒ { id, reason: '' | 'empty' | 'noNum' | 'none' | 'many', candidates, more, surah }
function resolveAyahText(raw, hiddenID) {
    const val = String(raw || '').trim();
    const out = (o) => Object.assign({ id: 0, reason: '', candidates: [], more: false, surah: null }, o);
    if (!val) return out({ reason: 'empty' });

    const exact = window.AYAH_BY_LABEL && window.AYAH_BY_LABEL[val];
    if (exact) return out({ id: exact });
    if (typeof QURAN_DATA === 'undefined') return out({ reason: 'none' });

    const q = parseAyahQuery(val);
    const knownSurah = () => q.words.length > 0 && searchAyat(q.words.join(' '), null).length > 0;
    if (q.num === null) return out({ reason: knownSurah() ? 'noNum' : 'none' });

    // الرقم وحده: سورة القائمة أعلاه، وإلا سورة الحقل الآخر
    let scope = window.CURRENT_SURAH || null;
    if (!q.words.length && !scope) {
        const f = AYAH_FIELDS[hiddenID];
        const otherEl = f ? document.getElementById(f.other) : null;
        const other = otherEl ? ayahById(otherEl.value) : null;
        if (other) scope = other.s;
    }
    // رقمٌ بلا سورةٍ يُعرف منها ⇒ آيةٌ بهذا الرقم في كل سورة: لا اختيار يُعرض
    if (!q.words.length && !scope && q.page === null && q.juz === null) return out({ reason: 'noSurah' });

    let res = searchAyat(val, scope);
    // سورةٌ مكتوبة غير المختارة أعلاه ⇒ المكتوب أولى
    if (!res.length && scope && q.words.length) res = searchAyat(val, null);

    if (res.length === 1) return out({ id: res[0].id });
    if (res.length > 1)   return out({ reason: 'many', candidates: res.slice(0, 8), more: res.length > 8 });

    // لا شيء: سورةٌ معروفة ورقمٌ أكبر من آياتها؟
    let surah = null;
    if (q.words.length) {
        const ss = Array.from(new Set(searchAyat(q.words.join(' '), null).map(i => i.s)));
        if (ss.length === 1 && window.SURAH_BY_NUM) surah = window.SURAH_BY_NUM[ss[0]];
    }
    return out({ reason: 'none', surah: surah });
}

function ayahProblemText(r, raw, label) {
    const v = String(raw || '').trim();
    if (r.reason === 'empty') return `اكتب «${label}»: اسم السورة ثم رقم الآية، مثل «البقرة 25» — أو حدّدها «من المصحف».`;
    if (r.reason === 'noNum') return `ينقص رقم الآية: اكتبه بعد اسم السورة، مثل «${v} 12».`;
    if (r.reason === 'noSurah') return `آية ${v} من أيّ سورة؟ اكتب اسم السورة معها، مثل «البقرة ${v}» — أو اختر السورة أعلاه.`;
    if (r.reason === 'many')  return `«${v}» تطابق أكثر من آية — اكتب اسم السورة مع الرقم، أو اختر من القائمة.`;
    if (r.surah) {
        const count = (ayahById(r.surah.lastId) || {}).a || (r.surah.lastId - r.surah.firstId + 1);
        return `سورة ${r.surah.name} آياتها ${count} — راجع رقم الآية.`;
    }
    return `لم أتعرّف على «${v}» — اكتب اسم السورة ثم رقم الآية، مثل «البقرة 25».`;
}

// سطرٌ صغير تحت الحقل يقول ما الناقص (null يُخفيه)
function setAyahHint(hiddenID, r) {
    const f = AYAH_FIELDS[hiddenID];
    const t = f && document.getElementById(f.text);
    if (!t) return;
    const wrap = t.closest('.input-with-clear') || t.parentElement;
    let hint = document.getElementById(hiddenID + 'Hint');
    if (!r) { if (hint) hint.style.display = 'none'; return; }
    if (!hint) {
        hint = document.createElement('div');
        hint.id = hiddenID + 'Hint';
        hint.className = 'ayah-hint';
        hint.style.cssText = 'font-size:.85em;color:#a15c00;margin-top:5px;line-height:1.5';
        wrap.insertAdjacentElement('afterend', hint);
    }
    hint.textContent = '⚠️ ' + ayahProblemText(r, t.value, f.label);
    hint.style.display = '';
}

// أثناء الكتابة: يُحدَّث الرقم المخفيّ بصمت (التنبيه عند مغادرة الحقل)
function syncAyahID(textInput, hiddenID) {
    const hidden = document.getElementById(hiddenID);
    if (!hidden) return;
    const r = resolveAyahText(textInput.value, hiddenID);
    hidden.value = r.id || '';
    setAyahHint(hiddenID, null);
}

// عند مغادرة الحقل أو الاختيار من القائمة: النصّ كاملًا أو سطر ما الناقص
function finalizeAyahField(textInput, hiddenID) {
    const hidden = document.getElementById(hiddenID);
    if (!hidden) return;
    const r = resolveAyahText(textInput.value, hiddenID);
    hidden.value = r.id || '';
    if (!r.id) {
        setAyahHint(hiddenID, r.reason === 'empty' ? null : r);
        return;
    }
    const label = AYAH_REVERSE[r.id];
    if (label && textInput.value !== label) textInput.value = label;
    setAyahHint(hiddenID, null);
    // الحقل الآخر رقمٌ وحده كان ينتظر هذه السورة
    const f = AYAH_FIELDS[hiddenID];
    const ot = document.getElementById(AYAH_FIELDS[f.other].text);
    const oh = document.getElementById(f.other);
    if (ot && oh && ot.value.trim() && !oh.value) finalizeAyahField(ot, f.other);
}

// «أيّها تقصد؟» — يُرجع رقم الآية أو null
function pickAyahCandidate(label, raw, candidates, more) {
    return new Promise(resolve => {
        let ov = document.getElementById('ayahPickModal');
        if (!ov) {
            ov = document.createElement('div');
            ov.id = 'ayahPickModal';
            ov.className = 'modal-overlay';
            ov.setAttribute('role', 'dialog');
            ov.setAttribute('aria-modal', 'true');
            document.body.appendChild(ov);
        }
        const done = (id) => { ov.style.display = 'none'; ov.onclick = null; resolve(id || null); };
        ov.innerHTML = `
            <div class="modal-box">
                <div class="modal-icon">📖</div>
                <h4 class="modal-title">«${escapeHtml(label)}»: أيّ آيةٍ تقصد؟</h4>
                <div class="modal-message">كتبتَ «${escapeHtml(String(raw).trim())}»${more ? ' — وهذه أوّل المطابقات؛ اكتب اسم السورة لتضييقها' : ''}</div>
                <div class="ayah-pick-list" style="display:flex;flex-direction:column;gap:8px;max-height:50vh;overflow-y:auto;margin:10px 0">
                    ${candidates.map(c => `<button type="button" class="modal-btn modal-cancel" data-id="${c.id}" style="width:100%;text-align:right">${escapeHtml(c.l)}</button>`).join('')}
                </div>
                <div class="modal-actions">
                    <button type="button" class="modal-btn modal-cancel" data-id="">رجوع للتعديل</button>
                </div>
            </div>`;
        ov.onclick = (e) => {
            if (e.target === ov) return done(null);
            const b = e.target.closest && e.target.closest('button[data-id]');
            if (b) done(Number(b.dataset.id) || null);
        };
        ov.style.display = 'flex';
    });
}

// قبل الحفظ: يُفهم الحقلان، ويُسأل عند الالتباس، ويُشار إلى الحقل الناقص
async function ensureAyahFields() {
    for (const hid of ['rangeFrom', 'rangeTo']) {
        const f = AYAH_FIELDS[hid];
        const t = document.getElementById(f.text);
        const h = document.getElementById(hid);
        if (!t || !h) continue;

        let r = resolveAyahText(t.value, hid);
        if (!r.id && r.reason === 'many') {
            const id = await pickAyahCandidate(f.label, t.value, r.candidates, r.more);
            if (!id) { t.focus(); return false; }
            r = { id: id };
        }
        if (!r.id) {
            setAyahHint(hid, r);
            await showAlert({ title: 'حقل «' + f.label + '»', icon: '📖', message: ayahProblemText(r, t.value, f.label) });
            t.focus();
            return false;
        }
        h.value = r.id;
        if (AYAH_REVERSE[r.id]) t.value = AYAH_REVERSE[r.id];
        setAyahHint(hid, null);
    }
    return true;
}

/**
 * دالة لاستخراج النص العربي من رسالة الخطأ
 * إذا وُجد نص عربي تُرجعه، وإذا لم يوجد تُرجع النص كامل كما هو
 */
function extractArabicError(errorObj) {
  console.log("Input to function:", errorObj);  
  if (!errorObj) return "";
  
  // استخراج النص الأساسي سواء كان الكائن مباشرة أو حقلاً بداخله
  let textToSearch = "";
  if (typeof errorObj === "object") {
    textToSearch = errorObj.cause || errorObj.message || JSON.stringify(errorObj);
  } else {
    textToSearch = errorObj;
  }

  // 1. البحث عن نص عربي (الأولوية للعربي)
  // 🔢 (2026-11-13) الجملة تبدأ بحرفٍ عربيّ وتمتدّ معها الأرقام والترقيم:
  //    كان النمط يحذف كل ما ليس حرفًا عربيًّا، فتسقط من رسالة السيرفر
  //    «ناجح بمعدّل 88 (2024-01-01)، في «…»» الأرقامُ والأقواس. واللاتينيّ
  //    (ORA- وأسماء الأعمدة) يقطع الجملة كما كان.
  const arabicMatches = textToSearch.match(/[\u0600-\u06FF][\u0600-\u06FF\s0-9\u0660-\u0669،؟!ـ«»().:\/\u2013-]*/g);
  if (arabicMatches) {
    const cleanedArabic = arabicMatches.join(" ").replace(/[\s(«\u2013:\/-]+$/, '').trim();
    if (cleanedArabic.length > 5) return cleanedArabic; // إرجاعه إذا كان نصاً معتبراً
  }

  // 2. البحث عن أخطاء ORA (بما في ذلك الأخطاء المتداخلة)
  const oracleMatches = textToSearch.match(/ORA-\d{5}:?[^\n]*/g);
  if (oracleMatches) {
    // استخدام Set لإزالة التكرار (مثل ORA-20001 المتكررة)
    return [...new Set(oracleMatches)].join("\n").trim();
  }

  return textToSearch.substring(0, 200); // إرجاع أول جزء من النص إذا لم يطابق ما سبق
}

function convertStringIDsToNumbers() {
    const tx = db.transaction("students", "readwrite");
    const store = tx.objectStore("students");

    const request = store.openCursor();
    request.onsuccess = (event) => {
        const cursor = event.target.result;
        if (cursor) {
            const student = cursor.value;
            if (typeof student.id === "string") {
                // تحويل الهوية من نص إلى رقم
                const newID = parseInt(student.id, 10);

                // حذف السجل القديم
                store.delete(student.id);

                // حفظ نسخة جديدة بنفس البيانات لكن بالرقم
                const newStudent = Object.assign({}, student, { id: newID });
                store.put(newStudent);
            }
            cursor.continue();
        }
    };

    tx.oncomplete = () => {
        refreshAll();
        showToast("✅ تم تحويل جميع الهويات النصية إلى أرقام بنجاح");
    };
}

// تعبئة قائمة من الثوابت المحمّلة (بلا شبكة — المصدر LOOKUPS في الذاكرة)
function populateSelectFromLookups(selectId, meaningCode) {
    const select = document.getElementById(selectId);
    if (!select) return;

    const items = LOOKUPS[meaningCode] || [];
    if (!items.length) return;               // لم تُحمّل بعد؛ ستُستدعى ثانيةً

    const previous = select.value;
    select.innerHTML = "";

    // «نشاط غير مدخل» (99) لا يُختار — يحسبه السيرفر لليوم الفارغ ويُعرض اسمه في
    // التقارير وحدها (والثوابت تبقى كاملة لـ translateLookup). Flutter يستثنيه كذلك.
    const hidden = (selectId === "activityType") ? ["99"] : [];

    items.forEach(item => {
        if (hidden.indexOf(String(item.value)) !== -1) return;
        const option = document.createElement("option");
        option.value = item.value;
        option.textContent = item.name;
        select.appendChild(option);
        // 🔁 «مراجعة ثانية» بعد «مراجعة» مباشرةً (نوعٌ محلّيّ — refreshSecondReviewCard)
        if (selectId === "activityType" && String(item.value) === "2") {
            const second = document.createElement("option");
            second.value = String(SECOND_REVIEW_TYPE);
            second.textContent = SECOND_REVIEW_NAME;
            select.appendChild(second);
        }
    });

    // حافظ على الاختيار السابق إن بقي موجوداً
    if (previous && (items.some(i => i.value === String(previous))
                     || (selectId === "activityType" && String(previous) === String(SECOND_REVIEW_TYPE)))) {
        select.value = previous;
    }
}

// ينفّذ worker على العناصر بسقف تزامن — بديل Promise.all(items.map(...))
function runLimited(items, limit, worker) {
  let i = 0;
  const next = () => (i < items.length)
    ? Promise.resolve().then(() => worker(items[i++])).then(next, next)
    : null;
  const runners = [];
  for (let k = 0; k < Math.min(limit, items.length); k++) runners.push(next());
  return Promise.all(runners);
}

function syncRecordsFromPage() {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject("⚠️ قاعدة البيانات غير مهيأة بعد");
      return;
    }

    // 1. جلب الـ Device ID من مخزن الإعدادات أولاً
    const settingsTx = db.transaction("settings", "readonly");
    const settingsStore = settingsTx.objectStore("settings");
    const getSettings = settingsStore.getAll(); // جلب كائن الإعدادات

    getSettings.onsuccess = () => {
      const settings = getSettings.result[0]; // نأخذ أول سجل إعدادات
      const currentDeviceId = settings ? settings.device_id : localStorage.getItem("device_id");

      if (!currentDeviceId) {
        showAlert("❌ خطأ: لم يتم العثور على معرف الجهاز");
        showSyncMessage("❌ خطأ: لم يتم العثور على معرف الجهاز");
        reject("Device ID missing");
        return;
      }

      // 2. جلب السجلات غير المزامنة
      const tx = db.transaction("records", "readonly");
      const store = tx.objectStore("records");
      const getAll = store.getAll();

      getAll.onsuccess = () => {
        const unsynced = getAll.result.filter(r => !r.synced);
        console.log("📦 عدد السجلات غير المزامنة:", unsynced.length);

        if (unsynced.length === 0) {
          showSyncMessage("✅ لا توجد سجلات تحتاج مزامنة");
          displayRecords();
          resolve();
          return;
        }

        let okCount = 0, failCount = 0, netCount = 0;

        // ⚠️ (2026-11-14) أربعةٌ معًا لا الكلّ دفعةً: يومٌ بلا شبكة كان يفتح عشرات
        //    الجلسات على ORDS في لحظةٍ واحدة
        runLimited(unsynced, 4, record =>
            // ✅ saveActivity: النجاح يتطلّب status = success من السيرفر
            QMC.saveActivity(record)
            .then(result => {
              record.synced   = result.ok;
              record.syncError = result.ok ? null : (result.error || "رفض السيرفر السجل دون رسالة");

              if (result.ok) {
                okCount++;
                // السيرفر يُصدر tagno (مفتاح السجل عنده) ويحسب عدد الصفحات
                if (result.tagNo != null) record.tagNo = result.tagNo;
                if (result.numPages != null) record.amount = result.numPages;
              } else {
                failCount++;
                console.warn("❌ رفض السيرفر السجل:", record.student, result.error, result.raw);
              }

              const txUpdate = db.transaction("records", "readwrite");
              txUpdate.objectStore("records").put(record);
            })
            .catch(err => {
              // 🌐 (2026-11-18) الشبكة لا السيرفر: لا خطأ أحمر كأنه رُفض — يبقى
              //    «لم يُرفع» ويُعاد وحده (retryPendingUploads)
              record.synced = false;
              record.syncError = "";
              netCount++;
              const txUpdate = db.transaction("records", "readwrite");
              txUpdate.objectStore("records").put(record);
            })
        )
        .then(() => {
          // رسالة صادقة: لا نقول "تمت" ما لم تُقبل فعلاً
          if (netCount > 0 && failCount === 0) {
            showSyncMessage(okCount > 0
              ? `📶 رُفع ${okCount} والشبكة ضعيفة — بقي ${netCount}، يُرفع وحده عند تحسّنها`
              : `📶 الشبكة ضعيفة أو منقطعة — بقي ${netCount}، يُرفع وحده عند تحسّنها`);
          } else if (failCount === 0) {
            showSyncMessage(`✅ تم رفع ${okCount} سجل بنجاح`);
          } else if (okCount === 0) {
            showSyncMessage(`❌ رفض السيرفر كل السجلات (${failCount}) — راجع عمود حالة المزامنة`);
          } else {
            showSyncMessage(`⚠️ تم رفع ${okCount} سجل، ورُفض ${failCount} — راجع عمود حالة المزامنة`);
          }
          displayRecords();
          resolve();
        })
        .catch(reject);
      };
    };
  });
}

// حاوية رسائل المزامنة: شاشة الإعدادات إن كانت مفتوحة، وإلا شاشة السجلات
function getSyncMessageContainer() {
  const settingsTab = document.getElementById("settingsTab");
  if (settingsTab && settingsTab.classList.contains("active")) {
    return document.getElementById("settingsSyncStatus") ||
           document.getElementById("syncBtnContainer");
  }
  return document.getElementById("syncBtnContainer");
}

// دالة لعرض رسالة في الصفحة
function showSyncMessage(msg) {
  const container = getSyncMessageContainer();
  if (!container) return;
  // اللون يتبع مضمون الرسالة — الأخضر الدائم كان يُخفي الفشل
  const isError = msg.indexOf("❌") !== -1;
  const isWarn  = msg.indexOf("⚠️") !== -1;

  const alertBox = document.createElement("div");
  alertBox.textContent = msg;
  alertBox.style.background = isError ? "#f8d7da" : (isWarn ? "#fff3cd" : "#d4edda");
  alertBox.style.color      = isError ? "#721c24" : (isWarn ? "#856404" : "#155724");
  alertBox.style.border     = "1px solid " + (isError ? "#f5c6cb" : (isWarn ? "#ffeeba" : "#c3e6cb"));
  alertBox.style.padding = "10px";
  alertBox.style.marginTop = "10px";
  alertBox.style.borderRadius = "5px";

  container.appendChild(alertBox);

  setTimeout(() => alertBox.remove(), isError || isWarn ? 12000 : 5000);
}

function bindClick(id, handler) {
  const el = document.getElementById(id);
  if (el) el.addEventListener("click", handler);
}

const onSyncClick = () => {
  syncRecordsFromPage()
    .then(() => { console.log("🎉 انتهت المزامنة"); refreshSettingsInfo(); })
    .catch(err => console.error("❌ خطأ أثناء المزامنة:", err));
};

const onPullClick = () => {
  pullRecordsFromServer()
    .then(() => { console.log("🎉 انتهى سحب البيانات"); refreshSettingsInfo(); })
    .catch(err => console.error("❌ خطأ أثناء السحب:", err));
};

// أزرار شاشة السجلات + نظيراتها في شاشة الإعدادات
bindClick("syncBtn", onSyncClick);
bindClick("pullBtn", onPullClick);
bindClick("settingsSyncBtn", onSyncClick);
bindClick("settingsPullBtn", onPullClick);

/* =========================================================
   نافذة تأكيد/تنبيه موحّدة — بديل confirm/alert المتصفح
   ========================================================= */

let _modalResolve = null;

function closeAppModal(result) {
    const overlay = document.getElementById('appModal');
    if (overlay) overlay.style.display = 'none';
    const resolve = _modalResolve;
    _modalResolve = null;
    if (resolve) resolve(result);
}

function showModal(opts) {
    const o = opts || {};
    const overlay = document.getElementById('appModal');

    // احتياط: لو غاب العنصر لا نُسقط العملية بصمت
    if (!overlay) return Promise.resolve(window.confirm(o.message || ''));

    // إغلاق أي نافذة مفتوحة قبل فتح جديدة
    if (_modalResolve) closeAppModal(false);

    const box = overlay.querySelector('.modal-box');
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    };

    // الأيقونة تقبل رمزاً تعبيرياً أو وسم <i> من Font Awesome
    const iconEl = document.getElementById('modalIcon');
    if (iconEl) iconEl.innerHTML = o.icon || (o.danger ? '⚠️' : '❓');

    set('modalTitle', o.title || 'تأكيد');
    set('modalMessage', o.message || '');
    // 🔗 (2026-11-21) linkify: الروابط في نصّ الرسالة تُلمس (إعلانٌ يكتبه إنسان)
    if (o.linkify && o.message) {
        const mm = document.getElementById('modalMessage');
        if (mm) mm.innerHTML = qmcLinkify(o.message);
    }
    // 📢 (2026-11-22) messageHtml: متنٌ منسّقٌ آمنٌ بُني بالتهريب (annHtml في inbox.js)
    //    و boxClass صنفٌ للنافذة هذه المرّة وحدها (ann-modal: المتن وحده يُمرَّر)
    if (o.messageHtml) {
        const mm = document.getElementById('modalMessage');
        if (mm) mm.innerHTML = o.messageHtml;
    }
    if (box) {
        if (box.dataset.extraClass) box.classList.remove(...box.dataset.extraClass.split(' '));
        box.dataset.extraClass = o.boxClass || '';
        if (o.boxClass) box.classList.add(...o.boxClass.split(' '));
    }

    const confirmBtn = document.getElementById('modalConfirmBtn');
    const cancelBtn  = document.getElementById('modalCancelBtn');

    if (confirmBtn) confirmBtn.textContent = o.confirmText || 'تأكيد';
    if (cancelBtn) {
        cancelBtn.textContent = o.cancelText || 'إلغاء';
        cancelBtn.style.display = o.alertOnly ? 'none' : '';
    }
    if (box) box.classList.toggle('danger', !!o.danger);

    overlay.style.display = 'flex';
    if (confirmBtn) confirmBtn.focus();

    return new Promise(resolve => { _modalResolve = resolve; });
}

// 🔗 نصٌّ آمن (يُهرَّب كلّه) تصير روابطه http/https قابلةً للّمس — تُفتح في
//    المتصفّح (على الآيفون المثبَّت: Safari، وفيه تُضاف الأيقونة الجديدة).
//    علامة الترقيم في آخر الرابط لا تُحسب منه.
function qmcLinkify(text) {
    const esc = s => String(s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const src = String(text == null ? '' : text);
    const rx = /https?:\/\/[^\s<>"«»]+/g;
    let out = '', at = 0, m;
    while ((m = rx.exec(src)) !== null) {
        const url = m[0].replace(/[.,،؛:;!?)\]}]+$/, '');
        out += esc(src.slice(at, m.index));
        out += '<a href="' + esc(url) + '" target="_blank" rel="noopener" dir="ltr"' +
               ' onclick="event.stopPropagation()" style="color:var(--primary,#1a73e8);text-decoration:underline;word-break:break-all">' +
               esc(url) + '</a>';
        at = m.index + url.length;
        rx.lastIndex = at;
    }
    return out + esc(src.slice(at));
}
window.qmcLinkify = qmcLinkify;

// تأكيد بنعم/لا
function showConfirm(opts) {
    return showModal(opts);
}

// تنبيه بزر واحد
function showAlert(opts) {
    const o = (typeof opts === 'string') ? { message: opts } : (opts || {});
    return showModal(Object.assign({ alertOnly: true, confirmText: 'حسناً', icon: o.icon || 'ℹ️' }, o));
}

document.addEventListener('DOMContentLoaded', () => {
    const overlay    = document.getElementById('appModal');
    const confirmBtn = document.getElementById('modalConfirmBtn');
    const cancelBtn  = document.getElementById('modalCancelBtn');

    if (confirmBtn) confirmBtn.addEventListener('click', () => closeAppModal(true));
    if (cancelBtn)  cancelBtn.addEventListener('click', () => closeAppModal(false));

    // الضغط خارج الصندوق = إلغاء
    if (overlay) {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeAppModal(false);
        });
    }
});

document.addEventListener('keydown', (e) => {
    if (!_modalResolve) return;
    if (e.key === 'Escape') closeAppModal(false);
    else if (e.key === 'Enter') closeAppModal(true);
});

// opts (2026-11-14): { ms, actionLabel, onAction } — زرّ «تراجع» للتسجيل الفوريّ
let _toastTimer = null;
function showToast(message, opts) {
    const toast = document.getElementById('toast');
    const o = opts || {};
    toast.textContent = message;
    if (o.actionLabel && typeof o.onAction === 'function') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'toast-action';
        b.textContent = o.actionLabel;
        b.onclick = () => { toast.classList.add('toast-hidden'); o.onAction(); };
        toast.appendChild(b);
    }
    toast.classList.remove('toast-hidden');

    // تختفي تلقائياً بعد 3 ثوانٍ (والمؤقّت السابق يُلغى كي لا يُخفي رسالةً أحدث)
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => {
        toast.classList.add('toast-hidden');
    }, o.ms || 3000);
}

function resetActivityForm() {
    // 1. تصفير نصوص البحث والحقول المخفية للآيات
    document.getElementById('rangeFromText').value = "";
    document.getElementById('rangeToText').value = "";
    document.getElementById('rangeFrom').value = "";
    document.getElementById('rangeTo').value = "";
    setAyahHint('rangeFrom', null);
    setAyahHint('rangeTo', null);

    // إلغاء تصفية السورة
    const surahSel = document.getElementById('surahFilter');
    if (surahSel) surahSel.value = "";
    window.CURRENT_SURAH = null;

    document.getElementById('partFrom').value = "";
    document.getElementById('partTo').value = "";
    document.getElementById('mark').value = "";

    // 2. إعادة الأخطاء للصفر والتقييم للفراغ
    document.getElementById('errors').value = 0;
    document.getElementById('rating').value = "";
    syncRatingSelection();
    
    // 4. (اختياري) إبقاء اسم الطالب أو تصفيره حسب رغبتك
    document.getElementById('studentSelect').value = "";
    const picker = document.getElementById('studentPicker');
    if (picker) picker.value = "";
    
    console.log("تم تنظيف النموذج بنجاح 🧹");
}

async function handleActivityTypeChange(type, options) {
    const silent = !!(options && options.silent);

    const extraFields = document.getElementById('extraFieldsContainer');

    // حقول الآيات
    const rangeFromDiv = document.getElementById('rangeFromText').parentElement.parentElement;
    const rangeToDiv   = document.getElementById('rangeToText').parentElement.parentElement;
    const surahDiv     = document.getElementById('surahFilterDiv');

    // مجموعة الأجزاء داخل extraFields
    const examDiv = document.getElementById('examdiv');

    // الأخطاء والتقييم
    const errorsDiv  = document.getElementById('errors').parentElement;
    const ratingDiv  = document.getElementById('rating').parentElement;

    // الأنواع التي تُخفي كل شيء
    const hideForTypes = [3, 4, 5];

    // النوع الذي يُظهر فقط examdiv
    const showOnlyExamDiv = [6, 7];

    // -----------------------------------
    // ✅ 1) إخفاء جميع الحقول كاملة
    // -----------------------------------
    if (hideForTypes.includes(Number(type))) {

        extraFields.style.display = 'none';

        // تصفير القيم
        document.getElementById('rangeFromText').value = '';
        document.getElementById('rangeToText').value = '';
        document.getElementById('rangeFrom').value = '0';
        document.getElementById('rangeTo').value = '0';
        document.getElementById('errors').value = 0;
        document.getElementById('rating').value = '';

        examDiv.style.display = 'none';

        // مثل شاشة الطلبة في Flutter: الحضور والغياب يُحفظان فوراً بتأكيد،
        // بلا آيات ولا تقييم ولا حاجة للضغط على «حفظ».
        if (!silent && !_editingRecordId) {
            const studentId = clean(parseInt(document.getElementById('studentSelect').value), 0);
            if (studentId) {
                await quickSaveActivity(studentId, Number(type));
                clearActivityTypeSelection();
            } else {
                showToast("اختر الطالب أولاً");
            }
        }

        return;
    }

    // -----------------------------------
    // ✅ 2) إظهار الأجزاء فقط (examdiv)
    // -----------------------------------
   if (showOnlyExamDiv.includes(Number(type))) {

        extraFields.style.display = 'grid';

        // ✅ إظهار examdiv (الجزء من/إلى + العلامة)
        examDiv.style.display = 'grid';

        // ✅ إخفاء الآيات
        rangeFromDiv.style.display = 'none';
        rangeToDiv.style.display   = 'none';
        if (surahDiv) surahDiv.style.display = 'none';

        // ✅ إخفاء الأخطاء
        errorsDiv.style.display = 'none';

        // ✅ إظهار التقييم (مطلوب في اختبار الجزء والسرد أيضاً)
        ratingDiv.style.display = 'block';

        return;
    }

    // -----------------------------------
    // ✅ 3) الوضع الطبيعي (تسميع/مراجعة)
    // -----------------------------------
    extraFields.style.display = 'grid';

    // ✅ إظهار الآيات
    rangeFromDiv.style.display = 'block';
    rangeToDiv.style.display   = 'block';
    if (surahDiv) surahDiv.style.display = 'block';

    // ✅ إخفاء examdiv
    examDiv.style.display = 'none';

    // ✅ إظهار الأخطاء والتقييم
    errorsDiv.style.display = 'block';
    ratingDiv.style.display = 'block';

   // ... داخل handleActivityTypeChange ...

// 1. احصل على قيمة الطالب أولاً
const studentSelect = document.getElementById('studentSelect');
const studentId = studentSelect ? studentSelect.value : null;

// 2. إذا كان النوع يتطلب آيات وكان الطالب مختاراً
// 🔒 (2026-11-17) في التعديل الآيات آيات السجلّ نفسه — كان الملء يقع بعد editRecord
//    (غير متزامن) فيكتب «من» = آخر «إلى» + 1 فوق آية السجلّ
if (_editingRecordId) {
    // لا شيء
} else if (studentId && studentId !== "") {
    // استدعاء الدالة وانتظارها (يجب أن تكون handleActivityTypeChange معرفة كـ async)
    await fillNextAyahFields(studentId, type);
    
    // 3. بعد ملء الحقول، استدعِ دالة التزامن يدوياً لتجنب NaN
    const rangeFromText = document.getElementById('rangeFromText');
    if (rangeFromText.value !== "") {
        syncAyahID(rangeFromText, 'rangeFrom');
    }
} else {
    console.warn("لم يتم جلب الآية التالية: الطالب غير محدد.");
}

}

// تُحمَّل مكتبة PDF عند أول استخدام فقط
async function ensurePdfLibrary() {
  try {
    await loadScriptOnce('html2pdf.bundle.min.js');
    return true;
  } catch (err) {
    console.error(err);
    showAlert("تعذّر تحميل مكتبة PDF — تأكّد من الاتصال ثم أعد المحاولة.");
    return false;
  }
}

async function exportPDF() {

  if (!await ensurePdfLibrary()) return;

  const pdfArea = document.getElementById("pdfArea");

  // ✅ فعّل وضع التصدير
  pdfArea.classList.add("pdf-mode");

  html2pdf()
    .set({
      margin: 0.5,
      filename: 'نشاط_التحفيظ.pdf',
      image: { type: 'png', quality: 1 },
      html2canvas: {
        scale: 2,
        backgroundColor: '#ffffff',
        onclone: window.QmcAppearance && QmcAppearance.lightClone   // 🌙 الصادر فاتحٌ دائمًا
      },
      jsPDF: {
        unit: 'cm',
        format: 'a4',
        orientation: 'landscape'
      }
    })
    .from(pdfArea)
    .save()
    .then(() => {
      // ✅ أعد الوضع الطبيعي
      pdfArea.classList.remove("pdf-mode");
    });
}

async function exportAndSharePDF() {

  if (!await ensurePdfLibrary()) return;

  const pdfArea = document.getElementById("pdfArea");
  const fileName = `Activity_Report_${getFileDatePart()}.pdf`;

  // ✅ عنوان التقرير
  const header = document.createElement("div");
  header.style.textAlign = "center";
  header.style.fontWeight = "bold";
  header.style.marginBottom = "12px";
  header.style.fontSize = "16px";
  header.textContent = `تقرير نشاط التحفيظ – ${getArabicDateText()}`;

  pdfArea.prepend(header);
  pdfArea.classList.add("pdf-mode");

  html2pdf()
    .set({
      margin: 0.5,
      image: { type: 'jpeg', quality: 0.75 },
      html2canvas: {
        scale: 1.5,
        backgroundColor: '#ffffff',
        onclone: window.QmcAppearance && QmcAppearance.lightClone   // 🌙 الصادر فاتحٌ دائمًا
      },
      jsPDF: {
        unit: 'cm',
        format: 'a4',
        orientation: 'landscape'
      }
    })
    .from(pdfArea)
    .outputPdf('blob')
    .then(blob => {

      const file = new File([blob], fileName, {
        type: 'application/pdf'
      });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({
          title: 'تقرير نشاط التحفيظ',
          files: [file]
        });
      }

      // تنظيف
      header.remove();
      pdfArea.classList.remove("pdf-mode");
    });
}

function getSelectedDate() {
  return reportSingleDay();
}

function getFileDatePart() {
  const r = reportRange();
  if (!r.from && !r.to) return "ALL_DATES";
  if (r.from === r.to) return r.from;
  return (r.from || "START") + "_" + (r.to || "END");
}

// «17 نوفمبر 2026» أو «1 نوفمبر 2026 – 17 نوفمبر 2026» — بأرقامٍ عربية لا هندية
function getArabicDateText() {
  const r = reportRange();
  const long = (ymd) => {
    const p = ymd.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("ar-u-nu-latn", {
      year: "numeric", month: "long", day: "numeric"
    });
  };
  if (!r.from && !r.to) return "جميع التواريخ";
  if (r.from === r.to) return long(r.from);
  if (!r.from) return "حتى " + long(r.to);
  if (!r.to) return "من " + long(r.from);
  return long(r.from) + " – " + long(r.to);
}
function clean(value, fallback = "") {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return fallback;
  }

  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "" || v === "null" || v === "undefined") return fallback;
    return value.trim();
  }

  return value;
}

function fetchAndStoreEmpData(teacherID) {
    if (!teacherID) {
        console.warn("⚠️ لا يوجد مستخدم مسجَّل، تعذّر جلب بيانات الموظف");
        return;
    }
    if (!db) return;

    const tx = db.transaction("empdata", "readonly");
    const empStore = tx.objectStore("empdata");
    const getRequest = empStore.get(teacherID);

    getRequest.onsuccess = () => {
        if (getRequest.result) {
            // ✅ الحالة الأولى: البيانات موجودة في الـ Store
            console.log("📦 تم جلب البيانات من التخزين المحلي (IndexedDB)");
            displayEmpData(getRequest.result);
        } else {
            // 🌐 الحالة الثانية: البيانات غير موجودة، نطلبها من السيرفر.
            // ⚠️ لا بد من catch هنا: بدونه يصير الرفض unhandledrejection
            //    ويُسجَّل خطأً في لوحة التشخيص عند كل إقلاع.
            fetchDataFromServer(teacherID).catch(err => {
                console.warn("تعذّر جلب بيانات الموظف:", err);
                showNoEmployeeRecord();
            });
        }
    };
}

// لا سجل موظف لهذا المستخدم (إداري/مبرمج) — حالة طبيعية لا خطأ
function showNoEmployeeRecord() {
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    };
    set("empName", "لا سجل موظف لهذا المستخدم");
    set("empChipName", getCurrentUser() || "مستخدم");
    set("empChipSub", "لا مركز ولا حلقة مرتبطة بهذا الحساب");
    renderCirclesList();
}

// دالة لجلب البيانات من السيرفر وتخزينها
function fetchDataFromServer(teacherID) {
    return QMC.getEmployee(teacherID)
      .then(emp => {
          if (emp && emp.emp_name) {
              const empRecord = {
                  idno: teacherID,
                  EMP_NAME: emp.emp_name,
                  CENTER_NO: emp.center_no,
                  CENTER_NAME: emp.center_name,
                  CIRCLE_NO: emp.circle_no,
                  CIRCLE_NAME: emp.circle_name
              };

              // تخزين البيانات للمرة القادمة
              const tx = db.transaction("empdata", "readwrite");
              tx.objectStore("empdata").put(empRecord);

              return new Promise((resolve, reject) => {
                  tx.oncomplete = () => {
                      console.log("✅ تم جلب البيانات من السيرفر وتخزينها");
                      displayEmpData(empRecord);
                      resolve(empRecord);
                  };
                  tx.onerror = () => reject(tx.error);
              });
          }
          // ⚠️ لا سجل موظف = حالة طبيعية للإداريين، لا فشل. نُرجع null بدل
          //    رمي استثناء يظهر خطأً أحمر لمستخدمٍ حسابه سليم.
          console.log("ℹ️ لا سجل موظف لهذا المستخدم");
          showNoEmployeeRecord();
          return null;
      });
}

/* =========================================================
   شاشة الإعدادات: بيانات المستخدم + نسخة التطبيق + المزامنة
   ========================================================= */

// تحديث بيانات الموظف يدوياً من السيرفر (زر في شاشة الإعدادات)
function refreshEmpData() {
    const status = document.getElementById('empRefreshStatus');
    const user = getCurrentUser();

    const show = (msg, color) => {
        if (!status) return;
        status.textContent = msg;
        status.style.color = color;
    };

    if (!user) return show("❌ لا يوجد مستخدم مسجَّل. أعد تسجيل الدخول.", "#c0392b");
    if (!navigator.onLine) return show("⚠️ لا يوجد اتصال بالإنترنت حالياً.", "#e67e22");

    show("🔄 جارٍ التحديث من السيرفر…", "var(--primary)");

    Promise.all([fetchDataFromServer(user), fetchAndStoreCircles()])
        .then(([emp, circles]) => {
            const extra = circles && circles.length ? ` (${circles.length} حلقة)` : "";
            show(emp
                    ? "✅ تم تحديث بياناتك" + extra + "."
                    : "ℹ️ لا سجل موظف لهذا المستخدم" + extra + ".",
                 emp ? "#27ae60" : "#5f6368");
            refreshSettingsInfo();
            setTimeout(() => show("", ""), 4000);
        })
        .catch(err => {
            console.error("❌ تعذر تحديث بيانات الموظف:", err);
            show("❌ تعذّر التحديث: " + (err.message || "خطأ في الاتصال"), "#c0392b");
        });
}

// طلب رقم النسخة من الـ Service Worker (المصدر الوحيد: CACHE_NAME في sw.js)
function requestAppVersion() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready
        .then(reg => {
            const target = reg.active || navigator.serviceWorker.controller;
            if (target) target.postMessage({ type: 'GET_VERSION' });
        })
        .catch(err => console.warn("تعذّر طلب رقم النسخة:", err));
}

// شارة الترويسة «N بانتظار الرفع» (2026-11-14) — كانت نقطةً خضراء والعدد في الإعدادات
function updatePendingPill() {
    const el = document.getElementById('pendPill');
    if (!el) return;
    countPendingRecords().then(n => {
        el.style.display = n ? '' : 'none';
        const t = document.getElementById('pendPillText');
        if (t) t.textContent = n ? (n + ' للرفع') : '';
    }).catch(() => {});
}

// عدّ السجلات التي لم تُرفع بعد
function countPendingRecords() {
    return new Promise(resolve => {
        if (!db) return resolve(null);
        try {
            db.transaction("records").objectStore("records").getAll().onsuccess = (e) => {
                resolve((e.target.result || []).filter(r => !r.synced).length);
            };
        } catch (err) {
            console.warn("تعذّر عدّ السجلات المعلّقة:", err);
            resolve(null);
        }
    });
}

// أسماء الأدوار بالعربية — نسخة roleKeyLabels في lib/models/access_profile.dart (تُحدَّث معها).
// role_name قد يحمل أكثر من رمز مفصولةً بفاصلة ⇒ كلٌّ يُترجم، والمجهول يبقى رمزه.
const ROLE_KEY_LABELS = {
    ADMINISTRATOR: 'مدير',
    CONTRIBUTOR: 'مساعد مدير',
    MEMO_SUPERVISOR: 'مشرف تحفيظ',
    TAJW_SUPERVISOR: 'مشرف تجويد',
    MEMORIZER: 'معلّم حلقة',
    TEACHER: 'مدرّس تجويد',
    EXAMINER: 'مختبِر',
    PROGRAMMER: 'مبرمج',
    SUPER_ADMIN: 'مدير النظام'
};
function roleNameLabel(role) {
    return String(role || '').split(/[,،]/).map(s => s.trim()).filter(Boolean)
        .map(k => ROLE_KEY_LABELS[k.toUpperCase()] || k).join('، ');
}

// تعبئة كل بطاقات شاشة الإعدادات
async function refreshSettingsInfo() {
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    };

    const user = getCurrentUser();
    set('settingsUserName', user || "غير مسجَّل");

    const role = (USER_ACCESS && USER_ACCESS.role_name) ? String(USER_ACCESS.role_name) : '';
    set('settingsRole', roleNameLabel(role) || "غير محدّدة");
    if (window.QmcAccount) QmcAccount.refreshRow();   // ✉️ حالة البريد من السيرفر (account.js)

    const deviceId = localStorage.getItem("device_id") || "";
    set('settingsDeviceId', deviceId ? maskDeviceId(deviceId) : "-");

    set('appVersion', formatAppVersion(localStorage.getItem("appVersion")));
    set('settingsLastUpdate', localStorage.getItem("lastUpdate") || "-");
    set('settingsOnline', navigator.onLine ? "متصل ✅" : "دون اتصال ⚠️");

    const pending = await countPendingRecords();
    set('settingsPending', pending === null ? "-" : String(pending));

    refreshDebugPanel();
    await renderCirclesList();
}

/* إعادة ضبط البيانات المحلية: حذف الطلبة والسجلات ثم سحبها من السيرفر.
   يرفض العمل إن كان هناك سجل واحد غير مرفوع — حتى لا يضيع عمل المسمّع. */
async function resetLocalData() {
    const btn = document.getElementById('resetLocalBtn');
    const show = (msg, color) => {
        const el = document.getElementById('resetStatus');
        if (!el) return;
        el.textContent = msg || '';
        el.style.color = color || '';
    };

    if (!db) return show("❌ قاعدة البيانات غير جاهزة بعد.", "#c0392b");

    const pending = await countPendingRecords();
    if (pending === null) return show("❌ تعذّر فحص السجلات المعلّقة.", "#c0392b");

    // الترشيحات المعلّقة تضيع أيضاً — لا بد من رفعها قبل إعادة الضبط
    const pendingReq = await countPendingExamRequests();
    if (pendingReq > 0) {
        show(`⛔ يوجد ${pendingReq} ترشيح لم يُرفع بعد.`, "#c0392b");
        return showAlert({
            title: "لا يمكن إعادة الضبط الآن",
            message: `يوجد ${pendingReq} ترشيح اختبار لم يُرفع إلى السيرفر.\n\n` +
                     `افتح شاشة «الطلبات» مع اتصال بالإنترنت حتى تُرفع، ثم أعد المحاولة.`,
            icon: "⛔",
        });
    }

    if (pending > 0) {
        show(`⛔ يوجد ${pending} سجل لم يُرفع بعد. اضغط «رفع السجلات» أولاً حتى يصبح العدد صفراً.`, "#c0392b");
        return showAlert({
            title: "لا يمكن إعادة الضبط الآن",
            message: `يوجد ${pending} سجل نشاط لم يُرفع إلى السيرفر، وسيضيع نهائياً.\n\n` +
                     `اضغط «رفع السجلات» أولاً، وتأكد أن «سجلات بانتظار الرفع» أصبح صفراً.`,
            icon: "⛔",
        });
    }

    if (!navigator.onLine) {
        return show("⚠️ إعادة الضبط تتطلب اتصالاً بالإنترنت لإعادة سحب البيانات.", "#e67e22");
    }

    const confirmed = await showConfirm({
        title: "إعادة ضبط البيانات المحلية",
        message: "سيتم حذف كل الطلبة والسجلات المخزّنة على هذا الجهاز ثم سحبها من جديد من السيرفر.\n\n" +
                 "لا توجد سجلات غير مرفوعة، فلن يضيع شيء.",
        confirmText: "إعادة الضبط",
        danger: true,
        icon: "🧹",
    });
    if (!confirmed) return;

    if (btn) btn.disabled = true;
    show("🔄 جارٍ حذف البيانات المحلية…", "var(--primary)");

    try {
        await new Promise((resolve, reject) => {
            const stores = ["students", "records"];
            if (db.objectStoreNames.contains("examRequests")) stores.push("examRequests");

            const tx = db.transaction(stores, "readwrite");
            stores.forEach(s => tx.objectStore(s).clear());
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error || new Error("فشل حذف المخازن"));
        });

        show("🔄 تم الحذف، جارٍ السحب من السيرفر…", "var(--primary)");
        await pullRecordsFromServer();

        refreshAll();
        refreshSettingsInfo();
        show("✅ تمت إعادة الضبط بنجاح.", "#27ae60");
    } catch (err) {
        console.error("❌ فشل إعادة الضبط:", err);
        show("❌ فشل إعادة الضبط: " + (err.message || "خطأ غير معروف") +
             " — اضغط «سحب البيانات» يدوياً.", "#c0392b");
    } finally {
        if (btn) btn.disabled = false;
    }
}

/* =========================================================
   شاشة الطلبات: ترشيح الطلبة للاختبار
   (نفس عقد AddExamRequestScreen + ExamRequestService في Flutter)
   ========================================================= */

let _examRequests = [];       // الترشيحات المعروضة
let _examSession  = null;     // إعدادات الجلسة الفعّالة

// أقل عدد أجزاء حسب نوع الاختبار — مطابق لـ _minParts في Flutter
function minPartsForExamType(type) {
    const t = String(type || '');
    if (t === '1') return 1;   // فردي: مفتوح
    if (t === '2') return 3;   // مثل 28–30
    return 5;                  // باقي الأنواع
}

function saveExamCache(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
}
function readExamCache(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (_) { return fallback; }
}

// إعدادات جلسة الاختبار (الثوابت مصدرها LOOKUPS الموحّد)
async function refreshExamMeta() {
    _examSession = readExamCache('exam_session', null);

    if (!navigator.onLine) return;

    // تأكّد أن الثوابت محدّثة (تشمل EXAM_TYPE وأوقات الصلاة)
    if (!LOOKUPS['EXAM_TYPE'] || !LOOKUPS['EXAM_TYPE'].length) {
        try { await loadAllLookups(); } catch (_) {}
    }

    try {
        const cfg = await QMC.getExamActiveSession(getCurrentUser());
        _examSession = cfg;
        saveExamCache('exam_session', cfg);
    } catch (err) {
        console.warn("تعذّر جلب جلسة الاختبار:", err);
    }
}

function examLookup(code) {
    return LOOKUPS[code] || [];
}

function examLookupName(code, value) {
    const found = examLookup(code).find(x => String(x.value) === String(value));
    return found ? found.name : cellValue(value);
}

// أعلام الجلسة
function canSetExamDate() {
    return !!(_examSession && _examSession.can_set_exam_date === 'Y');
}
function allowExamPlace() {
    return !!(_examSession && _examSession.allow_add_test_location === 'Y');
}

// أماكن الجلسة: قد تصل نصّ JSON أو مصفوفة مُحلّلة (مطابق لـ parseSessionPlaces)
function examSessionPlaces() {
    const raw = _examSession && _examSession.session_places;
    if (!raw) return [];
    let list = raw;
    if (typeof raw === 'string') {
        try { list = JSON.parse(raw); } catch (_) { return []; }
    }
    if (!Array.isArray(list)) return [];
    return list
        .filter(p => p && p.place_no !== null && p.place_no !== undefined)
        .map(p => ({ no: Number(p.place_no), name: String(p.place_name || '') }));
}

// 🏫 (2026-11-18) أنواع الاختبار التي لها لجنةٌ فعّالة — مطابق لـ _studentCenterTypes
//   في Flutter. `sessions` إدخالٌ لكل (مركز × نوع) بأقرب لجنةٍ صاعدًا، وتصل نصّ JSON
//   أو مصفوفة. كانت القائمة تعرض أنواع EXAM_TYPE كلّها فيُرشَّح لنوعٍ لا لجنة له
//   ثم يرفض السيرفر بـ«لا توجد لجنة فعّالة لهذا النوع».
function examTypedSessions() {
    const raw = _examSession && _examSession.sessions;
    if (!raw) return null;
    let list = raw;
    if (typeof raw === 'string') {
        try { list = JSON.parse(raw); } catch (_) { return null; }
    }
    return Array.isArray(list) ? list : null;
}

function studentCenterNo(studentNo) {
    const s = _studentsCache.find(x => Number(x.id) === Number(studentNo));
    if (!s) return null;
    const c = _circlesCache.find(x => Number(x.circleNo) === Number(s.circleNo));
    return (c && c.centerNo != null) ? Number(c.centerNo) : null;
}

// طالبٌ مركزه معروف ⇒ أنواع لجان مركزه؛ وإلا أنواع لجان المستخدم كلّها.
// null = لا يُعرف (سيرفرٌ أقدم) ⇒ القائمة كاملة والسيرفر حَكَم.
function examTypesOpenFor(studentNo) {
    const list = examTypedSessions();
    if (!list) return null;
    const center = studentNo ? studentCenterNo(studentNo) : null;
    const types = new Set();
    list.forEach(e => {
        if (!e || e.exam_type == null) return;
        if (center != null && String(e.center_no) !== String(center)) return;
        types.add(String(e.exam_type).trim());
    });
    return types.size ? types : null;
}

// يعيد ملء «نوع الاختبار» بأنواع اللجنة — ويبقى نوع الطلب القائم عند تعديله
function fillReqExamTypes(keepType) {
    const sel = document.getElementById('reqExamType');
    if (!sel) return;
    const cur = keepType != null ? String(keepType).trim() : sel.value;
    const studentNo = (document.getElementById('reqStudentNo') || {}).value || '';
    const editing = !!((document.getElementById('reqEditId') || {}).value);
    const open = examTypesOpenFor(studentNo);
    sel.innerHTML = '<option value="">-- اختر النوع --</option>';
    examLookup('EXAM_TYPE').forEach(it => {
        const v = String(it.value).trim();
        if (open && !open.has(v) && !(editing && v === cur)) return;
        const o = document.createElement('option');
        o.value = it.value;
        o.textContent = it.name;
        sel.appendChild(o);
    });
    sel.value = cur || '';           // نوعٌ لم يعد في القائمة ⇒ «اختر النوع»
    if (sel.value !== cur) sel.value = '';
    onExamTypeChange();
}

/* ===== النموذج ===== */

function fillJuzSelect(id, selected) {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = '<option value="">-- اختر الجزء --</option>';
    for (let n = 1; n <= 30; n++) {
        const o = document.createElement('option');
        o.value = n;
        o.textContent = JUZ_NAMES[n] || ('الجزء ' + n);
        sel.appendChild(o);
    }
    if (selected) sel.value = String(selected);
}

function fillExamLookupSelect(id, code, placeholder, selected) {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = `<option value="">${placeholder}</option>`;
    examLookup(code).forEach(it => {
        const o = document.createElement('option');
        o.value = it.value;
        o.textContent = it.name;
        sel.appendChild(o);
    });
    if (selected) sel.value = String(selected);
}

function setExamRequestStatus(msg, color) {
    const el = document.getElementById('examRequestStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = color || '';
}

function onExamTypeChange() {
    const type = (document.getElementById('reqExamType') || {}).value || '';
    const hint = document.getElementById('reqPartsHint');
    if (!hint) return;

    const min = minPartsForExamType(type);
    hint.textContent = (type && min > 1)
        ? `ℹ️ هذا النوع يتطلّب ${min} أجزاء على الأقل`
        : '';
}

// بحث الطالب داخل نموذج الترشيح (يشارك قائمة الاقتراحات مع شاشة النشاط)
function handleRequestStudentSearch(inputEl) {
    const list = document.getElementById('studentsDataList');
    const hidden = document.getElementById('reqStudentNo');
    if (!list || !hidden) return;

    const raw = String(inputEl.value || '').trim();
    const q = normalizeAr(raw).toLowerCase();

    // 🕌 الحلقة الحالية
    const pool = _studentsCache.filter(s => inCircleScope(s.id));
    let matches = pool;
    if (q) {
        matches = pool.filter(s =>
            normalizeAr(fullStudentName(s)).toLowerCase().indexOf(q) !== -1 ||
            String(s.id || '').indexOf(q) !== -1 ||
            String(s.idNo || '').indexOf(q) !== -1
        );
    }

    const frag = document.createDocumentFragment();
    matches.slice(0, 50).forEach(s => {
        const o = document.createElement('option');
        o.value = studentPickerLabel(s);
        frag.appendChild(o);
    });
    list.innerHTML = '';
    list.appendChild(frag);

    let chosen = _studentsCache.find(s => studentPickerLabel(s) === raw);
    if (!chosen && q && matches.length === 1) chosen = matches[0];
    const before = hidden.value;
    hidden.value = chosen ? String(chosen.id) : '';
    if (hidden.value !== before) fillReqExamTypes(); // 🏫 لجان مركز الطالب
}

function clearRequestStudent() {
    const input = document.getElementById('reqStudentPicker');
    const hidden = document.getElementById('reqStudentNo');
    if (input) input.value = '';
    if (hidden && hidden.value) { hidden.value = ''; fillReqExamTypes(); }
    if (hidden) hidden.value = '';
}

async function openExamRequestForm(existing) {
    await refreshExamMeta();

    const card = document.getElementById('examRequestCard');
    if (!card) return;

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };

    clearRequestStudent();
    set('reqEditId', existing ? existing.requestId : '');
    set('reqExamDate', existing ? (existing.examDate || '').split('T')[0] : '');
    setExamRequestStatus('', '');

    fillJuzSelect('reqPartFrom', existing && existing.partFrom);
    fillJuzSelect('reqPartTo', existing && existing.partTo);

    // موعد الاختبار: يظهر فقط إن سُمح للمحفّظ بتحديده
    const dateField = document.getElementById('reqExamDateField');
    const prayerField = document.getElementById('reqPrayerField');
    const showDate = canSetExamDate();
    if (dateField) dateField.style.display = showDate ? 'flex' : 'none';
    if (prayerField) prayerField.style.display = showDate ? 'flex' : 'none';
    if (showDate) {
        fillExamLookupSelect('reqPrayerTime', 'EXAM_PRAYER_TIME_CODE',
                             '-- بدون تحديد --', existing && existing.prayerCode);
    }

    // مكان الاختبار: يظهر فقط إن سمحت الجلسة ووُجدت أماكن
    const places = examSessionPlaces();
    const placeField = document.getElementById('reqPlaceField');
    const showPlace = allowExamPlace() && places.length > 0;
    if (placeField) placeField.style.display = showPlace ? 'flex' : 'none';
    if (showPlace) {
        const sel = document.getElementById('reqPlaceNo');
        sel.innerHTML = '<option value="">— بدون تحديد —</option>';
        places.forEach(p => {
            const o = document.createElement('option');
            o.value = p.no;
            o.textContent = p.name || ('مكان ' + p.no);
            sel.appendChild(o);
        });
        if (existing && existing.placeNo) sel.value = String(existing.placeNo);
    }

    if (existing) {
        const s = _studentsCache.find(st => Number(st.id) === Number(existing.studentNo));
        set('reqStudentNo', existing.studentNo);
        set('reqStudentPicker', s ? studentPickerLabel(s) : (existing.studentName || ''));
    }
    // 🏫 بعد الطالب: الأنواع بلجان مركزه
    fillReqExamTypes(existing ? existing.examType : '');

    const label = document.getElementById('examRequestSubmitLabel');
    if (label) label.textContent = existing ? 'حفظ التعديل' : 'ترشيح للاختبار';

    // اسم اللجنة الفعّالة — الترشيح يُسجَّل عليها
    const note = document.getElementById('examSessionNote');
    if (note) {
        const sessionName = _examSession && _examSession.session_name;
        note.innerHTML = sessionName
            ? `<i class="fas fa-landmark"></i> اللجنة الفعّالة: <b>${escapeHtml(sessionName)}</b>` +
              ` — يمكن تعديل الطلب أو حذفه ما دامت حالته «معلّق».`
            : `<i class="fas fa-circle-info"></i> يمكن تعديل الطلب أو حذفه ما دامت حالته «معلّق».`;
    }

    onExamTypeChange();
    card.style.display = 'block';
    scrollElementIntoView(card);
}

function closeExamRequestForm() {
    const card = document.getElementById('examRequestCard');
    if (card) card.style.display = 'none';
    clearRequestStudent();
    setExamRequestStatus('', '');
    const edit = document.getElementById('reqEditId');
    if (edit) edit.value = '';
}

function toggleExamRequestForm() {
    const card = document.getElementById('examRequestCard');
    if (!card) return;
    if (card.style.display === 'none' || !card.style.display) openExamRequestForm(null);
    else closeExamRequestForm();
}

/* 📖 (2026-11-13) نظير hifzUntestedParts في plan_progress.dart (قرار المدير 11-12):
   الطالب **بدأ** خطة التحفيظ ولم يُتمّها، ويُرشَّح لنوعٍ في خطةٍ تشترطها (التثبيت)،
   وفي النطاق جزءٌ لا يغطّيه مربعٌ منجَز في الخطتين ⇒ تُعاد الأجزاء. تنبيهٌ لا منع.
   لا سجلّ تحفيظ ⇒ لا حكم (طلبة التثبيت القدامى). يُرجع null حين لا تنبيه. */
async function planCatalogsForWarning() {
    const key = 'plan_catalog_rows';
    if (navigator.onLine) {
        try {
            const r = await QMC.apiFetch('sv/plan/catalog', { timeoutMs: 15000 });
            if (r.ok) {
                const j = await r.json();
                const rows = Array.isArray(j.items) ? j.items : [];
                if (rows.length) { saveExamCache(key, rows); return rows; }
            }
        } catch (_) {}
    }
    return readExamCache(key, []);
}

async function planCellsForWarning(studentNo) {
    const key = 'plan_student_cells:' + studentNo;
    if (navigator.onLine) {
        try {
            const r = await QMC.apiFetch('sv/plan/student/' + encodeURIComponent(studentNo), { timeoutMs: 15000 });
            if (r.ok) {
                const j = await r.json();
                const cells = (Array.isArray(j.items) ? j.items : [])
                    .filter(x => String(x.row_type || '').toUpperCase() !== 'X')
                    .map(x => ({ milestoneId: Number(x.milestone_id), done: String(x.done_flag || '').toUpperCase() === 'Y' }));
                saveExamCache(key, cells);
                return cells;
            }
        } catch (_) {}
    }
    return readExamCache(key, []);
}

function hifzUntestedParts(rows, cells, examType, partFrom, partTo) {
    const type = String(examType || '').trim();
    if (!type || !partFrom || !partTo || partFrom > partTo || !cells.length) return null;
    const done = {};
    cells.forEach(c => { if (c.done) done[c.milestoneId] = true; });
    const plans = {};
    rows.forEach(r => {
        const id = String(r.plan_id);
        if (!plans[id]) plans[id] = { code: String(r.plan_code || '').trim(), prereq: String(r.prereq_plan_code || '').trim(), ms: [] };
        plans[id].ms.push({
            id: Number(r.milestone_id), seq: Number(r.seq) || 0, type: String(r.exam_type || '').trim(),
            from: Number(r.part_from) || 0, to: Number(r.part_to) || 0,
        });
    });
    const list = Object.keys(plans).map(k => plans[k]);
    for (const target of list) {
        if (!target.prereq) continue;
        if (!target.ms.some(m => m.type === type)) continue;
        const pre = list.filter(p => p.code === target.prereq).pop();
        if (!pre || !pre.ms.length) continue;
        const preDone = pre.ms.filter(m => done[m.id]);
        if (!preDone.length) continue;                       // لا سجلّ تحفيظ ⇒ لا حكم
        const last = pre.ms.slice().sort((a, b) => a.seq - b.seq).pop();
        if (last && done[last.id]) continue;                 // أتمّه
        const covered = {};
        preDone.concat(target.ms.filter(m => done[m.id])).forEach(m => {
            for (let p = m.from; p <= m.to; p++) covered[p] = true;
        });
        const missing = [];
        for (let p = partFrom; p <= partTo; p++) if (!covered[p]) missing.push(p);
        if (missing.length) return missing;
    }
    return null;
}

/* «11–15» أو «11، 13–15» */
function partsRangeText(parts) {
    const out = [];
    let i = 0;
    while (i < parts.length) {
        let j = i;
        while (j + 1 < parts.length && parts[j + 1] === parts[j] + 1) j++;
        out.push(i === j ? String(parts[i]) : parts[i] + '–' + parts[j]);
        i = j + 1;
    }
    return out.join('، ');
}

async function submitExamRequest() {
    const val = id => String((document.getElementById(id) || {}).value || '').trim();

    const studentNo = Number(val('reqStudentNo'));
    const examType  = val('reqExamType');
    const partFrom  = Number(val('reqPartFrom'));
    const partTo    = Number(val('reqPartTo'));

    if (!studentNo) return setExamRequestStatus("❌ اختر الطالب من القائمة", '#c0392b');
    if (!examType)  return setExamRequestStatus("❌ اختر نوع الاختبار", '#c0392b');
    if (!partFrom || !partTo) return setExamRequestStatus("❌ اختر الجزء (من) و(إلى)", '#c0392b');

    if (partFrom > partTo) {
        return setExamRequestStatus("❌ (من جزء) يجب أن يكون أقل أو يساوي (إلى جزء)", '#c0392b');
    }

    const count = partTo - partFrom + 1;
    const minP  = minPartsForExamType(examType);
    if (count < minP) {
        return setExamRequestStatus(
            `❌ نوع الاختبار يتطلّب ${minP} أجزاء على الأقل (اخترتَ ${count})`, '#c0392b');
    }

    const examDate = canSetExamDate() ? val('reqExamDate') : '';
    if (examDate && examDate < ymdLocal(new Date())) {
        return setExamRequestStatus("❌ لا يمكن أن يكون تاريخ الاختبار قبل اليوم", '#c0392b');
    }

    const editId = val('reqEditId');
    const existing = editId
        ? _examRequests.find(r => String(r.key) === String(editId))
        : null;

    const student = _studentsCache.find(s => Number(s.id) === studentNo);

    // 📖 في التحفيظ ولم يُختبر في هذه الأجزاء — سؤالٌ لا منع (والطلب القائم بنطاقه مستثنًى)
    const sameRange = existing && Number(existing.partFrom) === partFrom && Number(existing.partTo) === partTo;
    if (!sameRange) {
        let missing = null;
        try {
            const [rows, cells] = await Promise.all([planCatalogsForWarning(), planCellsForWarning(studentNo)]);
            missing = hifzUntestedParts(rows, cells, examType, partFrom, partTo);
        } catch (_) { missing = null; }
        if (missing) {
            const who = fullStudentName(student) || 'الطالب';
            const warn = `📖 ${who} ما زال في مرحلة التحفيظ، ولم يُختبر في تحفيظ ` +
                `${missing.length === 1 ? 'الجزء' : 'الأجزاء'} ${partsRangeText(missing)}. تأكّد أنه الطالب المقصود.`;
            setExamRequestStatus(warn, '#BF360C');
            const go = await showConfirm({
                title: 'هل هو الطالب المقصود؟',
                message: warn + '\n\nالترشيح مسموح إن كان مقصودًا.',
                confirmText: 'متابعة الترشيح',
                icon: '📖',
            });
            if (!go) return;
        }
    }

    const circle = student && student.circleNo
        ? (await getCirclesFromDb()).find(c => Number(c.circleNo) === Number(student.circleNo))
        : null;

    // ✅ الحفظ محلياً أولاً — يعمل دون اتصال ثم يُرفع تلقائياً
    const record = {
        key       : (existing && existing.key) || ("local_" + Date.now()),
        requestId : existing ? existing.requestId : null,
        studentNo : studentNo,
        studentName: fullStudentName(student) || (existing && existing.studentName) || '',
        circleName: (circle && circle.circleName) || (existing && existing.circleName) || '',
        examType  : examType,
        partFrom  : partFrom,
        partTo    : partTo,
        status    : (existing && existing.status) || "P",
        sessionId : (existing && existing.sessionId) || (_examSession ? _examSession.session_id : null),
        sessionName: (existing && existing.sessionName) || (_examSession ? _examSession.session_name : ''),
        examDate  : examDate || null,
        prayerCode: canSetExamDate() ? (val('reqPrayerTime') || null) : (existing ? existing.prayerCode : null),
        placeNo   : val('reqPlaceNo') ? Number(val('reqPlaceNo')) : null,
        examAvg   : existing ? existing.examAvg : null,
        canEdit   : true,
        synced    : false,
        pendingDelete: false,
        syncError : '',
        createdAt : new Date().toISOString(),
    };

    const btn = document.getElementById('submitExamRequestBtn');
    if (btn) btn.disabled = true;

    try {
        await putExamRequest(record);
    } catch (err) {
        if (btn) btn.disabled = false;
        console.error("❌ تعذّر الحفظ المحلي:", err);
        return setExamRequestStatus("❌ تعذّر الحفظ محلياً", '#c0392b');
    }

    closeExamRequestForm();
    _examRequests = await getAllExamRequests();
    renderExamRequests();

    if (!navigator.onLine) {
        if (btn) btn.disabled = false;
        return showToast("حُفظ محلياً — سيُرفع عند عودة الاتصال");
    }

    // متصل: ارفعه فوراً وأظهر رفض السيرفر إن وقع
    try {
        const result = await syncExamRequests();
        _examRequests = await getAllExamRequests();
        renderExamRequests();

        if (result && result.fail > 0) {
            const failed = _examRequests.find(r => r.synced === false && r.syncError);
            showAlert({
                title: "رفض السيرفر الترشيح",
                message: (failed && (extractArabicError(failed.syncError) || failed.syncError))
                         || "سبب غير معروف — سيُعاد المحاولة لاحقاً.",
                icon: "⚠️",
            });
        } else {
            showToast(editId ? "تم حفظ التعديل" : "تم ترشيح الطالب للاختبار");
        }
    } catch (err) {
        console.error("❌ تعذّر رفع الترشيح:", err);
        showToast("حُفظ محلياً — سيُرفع لاحقاً");
    } finally {
        if (btn) btn.disabled = false;
    }
}

/* ===== التخزين المحلي وطابور المزامنة ===== */

function normalizeExamRequest(item) {
    return {
        requestId : item.request_id,
        studentNo : item.student_no,
        studentName: item.student_name || '',
        circleName: item.circle_name || '',
        examType  : String(item.exam_type == null ? '' : item.exam_type),
        partFrom  : item.part_from,
        partTo    : item.part_to,
        status    : item.status || '',
        sessionId : item.session_id || null,
        sessionName: item.session_name || '',
        examDate  : item.exam_date || '',
        prayerCode: item.exam_prayer_time_code || '',
        placeNo   : item.place_no || null,
        examAvg   : item.exam_avg,
        canEdit   : item.can_edit === 'Y',
    };
}

function examStore(mode) {
    if (!db || !db.objectStoreNames.contains("examRequests")) return null;
    return db.transaction("examRequests", mode || "readonly").objectStore("examRequests");
}

function getAllExamRequests() {
    return new Promise((resolve) => {
        const store = examStore();
        if (!store) return resolve([]);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror   = () => resolve([]);
    });
}

function putExamRequest(rec) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("examRequests", "readwrite");
        tx.objectStore("examRequests").put(rec);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

function deleteExamRequestLocal(key) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("examRequests", "readwrite");
        tx.objectStore("examRequests").delete(key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

// عدد الترشيحات التي لم تُرفع بعد (للحماية عند إعادة الضبط والخروج)
async function countPendingExamRequests() {
    const all = await getAllExamRequests();
    return all.filter(r => r.synced === false).length;
}

/* دمج نسخة السيرفر مع المحلي — نفس منطق fetchAndSaveRequests في Flutter:
   لا نُفرغ المخزن، بل نحذف ما لم يعد موجوداً ونُبقي المحلي غير المتزامن. */
async function fetchExamRequestsFromServer() {
    const items = await QMC.getExamRequests(getCurrentUser());
    const serverList = items.map(normalizeExamRequest).filter(r => r.requestId != null);

    const existing = await getAllExamRequests();

    // المحلي غير المتزامن يُحفَظ — إلا حذفاً رفضه السيرفر فنُظهر نسخته من جديد
    const keepLocal = existing.filter(r =>
        r.synced === false && !(r.pendingDelete && r.syncError));
    const keepKeys = new Set(keepLocal.map(r => String(r.key)));
    const serverKeys = new Set(serverList.map(r => String(r.requestId)));

    return new Promise((resolve, reject) => {
        const tx = db.transaction("examRequests", "readwrite");
        const store = tx.objectStore("examRequests");

        existing.forEach(r => {
            const k = String(r.key);
            if (!keepKeys.has(k) && !serverKeys.has(k)) store.delete(r.key);
        });

        serverList.forEach(r => {
            const key = String(r.requestId);
            if (keepKeys.has(key)) return;      // النسخة المحلية أحدث، لا تدهسها
            store.put(Object.assign({}, r, {
                key: key, synced: true, pendingDelete: false, syncError: '',
            }));
        });

        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

/* رفع الترشيحات المعلّقة ثم سحب النسخة المعتمدة.
   يُرجع { ok, fail } أو null إن لم يكن هناك ما يُرفع. */
async function syncExamRequests() {
    if (!db) return null;

    const pending = (await getAllExamRequests()).filter(r => r.synced === false);
    if (!pending.length) return null;
    if (!navigator.onLine) return { ok: 0, fail: pending.length, offline: true };

    let ok = 0, fail = 0;

    for (const rec of pending) {
        try {
            let res;
            if (rec.pendingDelete) {
                // حذف مؤجّل: يُحذف من السيرفر إن كان له معرّف حقيقي
                res = rec.requestId
                    ? await QMC.deleteExamRequest(rec)
                    : { ok: true, error: '' };
            } else {
                res = await QMC.saveExamRequest(examRequestPayload(rec));
            }

            if (!res.ok) throw new Error(res.error || 'رفض السيرفر الطلب');

            // النسخة المؤقتة تُحذف؛ ستعود من السيرفر بمعرّفها الحقيقي
            await deleteExamRequestLocal(rec.key);
            ok++;
        } catch (err) {
            console.warn("❌ فشل مزامنة ترشيح:", rec.key, err);
            await putExamRequest(Object.assign({}, rec, {
                synced: false,
                syncError: (err && err.message) || String(err),
            }));
            fail++;
        }
    }

    try {
        await fetchExamRequestsFromServer();
    } catch (err) {
        console.warn("تعذّر تحديث قائمة الترشيحات بعد المزامنة:", err);
    }

    return { ok: ok, fail: fail };
}

// جسم الإرسال للسيرفر من سجل محلي
function examRequestPayload(rec) {
    return {
        request_id           : rec.requestId || null,
        student_no           : rec.studentNo,
        exam_type            : rec.examType,
        part_from            : rec.partFrom,
        part_to              : rec.partTo,
        status               : rec.status || "P",
        // الترشيح الجديد بلا لجنة كأندرويد: السيرفر يختار لجنة الطالب لنوعه ومركز
        // حلقته. فاللجنة المحلّية لجنةُ المستخدم الرئيسة، وقد لا تكون لجنته.
        session_id           : rec.requestId ? (rec.sessionId || null) : null,
        exam_date            : rec.examDate || null,
        exam_prayer_time_code: rec.prayerCode || null,
        place_no             : rec.placeNo || null,
    };
}

async function loadExamRequests() {
    const list = document.getElementById('requestsList');
    if (!list) return;

    // اعرض المخزون المحلي فوراً (يعمل دون اتصال)
    _examRequests = await getAllExamRequests();
    renderExamRequests();

    if (!navigator.onLine) return;

    // ارفع المعلّق أولاً ثم اسحب المعتمد
    try {
        const synced = await syncExamRequests();
        if (!synced) await fetchExamRequestsFromServer();
    } catch (err) {
        console.warn("تعذّر تحديث طلبات الاختبار:", err);
    }

    _examRequests = await getAllExamRequests();
    renderExamRequests();
}

// أسماء الحالات وألوانها — مطابقة لـ _statusColor في Flutter
// P معلّق • A مقبول • S ناجح • R مرفوض • F إعادة
const EXAM_STATUS_FALLBACK = {
    P: 'معلّق', PENDING: 'معلّق',
    A: 'مقبول', APPROVED: 'مقبول', ACTIVE: 'مقبول',
    S: 'ناجح',
    R: 'مرفوض', REJECTED: 'مرفوض',
    F: 'إعادة',
};
const EXAM_STATUS_CLASS = {
    P: 'req-pending', PENDING: 'req-pending',
    A: 'req-done', S: 'req-done', APPROVED: 'req-done', ACTIVE: 'req-done',
    R: 'req-rejected', REJECTED: 'req-rejected',
    F: 'req-repeat',
};

function examStatusBadge(status) {
    const s = String(status || '').toUpperCase();
    // الثابت الصحيح في السيرفر هو QMC_EXAM_STATUS
    const name = examLookupName('QMC_EXAM_STATUS', status);
    const label = (name && String(name) !== String(status))
        ? name
        : (EXAM_STATUS_FALLBACK[s] || cellValue(status) || '—');
    const cls = EXAM_STATUS_CLASS[s] || 'req-other';
    return `<span class="req-badge ${cls}">${escapeHtml(label)}</span>`;
}

function examRequestCardHtml(r) {
    const student = _studentsCache.find(s => Number(s.id) === Number(r.studentNo));
    const name = r.studentName || fullStudentName(student) || `الطالب ${r.studentNo}`;

    const parts = (r.partFrom && r.partTo)
        ? (r.partFrom === r.partTo
            ? (JUZ_NAMES[r.partFrom] || ('الجزء ' + r.partFrom))
            : `${JUZ_NAMES[r.partFrom] || r.partFrom} - ${JUZ_NAMES[r.partTo] || r.partTo}`)
        : '';

    // كل معلومة في سطر مستقل بأيقونتها بدل صفّ واحد طويل
    const rows = [];
    const line = (icon, color, text) => {
        if (!text) return;
        rows.push(`<div class="req-row"><i class="fas ${icon}" style="color:${color}"></i>` +
                  `<span>${escapeHtml(text)}</span></div>`);
    };

    line('fa-clipboard-check', '#FF9800',
         [examLookupName('EXAM_TYPE', r.examType), parts].filter(Boolean).join(' • '));
    line('fa-users', 'var(--primary)', r.circleName);
    line('fa-landmark', '#5f6368', r.sessionName);

    const dateText = r.examDate ? String(r.examDate).split('T')[0] : '';
    const prayer = r.prayerCode ? examLookupName('EXAM_PRAYER_TIME_CODE', r.prayerCode) : '';
    line('fa-calendar-day', '#137333',
         [dateText, prayer].filter(Boolean).join(' — '));

    // الدرجة تظهر فقط إن رصدتها اللجنة
    const avg = (r.examAvg === null || r.examAvg === undefined || r.examAvg === '')
        ? null : Number(r.examAvg);
    if (avg !== null && !Number.isNaN(avg)) {
        rows.push(`<div class="req-row req-grade"><i class="fas fa-star" style="color:#e8710a"></i>` +
                  `<span>المعدل: <b>${escapeHtml(String(avg))}</b></span></div>`);
    }

    const editable = (String(r.status).toUpperCase() === 'P');
    const key = escapeHtml(String(r.key));
    const actions = editable ? `
        <div class="student-actions">
            <button class="act-btn" title="تعديل الترشيح" onclick="editExamRequest('${key}')"><i class="fas fa-pen" style="color:var(--primary)"></i></button>
            <button class="act-btn" title="حذف الترشيح" onclick="removeExamRequest('${key}')"><i class="fas fa-trash" style="color:#c5221f"></i></button>
        </div>` : '';

    // حالة الرفع: بانتظار الرفع أو رفض من السيرفر
    let pendingHtml = '';
    if (r.synced === false) {
        const err = (extractArabicError(r.syncError) || '').trim();
        pendingHtml = err
            ? `<span class="req-badge req-err" title="${escapeHtml(err)}" data-err="${escapeHtml(err)}" onclick="showSyncErrorDetails(this.dataset.err)">⚠️ رُفض</span>`
            : `<span class="req-badge req-wait">⏳ بانتظار الرفع</span>`;
    }

    return `
    <div class="student-card req-card">
        <div class="student-card-head">
            <span class="student-name">${escapeHtml(name)}</span>
            <span class="req-badges">${pendingHtml}${examStatusBadge(r.status)}</span>
        </div>
        <div class="req-body">${rows.join('')}</div>
        ${actions}
    </div>`;
}

function renderExamRequests() {
    const wrap  = document.getElementById('requestsList');
    const empty = document.getElementById('requestsEmpty');
    if (!wrap) return;

    const searchEl = document.getElementById('requestSearch');
    const q = normalizeAr(searchEl ? searchEl.value : '').toLowerCase();

    // المعلَّم للحذف يختفي فوراً وإن لم يصل السيرفر بعد
    let list = _examRequests.filter(r => !r.pendingDelete);
    // ⏰ من تنبيه «ترشيحات بانتظار الاختبار»: ما مضى موعده بلا نتيجة وحده
    renderOverdueBar();
    if (_reqOverdueOnly) list = list.filter(isOverdueNomination);
    // 🕌 الحلقة الحالية
    if (currentCircleScope() != null) list = list.filter(r => inCircleScope(r.studentNo));
    if (q) {
        list = list.filter(r => {
            const student = _studentsCache.find(s => Number(s.id) === Number(r.studentNo));
            const name = r.studentName || fullStudentName(student) || '';
            return normalizeAr(name).toLowerCase().indexOf(q) !== -1 ||
                   String(r.studentNo || '').indexOf(q) !== -1;
        });
    }

    wrap.innerHTML = list.map(examRequestCardHtml).join('');

    if (empty) {
        empty.style.display = list.length ? 'none' : 'block';
        empty.textContent = _reqOverdueOnly && !q
            ? 'لا ترشيحات مضى موعدها بلا نتيجة على هذا الجهاز — اسحب الطلبات من جديد بالاتصال'
            : _examRequests.length
            ? 'لا نتائج مطابقة لبحثك'
            : 'لا توجد ترشيحات بعد — اضغط «ترشيح طالب» للبدء';
    }
}

/* ⏰ (2026-11-13) نظير ExamRequestsScreen(overdueOnly) — شرط a_oldnom نفسه:
   مقبول (A) + للمستخدم صلاحية تعديله (عضو اللجنة: can_edit) + موعده قبل اليوم */
let _reqOverdueOnly = false;

function isOverdueNomination(r) {
    if (String(r.status || '').toUpperCase() !== 'A' || !r.canEdit) return false;
    const d = String(r.examDate || '').split('T')[0];
    if (!d) return false;
    const t = new Date();
    const today = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
    return d < today;
}

function renderOverdueBar() {
    const list = document.getElementById('requestsList');
    if (!list) return;
    let bar = document.getElementById('reqOverdueBar');
    if (!_reqOverdueOnly) { if (bar) bar.remove(); return; }
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'reqOverdueBar';
        bar.className = 'req-overdue-bar';
        list.parentNode.insertBefore(bar, list);
    }
    bar.innerHTML = '<i class="fas fa-clock"></i><span>الترشيحات التي مضى موعدها بلا نتيجة</span>' +
        '<button type="button" onclick="showAllNominations()">عرض الكلّ</button>';
}

function showAllNominations() {
    _reqOverdueOnly = false;
    renderExamRequests();
}

function openOverdueNominations() {
    _reqOverdueOnly = true;
    const b = document.querySelector('.tab-btn[data-tab="requestsTab"]');
    if (typeof openTab === 'function') openTab('requestsTab', b);
}

function editExamRequest(key) {
    const r = _examRequests.find(x => String(x.key) === String(key));
    if (!r) return showAlert("لم يُعثر على الطلب");
    openExamRequestForm(r);
}

async function removeExamRequest(key) {
    const r = _examRequests.find(x => String(x.key) === String(key));
    if (!r) return showAlert("لم يُعثر على الطلب");

    const student = _studentsCache.find(s => Number(s.id) === Number(r.studentNo));
    const name = r.studentName || fullStudentName(student) || `الطالب ${r.studentNo}`;
    const onServer = !!r.requestId;

    const ok = await showConfirm({
        title: "حذف الترشيح",
        message: `${name}\n${examLookupName('EXAM_TYPE', r.examType)}\n\n` +
                 (onServer ? "سيُحذف من السيرفر ومن هذا الجهاز."
                           : "لم يُرفع بعد، فسيُحذف من هذا الجهاز فقط."),
        confirmText: "حذف",
        danger: true,
        icon: "🗑️",
    });
    if (!ok) return;

    // لم يُرفع أصلاً ⇒ حذف محلي مباشر
    if (!onServer) {
        await deleteExamRequestLocal(r.key);
        _examRequests = await getAllExamRequests();
        renderExamRequests();
        return showToast("تم حذف الترشيح");
    }

    // مرفوع: علّمه للحذف ثم نفّذ إن توفّر الاتصال، وإلا انتظر عودته
    await putExamRequest(Object.assign({}, r, {
        synced: false, pendingDelete: true, syncError: '',
    }));
    _examRequests = await getAllExamRequests();
    renderExamRequests();

    if (!navigator.onLine) {
        return showToast("سيُحذف من السيرفر عند عودة الاتصال");
    }

    const result = await syncExamRequests();
    _examRequests = await getAllExamRequests();
    renderExamRequests();

    if (result && result.fail > 0) {
        const failed = _examRequests.find(x => String(x.key) === String(key));
        return showAlert({
            title: "تعذّر الحذف من السيرفر",
            message: (failed && (extractArabicError(failed.syncError) || failed.syncError))
                     || "خطأ غير معروف",
            icon: "⚠️",
        });
    }
    showToast("تم حذف الترشيح");
}

// دور المسمّع في الحلقة (emp_role) — نفس ترميز تطبيق Flutter
const CIRCLE_ROLE_NAMES = { M: 'معلّم أساسي', A: 'مساعد', S: 'بديل (نيابةً)', Q: 'استعلام فقط' };

function circleRoleLabel(role) {
    const r = String(role || '').trim().toUpperCase();
    return CIRCLE_ROLE_NAMES[r] || (r ? r : 'غير محدّد');
}

// عرض كل حلقات المسمّع (قد تكون أكثر من واحدة في نفس الوقت)
async function renderCirclesList() {
    const wrap  = document.getElementById('circlesList');
    const count = document.getElementById('circlesCount');
    if (!wrap) return;

    const circles = await getCirclesFromDb();
    const emp = await getEmpRecord();

    // احتياط: لم تُجلب الحلقات بعد → اعرض حلقة empdata الواحدة
    let rows = circles;
    let isFallback = false;
    if (!rows.length && emp && emp.CIRCLE_NO) {
        isFallback = true;
        rows = [{
            circleNo  : Number(emp.CIRCLE_NO),
            circleName: emp.CIRCLE_NAME || '',
            centerName: emp.CENTER_NAME || '',
            empRole   : '',
        }];
    }

    if (!rows.length) {
        wrap.innerHTML = `<div class="circles-empty">لم تُجلب حلقاتك بعد — اضغط «تحديث بياناتي من السيرفر».</div>`;
        if (count) count.textContent = '';
        updateEmpChipSub([], emp);
        return;
    }

    rows.sort((a, b) => Number(a.circleNo) - Number(b.circleNo));

    wrap.innerHTML = rows.map(c => {
        const role = String(c.empRole || '').trim().toUpperCase();
        const badge = (!isFallback && role)
            ? `<span class="role-badge role-${escapeHtml(role)}">${escapeHtml(circleRoleLabel(role))}</span>`
            : '';
        const meta = [
            `رقم ${c.circleNo}`,
            c.centerName ? escapeHtml(c.centerName) : ''
        ].filter(Boolean).join(' • ');

        return `
        <div class="circle-row">
            <div class="circle-main">
                <span class="circle-name">${escapeHtml(c.circleName || ('حلقة ' + c.circleNo))}</span>
                <span class="circle-meta">${meta}</span>
            </div>
            ${badge}
        </div>`;
    }).join('');

    if (count) {
        if (isFallback) {
            count.textContent = 'من بيانات الموظف';
        } else {
            // نُبرز كم حلقة تُدرّسها فعلاً — لأنها وحدها التي يظهر طلابها
            const teaching = rows.filter(c => {
                const r = String(c.empRole || '').trim().toUpperCase();
                return r === 'M' || r === 'A' || r === 'S';
            }).length;
            const total = rows.length === 1 ? 'حلقة واحدة' : `${rows.length} حلقات`;
            count.textContent = (teaching && teaching !== rows.length)
                ? `${total} · تُدرّس ${teaching}`
                : total;
        }
    }

    updateEmpChipSub(isFallback ? [] : rows, emp);
}

// سطر الشريط أعلى شاشة النشاط: يوضّح تعدّد الحلقات بدل عرض واحدة فقط
function updateEmpChipSub(circles, emp) {
    const el = document.getElementById('empChipSub');
    if (!el) return;

    const center = (emp && emp.CENTER_NAME) ? emp.CENTER_NAME : '';

    let text;
    if (circles.length > 1) {
        text = `${circles.length} حلقات`;
    } else if (circles.length === 1) {
        text = circles[0].circleName || ('حلقة ' + circles[0].circleNo);
    } else if (emp && emp.CIRCLE_NAME) {
        text = emp.CIRCLE_NAME;
    } else {
        text = 'اضغط لعرض بيانات المركز والحلقة';
        return void (el.textContent = text);
    }

    el.textContent = center ? `${text} — ${center}` : text;
}

/* =========================================================
   وضع التشخيص: كونسول داخل التطبيق + سجل أخطاء يبقى بعد الانهيار
   ========================================================= */

function getRecordedErrors() {
    try { return JSON.parse(localStorage.getItem('qmc_errors') || '[]'); }
    catch (_) { return []; }
}

function isDebugMode() {
    return localStorage.getItem('qmc_debug') === '1';
}

async function toggleDebugMode() {
    const on = isDebugMode();

    if (on) {
        localStorage.removeItem('qmc_debug');
        refreshDebugPanel();
        return showAlert({
            title: "أُوقف وضع التشخيص",
            message: "سيختفي الكونسول بعد إعادة تحميل التطبيق.",
            icon: "🐞",
        });
    }

    const ok = await showConfirm({
        title: "تفعيل وضع التشخيص",
        message: "سيظهر زر كونسول عائم داخل التطبيق لعرض الأخطاء.\n\n" +
                 "سيُعاد تحميل التطبيق الآن.",
        confirmText: "تفعيل",
        icon: "🐞",
    });
    if (!ok) return;

    localStorage.setItem('qmc_debug', '1');
    location.reload();
}

// تقرير نصّي جاهز للإرسال (نسخ إلى الحافظة)
async function copyDebugReport() {
    const errors = getRecordedErrors();

    const swError = localStorage.getItem('qmc_sw_error');
    const swState = ('serviceWorker' in navigator)
        ? (navigator.serviceWorker.controller ? 'نشط ✅' : (swError ? 'فشل ❌' : 'غير مُفعَّل'))
        : 'غير مدعوم';

    const lines = [
        "تقرير تشخيص — تطبيق الصفوة",
        "النسخة: " + (localStorage.getItem('appVersion') || '-'),
        "المستخدم: " + (getCurrentUser() || '-'),
        "المتصفح: " + navigator.userAgent,
        "الاتصال: " + (navigator.onLine ? 'متصل' : 'دون اتصال'),
        // الحاسم في مشاكل العمل دون اتصال: السياق الآمن وحالة Service Worker
        "سياق آمن: " + (window.isSecureContext ? 'نعم ✅' : 'لا ❌'),
        "العمل دون اتصال: " + swState,
        swError ? ("سبب فشل SW: " + swError) : null,
        "تاريخ الجهاز: " + new Date().toString(),
        "عدد الأخطاء: " + errors.length,
        "──────────────",
    ].filter(Boolean);

    errors.forEach((e, i) => {
        lines.push(`${i + 1}) [${e.kind}] ${e.msg}` + (e.at ? `\n    عند: ${e.at}` : '') + `\n    ${e.t}`);
    });

    const text = lines.join('\n');

    try {
        await navigator.clipboard.writeText(text);
        showToast("تم نسخ التقرير");
    } catch (_) {
        // بديل للمتصفحات القديمة التي لا تدعم الحافظة
        showAlert({ title: "تقرير التشخيص", message: text, icon: "🐞" });
    }
}

function clearRecordedErrors() {
    localStorage.removeItem('qmc_errors');
    refreshDebugPanel();
    showToast("تم مسح سجل الأخطاء");
}

function refreshDebugPanel() {
    const state = document.getElementById('debugState');
    const count = document.getElementById('debugErrorCount');
    const box   = document.getElementById('debugErrors');
    const label = document.getElementById('debugToggleLabel');

    const on = isDebugMode();
    if (state) {
        state.textContent = on ? "مُفعَّل ✅" : "متوقّف";
        state.style.color = on ? "#137333" : "";
    }
    if (label) label.textContent = on ? "إيقاف" : "تفعيل";

    // الحالة الأمنية وحالة العمل دون اتصال — أهم سطرين في التشخيص
    const secure = document.getElementById('debugSecure');
    if (secure) {
        const isSec = !!window.isSecureContext;
        secure.textContent = isSec ? "نعم ✅" : "لا ❌ (اتصال غير موثوق)";
        secure.style.color = isSec ? "#137333" : "#c5221f";
    }

    const swEl = document.getElementById('debugSw');
    if (swEl) {
        const swError = localStorage.getItem('qmc_sw_error');
        const active = ('serviceWorker' in navigator) && navigator.serviceWorker.controller;
        swEl.textContent = active ? "نشط ✅" : (swError ? "فشل ❌" : "غير مُفعَّل");
        swEl.style.color = active ? "#137333" : (swError ? "#c5221f" : "");
        if (swError) swEl.title = swError;
    }

    const errors = getRecordedErrors();
    if (count) count.textContent = String(errors.length);

    if (!box) return;
    if (!errors.length) {
        box.innerHTML = '<div class="debug-empty">لا أخطاء مسجّلة</div>';
        return;
    }

    // الأحدث أولاً
    box.innerHTML = errors.slice().reverse().map(e =>
        `<div class="debug-row">
            <span class="debug-kind">${escapeHtml(e.kind)}</span>
            <span class="debug-msg">${escapeHtml(e.msg)}</span>
            ${e.at ? `<span class="debug-at">${escapeHtml(e.at)}</span>` : ''}
        </div>`
    ).join('') +
    `<button class="btn-cancel" style="margin-top:8px;width:100%" onclick="clearRecordedErrors()">مسح السجل</button>`;
}

// إظهار طرفَي معرّف الجهاز فقط (لا داعي لعرضه كاملاً)
function maskDeviceId(id) {
    const s = String(id);
    return s.length <= 12 ? s : s.slice(0, 6) + "…" + s.slice(-4);
}

// دالة موحدة لعرض البيانات في الواجهة (شاشة الإعدادات + شريط شاشة النشاط)
function displayEmpData(data) {
    const name = data.EMP_NAME || data.emp_name || "";

    /* ⚠️ **قالبٌ بلا حارس يطبع «null - null».** الحقلان يصلان فارغين لمن
       لا مقعد له في مركزٍ بعينه — والمشرف العامّ منهم: مقعده في الجذر لا
       في مركز. والقالب النصّي يحوّل `null` إلى الكلمة نفسها، فتُعرض كأنها
       بيانات. فيُبنى السطر من الموجود وحده، ويُقال «غير محدّد» عند غيابهما
       معاً. */
    const join = (no, nm) => {
        const parts = [];
        if (no != null && String(no).trim() !== '' && String(no) !== 'null') {
            parts.push(String(no).trim());
        }
        if (nm != null && String(nm).trim() !== '' && String(nm) !== 'null') {
            parts.push(String(nm).trim());
        }
        return parts.length ? parts.join(' - ') : 'غير محدّد';
    };

    const center = join(data.CENTER_NO, data.CENTER_NAME);
    const circle = join(data.CIRCLE_NO, data.CIRCLE_NAME);

    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    };

    set("empName", name);
    set("centerInfo", center);
    set("circleInfo", circle);   // بقي لتوافق أي نسخة قديمة من الصفحة

    // الشريط المضغوط أعلى شاشة النشاط (سطر الحلقات تضبطه renderCirclesList)
    set("empChipName", name || getCurrentUser() || "غير معروف");
    renderCirclesList();
}

async function handleLogout() {
    const pending = await countPendingRecords();
    const pendingReq = await countPendingExamRequests();

    const pendingCourse = (typeof countPendingCourseResults === 'function')
        ? await countPendingCourseResults() : 0;

    const pendingClaims = window.QmcClaims ? QmcClaims.pendingCount() : 0;
    const bits = [];
    if (pending) bits.push(`${pending} سجل نشاط`);
    if (pendingClaims) bits.push(`${pendingClaims} مطالبة مصروفات`);
    if (pendingReq) bits.push(`${pendingReq} ترشيح اختبار`);
    if (pendingCourse) bits.push(`${pendingCourse} نتيجة دورة`);
    const warn = bits.length
        ? `\n\n⚠️ يوجد ${bits.join(' و')} لم يُرفع بعد — ارفعه أولاً حتى لا تفقده.`
        : '';

    const ok = await showConfirm({
        title: "تسجيل الخروج",
        message: "سيتم إنهاء جلستك على هذا الجهاز." + warn,
        confirmText: "خروج",
        danger: true,
        icon: "🚪",
    });

    if (ok) {
        // 🔔 (12-04) رمز الإشعارات يُحذف من السيرفر والتوكن ما زال — لا يصل الخارجَ
        //    إشعارُ غيره (push_fcm.js؛ مهلة 4 ث ولا يمنع الخروج)
        if (window.QmcPush) { try { await QmcPush.unregister(); } catch (_) {} }
        localStorage.removeItem("user_name");
        localStorage.removeItem("device_id");
        // ⚠️ وعلامةُ مزامنة الحلقات: الجلسة الجديدة تبدأ من «غير معروف»، فلا
        //    تُصفّى طلبةُ من دخل بلا اتصالٍ قبل أوّل مزامنة له.
        localStorage.removeItem("circles_synced_user");
        // والصلاحيات: لا يرثها الحساب التالي على الجهاز
        localStorage.removeItem("user_access");
        localStorage.removeItem("user_access_user");
        // تفريغ مخزن الإعدادات كما طلب سابقاً
        const req = indexedDB.open("QuranProjectDB");
        req.onsuccess = (e) => {
            const db = e.target.result;
            const tx = db.transaction("settings", "readwrite");
            tx.objectStore("settings").clear();
            tx.oncomplete = () => window.location.replace("login.html");
        };
    }
}

/* 🔄 سحبٌ صامت عند فتح التطبيق (2026-11-13) — نظير التحديث التلقائيّ في أندرويد.
   متّصلٌ فقط؛ الفشل يبقى في الكونسول والبيانات المحلية تُعرض كما هي. */
function autoPullOnOpen() {
    if (!getCurrentUser() || !navigator.onLine) return;
    pullRecordsFromServer({ silent: true })
        .then(() => { if (typeof refreshSettingsInfo === 'function') refreshSettingsInfo(); })
        .catch(err => console.warn("تعذّر السحب التلقائيّ:", err));
}

// سحبٌ واحد في وقتٍ واحد: التلقائيّ والزرّ ويوم المحفّظ قد تتزامن
let _pullInFlight = null;
function pullRecordsFromServer(opts) {
    if (_pullInFlight) return _pullInFlight;
    _pullInFlight = _pullRecordsFromServer(opts || {})
        .finally(() => { _pullInFlight = null; });
    return _pullInFlight;
}

async function _pullRecordsFromServer(opts) {
    const puserName = getCurrentUser();
    const syncContainer = opts.silent ? null : getSyncMessageContainer();

    if (!puserName) {
        console.warn("⚠️ لا يوجد اسم مستخدم مسجل لسحب البيانات.");
        return;
    }

    if (syncContainer) {
        syncContainer.innerHTML = `<span id="pullStatus" style="margin-inline-end:10px; color:var(--primary); font-weight:bold;">🔄 جاري تحديث بيانات الحلقة والطلاب...</span>`;
    }

    // 🩺 الخطوة الجارية تُذكر في رسالة الفشل — «فشل التحديث» وحدها لا تفرّق
    //    بين شبكةٍ منقطعة وسيرفرٍ رافض وقاعدةِ جهازٍ معطوبة
    let step = "فتح قاعدة بيانات الجهاز";
    try {
        const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open("QuranProjectDB");
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });

        // 1. جلب البيانات من السيرفر بالتوازي (موحّد عبر QMC مع X-Device-Id)
        const tagged = (p, label) => p.catch(e => {
            step = label;
            throw e;
        });
        step = "جلب الأنشطة والطلاب من السيرفر";
        const [recordsData, studentsData] = await Promise.all([
            tagged(QMC.pullCircleActivity(puserName), "جلب أنشطة الحلقة (circleActivity)"),
            tagged(QMC.pullStudents(puserName), "جلب الطلاب (getStudentByUser)")
        ]);

        const remoteRecords = recordsData.items || [];
        const remoteStudents = studentsData.items || [];

        // 2. فتح معاملة واحدة لكل من السجلات والطلاب
        step = "حفظ الطلاب والأنشطة على الجهاز";
        const tx = db.transaction(["records", "students"], "readwrite");
        const storeRec = tx.objectStore("records");
        const storeStu = tx.objectStore("students");
        const indexRec = storeRec.index("student_date_type");

        // --- حفظ الطلاب: المفتاح student_no (وهو ما يطلبه saveActivity) ---
        let missingStudentNo = 0;
        const idNoToStudentNo = {};   // لترجمة الأنشطة القديمة المخزّنة برقم الهوية

        for (const s of remoteStudents) {
            const pick = (...vals) => vals.find(v => v !== undefined && v !== null && v !== '') || '';

            const studentNo = pick(s.student_no, s.studentno, s.studentNo, s.STUDENT_NO);
            const idNo      = pick(s.id_no, s.idNo, s.idno, s.ID_NO);

            if (!studentNo) { missingStudentNo++; continue; }   // بلا رقم طالب لا يمكن حفظ نشاط له

            const key = Number(studentNo);
            if (idNo) idNoToStudentNo[String(idNo)] = key;

            const existing = await new Promise(r => {
                const req = storeStu.get(key);
                req.onsuccess = () => r(req.result);
                req.onerror   = () => r(null);
            });

            storeStu.put(Object.assign({}, existing || {}, {
                id      : key,
                idNo    : String(pick(idNo, existing && existing.idNo)),
                fName   : pick(s.first_name,   s.fName, s.fname, existing && existing.fName),
                pName   : pick(s.father_name,  s.pName, s.pname, existing && existing.pName),
                gName   : pick(s.gfather_name, s.gName, s.gname, existing && existing.gName),
                lName   : pick(s.family_name,  s.lName, s.lname, existing && existing.lName),
                circleNo: (s.circle_no != null) ? Number(s.circle_no)
                                                : (existing ? existing.circleNo : null),
            }));
        }

        if (missingStudentNo) {
            console.warn(`⚠️ تُجوهل ${missingStudentNo} طالباً لأن السيرفر لم يُرجع لهم student_no`);
        }

        // 🧹 (2026-11-17) من لم يعد في جواب السيرفر (نُقل، أو تغيّرت حالته من غير
        //    «منتظم/إضافي») يُحذف من الجهاز — كان يبقى ظاهرًا ولو خرج ودخل، فالخروج
        //    لا يمحو بيانات المستخدم نفسه. يُبقى من له نشاطٌ لم يُرفع بعد.
        if (Array.isArray(studentsData.items) && !studentsData.hasMore && !missingStudentNo) {
            const keep = {};
            for (const s of remoteStudents) {
                const no = Number(s.student_no || s.studentno || s.studentNo || s.STUDENT_NO || 0);
                if (no) keep[no] = true;
            }
            const [localStu, localRec] = await Promise.all([
                new Promise(r => { const q = storeStu.getAll(); q.onsuccess = e => r(e.target.result || []); q.onerror = () => r([]); }),
                new Promise(r => { const q = storeRec.getAll(); q.onsuccess = e => r(e.target.result || []); q.onerror = () => r([]); }),
            ]);
            const pending = {};
            localRec.forEach(x => { if (!x.synced) pending[Number(x.student)] = true; });
            let dropped = 0;
            for (const s of localStu) {
                const id = Number(s.id);
                if (!keep[id] && !pending[id]) { storeStu.delete(s.id); dropped++; }
            }
            if (dropped) console.log(`🧹 حُذف ${dropped} طالبًا لم يعودوا في حلقاتك`);
        }

        // --- حفظ السجلات --- (storeRemoteRecords، مشتركٌ مع سحب اليوم المختار)
        const { remoteKeys, translatedByIdNo } =
            await storeRemoteRecords(storeRec, remoteRecords, idNoToStudentNo);

        // 🧹 (2026-11-17) ما حُذف أو نُقل على السيرفر يُحذف من الجهاز: سجلٌّ مرفوع في
        //    نافذة السحب (آخر 6 أيام) لم يعد في جوابه. لا يُطبَّق إن كان الجواب مقطوعًا
        //    (hasMore) فلا يُحذف ما لم يصل.
        // ⚠️ (11-29) والجواب الفارغ لا يمحو: معالج circleActivity صار يردّ قائمةً
        //    فارغة لتوكنٍ لا يخصّ صاحب الرابط (لا خطأ)، فكان يمسح سجلّات الأسبوع
        if (!recordsData.hasMore && remoteRecords.length > 0 && remoteRecords.length < 250) {
            const minDate = ymdLocal(new Date(Date.now() - 6 * 86400000));
            const localAll = await new Promise(r => {
                const req = storeRec.getAll();
                req.onsuccess = e => r(e.target.result || []);
                req.onerror   = () => r([]);
            });
            const pulledStudents = {};
            Object.keys(idNoToStudentNo).forEach(k => { pulledStudents[idNoToStudentNo[k]] = true; });
            for (const l of localAll) {
                if (!l.synced || !l.date || l.date < minDate) continue;
                if (!pulledStudents[Number(l.student)]) continue;   // طالبٌ لم يصل في السحب
                if (!remoteKeys[l.student + '|' + l.date + '|' + Number(l.type)]) storeRec.delete(l.id);
            }
        }

        // انتظر حتى تكتمل المعاملة بالكامل
        await new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });

        if (translatedByIdNo) {
            console.log(`ℹ️ تُرجم ${translatedByIdNo} سجلاً من رقم الهوية إلى رقم الطالب`);
        }

        if (syncContainer) {
            const statusEl = document.getElementById("pullStatus");
            if (statusEl) {
                statusEl.style.color = "#27ae60";
                statusEl.innerHTML = `✅ تم تحديث ${remoteStudents.length} طالب و ${remoteRecords.length} سجل.`;
                setTimeout(() => statusEl.remove(), 5000);
            }
        }

        if (typeof refreshAll === "function") refreshAll();

    } catch (err) {
        console.error("❌ خطأ أثناء المزامنة:", err);
        if (syncContainer) {
            const statusEl = document.getElementById("pullStatus");
            // AbortError = مهلة الـ20 ثانية في apiFetch؛ TypeError = لا شبكة/حُجب الطلب
            const why = (err && err.name === "AbortError") ? "انتهت مهلة الاتصال"
                      : (err && (err.message || err.name)) || String(err);
            if (statusEl) statusEl.innerHTML = `❌ فشل التحديث عند: ${escapeHtml(step)}` +
                `<br><small style="font-weight:normal">${escapeHtml(why)}</small>`;
        }
    }
}


/* 🧩 (2026-11-29) سجلّات السيرفر إلى مخزن records — مصدرٌ واحد للسحب العامّ
   (circleActivity: آخر 7 أيام) ولسحب اليوم المختار (getCircleActivity).
   المفاتيح بحروفٍ صغيرة من ORDS؛ والآيتان fromrange/torange في الأولى و
   fromayano/toayano في الثانية. يُرجع { remoteKeys, translatedByIdNo }. */
async function storeRemoteRecords(storeRec, remoteRecords, idNoToStudentNo) {
    const indexRec = storeRec.index("student_date_type");
    const remoteKeys = {};   // «طالب|تاريخ|نوع» لكل ما أعاده السيرفر — لحذف ما زال منه
    let translatedByIdNo = 0;
    idNoToStudentNo = idNoToStudentNo || {};

    // 🔁 المراجعة الثانية: على السيرفر النوع 2 مرّتين في اليوم، وعلى الجهاز
    //    الثانية 22 (الفهرس الفريد). الحقل kind إن أرسله السيرفر هو الحَكَم؛
    //    وإلا فالأصغر رقمًا (tagno) هي الأولى. بدونه كان السحب كلّه يسقط
    //    على الفهرس الفريد متى سجّل أحدٌ مراجعتين من تطبيق أندرويد.
    const secondReviewTags = {};
    const byDay = {};
    for (const r of remoteRecords) {
        if (Number(r.type) !== 2) continue;
        const tag = Number(r.tagno || r.tagNo || 0);
        const kind = String(r.kind || r.activity_type_kind || '').trim();
        if (kind === '2') { secondReviewTags[tag] = true; continue; }
        if (kind === '1') continue;
        const k = `${r.student_no || r.studentno || r.student}|${r.date}`;
        (byDay[k] = byDay[k] || []).push(tag);
    }
    Object.keys(byDay).forEach(k => {
        const tags = byDay[k].sort((a, b) => a - b);
        for (let i = 1; i < tags.length; i++) secondReviewTags[tags[i]] = true;
    });

    const firstDefined = (...vals) => {
        for (let i = 0; i < vals.length; i++) {
            if (vals[i] !== null && vals[i] !== undefined) return vals[i];
        }
        return '';
    };

    for (const remote of remoteRecords) {
        // معرّف الطالب في النشاط يجب أن يكون student_no ليلتقي مع مخزن الطلبة.
        // إن أرسل السيرفر رقم هوية بدلاً منه نترجمه عبر خريطة الطلاب المسحوبين.
        const rawStudent = String(
            firstDefined(remote.student_no, remote.studentno, remote.student)
        ).replace(/[\\"]/g, '').trim();

        let student = Number(rawStudent);
        if (idNoToStudentNo[rawStudent] !== undefined) {
            student = idNoToStudentNo[rawStudent];
            translatedByIdNo++;
        }

        const recordToSave = {
            student:     student,
            date:        String(remote.date).replace(/[\\"]/g, '').trim(),
            type:        (Number(remote.type) === 2
                          && secondReviewTags[Number(remote.tagno || remote.tagNo || 0)])
                             ? SECOND_REVIEW_TYPE : Number(remote.type),
            teacher:     String(firstDefined(remote.teacher, remote.inserted_by)).replace(/[\\"]/g, '').trim(),
            teacherName: (remote.teachername || remote.teacherName || "").replace(/[\\"]/g, '').trim(),
            fromRange:   Number(remote.fromrange || remote.fromayano || 0),
            toRange:     Number(remote.torange || remote.toayano || 0),
            // السيرفر قد يُرجع null لهذه الحقول — نُخزّنها فراغاً حتى لا تُطبع "null"
            partFrom:    firstDefined(remote.partfrom),
            partTo:      firstDefined(remote.partto),
            amount:      Number(remote.amount || 0),
            rating:      firstDefined(remote.rating),
            errors:      Number(remote.errors || 0),
            mark:        firstDefined(remote.mark),
            notes:       remote.notes || "",
            tagNo:       Number(remote.tagno || remote.tagNo || 0),
            sortOrder:   Number(remote.sortorder || 999),
            synced:      true
        };
        remoteKeys[recordToSave.student + '|' + recordToSave.date + '|' + recordToSave.type] = true;

        const local = await new Promise(r => {
            const req = indexRec.get([recordToSave.student, recordToSave.date, recordToSave.type]);
            req.onsuccess = e => r(e.target.result);
            req.onerror   = () => r(undefined);
        });

        // ⚠️ تعديلٌ محلّيّ لم يُرفع بعد هو الأحدث — لا يمحوه السحب
        //    (صار السحب يقع وحده عند الفتح، قبل أن يرفع المستخدم)
        if (local && !local.synced) continue;
        if (local) {
            recordToSave.id = local.id;
            // 🔑 (2026-11-17) لا يُمحى مفتاح السيرفر إن لم يُرسله السحب — بلا tagNo
            //    يصير تعديل التاريخ إضافةً جديدة ويُرفض الحذف
            if (!recordToSave.tagNo && local.tagNo) recordToSave.tagNo = Number(local.tagNo);
        }
        storeRec.put(recordToSave);
    }
    return { remoteKeys, translatedByIdNo };
}

/* 📅 (2026-11-29) يومٌ أو فترةٌ خارج نافذة السحب العامّ (آخر 6 أيام) ⇒ تُسحب من
   السيرفر حين تُفتح. كان «الحلقة» على 9/11 يقول «لا نشاط له» لطالبٍ رُصد له
   تسميع ذلك اليوم (بلاغ 11-29)، فمن صدّقه رصد اليوم ثانيةً. مرّةً لكل فترة في
   الجلسة ما نجحت؛ وما لم يُرفع على الجهاز لا يُمسّ. يُرجع true إن تغيّر شيء. */
const _rangePulled = {};
let _rangeInFlight = null;
async function pullRangeFromServer(from, to) {
    const user = getCurrentUser();
    if (!user || !from || !to || !navigator.onLine || !db) return false;
    const recent = ymdLocal(new Date(Date.now() - 6 * 86400000));
    if (to >= recent && from >= recent) return false;      // في نافذة السحب العامّ
    const key = user + '|' + from + '|' + to;
    if (_rangePulled[key]) return false;
    if (_rangeInFlight) { try { await _rangeInFlight; } catch (_) {} }
    if (_rangePulled[key]) return false;

    _rangeInFlight = (async () => {
        // الطرف الأعلى يومٌ بعده: ACTIVITY_DATE قد يحمل وقتًا و BETWEEN لا يشمله
        const p = to.split('-').map(Number);
        const toPlus = ymdLocal(new Date(p[0], p[1] - 1, p[2] + 1));
        const data = await QMC.pullCircleActivityRange(user, from, toPlus);
        const items = ((data && data.items) || []).filter(r => {
            const d = String(r.date || '').trim();
            return d >= from && d <= to;
        });
        const tx = db.transaction(["records", "students"], "readwrite");
        const storeRec = tx.objectStore("records");
        const { remoteKeys } = await storeRemoteRecords(storeRec, items, {});

        // 🧹 ما حُذف على السيرفر في الفترة نفسها يُحذف من الجهاز — المرفوع وحده،
        //    ولطلاب **حلقةٍ أعاد السيرفر سجلّاتها** (قاعدة Flutter نفسها): جوابٌ
        //    فارغ (توكنٌ لم يُقبل ⇒ قائمةٌ فارغة لا خطأ) لا يمحو شيئًا
        const circles = {};
        items.forEach(r => { const c = Number(r.circle_no || 0); if (c) circles[c] = true; });
        const [localRec, localStu] = await Promise.all([
            new Promise(r => { const q = storeRec.getAll(); q.onsuccess = e => r(e.target.result || []); q.onerror = () => r([]); }),
            new Promise(r => { const q = tx.objectStore("students").getAll(); q.onsuccess = e => r(e.target.result || []); q.onerror = () => r([]); }),
        ]);
        const mine = {};
        localStu.forEach(s => { if (circles[Number(s.circleNo)]) mine[Number(s.id)] = true; });
        for (const l of localRec) {
            if (!l.synced || !l.date || l.date < from || l.date > to) continue;
            if (!mine[Number(l.student)]) continue;
            if (!remoteKeys[l.student + '|' + l.date + '|' + Number(l.type)]) storeRec.delete(l.id);
        }
        await new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
        _rangePulled[key] = true;
        return true;
    })();
    try {
        return await _rangeInFlight;
    } catch (err) {
        console.warn("تعذّر جلب نشاط " + from + "…" + to + ":", err);
        return false;
    } finally {
        _rangeInFlight = null;
    }
}

// اسم آية مضغوط للتقرير: "القمر (10)"
function compactAyahLabel(id) {
    if (!id) return "";
    const label = AYAH_REVERSE[id];
    if (!label) return "";
    const m = /^سورة\s+(.+?)\s+آية\s+(\d+)/.exec(label);
    return m ? `${m[1]} (${m[2]})` : shortAyahLabel(id);
}

// 📖 مدى آيات: السورة نفسها ⇒ تُذكر مرّةً «المطففين (1-9)» (11-18)؛
// سورتان ⇒ «البقرة (250) - آل عمران (10)» بالفاصل المعطى
function ayahRangeLabel(fromId, toId, sep = ' - ') {
    const parse = id => {
        const m = /^سورة\s+(.+?)\s+آية\s+(\d+)/.exec(AYAH_REVERSE[id] || '');
        return m ? { s: m[1].trim(), a: m[2] } : null;
    };
    const f = parse(fromId), t = parse(toId);
    if (f && t && f.s === t.s) return f.a === t.a ? `${f.s} (${f.a})` : `${f.s} (${f.a}-${t.a})`;
    const a = compactAyahLabel(fromId), b = compactAyahLabel(toId);
    if (a && b) return a === b ? a : `${a}${sep}${b}`;
    return a || b;
}

// الاسم الثلاثي: الأول + الأب + العائلة
function tripleStudentName(s) {
    if (!s) return "";
    return `${s.fName || ''} ${s.pName || ''} ${s.lName || ''}`.replace(/\s+/g, ' ').trim();
}

const REPORT_EMOJI = { 1: "📖", 2: "🔄", 3: "🟢", 4: "🟡", 5: "🔴", 6: "✅", 7: "🏆" };

// سطر واحد مختصر لنشاط واحد
function buildReportLine(r) {
    const type = Number(r.type);
    const student = _studentsCache.find(s => Number(s.id) === Number(r.student));
    const name = tripleStudentName(student) || `الطالب ${r.student}`;
    const typeName = translateLookup("RECITATION_ATTENDANCE_TYPE", type);
    const emoji = REPORT_EMOJI[type] || "🔹";

    const parts = [];

    if (ATTENDANCE_ONLY_TYPES.indexOf(type) !== -1) {
        // حضور/غياب: الاسم والنوع فقط
        return `${emoji} *${name}* — ${typeName}`;
    }

    if (type === 6 || type === 7) {
        const from = JUZ_NAMES[r.partFrom] || "";
        const to   = JUZ_NAMES[r.partTo]   || "";
        // نفس الجزء ⇒ نذكره مرة واحدة
        if (from && to) parts.push(from === to ? from : `${from} - ${to}`);
        else if (from)  parts.push(from);
    } else {
        const range = ayahRangeLabel(r.fromRange, r.toRange);
        if (range) parts.push(range);
    }

    const pages = parseFloat(r.amount) || 0;
    if (pages > 0) parts.push(`عدد الصفحات: ${pages}`);

    const mark = parseFloat(r.mark) || 0;
    if (mark > 0) parts.push(`العلامة: ${mark}`);

    const grade = cellValue(translateLookup("ACTIVITY_GRADE", r.rating));
    if (grade && grade !== "0") parts.push(`التقدير: ${grade}`);

    const detail = parts.length ? ` ${parts.join('، ')}` : '';
    return `${emoji} *${name}* — ${typeName}${detail}`;
}

/* النصّ المعتاد — خيارٌ في نافذة المشاركة (share_card.js). null بلا تاريخٍ مختار */
async function buildClassicReportText(records, day) {
    // من «طلابي»: سجلّات اليوم المعروض؛ وإلا ما في التقرير
    const recs = records || lastDisplayedRecords;
    // النصّ المعتاد ليومٍ واحد؛ لفترةٍ تبقى البطاقة والمنسّق (يجمعان بالأيام)
    const dateInput = day || reportSingleDay();
    if (!dateInput || !recs.length) return null;

    const selectedDate = new Date(dateInput);
    const days = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

    let msg = `*📊 تقرير نشاط يوم ${days[selectedDate.getDay()]} (${dateInput})* 😇\n`;

    const circleLine = await reportCircleLine(recs);
    if (circleLine) msg += `*الحلقة:* ${circleLine}\n`;

    msg += `--------------------------\n`;
    recs.forEach(r => { msg += buildReportLine(r) + `\n`; });
    msg += `--------------------------\n`;
    msg += `_تم الإرسال عبر نظام إدارة التحفيظ_`;
    return msg;
}

/* 🖼️ (2026-11-13) «مشاركة» تفتح النافذة بأشكالها الأربعة: المعتاد · بطاقة + منسّق ·
   البطاقة وحدها · المنسّق وحده (share_card.js)، والمعتاد وحده إن لم تُحمَّل */
async function shareAsWhatsAppText() {
    if (!lastDisplayedRecords.length) {
        return showAlert("لا توجد سجلات لمشاركتها بهذه التصفية");
    }
    if (typeof openActivityShare === 'function') return openActivityShare();
    const msg = await buildClassicReportText();
    if (!msg) return showAlert("⚠️ يرجى اختيار التاريخ");
    await shareTextSafely(msg);
}

// اسم الحلقة (أو الحلقات) لترويسة التقرير
async function reportCircleLine(records) {
    let circles = await getCirclesFromDb();
    // حلقات السجلّات المُشارَكة وحدها — لا كل حلقات المعلّم (حلقتان واليوم في واحدة)
    if (records && records.length && circles.length) {
        const nos = {};
        records.forEach(r => {
            const s = _studentsCache.find(x => Number(x.id) === Number(r.student));
            if (s && s.circleNo != null) nos[Number(s.circleNo)] = 1;
        });
        const only = circles.filter(c => nos[Number(c.circleNo)]);
        if (only.length) circles = only;
    }
    if (circles.length) {
        return circles
            .sort((a, b) => Number(a.circleNo) - Number(b.circleNo))
            .map(c => c.circleName || ('حلقة ' + c.circleNo))
            .join('، ');
    }
    const emp = await getEmpRecord();
    return (emp && emp.CIRCLE_NAME) ? emp.CIRCLE_NAME : '';
}

/* مشاركة نص بلا ترميز URL.
   رابط wa.me يمرّر النص مرمّزاً، وواتساب الجوال لا يفكّ %0A فتصل الأسطر ملتصقة
   وتظهر الرموز حرفياً. لذا: المشاركة الأصلية أولاً، ثم النسخ للحافظة، والرابط أخيراً. */
async function shareTextSafely(text) {
    if (navigator.share) {
        try {
            await navigator.share({ text: text });
            return;
        } catch (err) {
            if (err && err.name === 'AbortError') return;   // ألغى المستخدم المشاركة
            console.warn("تعذّرت المشاركة الأصلية:", err);
        }
    }

    try {
        await navigator.clipboard.writeText(text);
        return showAlert({
            title: "تم نسخ التقرير",
            message: "افتح واتساب والصق التقرير في المحادثة.",
            icon: "📋",
        });
    } catch (err) {
        console.warn("تعذّر النسخ للحافظة:", err);
    }

    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
}


function getLastActivity(studentId, activityType) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);

    request.onsuccess = function(event) {
      const db = event.target.result;
      const tx = db.transaction("records", "readonly");
      const store = tx.objectStore("records");
      const index = store.index("student_date_type");

      // نفتح المدى لكل السجلات الخاصة بهذا الطالب (بغض النظر عن التاريخ والنوع حالياً)
      // التاريخ يبدأ من "0" والنوع من 0 لضمان شمول كل شيء
      const range = IDBKeyRange.bound(
        [Number(studentId), "0", 0],
        [Number(studentId), "9", 99]
      );

      // نفتح المؤشر بترتيب تنازلي (الأحدث أولاً)
      index.openCursor(range, "prev").onsuccess = function(e) {
        const cursor = e.target.result;
        if (cursor) {
          const record = cursor.value;
          
          // فلترة برمجية مرنة للنوع: تقارن القيمة سواء كانت نصاً أو رقماً
          if (String(record.type) === String(activityType)) {
            console.log("✅ وجدنا آخر نشاط مطابق:", record);
            resolve(record);
            return; // توقف فور إيجاد الأحدث
          }
          
          // إذا لم يطابق النوع، انتقل للسجل الذي قبله (أقدم منه)
          cursor.continue();
        } else {
          console.log("❌ لا يوجد سجلات مطابقة لهذا الطالب وهذا النوع.");
          resolve(null);
        }
      };

      tx.oncomplete = () => db.close();
    };

    request.onerror = () => reject("Error opening database");
  });
}

// حساب الاتجاه والآية التالية
function getNextAyah(record) {
  // التعديل هنا: استخدام المسميات الصحيحة من قاعدة بياناتك
  const from = Number(record.fromRange || 0);
  const to = Number(record.toRange || 0);
  
  let direction, nextAyah;

  const getSuraId = (id) => {
    const ayah = QURAN_DATA.find(a => a.id === id);
    return ayah ? ayah.s : null;
  };

  const currentSura = getSuraId(to);

  if (from < to) {
    direction = "forward";
    nextAyah = to + 1;
  } else {
    direction = "backward";
    let potentialNext = to + 1;
    if (getSuraId(potentialNext) === currentSura) {
      nextAyah = potentialNext;
    } else {
      nextAyah = to - 1;
    }
  }

  return { direction, nextAyah };
}

async function fillNextAyahFields(studentId, activityType) {
    // 1. تحديد الأنواع المسموح لها بالتعبئة التلقائية
    // 22 = المراجعة الثانية: خطّها من آخر مراجعةٍ ثانية لا من الأولى
    const allowedTypes = [1, 2, SECOND_REVIEW_TYPE, 6, 7];
    if (!allowedTypes.includes(Number(activityType))) return;

    try {
        const lastRecord = await getLastActivity(studentId, activityType);

        if (lastRecord) {
            // 2. حساب الآية التالية من السجل الأخير
            let result = getNextAyah(lastRecord);
            let nextId = result.nextAyah;

            // 3. منطق التحقق من التكرار:
            // إذا كانت الآية المحسوبة (nextId) تقع ضمن النطاق الذي سمعه الطالب في السجل الأخير
            // (أي أنها محصورة بين من وإلى في النشاط السابق)
            const isRepeated = (nextId >= lastRecord.fromRange && nextId <= lastRecord.toRange) || 
                               (nextId <= lastRecord.fromRange && nextId >= lastRecord.toRange);

            if (isRepeated) {
                console.log("⚠️ الآية مكررة في النشاط السابق، جاري الرجوع خطوة للخلف...");
                // نقوم بتعديل السجل وهمياً بطرح 1 من النهاية لإعادة الحساب
                lastRecord.toRange = Number(lastRecord.toRange) - 1;
                // إعادة استدعاء الدالة بنفس البيانات المحدثة (أو تنفيذ getNextAyah مرة أخرى)
                result = getNextAyah(lastRecord);
                nextId = result.nextAyah;
            }

            // 4. جلب النص وتعبئة الحقول
            const ayahData = QURAN_DATA.find(item => item.id === nextId);
            if (ayahData) {
                const textField = document.getElementById('rangeFromText');
                const hiddenField = document.getElementById('rangeFrom');

                textField.value = ayahData.l;
                hiddenField.value = nextId;

                if (typeof syncAyahID === 'function') {
                    syncAyahID(textField, 'rangeFrom');
                }
                console.log("✅ تم التحديث بنجاح للآية:", ayahData.l);
            }
        }
    } catch (error) {
        console.error("خطأ في معالجة الآية التالية:", error);
    }
}

