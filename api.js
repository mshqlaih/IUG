// ============================================================================
// api.js — طبقة اتصال موحّدة بباكند QMC (مركزة كل نداءات الشبكة في مكان واحد)
// ----------------------------------------------------------------------------
// التوثيق الموحّد: device_id يُصدره device/first-login، ويُرسَل في كل طلب كترويسة
//   X-Device-Id (يقرؤها السيرفر عبر QMC_CTX_PKG.set_from_token) — مطابق لتطبيق Flutter.
// ملاحظة: نُبقي حالياً نفس endpoints وعقود حقول IUG العاملة (students / circleActivity
//   / employees)، ونوحّد فقط التوثيق والمركزة. تبديل الأسماء إلى saveActivity/
//   getCircleActivity مرحلة لاحقة تحتاج تعديل السيرفر واختباراً.
// ============================================================================
window.QMC = (function () {
  const BASE =
    "https://g0a3378e3bd0d3a-dbcpc2023.adb.me-abudhabi-1.oraclecloudapps.com/ords/cpcws/qmc";

  function getDeviceId() {
    return localStorage.getItem("device_id") || "";
  }
  function getUserName() {
    return (
      localStorage.getItem("user_name") ||
      localStorage.getItem("teacherID") ||
      ""
    );
  }

  // نداء موحّد: يحقن X-Device-Id + X-Platform تلقائيًا (مثل AuthClient في Flutter)
  async function apiFetch(path, opts = {}) {
    const { method = "GET", body = null, form = false, timeoutMs = 20000 } = opts;
    const headers = { "X-Platform": "web" };
    const did = getDeviceId();
    if (did) headers["X-Device-Id"] = did;

    let payload = null;
    if (body != null) {
      if (form) {
        headers["Content-Type"] = "application/x-www-form-urlencoded";
        payload = new URLSearchParams(body).toString();
      } else {
        headers["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
      }
    }

    const url = `${BASE}/${path}`;
    const init = { method: method, headers: headers, body: payload };

    // 🔐 (2026-11-14) 401 = جلسة الجهاز لم تعد فعّالة (التوكن ليس ACTIVE). كانت كل
    //    شاشةٍ تفشل برسالتها أو بصمت؛ الآن حدثٌ واحد تعرض به الصفحة لافتة «سجّل الدخول».
    //    لا خروج تلقائيّ: قد يكون على الجهاز ما لم يُرفع.
    const watch = (res) => {
      if (res && res.status === 401 && did && path.indexOf("device/first-login") !== 0) {
        try { window.dispatchEvent(new Event("qmc:unauthorized")); } catch (_) {}
      }
      return res;
    };

    // AbortController غير متوفّر في متصفحات أندرويد القديمة — عندها نُرسل بلا مهلة
    if (typeof AbortController === "undefined") {
      return fetch(url, init).then(watch);
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    init.signal = ctrl.signal;
    try {
      return watch(await fetch(url, init));
    } finally {
      clearTimeout(timer);
    }
  }

  // --- تسجيل الدخول (نفس endpoint تطبيق Flutter، JSON) ---
  async function login(username, password) {
    const res = await apiFetch("device/first-login", {
      method: "POST",
      body: { p_username: username, p_password: password },
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: data.status === "success",
      deviceId: data.device_id,
      idno: data.id_no,
      message: data.message || "تعذّر الاتصال أو بيانات الدخول غير صحيحة",
    };
  }

  // --- بيانات الموظف/المركز/الحلقة ---
  // ⚠️ 404 ليست خطأً: المستخدم قد يكون إدارياً أو مبرمجاً بلا سجل موظف
  //    (لا مركز ولا حلقة). نُرجع null ليتعامل المستدعي معها كحالة طبيعية،
  //    بدل رمي استثناء يظهر «HTTP 404» أحمر في كل إقلاع.
  async function getEmployee(idno) {
    const res = await apiFetch(`employees/${encodeURIComponent(idno)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("تعذّر جلب بيانات الموظف (رمز " + res.status + ")");
    return res.json();
  }

  // يفحص جسم الاستجابة لا حالة HTTP وحدها — لأن ORDS قد يعيد 200 ومعها خطأ في
  // الجسم، فيُحسب السجل "مزامَناً" وهو لم يُحفظ على السيرفر إطلاقاً.
  function interpretSaveResponse(status, raw) {
    const decoded = safeDecode(raw);

    if (status < 200 || status >= 300) {
      return { ok: false, error: extractServerError(decoded, raw) };
    }

    // استجابة ليست JSON: تُعتبر خطأ فقط إن حملت أثر خطأ أوراكل
    if (decoded == null) {
      if (/ORA-\d{5}/i.test(raw || "")) {
        return { ok: false, error: extractServerError(null, raw) };
      }
      return { ok: true, error: "" };
    }

    if (Array.isArray(decoded)) {
      const hasError = decoded.some(it => it && typeof it === "object" && it.message);
      return hasError
        ? { ok: false, error: extractServerError(decoded, raw) }
        : { ok: true, error: "" };
    }

    if (decoded && typeof decoded === "object") {
      const st = String(decoded.status || "").toLowerCase();
      if (st === "success") return { ok: true, error: "" };

      if (Array.isArray(decoded.errors) && decoded.errors.length) {
        return { ok: false, error: extractServerError(decoded, raw) };
      }
      if (st === "error" || st === "fail" || st === "failed") {
        return { ok: false, error: extractServerError(decoded, raw) };
      }
      // رسالة بلا status success ⇒ الأرجح أنها رسالة رفض
      if (decoded.message || decoded.text) {
        return { ok: false, error: extractServerError(decoded, raw) };
      }
    }

    return { ok: true, error: "" };
  }

  // --- بناء جسم saveActivity من سجل IUG (نفس عقد QMC_API_SAVE_ACTIVITY) ---
  // 🔴 في اختبار الجزء والسرد (6/7) يُرسَل رقم أوّل آيةٍ في «الجزء من» وآخر آيةٍ في
  //    «الجزء إلى» (TAGNO في QMC_AYAT) كما يفعل Flutter (firstAyaTagOfPart) — لا رقم
  //    الجزء نفسه: كان يُرسَل فخزّن السيرفر «2» آيةً = الفاتحة (2) وصفحاتٍ 0.1 (2026-11-20).
  //    الجدول نفسه في sw.js — أي تعديلٍ هنا يُطبَّق هناك.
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
    // ملاحظة توافق: نتجنّب ?? و?. لأن متصفحات أندرويد القديمة (Chrome < 80)
    // ترفض الملف كاملاً بخطأ نحوي فيتعطّل التطبيق حتى دون اتصال.
    const numOr0 = (v) => { const n = num(v); return n === null ? 0 : n; };

    // 🔁 22 = المراجعة الثانية على الجهاز ⇐ على السيرفر النوع 2 ورقم المرّة '2'
    const isSecond = (type === 22);

    return {
      action          : "SAVE",   // السيرفر يميّز الإضافة من التعديل عبر tagno
      user_name       : String(record.teacher || getUserName()),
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
      // 0 أو فارغ ⇒ null فيراه السيرفر إضافة جديدة
      tagno           : record.tagNo ? Number(record.tagNo) : null,
      // 🕓 وقت التسجيل على الجهاز (docs/entry_audit/) — الغائب لا يُرسَل
      client_at       : record.clientAt || undefined,
    };
  }

  // --- رفع سجل نشاط واحد عبر saveActivity ---
  // يُرجع { ok, error, tagNo, numPages } — النجاح يتطلّب status = success/ok
  // كما في تطبيق Flutter، فلا يُحسب السجل مرفوعاً إلا بتأكيد صريح.
  async function saveActivity(record) {
    // ⏳ (2026-11-18، شكوى معتصم بركات على الصفوة) 20 ث كانت تقطع الرفع على
    //    شبكةٍ بطيئة (سجلٌّ كل 24–31 ث). 60 ث مأمونة: إعادة طلبٍ قُطع بعد أن
    //    حفظه السيرفر تُدمج في سجلّه (الطالب × النوع × اليوم) ولا تتكرّر.
    const res = await apiFetch("saveActivity", {
      method: "POST",
      timeoutMs: 60000,
      body: buildSaveActivityBody(record),
    });

    const raw = await res.text().catch(() => "");
    const decoded = safeDecode(raw);

    if (res.status >= 200 && res.status < 300 &&
        decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
      const st = String(decoded.status || "").toLowerCase();
      if (st === "success" || st === "ok") {
        const pick = (...vals) => {
          for (let i = 0; i < vals.length; i++) {
            if (vals[i] !== null && vals[i] !== undefined) return vals[i];
          }
          return null;
        };
        const tagNo = pick(decoded.tagno, decoded.tagNo);
        const pages = pick(decoded.numPages, decoded.numpages);
        return {
          ok: true,
          error: "",
          tagNo: (tagNo === null || tagNo === undefined) ? null : Number(tagNo),
          numPages: (pages === null || pages === undefined) ? null : Number(pages),
          raw: raw,
        };
      }
    }

    const verdict = interpretSaveResponse(res.status, raw);
    return {
      ok: false,
      error: verdict.error || raw || "لم يؤكّد السيرفر حفظ السجل",
      tagNo: null,
      numPages: null,
      raw: raw,
    };
  }

  // --- سحب أنشطة الحلقة (circleActivity/{user}) ---
  async function pullCircleActivity(username = getUserName()) {
    const res = await apiFetch(`circleActivity/${encodeURIComponent(username)}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json(); // { items: [...] }
  }

  // --- 📅 (2026-11-29) نشاط فترةٍ بعينها (getCircleActivity — نقطة أندرويد) ---
  // circleActivity أعلاه آخر 7 أيام وحدها؛ فاليوم الأقدم كان يظهر «لا نشاط له»
  // وهو مرصودٌ على السيرفر. بلا تقسيم صفحات (ITEMS_PER_PAGE 0)، والمفاتيح
  // بحروفٍ صغيرة: student_no · fromayano · toayano · tagno · kind …
  async function pullCircleActivityRange(username, from, to) {
    const q = "getCircleActivity?username=" + encodeURIComponent(username || getUserName())
            + "&dateFrom=" + encodeURIComponent(from) + "&dateTo=" + encodeURIComponent(to);
    const res = await apiFetch(q, { timeoutMs: 40000 });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json(); // { items: [...] }
  }

  // --- سحب طلاب المستخدم (getStudentByUser/{idno}) ---
  // يُرجع student_no المستقل عن id_no — وهو ما يعتمده saveActivity.
  // (الخدمة القديمة students?puserName= كانت تُرجع رقم الهوية في الحقل id فقط.)
  async function pullStudents(username = getUserName()) {
    const res = await apiFetch(`getStudentByUser/${encodeURIComponent(username)}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json(); // { items: [{ student_no, id_no, first_name, ... , circle_no }] }
  }

  // --- حذف نشاط من السيرفر (نفس endpoint بـ action=DELETE، كما في Flutter) ---
  // tagno هو مفتاح السجل عند السيرفر؛ يُرسل null إن كان 0 فيبحث عنه بالطالب/النوع/التاريخ.
  async function deleteActivity(record) {
    const body = buildSaveActivityBody(record);
    body.action = "DELETE";

    const res = await apiFetch("saveActivity", { method: "POST", body: body });
    const raw = await res.text().catch(() => "");
    const decoded = safeDecode(raw);

    if (res.status >= 200 && res.status < 300 &&
        decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
      const st = String(decoded.status || "").toLowerCase();
      if (st === "success" || st === "ok") return { ok: true, error: "", raw: raw };
    }

    const verdict = interpretSaveResponse(res.status, raw);
    return {
      ok: false,
      error: verdict.error || raw || "لم يؤكّد السيرفر حذف السجل",
      raw: raw,
    };
  }

  // --- حلقات المستخدم (نفس عقد UserCirclesService في Flutter) ---
  // getUserCircles?username=X → { items: [{ circle_no, circle_name, center_no,
  //                                         center_name, gender, circle_days, emp_role }] }
  // ⚠️ **قائمةٌ فارغة هنا تعني «لا حلقات له» — لا «تعذّر الجلب».** وعليها
  //    يُمحى المخزون المحلّي، فلا يجوز أن تنتج عن جسمٍ غير مفهوم: لذلك
  //    يُرمى الخطأ بدل إرجاع [] عند تعذّر القراءة.
  async function getUserCircles(username = getUserName()) {
    const res = await apiFetch(`getUserCircles?username=${encodeURIComponent(username)}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new Error("استجابة غير مفهومة من getUserCircles");
    }
    return body.items || [];
  }

  // --- صلاحيات المستخدم (نفس عقد AccessService في Flutter) ---
  // getUserAccess/{username} → items[0] وقد تكون مغلّفة داخل result_json
  async function getUserAccess(username = getUserName()) {
    const res = await apiFetch("getUserAccess/" + encodeURIComponent(username));
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json().catch(() => null);
    const outer = (body && body.items) || [];
    if (!outer.length) return null;

    const first = outer[0];
    // الصيغة المغلّفة: result_json نصّ JSON بداخله items مرة أخرى
    if (first && first.result_json) {
      try {
        const inner = JSON.parse(String(first.result_json));
        const items = (inner && inner.items) || [];
        if (items.length) return items[0];
      } catch (_) { /* نسقط إلى الصيغة المباشرة */ }
    }
    return first || null;
  }

  // --- البحث في السجل المدني بالاسم (civil/searchCivil) ---
  // أقصى ما يردّه السيرفر 60 صفاً (ROWNUM <= 60)
  const CIVIL_SEARCH_LIMIT = 60;

  async function searchCivil(parts) {
    const q = [];
    ['first', 'father', 'gfather', 'family', 'id_no'].forEach(k => {
      const v = parts && parts[k] ? String(parts[k]).trim() : '';
      if (v) q.push(k + '=' + encodeURIComponent(v));
    });
    if (!q.length) return { people: [], truncated: false };

    const res = await apiFetch("civil/searchCivil?" + q.join('&'), { timeoutMs: 25000 });
    if (res.status === 404) {
      throw new Error("نقطة searchCivil غير مسجّلة — شغّل docs/ords_civil_search.sql على السيرفر");
    }
    if (!res.ok) throw new Error("HTTP " + res.status);

    const body = await res.json().catch(() => null);
    const items = (body && body.items) || [];
    return { people: items, truncated: items.length >= CIVIL_SEARCH_LIMIT };
  }

  // --- السجل المدني: جلب بيانات الطالب برقم الهوية (نفس عقد CivilRegistryService في Flutter) ---
  // civil/getCivilRecord/{idno} → { items: [{ first_name, father_name, gfather_name,
  //                                           family_name, birth_date, gender }] }
  async function lookupCivilRecord(idNo) {
    const res = await apiFetch(`civil/getCivilRecord/${encodeURIComponent(idNo)}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json().catch(() => null);
    const items = (body && body.items) || [];
    return items.length ? items[0] : null;
  }

  // يفكّ JSON بأمان حتى لو كانت الاستجابة غير نقية (مطابق لـ _safeDecode في Flutter)
  function safeDecode(text) {
    try {
      return JSON.parse(text);
    } catch (_) {
      const s = text.indexOf("{"), e = text.lastIndexOf("}");
      if (s !== -1 && e > s) {
        try { return JSON.parse(text.slice(s, e + 1)); } catch (_) {}
      }
      const sa = text.indexOf("["), ea = text.lastIndexOf("]");
      if (sa !== -1 && ea > sa) {
        try { return JSON.parse(text.slice(sa, ea + 1)); } catch (_) {}
      }
      return null;
    }
  }

  // يستخرج رسائل الأخطاء من استجابة السيرفر (مطابق لـ handleApiResponse في Flutter)
  function extractServerError(decoded, raw) {
    if (decoded == null) return raw || "استجابة فارغة من السيرفر";

    if (Array.isArray(decoded)) {
      const msgs = decoded.map(it =>
        (it && typeof it === "object" && it.message) ? String(it.message) : String(it)
      );
      return msgs.join("\n") || "خطأ غير معروف من السيرفر";
    }

    if (decoded && typeof decoded === "object") {
      if (Array.isArray(decoded.errors) && decoded.errors.length) {
        return decoded.errors
          .map(e => (e && typeof e === "object" && e.message) ? String(e.message) : String(e))
          .join("\n");
      }
      if (decoded.message) return String(decoded.message);
      if (decoded.text) return String(decoded.text);
    }

    return raw || "استجابة غير متوقعة من السيرفر";
  }

  // --- إضافة طالب جديد (نفس عقد addNewStudent في Flutter) ---
  // يُرجع رقم الطالب (studentno) الذي يصدره السيرفر، أو يرمي خطأ برسالة عربية.
  async function addNewStudent(payload) {
    const res = await apiFetch("addNewStudent", { method: "POST", body: payload });
    const raw = await res.text();
    const decoded = safeDecode(raw);

    let studentNo;
    if (decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
      studentNo = decoded.studentno;
      if (studentNo === undefined || studentNo === null) studentNo = decoded.studentNo;
      if (studentNo === undefined || studentNo === null) studentNo = decoded.STUDENTNO;
    }

    if (studentNo !== undefined && studentNo !== null && String(studentNo).trim() !== "") {
      const n = Number(studentNo);
      if (!Number.isNaN(n) && n > 0) return n;
    }

    throw new Error(extractServerError(decoded, raw));
  }

  /* ===================== طلبات الاختبار ===================== */

  // كل الثوابت من السيرفر (EXAM_TYPE، EXAM_PRAYER_TIME_CODE… غير موجودة في
  // STATIC_LOOKUP.json المحلي)
  // ⚠️ (2026-10-07) getLookup معالجٌ json/collection — ORDS يقسمه صفحاتٍ (25 صفًّا
  //    افتراضيًّا) مع hasMore. كانت الصفحة الأولى وحدها تُقرأ فيضيع ما بعدها
  //    («مقبول» غاب من التقييم)، وبلا ORDER BY يتبدّل الضائع بين نداءٍ وآخر.
  //    فتُتبَع الصفحات بـ offset حتى ينتهي hasMore (وسقفٌ يمنع حلقةً لا تنتهي).
  async function getLookups() {
    const all = [];
    for (let page = 0; page < 40; page++) {
      const res = await apiFetch("getLookup" + (all.length ? "?offset=" + all.length : ""));
      if (!res.ok) throw new Error("HTTP " + res.status);
      const body = await res.json().catch(() => null);
      const items = (body && body.items) || [];
      Array.prototype.push.apply(all, items);
      if (!body || !body.hasMore || !items.length) break;
    }
    return all;
  }

  // إعدادات جلسة الاختبار الفعّالة للمستخدم:
  // can_set_exam_date / allow_add_test_location / session_places / session_id…
  async function getExamActiveSession(username = getUserName()) {
    const res = await apiFetch(`getExamActiveSession/${encodeURIComponent(username)}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json().catch(() => null);
    const items = (body && body.items) || [];
    return items.length ? items[0] : null;
  }

  // طلبات الاختبار الخاصة بالمستخدم
  async function getExamRequests(username = getUserName()) {
    const res = await apiFetch(`exam_request_dml?username=${encodeURIComponent(username)}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json().catch(() => null);
    return (body && body.items) || [];
  }

  // يفحص رد addNewExamRequest (نفس شرط Flutter: status = success)
  function readExamDmlResult(status, raw) {
    const decoded = safeDecode(raw);
    if (status >= 200 && status < 300 &&
        decoded && typeof decoded === "object" && !Array.isArray(decoded) &&
        String(decoded.status || "").toLowerCase() === "success") {
      return { ok: true, error: "", data: decoded };
    }
    return { ok: false, error: extractServerError(decoded, raw), data: null };
  }

  // ترشيح طالب للاختبار (إنشاء أو تعديل) — p_action = SAVE
  async function saveExamRequest(payload) {
    const res = await apiFetch("addNewExamRequest", {
      method: "POST",
      body: Object.assign({ p_action: "SAVE", created_by: getUserName() }, payload),
    });
    const raw = await res.text().catch(() => "");
    return readExamDmlResult(res.status, raw);
  }

  // حذف ترشيح — الإجراء يفحص student_no/part_from قبل التفرّع فنرسلها كاملة
  async function deleteExamRequest(req) {
    const res = await apiFetch("addNewExamRequest", {
      method: "POST",
      body: {
        p_action  : "DELETE",
        request_id: req.requestId,
        student_no: req.studentNo,
        exam_type : req.examType,
        part_from : req.partFrom || 1,
        part_to   : req.partTo   || 1,
        created_by: getUserName(),
      },
    });
    const raw = await res.text().catch(() => "");
    return readExamDmlResult(res.status, raw);
  }

  /* ===================== الدورات ومخطّطات التقييم ===================== */

  // نمط هذه الخدمات: السيرفر يردّ 200 حتى مع الخطأ ⇒ الحكم من الجسم (status)
  async function coursesPost(path, body) {
    const res = await apiFetch("Courses/" + path, { method: "POST", body: body });
    const raw = await res.text().catch(() => "");
    const decoded = safeDecode(raw);

    if (res.status === 404) {
      throw new Error("نقطة «Courses/" + path + "» غير مسجّلة على السيرفر.\n" +
                      "شغّل docs/ords_course_admin.sql أولاً.");
    }
    if (res.status === 401 || res.status === 403) {
      // رسالة السيرفر أوّلًا إن وُجدت — الحزم الجديدة تقول الشرط بعينه
      const m = (decoded && typeof decoded === "object" && !Array.isArray(decoded) && decoded.message)
        ? String(decoded.message) : "";
      throw new Error(m || "انتهت الجلسة أو لا صلاحية — أعد تسجيل الدخول");
    }
    if (res.status < 200 || res.status >= 300) {
      throw new Error(extractServerError(decoded, raw));
    }
    if (!decoded || typeof decoded !== "object") {
      throw new Error("استجابة غير مفهومة من السيرفر");
    }
    if (String(decoded.status || "").toLowerCase() !== "success") {
      throw new Error(extractServerError(decoded, raw));
    }
    return decoded;
  }

  async function coursesGet(path) {
    const res = await apiFetch("Courses/" + path);
    if (res.status === 404) {
      throw new Error("نقطة «Courses/" + path + "» غير موجودة على السيرفر");
    }
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new Error("استجابة غير مفهومة من السيرفر");
    }
    return body;
  }

  // قائمة الدورات التي يحقّ للمستخدم الرصد فيها
  async function getCourses(username = getUserName()) {
    const body = await coursesGet("getCourses/" + encodeURIComponent(username));
    return body.courses || [];
  }

  // كشف دورة كامل: الطلبة + ما رُصد + العلامات — في نداء واحد
  function getCourseDetail(courseNo) {
    return coursesGet("getCourse/" + encodeURIComponent(courseNo));
  }

  // تصنيفات الدورات واللجان الفعّالة (لنموذج الإنشاء)
  function getCourseFormMeta(username = getUserName()) {
    return coursesGet("getCourseFormMeta/" + encodeURIComponent(username));
  }

  // إنشاء دورة — السيرفر يُصدر course_no ويشتقّ session_id بنفسه
  async function createCourse(payload) {
    const data = await coursesPost("createCourse", payload);
    const no = data.course_no;
    if (typeof no !== "number" && !(typeof no === "string" && no.trim() !== "")) {
      throw new Error("حُفظت الدورة ولم يُرجع السيرفر رقمها — حدّث القائمة");
    }
    return Number(no);
  }

  function updateCourse(payload) { return coursesPost("updateCourse", payload); }
  function deleteCourse(courseNo) { return coursesPost("deleteCourse", { course_no: courseNo }); }

  // تسجيل دفعة طلاب — ذرّية: تُقبل كلها أو تُرفض كلها.
  // contacts (2026-10-06) اختياريّ: هويّة ← {mobile_no, whatsapp_no} مفحوصان. من لا
  // رقم له لا يُرسَل له شيء، فيملؤه السيرفر من تسجيله السابق إن وُجد.
  function addCourseStudents(courseNo, idNos, registerDate, contacts) {
    const k = contacts || {};
    return coursesPost("addStudents", {
      course_no: courseNo,
      register_date: registerDate,
      students: idNos.map(id => {
        const s = { id_no: id };
        if (k[id] && k[id].mobile_no) s.mobile_no = k[id].mobile_no;
        if (k[id] && k[id].whatsapp_no) s.whatsapp_no = k[id].whatsapp_no;
        return s;
      }),
    });
  }

  function removeCourseStudent(courseNo, idNo) {
    return coursesPost("removeStudent", { course_no: courseNo, id_no: idNo });
  }

  // درجة مباشرة في كشف المسجّلين — لدورةٍ لا ورقة درجات لتصنيفها وحدها.
  //
  // ⚠️ السيرفر يرفضها إن كان للتصنيف مخطّط فعّال: العمودان SMTR_AVG/FINAL_AVG
  //    يُعاد اشتقاقهما من QMC_COURSE_EXAM بعد كل رصد نظاميّ، فالكتابة المباشرة
  //    فيهما تُمحى بصمت عند أوّل رصد. والمسار الوحيد لدورةٍ لها مخطّط هو الرصد.
  //
  // ⚠️ وبلا طابور أوفلاين — بخلاف saveCourseResult: مسارٌ استثنائيّ مكتبيّ،
  //    وطابورٌ ثانٍ بقواعد دمجٍ أخرى كلفتُه أكبر من نفعه. والقيمة null مقبولة:
  //    بها تُمحى درجةٌ أُدخلت خطأً.
  function saveCourseDirectMark(courseNo, idNo, smtr, finalMark) {
    return coursesPost("saveDirectMark", {
      course_no: courseNo,
      id_no: idNo,
      smtr_avg: smtr,
      final_avg: finalMark,
    });
  }

  // رصد نتيجة. يُرجع { ok, rejected, error }:
  //   ok=true وصلت · rejected=true رفضٌ لن ينجح بالإعادة · وإلا عطب شبكة فتبقى بالطابور
  async function saveCourseResult(payload) {
    let res;
    try {
      res = await apiFetch("Courses/saveResult", { method: "POST", body: payload });
    } catch (_) {
      return { ok: false, rejected: false, error: "" };   // شبكة — يبقى في الطابور
    }

    if (res.status === 404) {
      return { ok: false, rejected: true,
               error: "نقطة Courses/saveResult غير مسجّلة على السيرفر" };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, rejected: true, error: "انتهت الجلسة أو لا صلاحية — أعد الدخول" };
    }
    if (res.status !== 200) return { ok: false, rejected: false, error: "" };

    const raw = await res.text().catch(() => "");
    const decoded = safeDecode(raw);
    if (!decoded || typeof decoded !== "object") {
      return { ok: false, rejected: false, error: "" };   // جسم غامض ⇒ أعد لاحقاً
    }
    if (String(decoded.status || "").toLowerCase() === "success") {
      return { ok: true, rejected: false, error: "" };
    }
    return { ok: false, rejected: true, error: extractServerError(decoded, raw) };
  }

  /* ============ مسار معلّم الدورة + إشراف الدورات ============
     المصادر: docs/ords_course_teacher.sql · docs/ords_course_supervision.sql
              · docs/ords_course_results.sql
     ⚠️ مسارات المعلّم Courses/my* حمولتها **بلا درجات** عمدًا — لا يُستبدل بها
        getCourse ولا sv/ (فيهما الدرجات: نداءٌ واحد يوصلها إلى جهاز من مُنع
        منها ولو لم تُعرض). والاستثناء الوحيد myResults بعد اعتماد المشرف. */

  // GET يُرجع items — والخطأ «HTTP <رمز>» يترجمه المستدعي (404 و555 لهما معنى)
  async function getItems(path, timeoutMs) {
    const res = await apiFetch(path, { timeoutMs: timeoutMs || 20000 });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json().catch(() => null);
    if (!body || typeof body !== "object") throw new Error("استجابة غير مفهومة من السيرفر");
    return Array.isArray(body.items) ? body.items : [];
  }

  function getMyCourses() { return getItems("Courses/myCourses"); }
  function getMyRoster(courseNo) {
    return getItems("Courses/myRoster/" + encodeURIComponent(courseNo));
  }
  // سجلّ الحضور كلّه للدورة — يُقرأ مرّةً ويُرشَّح باليوم محليًّا، فيُفتح اليوم
  // بحالته بلا شبكة (بدونه يبدأ الكشف «الكلّ حاضر» فيمحو الحفظُ غياباتٍ مسجّلة)
  function getMyAttendance(courseNo) {
    return getItems("Courses/myAttendance/" + encodeURIComponent(courseNo), 25000);
  }

  // نتائج طلاب المعلّم — **بعد اعتماد المشرف وحده**، ولا تُخزَّن.
  // 🔑 QMC_COURSE_PKG.my_results_json تردّ message مع رمز http حقيقي (403 غير
  //    معتمدة أو ليست دورته) — ورسالتها أدقّ من أيّ ترجمة، فتُعرض كما هي.
  async function getMyResults(courseNo) {
    const res = await apiFetch("Courses/myResults/" + encodeURIComponent(courseNo));
    const raw = await res.text().catch(() => "");
    const d = safeDecode(raw);
    const msg = (d && typeof d === "object" && !Array.isArray(d) && d.message)
      ? String(d.message).trim() : "";
    if (res.status !== 200) {
      if (msg) throw new Error(msg);
      if (res.status === 555) {
        throw new Error("نتائج هذه الدورة غير متاحة — لم يعتمدها مشرف الدورات بعد، أو ليست من دوراتك.");
      }
      throw new Error("HTTP " + res.status);
    }
    if (!d || typeof d !== "object") throw new Error("استجابة غير مفهومة من السيرفر");
    // معالجٌ لم يضبط رمز http يردّ 200 وفي الجسم status=error
    if (d.status && String(d.status).toLowerCase() !== "success") {
      throw new Error(msg || "نتائج هذه الدورة غير متاحة");
    }
    return Array.isArray(d.items) ? d.items : [];
  }

  // رصد حضور يومٍ **بكشفه كاملًا** — نقطةٌ واحدة للمعلّم والمشرف (حارسها يقبلهما).
  // يُرجع عدد المحفوظ. القيد (مسجَّل × تاريخ) والحفظ MERGE ⇒ الإعادة تصحيحٌ لا تكرار.
  async function saveCourseAttendance(courseNo, date, byIdNo) {
    const students = Object.keys(byIdNo).map(id => ({
      id_no: id, attendance_type: Number(byIdNo[id]),
    }));
    let res;
    try {
      res = await apiFetch("Courses/saveAttendance", {
        method: "POST", timeoutMs: 30000,
        body: { course_no: Number(courseNo), attendance_date: date, students: students },
      });
    } catch (_) {
      throw new Error("تعذّر الاتصال بالسيرفر — تحقّق من الشبكة");
    }
    const raw = await res.text().catch(() => "");
    const d = safeDecode(raw);
    if (res.status === 404) {
      throw new Error("نقطة «Courses/saveAttendance» غير مسجّلة — شغّل docs/ords_course_supervision.sql §6ج");
    }
    if (res.status !== 200) throw new Error("فشل الحفظ (رمز " + res.status + ")");
    if (!d || typeof d !== "object" || String(d.status || "").toLowerCase() !== "success") {
      throw new Error((d && d.message) ? String(d.message) : "تعذّر الحفظ");
    }
    return Number(d.saved || 0);
  }

  // اعتماد نتائج الدورة أو فكّه — لمشرف الدورات. يُرجع رسالة السيرفر.
  // 🔑 علمٌ واحد بأثرين: يراها المعلّم، وتُقفل عن الرصد والإدخال المباشر.
  async function approveCourseResults(courseNo, approved) {
    let res;
    try {
      res = await apiFetch("Courses/approveCourseResults", {
        method: "POST", timeoutMs: 25000,
        body: { course_no: Number(courseNo), approved: approved ? "Y" : "N" },
      });
    } catch (_) {
      throw new Error("تعذّر الاتصال بالسيرفر — تحقّق من الشبكة");
    }
    const raw = await res.text().catch(() => "");
    const d = safeDecode(raw);
    const msg = (d && typeof d === "object" && !Array.isArray(d) && d.message)
      ? String(d.message).trim() : "";
    if (res.status === 404) {
      throw new Error("نقطة «Courses/approveCourseResults» غير مسجّلة — شغّل docs/ords_course_results.sql §5");
    }
    // 403 لا صلاحية · 400 حمولة · 409 كشفٌ بلا نتيجة — الرسالة أدقّ من الرمز
    if (res.status !== 200) {
      throw new Error(msg || ("فشل تغيير حالة الاعتماد (رمز " + res.status + ")"));
    }
    if (!d || String(d.status || "").toLowerCase() !== "success") {
      throw new Error(msg || "تعذّر تغيير حالة الاعتماد");
    }
    return msg || "تمّ";
  }

  // تصنيف المسجَّل: 1 معتمد · 5 إضافي (عليه تقوم الزيارة الميدانية والكفالة)
  function setCourseStudentStatus(courseNo, idNo, status) {
    return coursesPost("setStudentStatus", {
      course_no: Number(courseNo), id_no: String(idNo), student_status: Number(status),
    });
  }

  // ── الإشراف (sv/) — قراءة ──
  function getCourseCenters() { return getItems("sv/courseCenters"); }
  // state: all · active · upcoming · ended
  function getSvCourses(centerNo, state) {
    return getItems("sv/courses/" + encodeURIComponent(centerNo) +
                    "?state=" + encodeURIComponent(state || "all"));
  }
  // كشف الدورة بمفاتيح getCourse نفسها + criteria/stages/tiers (أسماء البنود من السيرفر)
  async function getSvRoster(courseNo) {
    const res = await apiFetch("sv/courseRoster/" + encodeURIComponent(courseNo));
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json().catch(() => null);
    if (!body || typeof body !== "object") throw new Error("استجابة غير مفهومة من السيرفر");
    return body;
  }
  // صفوف D (أيام) و S (مسجّلون) في نداء واحد
  function getSvAttendance(courseNo) {
    return getItems("sv/courseAttendance/" + encodeURIComponent(courseNo));
  }
  // حالة كل مسجَّل في يومٍ بعينه — صفوف E
  function getSvDayMarks(courseNo, date) {
    return getItems("sv/courseAttendance/" + encodeURIComponent(courseNo) +
                    "?date=" + encodeURIComponent(date));
  }

  // مخطّطات التقييم: الرؤوس والبنود والفئات في حمولة واحدة
  async function getGradingSchemes() {
    const res = await apiFetch("Grading/getGradingSchemes");
    if (!res.ok) throw new Error("تعذّر جلب مخطّطات التقييم (رمز " + res.status + ")");
    return (await res.json().catch(() => null)) || {};
  }

  async function getGradingVersion() {
    try {
      const res = await apiFetch("Grading/getGradingVersion", { timeoutMs: 15000 });
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      return body && body.version != null ? String(body.version) : null;
    } catch (_) { return null; }
  }

  function isOnline() {
    return navigator.onLine;
  }

  return {
    BASE,
    getDeviceId,
    getUserName,
    apiFetch,
    login,
    getEmployee,
    saveActivity,
    deleteActivity,
    buildSaveActivityBody,
    pullCircleActivity,
    pullCircleActivityRange,
    pullStudents,
    getUserCircles,
    lookupCivilRecord,
    searchCivil,
    getUserAccess,
    addNewStudent,
    getLookups,
    getExamActiveSession,
    getExamRequests,
    saveExamRequest,
    deleteExamRequest,
    getCourses,
    getCourseDetail,
    getCourseFormMeta,
    saveCourseDirectMark,
    createCourse,
    updateCourse,
    deleteCourse,
    addCourseStudents,
    removeCourseStudent,
    saveCourseResult,
    getMyCourses,
    getMyRoster,
    getMyAttendance,
    getMyResults,
    saveCourseAttendance,
    approveCourseResults,
    setCourseStudentStatus,
    getCourseCenters,
    getSvCourses,
    getSvRoster,
    getSvAttendance,
    getSvDayMarks,
    getGradingSchemes,
    getGradingVersion,
    isOnline,
  };
})();
