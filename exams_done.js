/* =========================================================
   🏁 الاختبارات المنجزة (2026-12-02) — نظير lib/screens/exams_done_screen.dart
   لمعلّم الحلقة: ما اختُبر فيه طلابه في هذا الأسبوع أو الشهر أو الفصل —
   من نجح، ومن يُعاد ومتى، وما ينتظر الاعتماد، ومقارنةٌ بالفترة الماضية.

   المصدر `GET sv/exams/done?period=&circle=` (docs/ords_exam_done.sql)، والنطاق
   من السيرفر (QMC_V_USER_CIRCLES). المدخل «إجراءات الحلقة» و«المزيد ← حلقتي»:
   الحلقة المختارة في شريط «الحلقة» إن اختيرت (circle=)، وإلا حلقاته معلّمًا
   (scopeChoices: M/A/S) تُقصر هنا — كـonlyCircles في Flutter.

   ✅ منقول: الفترات · الخلاصة والمعتمد/الإضافي والفترة الماضية · فرز أ + ب ·
      المرشّحات · البحث · الحلقات (والمراكز عناوين) · «بلا اختبار» · التفاصيل ·
      نسخة الجهاز أوّلًا والسيرفر خلفها · عرض الشهادة المرفوعة (sv/certificate/view)
      · 🏆 بطاقة التهنئة ولوحة الناجحين (نسخ exam_result_card.dart — أيّ تغييرٍ
      هناك يُنقل) بالقالبين وصورة الطالب (sv/exams/done/photo/:rid).
   ⛔ لم يُنقل باتّفاق 12-02: **رسم الشهادة وطباعتها على الجهاز** (CertificateLocal
      40 ك.ب) — الشهادة بلا نسخةٍ مرفوعة يُقال لها «من تطبيق أندرويد أو يطبعها المركز».
   ========================================================= */
(function () {
  'use strict';

  /* ---------- أساسيات ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function user() { return typeof getCurrentUser === 'function' ? String(getCurrentUser() || '') : ''; }
  function lsGet(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  function toast(m) { if (typeof showToast === 'function') showToast(m); }
  function str(v) { return v == null ? '' : String(v).trim(); }
  function int(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
  function yes(v) { return str(v).toUpperCase() === 'Y'; }
  function dbl(v) { if (v == null || v === '') return null; var n = parseFloat(v); return isNaN(n) ? null : n; }
  function parseDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(s));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  function day(d) { return d ? d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() : ''; }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // البحث بلا تشكيلٍ ولا همزات (normalizeArabicName)
  var TASHKEEL = new RegExp('[' + String.fromCharCode(0x64B) + '-' + String.fromCharCode(0x652) + String.fromCharCode(0x640) + ']', 'g');
  function norm(s) {
    return String(s || '').toLowerCase().replace(TASHKEEL, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
  }

  var PERIODS = [['week', 'هذا الأسبوع'], ['month', 'هذا الشهر'], ['term', 'هذا الفصل']];
  function periodLabel(code) { var p = PERIODS.filter(function (x) { return x[0] === code; })[0]; return p ? p[1] : ''; }

  /* ---------- النموذج (exam_done.dart + ExamHistoryItem) ---------- */
  function shortType(name) {
    var s = str(name);
    ['اختبارات ', 'اختبار ', 'جلسات ', 'البرنامج '].forEach(function (p) { if (s.indexOf(p) === 0) s = s.substring(p.length).trim(); });
    if (s.indexOf('ال') === 0 && s.length > 4) s = s.substring(2);
    return s;
  }
  function markText(v) { if (v == null) return ''; return v === Math.round(v) ? String(Math.round(v)) : v.toFixed(1); }

  function item(j) {
    var status = str(j.status).toUpperCase();
    var src = str(j.result_src).toUpperCase() || 'EXAM';
    var typeName = str(j.type_name) || ('نوع ' + str(j.exam_type));
    var e = {
      requestId: int(j.request_id), examType: str(j.exam_type), typeName: typeName, shortType: shortType(typeName),
      partFrom: int(j.part_from), partTo: int(j.part_to), status: status, mark: dbl(j.exam_avg),
      date: parseDay(j.exam_day), testedByName: str(j.tested_by_name), sessionName: str(j.session_name),
      resultSrc: src, approved: yes(j.approved), hasCert: yes(j.cert),
      studentNo: int(j.student_no), studentName: str(j.student_name),
      canPrint: yes(j.can_print), printedAt: str(j.printed_at), retestFrom: parseDay(j.retest_from),
      enrol: int(j.enrol), placeName: str(j.place_name), gradeName: str(j.grade_name), partName: str(j.part_name),
      pct: dbl(j.pct), gender: str(j.gender).toUpperCase(), name3: str(j.name3), hasPhoto: yes(j.has_photo),
    };
    e.passed = status === 'S' || status === 'SUCCESS';
    e.isRetake = status === 'F';
    e.isAffirm = src === 'AFFIRM_NEW' || src === 'AFFIRM_ON_REQ';
    e.isExtra = e.enrol === 5;
    e.isRegular = e.enrol === 1;
    e.pending = e.passed && !e.approved;
    e.certReady = e.passed && e.approved;
    e.isFemale = e.gender === 'F';
    e.shortName = e.name3 || e.studentName;
    e.markText = markText(e.mark);
    e.key = norm(e.studentName);
    return e;
  }
  function circle(j) {
    var c = {
      circleNo: int(j.circle_no), circleName: str(j.circle_name), centerNo: int(j.center_no), centerName: str(j.center_name),
      rootNo: int(j.root_no) || null, rootName: str(j.root_name), empRole: str(j.emp_role).toUpperCase(),
      teachers: str(j.teachers), circleClass: str(j.circle_class),
      passed: int(j.passed), retake: int(j.retake), pending: int(j.pending), students: int(j.students),
      prevPassed: int(j.prev_passed), prevRetake: int(j.prev_retake),
      exams: (Array.isArray(j.exams) ? j.exams : []).filter(function (x) { return x && typeof x === 'object'; }).map(item),
    };
    c.isMine = c.empRole === 'M' || c.empRole === 'A';
    c.isEmpty = !c.exams.length;
    c.isAB = c.circleClass === 'أ' || c.circleClass === 'ب';
    c.key = norm(c.circleName + ' ' + c.teachers + ' ' + c.centerName);
    return c;
  }
  function parseData(j) {
    var p = j && typeof j.period === 'object' && j.period ? j.period : {};
    return {
      periodCode: str(p.code), from: parseDay(p.from), to: parseDay(p.to),
      label: str(p.label), prevLabel: str(p.prev_label), canPrint: yes(j.can_print),
      circles: (Array.isArray(j.circles) ? j.circles : []).filter(function (x) { return x && typeof x === 'object'; }).map(circle),
    };
  }
  function summaryOf(list) {
    var s = { circles: 0, activeCircles: 0, passed: 0, retake: 0, pending: 0, students: 0, prevPassed: 0, prevRetake: 0 };
    list.forEach(function (x) {
      s.circles++; if (!x.isEmpty) s.activeCircles++;
      s.passed += x.passed; s.retake += x.retake; s.pending += x.pending; s.students += x.students;
      s.prevPassed += x.prevPassed; s.prevRetake += x.prevRetake;
    });
    return s;
  }

  /* ---------- النطاق: حلقات المعلّم ---------- */
  function myCircles() {
    var list = typeof scopeChoices === 'function' ? scopeChoices()
      : ((typeof _circlesCache !== 'undefined' && Array.isArray(_circlesCache)) ? _circlesCache : []);
    var seen = {};
    return list.filter(function (c) { var n = Number(c.circleNo); if (!n || seen[n]) return false; seen[n] = 1; return true; });
  }
  function anyVisible() { return myCircles().length > 0; }

  /* ---------- الحالة ---------- */
  var ui = {
    period: 'month', show: 'all', who: 'all', q: '', qText: '',
    data: null, loading: true, fromCache: false, cacheAt: null, refreshing: false, error: '', denied: false,
    circle: null, only: null, scopeName: '', seq: 0, toggled: {}, idleOpen: false, abOpen: false,
  };
  var _searchTimer = null;

  function cacheKey() { return 'exam_done:' + user() + ':' + ui.period + ':' + (ui.circle || 0); }

  async function load(force) {
    var seq = ++ui.seq;
    var copy = force ? null : lsGet(cacheKey());
    ui.error = '';
    if (copy && copy.d) {
      ui.data = parseData(copy.d); ui.fromCache = true; ui.cacheAt = copy.at || null;
      ui.loading = false; ui.refreshing = true;
    } else {
      ui.loading = true;
    }
    render();
    if (!navigator.onLine) {
      if (seq !== ui.seq) return;
      ui.refreshing = false; ui.loading = false;
      if (!ui.data || !copy) ui.error = 'دون اتصال، ولا نسخة على الجهاز لهذه الفترة بعد — اتّصل بالإنترنت ثم أعد المحاولة.';
      render();
      return;
    }
    try {
      var r = await QMC.apiFetch('sv/exams/done?period=' + ui.period + (ui.circle ? '&circle=' + ui.circle : ''), { timeoutMs: 45000 });
      var text = await r.text();
      var j = null;
      try { j = JSON.parse(text); } catch (_) {}
      if (seq !== ui.seq) return;
      if (r.ok && j && String(j.status || '').toLowerCase() !== 'error') {
        ui.data = parseData(j); ui.fromCache = false; ui.cacheAt = null; ui.denied = false;
        ui.loading = false; ui.refreshing = false;
        render();
        setTimeout(function () { lsSet(cacheKey(), { at: Date.now(), d: j }); }, 0);
        return;
      }
      var m = j && j.message ? String(j.message) : '';
      if (r.status === 401 || r.status === 403) {
        // 🔒 رفض الصلاحية: لا تُعرض نسخة الجهاز كأنّ شيئًا لم يكن
        ui.data = null; ui.fromCache = false; ui.denied = true;
        ui.error = r.status === 401 ? 'انتهت جلسة هذا الجهاز — سجّل الدخول من جديد.'
          : (m || 'لا صلاحية لك على هذه الحلقات') + ' — إن كانت حلقتك فراجع مدير مركزك.';
      } else if (r.status === 404 || r.status === 405 || r.status === 501) {
        throw new Error('مسار sv/exams/done غير مسجَّل على السيرفر (رمز ' + r.status + ') — أبلغ الدعم الفنّي.');
      } else {
        throw new Error((m || 'تعذّر جلب الاختبارات (رمز ' + r.status + ')') + ' — أعد المحاولة، وإن تكرّر فأرسل لقطةً للدعم الفنّي.');
      }
    } catch (e) {
      if (seq !== ui.seq) return;
      var msg = e && e.name === 'AbortError' ? 'تأخّر السيرفر في الردّ — الشبكة ضعيفة. أعد المحاولة.'
        : (e && e.message && !/fetch|network/i.test(e.message) ? e.message : 'تعذّر الوصول إلى السيرفر — تأكّد من الاتصال ثم أعد المحاولة.');
      if (ui.data && ui.fromCache) toast('تعذّر التحديث من السيرفر — المعروض نسخة الجهاز. ' + msg);
      else ui.error = msg;
    }
    if (seq !== ui.seq) return;
    ui.loading = false; ui.refreshing = false;
    render();
  }

  /* ---------- الاشتقاق ---------- */
  function circleHit(c) { return c.key.indexOf(ui.q) !== -1; }
  function studentHit(e) { return e.key.indexOf(ui.q) !== -1; }
  function found(c) { return !ui.q || circleHit(c) ? c.exams : c.exams.filter(studentHit); }
  function circles() {
    var all = ui.data ? ui.data.circles : [];
    return all.filter(function (c) {
      return (!ui.only || ui.only[c.circleNo]) && (!ui.q || circleHit(c) || c.exams.some(studentHit));
    });
  }
  function whoOk(e) { return ui.who === 'all' || (ui.who === 'regular' ? !e.isExtra : e.isExtra); }
  function match(e) {
    var s = ui.show === 'all' || (ui.show === 'passed' ? e.passed : ui.show === 'retake' ? e.isRetake : e.pending);
    return s && whoOk(e);
  }
  function enrolOf(list) {
    var n = { regPass: 0, regRetake: 0, extraPass: 0, extraRetake: 0 };
    list.forEach(function (c) {
      c.exams.forEach(function (e) {
        if (e.isExtra) { if (e.passed) n.extraPass++; else n.extraRetake++; }
        else { if (e.passed) n.regPass++; else n.regRetake++; }
      });
    });
    n.hasExtra = n.extraPass + n.extraRetake > 0;
    return n;
  }
  // الناجحون المعتمدة درجاتهم في المعروض (البحث وقيد الطالب، لا مرشّح النتيجة)
  function winners() {
    var out = [];
    circles().forEach(function (c) { found(c).forEach(function (e) { if (e.certReady && whoOk(e)) out.push([c, e]); }); });
    return out;
  }
  function regPassed(c) { return c.exams.filter(function (e) { return e.passed && !e.isExtra; }).length; }
  function partOf(e) {
    if (e.partName) return e.partName;
    return e.partFrom === e.partTo ? 'الجزء ' + e.partFrom : 'الأجزاء ' + e.partFrom + ' - ' + e.partTo;
  }
  function pctOf(e) { return e.pct != null ? e.pct : e.mark; }

  // الفترة كما تُقرأ في صورةٍ تُتداول بعد أيام: «شهر نوفمبر 2026» لا «هذا الشهر»
  function periodText() {
    var d = ui.data, f = d && d.from, t = d && d.to;
    if (ui.period === 'month' && f) return 'شهر ' + MONTHS[f.getMonth()] + ' ' + f.getFullYear();
    if (ui.period === 'week' && f && t) {
      return f.getMonth() === t.getMonth()
        ? 'الأسبوع ' + f.getDate() + '–' + t.getDate() + ' ' + MONTHS[t.getMonth()]
        : 'الأسبوع ' + f.getDate() + ' ' + MONTHS[f.getMonth()] + ' – ' + t.getDate() + ' ' + MONTHS[t.getMonth()];
    }
    if (ui.period === 'term') {
      var l = d ? d.label : '';
      if (l && l !== periodLabel('term')) return l;
      if (f && t) return 'الفترة من ' + day(f) + ' إلى ' + day(t);
    }
    return periodLabel(ui.period);
  }

  /* ---------- الشاشة ---------- */
  function ensureScreen() {
    var el = document.getElementById('edScreen');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'edScreen';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.style.display = 'none';
    el.innerHTML = '<div class="ed-bar"></div><div class="ed-top"></div><div class="ed-body"></div>';
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    document.body.appendChild(el);
    return el;
  }

  function ageText(at) {
    if (!at) return '';
    var min = Math.round((Date.now() - at) / 60000);
    if (min < 1) return 'الآن';
    if (min < 60) return 'قبل ' + min + ' د';
    var h = Math.round(min / 60);
    if (h < 24) return 'قبل ' + h + ' س';
    return 'قبل ' + Math.round(h / 24) + ' يوم';
  }

  function render() {
    var el = ensureScreen();
    if (el.style.display === 'none') return;
    var w = winners();
    el.querySelector('.ed-bar').innerHTML =
      '<button type="button" class="ed-icon" data-act="close" aria-label="رجوع"><i class="fas fa-arrow-right"></i></button>' +
      '<div class="ed-title"><b>الاختبارات المنجزة</b>' + (ui.scopeName ? '<small>' + esc(ui.scopeName) + '</small>' : '') + '</div>' +
      (!ui.loading && w.length ? '<button type="button" class="ed-icon" data-act="shareMenu" title="مشاركة النتائج — لوحة أو بطاقات" aria-label="مشاركة النتائج"><i class="fas fa-trophy"></i></button>' : '') +
      '<button type="button" class="ed-icon" data-act="refresh" title="تحديث من السيرفر" aria-label="تحديث"' + (ui.loading || ui.refreshing ? ' disabled' : '') + '><i class="fas fa-rotate"></i></button>' +
      '<button type="button" class="help-btn" data-help="examsDone" title="شرح الشاشة" aria-label="شرح الشاشة"><i class="fas fa-question"></i></button>';
    if (typeof _helpMarkDots === 'function') { try { _helpMarkDots(); } catch (_) {} }

    var top = el.querySelector('.ed-top');
    var needSearch = !ui.circle;
    if (!top.dataset.built || top.dataset.search !== String(needSearch)) {
      top.innerHTML = '<div class="ed-seg" id="edPeriods"></div>' +
        (needSearch ? '<div class="ed-search"><i class="fas fa-magnifying-glass"></i><input type="search" id="edQ" placeholder="ابحث بالحلقة أو الطالب" autocomplete="off">' +
          '<button type="button" class="ed-clear" data-act="clearQ" aria-label="مسح البحث" style="display:none"><i class="fas fa-xmark"></i></button></div>' : '') +
        '<div class="ed-prog" id="edProg"></div><div id="edCopy"></div>';
      top.dataset.built = '1';
      top.dataset.search = String(needSearch);
    }
    top.querySelector('#edPeriods').innerHTML = PERIODS.map(function (p) {
      return '<button type="button" data-period="' + p[0] + '" class="' + (ui.period === p[0] ? 'on' : '') + '"' + (ui.loading ? ' disabled' : '') + '>' + p[1] + '</button>';
    }).join('');
    var qi = top.querySelector('#edQ');
    if (qi && qi.value !== ui.qText) qi.value = ui.qText;
    var cl = top.querySelector('.ed-clear');
    if (cl) cl.style.display = ui.qText ? '' : 'none';
    top.querySelector('#edProg').style.display = ui.refreshing ? '' : 'none';
    top.querySelector('#edCopy').innerHTML = ui.fromCache
      ? '<div class="ed-copy"><i class="fas fa-mobile-screen"></i> نسخة الجهاز' + (ui.cacheAt ? ' · ' + ageText(ui.cacheAt) : '') +
        (ui.refreshing ? ' — تُحدَّث الآن' : '') + '</div>' : '';

    el.querySelector('.ed-body').innerHTML = bodyHtml();
  }

  function messageHtml(msg, retry) {
    return '<div class="ed-center"><div>' + esc(msg) + '</div>' +
      (retry ? '<button type="button" class="ed-btn ed-outline" data-act="refresh"><i class="fas fa-rotate"></i> إعادة المحاولة</button>' : '') + '</div>';
  }

  function bodyHtml() {
    if (!myCircles().length) return messageHtml('لا حلقات لك على هذا الجهاز بعد — اسحب البيانات من «المزيد ← المزامنة» وأنت متّصل.', false);
    if (ui.loading) return '<div class="ed-center"><i class="fas fa-spinner fa-spin ed-big"></i><div>جارٍ جلب الاختبارات…</div></div>';
    if (ui.error) return messageHtml(ui.error, true);
    var list = circles();
    if (!list.length) {
      return messageHtml(ui.q ? 'لا حلقة ولا طالب يطابق «' + ui.qText.trim() + '» ' + periodLabel(ui.period) + '.' : 'لا حلقات في نطاقك هنا.', false);
    }
    var s = summaryOf(list);
    var n = enrolOf(list);
    var single = list.length === 1 && !ui.q;
    var centers = {};
    list.forEach(function (c) { centers[c.centerNo] = 1; });
    var manyCenters = Object.keys(centers).length > 1;
    var h = summaryHtml(s, single, n);
    if (!single && list.some(function (c) { return c.isAB; })) h += abHtml(list.filter(function (c) { return c.isAB; }), manyCenters);
    if (s.passed + s.retake > 0) h += filtersHtml(s, n);
    if (s.passed + s.retake === 0) {
      h += '<div class="ed-empty"><i class="fas fa-calendar-check"></i><div>لا اختبارات منجزة ' + periodLabel(ui.period) + '.</div></div>';
    } else if (single) {
      h += itemsHtml(list[0]);
    } else if (manyCenters) {
      h += centersHtml(list);
    } else {
      list.forEach(function (c) { if (!c.isEmpty) h += circleHtml(c, false); });
    }
    var idle = list.filter(function (c) { return c.isEmpty; });
    if (!single && !manyCenters && idle.length) h += idleHtml(idle, false);
    return h;
  }

  function summaryHtml(s, single, n) {
    var d = ui.data;
    var prev = d.prevLabel ? d.prevLabel + ': ' + s.prevPassed + ' ناجحًا' + (s.prevRetake > 0 ? ' · ' + s.prevRetake + ' إعادة' : '') : '';
    var range = d.from && d.to ? d.label + ' · من ' + day(d.from) + ' إلى ' + day(d.to) : d.label;
    function tile(v, label, cls) { return '<div class="ed-tile ' + cls + '"><b>' + v + '</b><span>' + label + '</span></div>'; }
    function box(label, pass, retake, cls) {
      return '<div class="ed-enrol ' + cls + '"><b>' + label + '</b><span>' + pass + ' ناجح' + (retake > 0 ? ' · ' + retake + ' إعادة' : '') + '</span></div>';
    }
    return '<div class="ed-sum"><div class="ed-muted">' + esc(range) + '</div>' +
      '<div class="ed-tiles">' + tile(s.passed, 'ناجح', 'ok') + tile(s.retake, 'إعادة', 'retake') + tile(s.pending, 'درجةٌ لم تُعتمد', 'idle') + '</div>' +
      (n.hasExtra ? '<div class="ed-tiles">' + box('طلاب معتمدون', n.regPass, n.regRetake, 'reg') + box('طلاب إضافيون', n.extraPass, n.extraRetake, 'extra') + '</div>' : '') +
      (prev ? '<div class="ed-muted">' + esc(prev) + '</div>' : '') +
      '<div class="ed-muted">' + (single ? s.students + ' طالبًا اختُبروا' : s.students + ' طالبًا اختُبروا في ' + s.activeCircles + ' حلقة من ' + s.circles) + '</div></div>';
  }

  function filtersHtml(s, n) {
    function chip(v, label, cur, kind) { return '<button type="button" class="ed-chip' + (cur === v ? ' on' : '') + '" data-' + kind + '="' + v + '">' + label + '</button>'; }
    var h = '<div class="ed-chips">' + chip('all', 'الكل', ui.show, 'show') + chip('passed', 'ناجح', ui.show, 'show') +
      (s.retake > 0 ? chip('retake', 'إعادة', ui.show, 'show') : '') +
      (s.pending > 0 ? chip('pending', 'درجةٌ لم تُعتمد', ui.show, 'show') : '') + '</div>';
    if (n.hasExtra) {
      h += '<div class="ed-chips">' + chip('all', 'كل الطلاب', ui.who, 'who') +
        chip('regular', 'المعتمدون (' + (n.regPass + n.regRetake) + ')', ui.who, 'who') +
        chip('extra', 'الإضافيون (' + (n.extraPass + n.extraRetake) + ')', ui.who, 'who') + '</div>';
    }
    return h;
  }

  function classPill(c) {
    return c.circleClass ? '<span class="ed-pill ' + (c.isAB ? 'reg' : 'idle') + '">تصنيف ' + esc(c.circleClass) + '</span>' : '';
  }
  function subLine(c, manyCenters, extra) {
    return [manyCenters ? c.centerName : '', c.teachers, extra || ''].filter(Boolean).map(esc).join(' · ');
  }

  function itemsHtml(c) {
    return found(c).filter(match).map(function (e) { return rowHtml(c, e); }).join('');
  }

  function circleHtml(c, manyCenters) {
    var items = itemsHtml(c);
    if (!items) return '';
    var extra = c.exams.filter(function (e) { return e.isExtra; }).length;
    var counts = c.passed + ' ناجح' + (c.retake > 0 ? ' · ' + c.retake + ' إعادة' : '') + (extra > 0 ? ' · منها ' + extra + ' لإضافيين' : '');
    return '<div class="ed-circle"><div class="ed-ch"><i class="fas ' + (c.isMine ? 'fa-star' : 'fa-people-group') + '"></i>' +
      '<div class="ed-cht"><div><b>' + esc(c.circleName) + '</b> ' + classPill(c) + '</div><small>' + subLine(c, manyCenters) + '</small></div>' +
      '<span class="ed-cnt">' + counts + '</span></div>' + items + '</div>';
  }

  // 🌳 المراكز عناوين (حلقات المعلّم في أكثر من مركز) — تُطوى وتُفتح
  function centersHtml(list) {
    var by = {}, order = [];
    list.forEach(function (c) { if (!by[c.centerNo]) { by[c.centerNo] = []; order.push(c.centerNo); } by[c.centerNo].push(c); });
    order.sort(function (a, b) { return by[a][0].centerName.localeCompare(by[b][0].centerName, 'ar'); });
    return order.map(function (no) {
      var cs = by[no];
      var open = ui.q ? true : !ui.toggled[no];
      var pass = 0, retake = 0, extra = 0, active = 0;
      cs.forEach(function (c) {
        pass += c.passed; retake += c.retake; if (!c.isEmpty) active++;
        extra += c.exams.filter(function (e) { return e.isExtra; }).length;
      });
      var counts = [pass + ' ناجح', retake > 0 ? retake + ' إعادة' : '', extra > 0 ? extra + ' لإضافيين' : ''].filter(Boolean).join(' · ');
      var h = '<button type="button" class="ed-center-h" data-center="' + no + '"><i class="fas ' + (open ? 'fa-chevron-down' : 'fa-chevron-left') + '"></i>' +
        '<i class="fas fa-building-columns"></i><span><b>' + esc(cs[0].centerName || ('مركز ' + no)) + '</b><small>' + counts + ' — في ' + active + ' حلقة من ' + cs.length + '</small></span></button>';
      if (!open) return h;
      h += '<div class="ed-indent">';
      cs.forEach(function (c) { if (!c.isEmpty) h += circleHtml(c, false); });
      var idle = cs.filter(function (c) { return c.isEmpty; });
      if (idle.length) h += idleHtml(idle, false, 'c' + no);
      return h + '</div>';
    }).join('');
  }

  function idleTile(c, manyCenters) {
    return '<div class="ed-idle-row"><div><span>' + esc(c.circleName) + '</span> ' + classPill(c) + '</div><small>' +
      subLine(c, manyCenters, c.prevPassed > 0 ? ui.data.prevLabel + ': ' + c.prevPassed + ' ناجحًا' : '') + '</small></div>';
  }

  // حلقاتٌ بلا اختبارٍ في الفترة — مطويّةٌ آخر القائمة، مقسومةٌ بالتصنيف
  function idleHtml(idle, manyCenters, id) {
    var ab = idle.filter(function (c) { return c.isAB; });
    var cc = idle.filter(function (c) { return c.circleClass === 'ج'; });
    var rest = idle.filter(function (c) { return !c.isAB && c.circleClass !== 'ج'; });
    var grouped = ab.length || cc.length;
    function head(l, n) { return '<div class="ed-sub-h">' + l + ' (' + n + ')</div>'; }
    var inner = grouped
      ? (ab.length ? head('تصنيف أ + ب', ab.length) + ab.map(function (c) { return idleTile(c, manyCenters); }).join('') : '') +
        (cc.length ? head('تصنيف ج', cc.length) + cc.map(function (c) { return idleTile(c, manyCenters); }).join('') : '') +
        (rest.length ? head('بلا تصنيف', rest.length) + rest.map(function (c) { return idleTile(c, manyCenters); }).join('') : '')
      : idle.map(function (c) { return idleTile(c, manyCenters); }).join('');
    return '<details class="ed-fold"' + (ui.q ? ' open' : '') + '><summary><i class="fas fa-hourglass-half"></i><span>حلقات بلا اختبار ' + periodLabel(ui.period) + ' (' + idle.length + ')' +
      (grouped ? '<small>أ + ب: ' + ab.length + ' · ج: ' + cc.length + (rest.length ? ' · بلا تصنيف: ' + rest.length : '') + '</small>' : '') +
      '</span></summary>' + inner + '</details>';
  }

  // 📊 فرز نهاية الشهر لحلقات أ + ب: اختباران فأكثر · واحد · بلا اختبار
  function abHtml(ab, manyCenters) {
    var two = [], one = [], none = [];
    ab.forEach(function (c) { var k = regPassed(c); (k >= 2 ? two : k === 1 ? one : none).push(c); });
    two.sort(function (a, b) { return regPassed(b) - regPassed(a); });
    function head(l, n, cls) { return '<div class="ed-sub-h ' + cls + '">' + l + ' (' + n + ')</div>'; }
    function tile(c) {
      var k = regPassed(c);
      return '<div class="ed-idle-row"><div><span>' + esc(c.circleName) + '</span> ' + classPill(c) +
        (k > 0 ? '<span class="ed-ab-n">' + k + ' ناجح</span>' : '') + '</div><small>' + subLine(c, manyCenters) + '</small></div>';
    }
    return '<details class="ed-fold ed-ab"' + (ui.q ? ' open' : '') + '><summary><i class="fas fa-list-check"></i><span><b>فرز حلقات أ + ب ' + periodLabel(ui.period) + ' (' + ab.length + ')</b>' +
      '<small>اختباران فأكثر: ' + two.length + ' · اختبار واحد: ' + one.length + ' · بلا اختبار: ' + none.length + '</small></span></summary>' +
      '<div class="ed-muted ed-pad">يُعدّ الاختبار الناجح لطالبٍ معتمد — لطالبٍ واحد أو أكثر، اعتُمدت درجته أم لا.</div>' +
      (two.length ? head('اختباران فأكثر', two.length, 'reg') + two.map(tile).join('') : '') +
      (one.length ? head('اختبار واحد', one.length, 'pass') + one.map(tile).join('') : '') +
      (none.length ? head('بلا اختبار', none.length, 'retake') + none.map(tile).join('') : '') + '</details>';
  }

  function rangeOf(e) { return e.partFrom === e.partTo ? 'الجزء ' + e.partFrom : 'الأجزاء ' + e.partFrom + ' - ' + e.partTo; }

  function rowHtml(c, e) {
    var cls = e.isRetake ? 'retake' : e.isAffirm ? 'affirm' : 'pass';
    var mark = e.markText || (e.isRetake ? '—' : '✓');
    var line2 = e.isRetake
      ? 'إعادة · ' + day(e.date) + (e.retestFrom ? ' · يُرشَّح من ' + day(e.retestFrom) : '')
      : 'اجتاز · ' + day(e.date);
    return '<div class="ed-row" data-rid="' + e.requestId + '" data-c="' + c.circleNo + '">' +
      '<span class="ed-mark ' + cls + '">' + esc(mark) + '</span>' +
      '<span class="ed-rt"><b>' + esc(e.studentName) + '</b>' +
      '<span>' + (e.isExtra || e.isRegular ? '<span class="ed-pill ' + (e.isExtra ? 'extra' : 'reg') + '">' + (e.isExtra ? 'إضافي' : 'معتمد') + '</span> ' : '') +
      esc(e.typeName + ' · ' + rangeOf(e)) + '</span>' +
      '<small class="' + (e.isRetake ? 'is-retake' : '') + '">' + esc(line2) + '</small></span>' +
      certHtml(e) +
      (e.certReady ? '<button type="button" class="ed-icon ed-share" data-share="' + e.requestId + '" title="مشاركة النتيجة" aria-label="مشاركة النتيجة"><i class="fas fa-share-nodes"></i></button>' : '') +
      '</div>';
  }

  // 🎓 الشهادة على السطر: النسخة المرفوعة تُعرض؛ والرسم على الجهاز لم يُنقل
  function certHtml(e) {
    if (e.pending) return '<span class="ed-note">الدرجة لم<br>تُعتمد</span>';
    if (!e.certReady) return '';
    if (e.hasCert) {
      return '<button type="button" class="ed-cert" data-cert="' + e.requestId + '"><i class="fas fa-award"></i><span>الشهادة</span></button>';
    }
    return '<span class="ed-note">' + (e.printedAt ? 'طُبعت ولم<br>تُرفع نسختها' : 'لم تُطبع<br>بعد') + '</span>';
  }

  function find(rid) {
    var out = null;
    (ui.data ? ui.data.circles : []).some(function (c) {
      return c.exams.some(function (e) { if (e.requestId === rid) { out = [c, e]; return true; } return false; });
    });
    return out;
  }

  /* ---------- التفاصيل ---------- */
  function overlay(id, inner, cls) {
    var old = document.getElementById(id);
    if (old) old.remove();
    var o = document.createElement('div');
    o.id = id;
    o.className = 'modal-overlay';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.style.display = 'flex';
    o.style.zIndex = '3000';
    o.innerHTML = '<div class="modal-box ' + (cls || '') + '">' + inner + '</div>';
    document.body.appendChild(o);
    return o;
  }

  function openDetails(c, e) {
    function row(k, v) { return v ? '<div class="ed-kv"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>' : ''; }
    var source = e.resultSrc === 'ARCHIVE' ? 'أرشيف ما قبل التطبيق' : e.isAffirm ? 'إثبات إداري' : 'لجنة اختبار';
    var note = '';
    if (e.passed && !e.approved) note = 'الشهادة بعد اعتماد الدرجة.';
    else if (e.certReady && !e.hasCert) {
      note = e.printedAt
        ? 'طُبعت هذه الشهادة ولم تُرفع نسختها بعد — تُرفع حين يفتحها من طبعها، أو افتحها من تطبيق الصفوة (أندرويد).'
        : (e.canPrint ? 'رسم الشهادة وطباعتها في تطبيق الصفوة (أندرويد) — لم يُنقل إلى هذا التطبيق بعد.'
          : 'لم تُطبع بعد — يطبعها المركز، فتظهر هنا بعد طباعتها.');
    }
    var o = overlay('edDetails',
      '<h4 class="modal-title">' + esc(e.studentName) + '</h4><div class="ed-kvs">' +
      row('الحلقة', c.circleName) +
      (e.isExtra || e.isRegular ? row('قيده', e.isExtra ? 'طالبٌ إضافيّ' : 'طالبٌ معتمد') : '') +
      row('الاختبار', e.typeName + ' · الأجزاء ' + e.partFrom + '-' + e.partTo) +
      row('النتيجة', e.isRetake ? 'إعادة' : 'ناجح') +
      row('الدرجة', e.markText) + row('التاريخ', day(e.date)) +
      (e.retestFrom ? row('يُرشَّح للإعادة', 'من ' + day(e.retestFrom)) : '') +
      row('المصدر', source) + row('اللجنة', e.sessionName) + row('المختبِر', e.testedByName) +
      (e.passed ? row('اعتماد الدرجة', e.approved ? 'اعتُمدت' : 'لم تُعتمد بعد') : '') +
      (e.printedAt ? row('طُبعت', day(parseDay(e.printedAt))) : '') + '</div>' +
      (note ? '<div class="ed-muted ed-pad">' + esc(note) + '</div>' : '') +
      '<div class="modal-actions">' +
      '<button type="button" class="modal-btn modal-cancel" data-x="close">إغلاق</button>' +
      (e.certReady && e.hasCert ? '<button type="button" class="modal-btn modal-cancel" data-x="cert"><i class="fas fa-award"></i> عرض الشهادة</button>' : '') +
      (e.certReady ? '<button type="button" class="modal-btn modal-confirm" data-x="share"><i class="fas fa-share-nodes"></i> مشاركة النتيجة</button>' : '') +
      '</div>', 'ed-box');
    o.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-x]');
      if (ev.target === o || (b && b.dataset.x === 'close')) { o.remove(); return; }
      if (!b) return;
      o.remove();
      if (b.dataset.x === 'cert') viewCert(e);
      else if (b.dataset.x === 'share') shareOne(c, e);
    });
  }

  /* ---------- 👁️ الشهادة المرفوعة (sv/certificate/view/:rid) ---------- */
  var _certBusy = {};
  function fileSafe(s) { return String(s || '').replace(/[\\/:*?"<>|\n]/g, '-').replace(/\s+/g, ' ').trim(); }

  async function viewCert(e) {
    var rid = e.requestId;
    if (_certBusy[rid]) return;
    if (!navigator.onLine) { toast('عرض الشهادة يلزمه اتصال'); return; }
    _certBusy[rid] = true;
    toast('جارٍ جلب الشهادة…');
    try {
      var r = await QMC.apiFetch('sv/certificate/view/' + rid, { timeoutMs: 45000 });
      var buf = await r.arrayBuffer();
      var b = new Uint8Array(buf);
      var isPdf = b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
      if (!(r.ok && isPdf)) {
        var m = '';
        try { var j = JSON.parse(new TextDecoder().decode(b)); m = j && j.message ? String(j.message) : ''; } catch (_) {}
        throw new Error(m || (r.status === 401 || r.status === 403 ? 'لا صلاحية لك بعرض هذه الشهادة'
          : r.status === 404 ? 'لم تُرفع نسخة هذه الشهادة بعد' : 'تعذّر جلب الشهادة (رمز ' + r.status + ')'));
      }
      var blob = new Blob([buf], { type: 'application/pdf' });
      var name = fileSafe('شهادة ' + e.shortType + ' - ' + e.studentName) + '.pdf';
      // ⚠️ iOS يحجب الفتح والمشاركة بعد انتظار ⇒ نافذةٌ بزرٍّ يُلمس من جديد
      var url = URL.createObjectURL(blob);
      var o = overlay('edCert', '<h4 class="modal-title"><i class="fas fa-award"></i> الشهادة جاهزة</h4>' +
        '<div class="ed-muted">' + esc(e.studentName) + ' — ' + esc(e.typeName + ' · ' + rangeOf(e)) + '</div>' +
        '<div class="modal-actions"><button type="button" class="modal-btn modal-cancel" data-x="close">إغلاق</button>' +
        '<a class="modal-btn modal-cancel" href="' + url + '" target="_blank" rel="noopener" data-x="open"><i class="fas fa-eye"></i> فتح</a>' +
        '<button type="button" class="modal-btn modal-confirm" data-x="save"><i class="fas fa-share"></i> مشاركة / حفظ</button></div>', 'ed-box');
      o.addEventListener('click', function (ev) {
        var x = ev.target.closest('[data-x]');
        if (ev.target === o || (x && x.dataset.x === 'close')) { o.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000); return; }
        if (x && x.dataset.x === 'save') {
          if (typeof crDeliverFile === 'function') crDeliverFile(blob, name, 'application/pdf');
          else { var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
        }
      });
    } catch (err) {
      if (typeof showAlert === 'function') {
        showAlert({ title: 'تعذّر عرض الشهادة', icon: '⚠️',
          message: (err && err.message ? err.message : 'تعذّر الوصول إلى السيرفر') + ' — أعد المحاولة، وإن تكرّر فأبلغ مدير مركزك.' });
      }
    } finally {
      delete _certBusy[rid];
    }
  }

  /* =========================================================
     🏆 بطاقة التهنئة ولوحة الناجحين — نسخ exam_result_card.dart
     540×675 ×2 ⇒ 1080×1350 PNG. الشعار من مؤسسة **الحلقة** (root_no) لا الجلسة.
     ========================================================= */
  var W = 540, H = 675, SCALE = 2;
  var TAJ = "'QmcTajawal','Tajawal','Segoe UI',Tahoma,sans-serif", AMIRI = "'QmcAmiri','Amiri',serif";
  var INK = '#12352A', MUTED = '#5B6E64';
  var RED = '#A3201B', CREAM = '#FFF7DC', CREAM_SOFT = '#F3E3B0', BROWN = '#6A5A2A', GOLD_LINE = '#C9A24A',
    GOLD_SOFT = '#E3CF98', RIBBON = '#E8C766', PAPER_WARM = '#FBF8EF', CARD_GREEN = '#0B5D3B';
  var PAL = {
    light: {
      dark: false, paper: [PAPER_WARM], frame: GOLD_LINE, frameSoft: GOLD_SOFT, title: RED, orgText: CARD_GREEN, centerText: BROWN,
      pillFill: CARD_GREEN, pillText: CREAM, pillSub: CREAM_SOFT, pillStroke: GOLD_LINE, name: INK, sub: MUTED,
      discRing: GOLD_LINE, discFill: CARD_GREEN, discLabel: CREAM_SOFT, discMark: '#FFFFFF', exam: CARD_GREEN,
      tileFill: '#FFFFFF', tileStroke: GOLD_SOFT, tileKey: BROWN, tileVal: INK, dua: BROWN, sign: CARD_GREEN,
      photoGap: PAPER_WARM, numFill: CARD_GREEN, numText: '#FFFFFF', ribbonFill: RIBBON, ribbonStroke: '#B48A2C',
      ribbonText: INK, posterSub: BROWN, cup: '#E0B54C', cupEdge: '#9C7420', cupStem: GOLD_LINE, cupBase: CARD_GREEN, cupStar: CREAM,
    },
    emerald: {
      dark: true, paper: ['#10603F', '#0B4A31', '#07341F'], frame: '#D4AF5A', frameSoft: 'rgba(212,175,90,.45)', title: '#E9C46A',
      orgText: '#FFFFFF', centerText: '#EEDCA6', pillFill: '#073A24', pillText: '#FFF3D0', pillSub: '#E6CF8F', pillStroke: '#D4AF5A',
      name: '#FFFFFF', sub: '#CFE6D9', discRing: '#D4AF5A', discFill: '#FFF7E0', discLabel: BROWN, discMark: '#0B4A31',
      exam: '#EEDCA6', tileFill: 'rgba(255,255,255,.07)', tileStroke: 'rgba(212,175,90,.55)', tileKey: '#EEDCA6', tileVal: '#FFFFFF',
      dua: '#F3E3B0', sign: '#EEDCA6', photoGap: '#0B4A31', numFill: '#D4AF5A', numText: '#07341F', ribbonFill: '#073A24',
      ribbonStroke: '#D4AF5A', ribbonText: '#F3E3B0', posterSub: '#EEDCA6', cup: '#E9C46A', cupEdge: '#FFF1C4', cupStem: '#D4AF5A',
      cupBase: '#FFF1C4', cupStar: '#07341F',
    },
  };
  function lastTemplate() { try { return localStorage.getItem('exam_share_template') === 'emerald' ? 'emerald' : 'light'; } catch (_) { return 'light'; } }
  function saveTemplate(t) { try { localStorage.setItem('exam_share_template', t); } catch (_) {} }

  function resultPctText(p) {
    if (p == null) return '✓';
    return (p === Math.round(p) ? String(Math.round(p)) : p.toFixed(1)) + '%';
  }
  // المدى «(1-5)» يُقرأ من اليمين: الأصغر على اليمين (resultRangeText — RLI ثم LRI لكل رقم)
  function rangeRtl(s) {
    return String(s || '').replace(/(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)/g, function (_, a, b) {
      return '⁧⁦' + a + '⁩-⁦' + b + '⁩⁩';
    });
  }
  function circleTitle(name) {
    var n = String(name || '').trim().replace(/\s+/g, ' ');
    if (!n) return '';
    return /^(ال)?حلق(ة|ات)(\s|$)/.test(n) ? n : 'حلقة ' + n;
  }
  function leadText(f) { return 'يسرّ إدارة المركز أن تهنّئ ' + (f ? 'الطالبة' : 'الطالب'); }
  function duaText(f) { return f ? 'بارك الله فيها وفي والديها، وجعل القرآن ربيع قلبها' : 'بارك الله فيه وفي والديه، وجعل القرآن ربيع قلبه'; }

  /* ---------- أدوات الرسم ---------- */
  function font(size, bold, fam) { return (bold ? 'bold ' : '') + size + 'px ' + (fam || TAJ); }
  // «TextPainter»: نصٌّ بقياسه — h بارتفاع سطر Tajawal تقريبًا
  function tp(ctx, s, size, o) {
    o = o || {};
    ctx.font = font(size, o.bold, o.fam);
    return { s: String(s || ''), size: size, bold: !!o.bold, fam: o.fam, color: o.color || INK, dir: o.dir || 'rtl',
      w: ctx.measureText(String(s || '')).width, h: size * (o.fam === AMIRI ? 1.6 : 1.35) };
  }
  // يصغر حتى يسع [maxW] — لا «…» أبدًا (لا يُبتر اسم إنسان)
  function fit(ctx, s, size, maxW, o) {
    o = o || {};
    var min = o.min || 9, f = size, p;
    for (;;) {
      p = tp(ctx, s, f, { bold: o.bold !== false, fam: o.fam, color: o.color, dir: o.dir });
      if (p.w <= maxW || f <= 2) return p;
      f -= f > min ? 0.5 : 0.25;
    }
  }
  function drawAt(ctx, p, x, y) {        // x = يسار النصّ
    ctx.font = font(p.size, p.bold, p.fam);
    ctx.fillStyle = p.color;
    ctx.direction = p.dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    // خطوط QmcTajawal ترسم أعلى قليلًا من صندوقها ⇒ إزاحة طفيفة إلى الوسط
    ctx.fillText(p.s, x, y + p.size * 0.12);
  }
  function center(ctx, p, cx, y) { drawAt(ctx, p, cx - p.w / 2, y); }
  function right(ctx, p, r, y) { drawAt(ctx, p, r - p.w, y); }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function fillRR(ctx, x, y, w, h, r, fill) { rr(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); }
  function strokeRR(ctx, x, y, w, h, r, color, lw) { rr(ctx, x, y, w, h, r); ctx.strokeStyle = color; ctx.lineWidth = lw || 1; ctx.stroke(); }
  function pill(ctx, x, y, w, h) { rr(ctx, x, y, w, h, h / 2); }
  function circleFill(ctx, cx, cy, r, color) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); }
  function circleStroke(ctx, cx, cy, r, color, lw) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.lineWidth = lw || 1; ctx.stroke(); }

  function paper(ctx, t) {
    if (t.dark) {
      var g = ctx.createRadialGradient(W / 2, H * 0.3, 0, W / 2, H * 0.3, H * 0.62);
      g.addColorStop(0, t.paper[0]); g.addColorStop(0.55, t.paper[1]); g.addColorStop(1, t.paper[2]);
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = t.paper[0];
    }
    ctx.fillRect(0, 0, W, H);
    strokeRR(ctx, 11, 11, W - 22, H - 22, 14, t.frame, 1.5);
  }

  /* 🏷 الشعار مقيسًا لدائرته (logoInkFit) — الحبر وحده لا الهامش الأبيض */
  var LOGO_ROUND = 1.12;
  function logoInkFit(img) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) return null;
    var k = Math.min(1, 360 / iw), w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
    var whole = { img: img, w: w, h: h, cx: w / 2, cy: h / 2, r: Math.max(w, h), ink: { x0: 0, y0: 0, x1: w, y1: h } };
    try {
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      var c = cv.getContext('2d');
      c.drawImage(img, 0, 0, w, h);
      var px = c.getImageData(0, 0, w, h).data;
      var cols = new Array(w).fill(0), rows = new Array(h).fill(0), n = 0, x, y, i;
      function ink(i) { return px[i + 3] > 40 && !(px[i] > 235 && px[i + 1] > 235 && px[i + 2] > 235); }
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) { if (ink((y * w + x) * 4)) { cols[x]++; rows[y]++; n++; } }
      if (!n) return whole;
      var skip = n * 0.001;
      function span(v) {
        var a = 0, s = 0;
        while (a < v.length - 1 && s + v[a] <= skip) s += v[a++];
        var b = v.length - 1; s = 0;
        while (b > a && s + v[b] <= skip) s += v[b--];
        return [a, b];
      }
      var sx = span(cols), sy = span(rows);
      var cx = (sx[0] + sx[1] + 1) / 2, cy = (sy[0] + sy[1] + 1) / 2, d2 = [];
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        if (!ink((y * w + x) * 4)) continue;
        var dx = Math.abs(x + 0.5 - cx) + 0.5, dy = Math.abs(y + 0.5 - cy) + 0.5;
        d2.push(dx * dx + dy * dy);
      }
      d2.sort(function (a, b) { return a - b; });
      var r = Math.sqrt(d2[Math.min(d2.length - 1, Math.floor(d2.length * 0.998))]);
      return { img: cv, w: w, h: h, cx: cx, cy: cy, r: Math.max(r, 1), ink: { x0: sx[0], y0: sy[0], x1: sx[1] + 1, y1: sy[1] + 1 } };
    } catch (_) {
      return whole;
    }
  }
  function logoRound(L) {
    var iw = L.ink.x1 - L.ink.x0, ih = L.ink.y1 - L.ink.y0, a = iw / ih;
    return a >= 0.85 && a <= 1.18 && L.r <= LOGO_ROUND * Math.max(iw, ih) / 2;
  }
  function logoWidthFor(L, r) {
    if (!L || logoRound(L)) return r * 2;
    var a = (L.ink.x1 - L.ink.x0) / (L.ink.y1 - L.ink.y0);
    return r * 2 * Math.min(1.5, Math.max(0.75, a));
  }
  function logoBadge(ctx, cx, cy, r, L, ring) {
    if (!L || logoRound(L)) {
      circleFill(ctx, cx, cy, r, '#FFFFFF');
      if (L) {
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, cy, r - 3, 0, Math.PI * 2); ctx.clip();
        var k = (r - 5) / L.r;
        ctx.drawImage(L.img, cx - L.cx * k, cy - L.cy * k, L.w * k, L.h * k);
        ctx.restore();
      }
      circleStroke(ctx, cx, cy, r, ring, 1.5);
      return;
    }
    var bw = logoWidthFor(L, r), bx = cx - bw / 2, by = cy - r, rad = r * 0.3;
    fillRR(ctx, bx, by, bw, r * 2, rad, '#FFFFFF');
    ctx.save();
    rr(ctx, bx + 2, by + 2, bw - 4, r * 2 - 4, rad - 2); ctx.clip();
    var iw = L.ink.x1 - L.ink.x0, ih = L.ink.y1 - L.ink.y0, m = Math.max(iw, ih) * 0.02;
    var sw = iw + m * 2, sh = ih + m * 2, scx = L.ink.x0 + iw / 2, scy = L.ink.y0 + ih / 2;
    var kk = Math.min((bw - 10) / sw, (r * 2 - 10) / sh);
    ctx.drawImage(L.img, cx - scx * kk, cy - scy * kk, L.w * kk, L.h * kk);
    ctx.restore();
    strokeRR(ctx, bx, by, bw, r * 2, rad, ring, 1.5);
  }

  function trophy(ctx, cx, cy, size, t) {
    var s = size / 64;
    ctx.save();
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(s, s);
    ctx.beginPath();
    ctx.moveTo(18, 8); ctx.lineTo(46, 8); ctx.lineTo(46, 22);
    ctx.bezierCurveTo(46, 31, 40, 38, 32, 38);
    ctx.bezierCurveTo(24, 38, 18, 31, 18, 22);
    ctx.closePath();
    ctx.fillStyle = t.cup; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = t.cupEdge; ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = t.cup;
    ctx.beginPath(); ctx.moveTo(18, 12); ctx.lineTo(9, 12); ctx.lineTo(9, 18); ctx.bezierCurveTo(9, 24, 13, 28, 19, 28); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(46, 12); ctx.lineTo(55, 12); ctx.lineTo(55, 18); ctx.bezierCurveTo(55, 24, 51, 28, 45, 28); ctx.stroke();
    ctx.fillStyle = t.cupStem; ctx.fillRect(28, 38, 8, 8);
    ctx.fillStyle = t.cupBase; ctx.fillRect(20, 46, 24, 8);
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var r = i % 2 === 0 ? 7 : 3, a = -Math.PI / 2 + i * Math.PI / 5;
      var x = 32 + r * Math.cos(a), y = 22 + r * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fillStyle = t.cupStar; ctx.fill();
    ctx.restore();
  }

  // الترويسة: الشعار ثم المؤسسة وتحتها المركز، مجموعةً في الوسط ⇒ y أسفلها
  function resultHeader(ctx, y, L, org, centerName, t, r) {
    r = r || 36;
    var gap = 12, lines = [];
    org = String(org || '').trim(); centerName = String(centerName || '').trim();
    if (org) lines.push(org);
    if (centerName && centerName !== org) lines.push(centerName);
    if (!lines.length) lines.push(centerName);
    var bw = L ? logoWidthFor(L, r) : 0, lw = L ? bw + gap : 0;
    var ps = lines.map(function (s, i) { return fit(ctx, s, i === 0 ? 19 : 13, W - 60 - lw, { color: i === 0 ? t.orgText : t.centerText }); });
    var tw = ps.reduce(function (m, p) { return Math.max(m, p.w); }, 0);
    var th = ps.reduce(function (s, p) { return s + p.h; }, 0);
    var rgt = W / 2 + (lw + tw) / 2;
    if (L) logoBadge(ctx, rgt - bw / 2, y + r, r, L, t.frame);
    var ty = y + r - th / 2;
    ps.forEach(function (p) { right(ctx, p, rgt - lw, ty); ty += p.h; });
    return y + r * 2;
  }

  function leadPill(ctx, t, text, y, size, h, padX) {
    if (!t.dark) {
      var lead = tp(ctx, text, size, { color: t.pillText, bold: true });
      var lw = lead.w + padX, lx = W / 2 - lw / 2;
      pill(ctx, lx, y, lw, h); ctx.fillStyle = t.pillFill; ctx.fill();
      pill(ctx, lx, y, lw, h); ctx.strokeStyle = t.pillStroke; ctx.lineWidth = 1.5; ctx.stroke();
      center(ctx, lead, W / 2, y + (h - lead.h) / 2);
      return y + h;
    }
    var hh = h + 5;
    var ld = tp(ctx, text, size + 2, { color: t.pillText, bold: true });
    var w = ld.w + padX + 6, x = W / 2 - w / 2, top = y + 2;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
    pill(ctx, x, top, w, hh);
    var g = ctx.createLinearGradient(0, top, 0, top + hh);
    g.addColorStop(0, '#0A4A31'); g.addColorStop(1, '#042418');
    ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    pill(ctx, x, top, w, hh); ctx.strokeStyle = t.title; ctx.lineWidth = 2.2; ctx.stroke();
    pill(ctx, x - 4, top - 4, w + 8, hh + 8); ctx.strokeStyle = t.frameSoft; ctx.lineWidth = 0.9; ctx.stroke();
    [x - 13, x + w + 13].forEach(function (dx) {
      var cy = top + hh / 2;
      ctx.beginPath(); ctx.moveTo(dx, cy - 5); ctx.lineTo(dx + 5, cy); ctx.lineTo(dx, cy + 5); ctx.lineTo(dx - 5, cy); ctx.closePath();
      ctx.fillStyle = t.title; ctx.fill();
    });
    center(ctx, ld, W / 2, top + (hh - ld.h) / 2);
    return top + hh + 4;
  }

  function gradeDisc(ctx, cx, cy, cr, d, mark, t) {
    circleFill(ctx, cx, cy, cr, t.discRing);
    circleFill(ctx, cx, cy, cr - cr * 0.065, t.discFill);
    var small = Math.max(10, cr * 0.21);
    var lbl = tp(ctx, 'الدرجة', small, { color: t.discLabel, bold: true });
    var mk = fit(ctx, resultPctText(d.pct), mark, cr * 2 - cr * 0.36, { color: t.discMark, dir: 'ltr' });
    var gr = d.gradeName ? fit(ctx, d.gradeName, small, cr * 2 - cr * 0.42, { color: t.discLabel }) : null;
    var block = lbl.h + mk.h * 0.92 + (gr ? gr.h : 0);
    var by = cy - block / 2;
    center(ctx, lbl, cx, by); by += lbl.h;
    center(ctx, mk, cx, by); by += mk.h * 0.92;
    if (gr) center(ctx, gr, cx, by);
  }

  function resultTiles(ctx, d, y, th, t) {
    var tiles = [];
    if (d.date) tiles.push(['التاريخ', ymd(d.date)]);
    if (d.placeName) tiles.push(['المكان', d.placeName]);
    if (d.sessionName) tiles.push(['اللجنة', d.sessionName]);
    if (!tiles.length) return;
    var tm = 30, gap = 8, tw = (W - tm * 2 - gap * (tiles.length - 1)) / tiles.length;
    tiles.forEach(function (x, i) {
      var left = W - tm - (i + 1) * tw - i * gap;
      fillRR(ctx, left, y, tw, th, 9, t.tileFill);
      strokeRR(ctx, left, y, tw, th, 9, t.tileStroke, 1);
      var kp = tp(ctx, x[0], 11, { color: t.tileKey, bold: true });
      var vp = fit(ctx, x[1], 14, tw - 12, { color: t.tileVal, dir: x[0] === 'التاريخ' ? 'ltr' : 'rtl' });
      var ty = y + (th - kp.h - vp.h) / 2;
      center(ctx, kp, left + tw / 2, ty);
      center(ctx, vp, left + tw / 2, ty + kp.h);
    });
  }

  function resultFooter(ctx, d, t) {
    var dua = fit(ctx, duaText(d.female), 14, W - 70, { color: t.dua });
    center(ctx, dua, W / 2, H - 70);
    center(ctx, fit(ctx, 'إدارة ' + d.centerName, 12, W - 80, { color: t.sign }), W / 2, H - 70 + dua.h + 5);
  }
  function examText(d) { return 'لاجتياز' + (d.female ? 'ها' : 'ه') + ' ' + rangeRtl(d.examLine); }

  function innerFrame(ctx, t) { strokeRR(ctx, 17, 17, W - 34, H - 34, 11, t.frameSoft, 0.8); }

  // سطران على الأكثر في الوسط، والخطّ يصغر حتى يسعهما كاملًا
  function wrap(ctx, s, size, maxW, bold) {
    ctx.font = font(size, bold);
    var words = String(s).split(' '), lines = [], cur = '';
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function paintResultCard(ctx, d, L, org) {
    var t = PAL[d.template];
    paper(ctx, t); innerFrame(ctx, t);
    var y = resultHeader(ctx, 30, L, org, d.centerName, t) + 4;
    center(ctx, tp(ctx, 'تهنئة وتبريك', 50, { color: t.title, bold: true, fam: AMIRI }), W / 2, y);
    y += 80;
    y = leadPill(ctx, t, leadText(d.female), y, 16, 34, 54) + (t.dark ? 17 : 28);
    var nm = fit(ctx, d.studentName, 32, W - 80, { min: 18, color: t.name });
    center(ctx, nm, W / 2, y); y += nm.h + 2;
    if (d.circleName) { var cp = fit(ctx, circleTitle(d.circleName), 16, W - 80, { color: t.sub }); center(ctx, cp, W / 2, y); y += cp.h; }
    y += 24;
    var cr = 62, tsz = 75, tg = 21, gw = tsz + tg + cr * 2, gl = W / 2 - gw / 2, ccx = gl + cr, ccy = y + cr;
    trophy(ctx, gl + cr * 2 + tg + tsz / 2, ccy, tsz, t);
    gradeDisc(ctx, ccx, ccy, cr, d, 44, t);
    y += cr * 2 + 30;
    var fs = 21, lines;
    for (;; fs -= 0.5) { lines = wrap(ctx, examText(d), fs, W - 70, true); if (lines.length <= 2 || fs <= 6) break; }
    lines.forEach(function (ln) { var p = tp(ctx, ln, fs, { color: t.exam, bold: true }); center(ctx, p, W / 2, y); y += fs * 1.3; });
    y += 18;
    resultTiles(ctx, d, y, 54, t);
    resultFooter(ctx, d, t);
  }

  function paintPhotoCard(ctx, d, photo, L, org) {
    var t = PAL[d.template];
    paper(ctx, t); innerFrame(ctx, t);
    var y = resultHeader(ctx, 24, L, org, d.centerName, t, 32) + 2;
    var title = tp(ctx, 'تهنئة وتبريك', 44, { color: t.title, bold: true, fam: AMIRI });
    center(ctx, title, W / 2, y); y += title.h + 6;
    y = leadPill(ctx, t, leadText(d.female), y, 15, 31, 50) + 16;
    var pr = 62, pcx = W / 2, pcy = y + pr;
    circleStroke(ctx, pcx, pcy, pr + 4, t.frameSoft, 1);
    circleFill(ctx, pcx, pcy, pr, t.frame);
    circleFill(ctx, pcx, pcy, pr - 4, t.photoGap);
    ctx.save();
    ctx.beginPath(); ctx.arc(pcx, pcy, pr - 6, 0, Math.PI * 2); ctx.clip();
    // cover، والوجه في أعلى الصورة غالبًا ⇒ يُقصّ من أسفلها أكثر (Alignment(0,-0.6))
    var box = (pr - 6) * 2, iw = photo.naturalWidth || photo.width, ih = photo.naturalHeight || photo.height;
    var k = Math.max(box / iw, box / ih), dw = iw * k, dh = ih * k;
    var ox = pcx - box / 2 + (box - dw) / 2, oy = pcy - box / 2 + (box - dh) * 0.2;
    ctx.drawImage(photo, ox, oy, dw, dh);
    ctx.restore();
    y += pr * 2 + 8;
    var nm = fit(ctx, d.studentName, 30, W - 80, { min: 18, color: t.name });
    center(ctx, nm, W / 2, y); y += nm.h;
    if (d.circleName) { var cp = fit(ctx, circleTitle(d.circleName), 15, W - 80, { color: t.sub }); center(ctx, cp, W / 2, y); y += cp.h; }
    y += 8;
    var cr = 48, tsz = 58, tg = 16, gw = tsz + tg + cr * 2, gl = W / 2 - gw / 2, ccy = y + cr;
    trophy(ctx, gl + cr * 2 + tg + tsz / 2, ccy, tsz, t);
    gradeDisc(ctx, gl + cr, ccy, cr, d, 34, t);
    y += cr * 2 + 8;
    var ex = fit(ctx, examText(d), 19, W - 70, { color: t.exam, min: 11 });
    center(ctx, ex, W / 2, y); y += ex.h + 8;
    var th = Math.min(48, H - 82 - y);
    if (th >= 34) resultTiles(ctx, d, y, th, t);
    resultFooter(ctx, d, t);
  }

  /* ---------- اللوحة الجماعية ---------- */
  var PER_COL = 12, PER_POSTER = PER_COL * 2;
  function pageSizes(n) {
    if (n <= 0) return [];
    var pages = Math.ceil(n / PER_POSTER), base = Math.floor(n / pages), extra = n % pages, out = [];
    for (var i = 0; i < pages; i++) out.push(base + (i < extra ? 1 : 0));
    return out;
  }
  function cell(i, k) { var r = Math.floor((k + 1) / 2); return i < r ? [0, i] : [1, i - r]; }
  function rowText(ctx, name, part, rowH, inner, s, t) {
    var partText = rangeRtl(String(part).trim());
    var ns = Math.min(12 * s, rowH * 0.42), ps = Math.min(9.5 * s, rowH * 0.32);
    for (;;) {
      var nm = tp(ctx, name, ns, { color: t.name, bold: true });
      var pt = tp(ctx, partText, ps, { color: t.sub, bold: true });
      var over = nm.h + pt.h > rowH - 2;
      if ((nm.w <= inner && pt.w <= inner && !over) || ns <= 2) return [nm, pt];
      if (nm.w > inner || over) ns *= 0.96;
      if (pt.w > inner || over) ps *= 0.96;
    }
  }

  function paintPoster(ctx, p, rows, start, page, pages, L, org, t) {
    paper(ctx, t);
    var m = 29, r = 23, gap = 10;
    var cn = fit(ctx, p.centerName, 18, W - 140, { color: t.pillText });
    var on = org && org !== p.centerName ? fit(ctx, org, 11, W - 140, { color: t.pillSub }) : null;
    var bw = Math.max(cn.w, on ? on.w : 0) + 36, bh = cn.h + (on ? on.h : 0) + 10;
    var gw = L ? logoWidthFor(L, r) : 0, lw = L ? gw + gap : 0;
    var rgt = W / 2 + (lw + bw) / 2, top = 25;
    if (L) logoBadge(ctx, rgt - gw / 2, top + bh / 2, r, L, t.frame);
    var bx = rgt - lw - bw;
    fillRR(ctx, bx, top, bw, bh, 11, t.pillFill);
    strokeRR(ctx, bx, top, bw, bh, 11, t.pillStroke, 1.5);
    center(ctx, cn, bx + bw / 2, top + 5);
    if (on) center(ctx, on, bx + bw / 2, top + 5 + cn.h);
    var y = top + bh + 2;
    center(ctx, tp(ctx, 'تهنئة وتبريك', 46, { color: t.title, bold: true, fam: AMIRI }), W / 2, y);
    y += 66;
    var rb = fit(ctx, ('لطلابنا الناجحين في اختبارات ' + p.periodLabel).trim(), 16, W - 90, { color: t.ribbonText });
    var rw = rb.w + 48;
    fillRR(ctx, W / 2 - rw / 2, y, rw, rb.h + 12, 6, t.ribbonFill);
    strokeRR(ctx, W / 2 - rw / 2, y, rw, rb.h + 12, 6, t.ribbonStroke, 1);
    center(ctx, rb, W / 2, y + 6);
    y += rb.h + 18;
    var sub = fit(ctx, 'متمنّين لهم مزيدًا من التوفيق والنجاح في حفظ كتاب الله تعالى', 12, W - 60, { color: t.posterSub });
    center(ctx, sub, W / 2, y); y += sub.h + 10;

    var fy = H - 82, colGap = 13, colW = (W - m * 2 - colGap) / 2;
    var perCol = Math.floor((rows.length + 1) / 2), avail = fy - 14 - y;
    var rowH = Math.min(58, avail / (perCol * 1.185)), rowGap = rowH * 0.185;
    var gridH = perCol * rowH + (perCol - 1) * rowGap;
    y += (avail - gridH) / 2;
    var s = Math.min(rowH / 27, 1.4);
    rows.forEach(function (row, i) {
      var c = cell(i, rows.length), x = W - m - (c[0] + 1) * colW - c[0] * colGap, ry = y + c[1] * (rowH + rowGap);
      pill(ctx, x, ry, colW, rowH); ctx.fillStyle = t.tileFill; ctx.fill();
      pill(ctx, x, ry, colW, rowH); ctx.strokeStyle = t.tileStroke; ctx.lineWidth = 1; ctx.stroke();
      var pad = 4, g = 6, nr = 10 * s, ncx = x + colW - pad - nr, ncy = ry + rowH / 2;
      circleFill(ctx, ncx, ncy, nr, t.numFill);
      var np = tp(ctx, String(start + i + 1), 10 * s, { color: t.numText, bold: true, dir: 'ltr' });
      drawAt(ctx, np, ncx - np.w / 2, ncy - np.h / 2);
      var mw = 43 * s, mh = Math.min(rowH - 7, 20 * s + 2);
      pill(ctx, x + pad, ry + (rowH - mh) / 2, mw, mh); ctx.fillStyle = t.discFill; ctx.fill();
      var mp = fit(ctx, resultPctText(row.pct), 11 * s, mw - 6, { color: t.discMark, dir: 'ltr' });
      drawAt(ctx, mp, x + pad + (mw - mp.w) / 2, ry + (rowH - mp.h) / 2);
      var nameRight = x + colW - pad - nr * 2 - g, inner = colW - pad - nr * 2 - g - mw - pad - g;
      var tt = rowText(ctx, row.name, row.part, rowH, inner, s, t);
      var tty = ry + (rowH - tt[0].h - tt[1].h) / 2;
      right(ctx, tt[0], nameRight, tty);
      right(ctx, tt[1], nameRight, tty + tt[0].h);
    });

    var t1 = tp(ctx, 'ألف مبروك لطلابنا الأعزاء', 15, { color: t.pillText, bold: true });
    var t2 = tp(ctx, 'هذا الإنجاز ثمرة الجدّ والاجتهاد، فبارك الله فيكم', 11, { color: t.pillSub, bold: true });
    var fw = Math.max(t1.w, t2.w) + 34, fh = t1.h + t2.h + 12;
    fillRR(ctx, W - m - fw, fy, fw, fh, 11, t.pillFill);
    strokeRR(ctx, W - m - fw, fy, fw, fh, 11, t.pillStroke, 1.5);
    center(ctx, t1, W - m - fw / 2, fy + 6);
    center(ctx, t2, W - m - fw / 2, fy + 6 + t1.h);
    var leftW = W - m * 2 - fw - 12;
    var adm = fit(ctx, 'إدارة ' + p.centerName, 11, leftW, { color: t.sign });
    var pg = tp(ctx, pages > 1 ? 'صفحة ' + page + ' من ' + pages : '', 10, { color: t.posterSub, bold: true });
    var lx = m + leftW / 2;
    center(ctx, adm, lx, fy + fh / 2 - (adm.h + (pages > 1 ? pg.h : 0)) / 2);
    if (pages > 1) center(ctx, pg, lx, fy + fh / 2 - (adm.h + pg.h) / 2 + adm.h);
  }

  /* ---------- المؤسسة والشعار والصورة ---------- */
  function imgFrom(src) {
    return new Promise(function (res) {
      if (!src) { res(null); return; }
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = function () { res(null); };
      im.src = src;
    });
  }
  function blobToDataUrl(blob) {
    return new Promise(function (res) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result || '')); };
      fr.onerror = function () { res(null); };
      fr.readAsDataURL(blob);
    });
  }
  var _logos = {};
  async function logoForRoot(root) {
    if (_logos[root] !== undefined) return _logos[root];
    var key = 'org_logo_root:' + root, have = null;
    try { have = localStorage.getItem(key); } catch (_) {}
    if (!have && navigator.onLine && window.QMC) {
      try {
        var r = await fetch(QMC.BASE + '/org/logo/' + root);
        if (r.status === 404) have = '';
        else if (r.ok) have = await blobToDataUrl(await r.blob());
        if (have != null) { try { localStorage.setItem(key, have); } catch (_) {} }
      } catch (_) {}
    }
    var img = await imgFrom(have || null);
    _logos[root] = img ? logoInkFit(img) : null;
    return _logos[root];
  }
  // 🏛 مؤسسة الحلقة من جواب السيرفر (root_no/root_name) — وإلا طريق بطاقة النشاط
  async function orgFor(c) {
    if (c.rootNo) return { logo: await logoForRoot(c.rootNo), name: c.rootName };
    if (window.QmcShareCard && QmcShareCard.orgOf) {
      try {
        var o = await QmcShareCard.orgOf({ centerNo: c.centerNo });
        return { logo: o.img ? logoInkFit(o.img) : null, name: o.name || '' };
      } catch (_) {}
    }
    return { logo: null, name: '' };
  }
  // 📷 صورة الطالب — ذاكرة الجلسة وحدها: لا تُحفظ صور الطلاب على الجهاز
  var _photos = {};
  function photoOf(rid) {
    if (_photos[rid]) return _photos[rid];
    _photos[rid] = (async function () {
      try {
        var r = await QMC.apiFetch('sv/exams/done/photo/' + rid, { timeoutMs: 30000 });
        if (!r.ok) return null;
        var b = await r.blob();
        if (b.size <= 100) return null;
        return await imgFrom(await blobToDataUrl(b));
      } catch (_) { delete _photos[rid]; return null; }
    })();
    return _photos[rid];
  }

  async function fontsReady() {
    try {
      if (document.fonts && document.fonts.load) {
        await Promise.all([document.fonts.load(font(16, false)), document.fonts.load(font(16, true)), document.fonts.load(font(40, true, AMIRI))]);
      }
    } catch (_) {}
  }
  function canvasBlob(paintFn) {
    var cv = document.createElement('canvas');
    cv.width = W * SCALE; cv.height = H * SCALE;
    var ctx = cv.getContext('2d');
    ctx.scale(SCALE, SCALE);
    paintFn(ctx);
    return new Promise(function (res) { cv.toBlob(res, 'image/png'); });
  }

  function cardOf(c, e, template) {
    return {
      studentName: e.studentName, female: e.isFemale, circleName: c.circleName, centerName: c.centerName,
      examLine: 'اختبار ' + e.shortType + ' · ' + partOf(e), pct: pctOf(e), gradeName: e.gradeName,
      date: e.date, placeName: e.placeName, sessionName: e.sessionName, template: template,
    };
  }

  async function buildCard(c, e, template, withPhoto) {
    var org = await orgFor(c);
    var photo = withPhoto && e.hasPhoto ? await photoOf(e.requestId) : null;
    var d = cardOf(c, e, template);
    var blob = await canvasBlob(function (ctx) {
      if (photo) paintPhotoCard(ctx, d, photo, org.logo, org.name);
      else paintResultCard(ctx, d, org.logo, org.name);
    });
    return blob ? { blob: blob, name: fileSafe('تهنئة - ' + e.studentName) + '.png' } : null;
  }

  async function buildPosters(list, template, onStep) {
    var by = {}, order = [];
    list.forEach(function (w) { var k = w[0].centerNo; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(w); });
    var period = periodText(), out = [];
    for (var gi = 0; gi < order.length; gi++) {
      var g = by[order[gi]], c0 = g[0][0];
      if (onStep) onStep(gi, order.length, c0.centerName);
      var org = await orgFor(c0);
      var rows = g.map(function (w) { return { name: w[1].shortName, part: partOf(w[1]), pct: pctOf(w[1]) }; })
        .sort(function (a, b) { var d = (b.pct == null ? -1 : b.pct) - (a.pct == null ? -1 : a.pct); return d !== 0 ? d : a.name.localeCompare(b.name, 'ar'); });
      var sizes = pageSizes(rows.length), s0 = 0;
      for (var i = 0; i < sizes.length; i++) {
        var slice = rows.slice(s0, s0 + sizes[i]), start = s0;
        s0 += sizes[i];
        var p = { centerName: c0.centerName, periodLabel: period };
        var blob = await canvasBlob(function (ctx) { paintPoster(ctx, p, slice, start, i + 1, sizes.length, org.logo, org.name, PAL[template]); });
        if (blob) out.push({ blob: blob, name: fileSafe('الناجحون - ' + c0.centerName + ' - ' + period + (sizes.length > 1 ? ' (' + (i + 1) + ' من ' + sizes.length + ')' : '')) + '.png' });
      }
    }
    return out;
  }

  /* ---------- نوافذ المشاركة ---------- */
  function templateHtml(t) {
    return '<div class="ed-tpl"><b>القالب</b><span class="ed-seg ed-seg-sm">' +
      '<button type="button" data-tpl="light" class="' + (t === 'light' ? 'on' : '') + '"><i class="fas fa-sun"></i> فاتح</button>' +
      '<button type="button" data-tpl="emerald" class="' + (t === 'emerald' ? 'on' : '') + '"><i class="fas fa-moon"></i> زمرّديّ</button></span></div>';
  }

  // 🏆 الكأس في الشريط: لوحة الناجحين أو بطاقاتٌ فرديّة
  function openShareMenu() {
    var list = winners();
    if (!list.length) { toast('لا ناجحين اعتُمدت درجاتهم في ' + periodLabel(ui.period)); return; }
    var tpl = lastTemplate();
    var o = overlay('edShareMenu', '<h4 class="modal-title"><i class="fas fa-trophy"></i> مشاركة النتائج</h4>' +
      '<div id="edTpl">' + templateHtml(tpl) + '</div>' +
      '<button type="button" class="act-menu-row" data-x="poster"><i class="fas fa-trophy" style="color:var(--primary)"></i><span>لوحة الناجحين<small style="color:#6b7280">' + list.length + ' ناجحًا في صورةٍ لكل مركز، الأعلى درجةً أوّلًا</small></span></button>' +
      '<button type="button" class="act-menu-row" data-x="cards"><i class="fas fa-id-badge" style="color:var(--primary)"></i><span>بطاقات تهنئة فرديّة<small style="color:#6b7280">تختار الطلاب، فتخرج بطاقةٌ لكل طالب</small></span></button>' +
      '<div class="modal-actions"><button type="button" class="modal-btn modal-cancel" data-x="close">إغلاق</button></div>', 'ed-box');
    o.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-x],[data-tpl]');
      if (ev.target === o || (b && b.dataset.x === 'close')) { o.remove(); return; }
      if (!b) return;
      if (b.dataset.tpl) { tpl = b.dataset.tpl; saveTemplate(tpl); o.querySelector('#edTpl').innerHTML = templateHtml(tpl); return; }
      o.remove();
      if (b.dataset.x === 'poster') runShare('posters', list, tpl, null);
      else pickStudents(list, false);
    });
  }

  // ورقة الاختيار: الطلاب (إلا single) وإظهار الصور — للطلاب مفعّلٌ وللطالبات مطفأٌ
  function pickStudents(list, single) {
    var ids = {};
    if (single) list.forEach(function (w) { ids[w[1].requestId] = 1; });
    var male = true, female = false, tpl = lastTemplate();
    var anyMale = list.some(function (w) { return w[1].hasPhoto && !w[1].isFemale; });
    var anyFemale = list.some(function (w) { return w[1].hasPhoto && w[1].isFemale; });
    var o = overlay('edPick', '<div id="edPickBody"></div>', 'ed-box ed-pick');
    function count() { return Object.keys(ids).length; }
    function draw() {
      var n = count(), h = '';
      if (single) h += '<h4 class="modal-title">تهنئة ' + esc(list[0][1].studentName) + '</h4>';
      else h += '<h4 class="modal-title"><i class="fas fa-id-badge"></i> بطاقات تهنئة</h4>';
      h += templateHtml(tpl);
      if (!single) {
        h += '<label class="ed-chk ed-all"><input type="checkbox" data-all' + (n === list.length ? ' checked' : '') + '> <b>الكل (' + n + ' من ' + list.length + ')</b></label><div class="ed-pick-list">' +
          list.map(function (w) {
            var e = w[1];
            return '<label class="ed-chk"><input type="checkbox" data-id="' + e.requestId + '"' + (ids[e.requestId] ? ' checked' : '') + '>' +
              '<span><b>' + esc(e.studentName) + '</b><small>' + esc(partOf(e)) + ' · <bdi dir="ltr">' + esc(resultPctText(pctOf(e))) + '</bdi></small></span>' +
              (e.hasPhoto ? '<i class="fas fa-camera ed-cam"></i>' : '') + '</label>';
          }).join('') + '</div>';
      }
      if (anyMale) h += '<label class="ed-sw"><span><i class="fas fa-user"></i> ' + (single ? 'إظهار صورة الطالب' : 'إظهار صور الطلاب') + '</span><input type="checkbox" data-male' + (male ? ' checked' : '') + '></label>';
      if (anyFemale) h += '<label class="ed-sw"><span><i class="fas fa-user"></i> ' + (single ? 'إظهار صورة الطالبة' : 'إظهار صور الطالبات') + '</span><input type="checkbox" data-female' + (female ? ' checked' : '') + '></label>';
      h += '<div class="modal-actions"><button type="button" class="modal-btn modal-cancel" data-x="close">إلغاء</button>' +
        '<button type="button" class="modal-btn modal-confirm" data-x="go"' + (n ? '' : ' disabled') + '><i class="fas fa-share-nodes"></i> ' +
        (!n ? 'اختر الطلاب' : single || n === 1 ? 'مشاركة' : 'مشاركة ' + n + ' بطاقة') + '</button></div>';
      o.querySelector('#edPickBody').innerHTML = h;
    }
    o.addEventListener('change', function (ev) {
      var x = ev.target;
      if (x.hasAttribute('data-all')) { if (x.checked) list.forEach(function (w) { ids[w[1].requestId] = 1; }); else ids = {}; }
      else if (x.dataset.id) { if (x.checked) ids[x.dataset.id] = 1; else delete ids[x.dataset.id]; }
      else if (x.hasAttribute('data-male')) male = x.checked;
      else if (x.hasAttribute('data-female')) female = x.checked;
      draw();
    });
    o.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-x],[data-tpl]');
      if (ev.target === o || (b && b.dataset.x === 'close')) { o.remove(); return; }
      if (!b || b.disabled) return;
      if (b.dataset.tpl) { tpl = b.dataset.tpl; saveTemplate(tpl); draw(); return; }
      if (b.dataset.x === 'go') {
        var chosen = list.filter(function (w) { return ids[w[1].requestId]; });
        o.remove();
        if (chosen.length) runShare('cards', chosen, tpl, function (e) { return e.isFemale ? female : male; });
      }
    });
    draw();
  }

  function shareOne(c, e) { pickStudents([[c, e]], true); }

  // يرسم ثم يعرض نافذة «جاهزة» — iOS يشترط لمسةً حيّة للمشاركة بعد الانتظار
  async function runShare(kind, list, tpl, withPhoto) {
    var o = overlay('edReady', '<h4 class="modal-title"><i class="fas fa-trophy"></i> ' + (kind === 'posters' ? 'لوحة الناجحين' : 'بطاقات التهنئة') + '</h4>' +
      '<div id="edReadyBody"><div class="ed-wait"><i class="fas fa-spinner fa-spin"></i> <span id="edStep">جارٍ الرسم…</span></div></div>' +
      '<div class="modal-actions" id="edReadyActs"><button type="button" class="modal-btn modal-cancel" data-x="close">إغلاق</button></div>', 'ed-box sh-box');
    var cancelled = false, files = [];
    function cleanup() { files.forEach(function (f) { try { URL.revokeObjectURL(f.url); } catch (_) {} }); }
    o.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-x]');
      if (ev.target === o || (b && b.dataset.x === 'close')) { cancelled = true; cleanup(); o.remove(); return; }
      if (!b) return;
      if (b.dataset.x === 'share') shareFiles(files);
      else if (b.dataset.x === 'save') saveFiles(files);
    });
    function step(t) { var el = o.querySelector('#edStep'); if (el) el.textContent = t; }
    try {
      await fontsReady();
      var failed = 0;
      if (kind === 'posters') {
        files = await buildPosters(list, tpl, function (i, n, name) { if (n > 1) step('تُرسم لوحات الناجحين — ' + name + ' · ' + (i + 1) + ' من ' + n); });
      } else {
        for (var i = 0; i < list.length && !cancelled; i++) {
          if (list.length > 1) step('تُرسم بطاقات التهنئة — ' + (i + 1) + ' من ' + list.length + ' · ' + Math.floor(i * 100 / list.length) + '%');
          var f = await buildCard(list[i][0], list[i][1], tpl, withPhoto ? withPhoto(list[i][1]) : false);
          if (f) files.push(f); else failed++;
        }
      }
      if (cancelled) return;
      files.forEach(function (f) { f.url = URL.createObjectURL(f.blob); });
      var body = o.querySelector('#edReadyBody');
      if (!files.length) { body.innerHTML = '<div class="ed-wait">تعذّر الرسم على هذا المتصفح</div>'; return; }
      body.innerHTML = (failed ? '<div class="ed-muted">تعذّر رسم ' + failed + ' بطاقة — تُشارك البقيّة.</div>' : '') +
        '<div class="sh-cards ed-cards">' + files.map(function (f) { return '<img src="' + f.url + '" alt="">'; }).join('') + '</div>';
      o.querySelector('#edReadyActs').innerHTML = '<button type="button" class="modal-btn modal-cancel" data-x="close">إغلاق</button>' +
        '<button type="button" class="modal-btn modal-cancel" data-x="save"><i class="fas fa-download"></i> حفظ</button>' +
        '<button type="button" class="modal-btn modal-confirm" data-x="share"><i class="fas fa-share"></i> مشاركة' + (files.length > 1 ? ' ' + files.length : '') + '</button>';
    } catch (err) {
      console.warn('exams_done share:', err);
      var bd = o.querySelector('#edReadyBody');
      if (bd) bd.innerHTML = '<div class="ed-wait">تعذّرت المشاركة: ' + esc(err && err.message ? err.message : String(err)) + '</div>';
    }
  }

  async function shareFiles(files) {
    var list = files.map(function (f) { return new File([f.blob], f.name, { type: 'image/png' }); });
    try {
      if (navigator.canShare && navigator.canShare({ files: list })) { await navigator.share({ files: list }); return; }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      console.warn('share files:', err);
    }
    saveFiles(files);
    toast('هذا المتصفّح لا يشارك الصور: نزلت — أرفقها في واتساب');
  }
  function saveFiles(files) {
    files.forEach(function (f) {
      var a = document.createElement('a');
      a.href = f.url; a.download = f.name;
      document.body.appendChild(a); a.click(); a.remove();
    });
  }

  /* ---------- الأحداث ---------- */
  function onClick(ev) {
    var b = ev.target.closest('button,[data-rid]');
    if (!b) return;
    if (b.dataset.act === 'close') { closeExamsDone(); return; }
    if (b.disabled) return;
    if (b.dataset.act === 'refresh') { load(true); return; }
    if (b.dataset.act === 'shareMenu') { openShareMenu(); return; }
    if (b.dataset.act === 'clearQ') { ui.q = ui.qText = ''; render(); return; }
    if (b.dataset.period) { if (ui.period !== b.dataset.period) { ui.period = b.dataset.period; ui.show = 'all'; load(false); } return; }
    if (b.dataset.show) { ui.show = b.dataset.show; render(); return; }
    if (b.dataset.who) { ui.who = b.dataset.who; render(); return; }
    if (b.dataset.center) { var k = b.dataset.center; if (ui.toggled[k]) delete ui.toggled[k]; else ui.toggled[k] = 1; render(); return; }
    if (b.dataset.cert) { var x = find(Number(b.dataset.cert)); if (x) viewCert(x[1]); return; }
    if (b.dataset.share) { var y = find(Number(b.dataset.share)); if (y) shareOne(y[0], y[1]); return; }
    if (b.dataset.rid) { var z = find(Number(b.dataset.rid)); if (z) openDetails(z[0], z[1]); }
  }
  function onInput(ev) {
    if (ev.target.id !== 'edQ') return;
    ui.qText = ev.target.value;
    var cl = document.querySelector('#edScreen .ed-clear');
    if (cl) cl.style.display = ui.qText ? '' : 'none';
    clearTimeout(_searchTimer);
    _searchTimer = setTimeout(function () {
      var q = norm(ui.qText);
      if (q !== ui.q) { ui.q = q; document.querySelector('#edScreen .ed-body').innerHTML = bodyHtml(); }
    }, 300);
  }

  /* ---------- الفتح والإغلاق ---------- */
  function openExamsDone() {
    var list = myCircles();
    var sel = typeof currentCircleScope === 'function' ? currentCircleScope() : null;
    if (!sel && list.length === 1) sel = Number(list[0].circleNo);
    ui.circle = sel || null;
    ui.only = null;
    if (!ui.circle && list.length) { ui.only = {}; list.forEach(function (c) { ui.only[Number(c.circleNo)] = 1; }); }
    var one = ui.circle ? list.filter(function (c) { return Number(c.circleNo) === ui.circle; })[0] : null;
    ui.scopeName = one ? String(one.circleName || '') : (list.length > 1 ? 'حلقاتي (' + list.length + ')' : '');
    ui.show = 'all'; ui.who = 'all'; ui.q = ui.qText = ''; ui.toggled = {}; ui.data = null; ui.error = ''; ui.denied = false;
    var el = ensureScreen();
    el.querySelector('.ed-top').dataset.built = '';
    el.style.display = 'flex';
    document.body.classList.add('ed-open');
    if (window.QmcFeatureUse) { try { QmcFeatureUse.mark('exams_done'); } catch (_) {} }
    if (list.length) load(false); else render();
  }
  function closeExamsDone() {
    var el = document.getElementById('edScreen');
    if (el) el.style.display = 'none';
    document.body.classList.remove('ed-open');
  }
  document.addEventListener('keydown', function (e) {
    var el = document.getElementById('edScreen');
    if (e.key !== 'Escape' || !el || el.style.display === 'none') return;
    if (document.querySelector('.modal-overlay[style*="flex"]')) return;
    closeExamsDone();
  });

  var CSS =
    '#edScreen{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2000;background:var(--bg,#f8f9fa);flex-direction:column}' +
    'body.ed-open{overflow:hidden}' +
    '.ed-bar{display:flex;align-items:center;gap:4px;padding:10px 12px;padding-top:calc(10px + env(safe-area-inset-top));background:#fff;border-bottom:1px solid #e2e8f0}' +
    '.ed-title{flex:1;min-width:0;display:flex;flex-direction:column}.ed-title b{font-size:18px;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.ed-title small{font-size:12px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.ed-icon{background:transparent;color:#334155;width:40px;height:40px;border-radius:50%;padding:0;font-size:17px;flex-shrink:0}' +
    '.ed-icon:disabled{opacity:.4}' +
    '.ed-top{max-width:860px;width:100%;margin:0 auto;box-sizing:border-box;padding:10px 12px 0}' +
    '.ed-seg{display:flex;border:1px solid #cbd5e1;border-radius:22px;overflow:hidden;background:#fff}' +
    '.ed-seg button{flex:1;background:transparent;color:#334155;border:0;border-inline-start:1px solid #cbd5e1;padding:9px 4px;font:inherit;font-size:14px;border-radius:0}' +
    '.ed-seg button:first-child{border-inline-start:0}.ed-seg button.on{background:var(--primary-wash,#e8f0fe);color:var(--primary-dark,#0d47a1);font-weight:700}' +
    '.ed-seg button:disabled{opacity:.6}' +
    '.ed-seg-sm{display:inline-flex;flex:1}.ed-seg-sm button{padding:7px 4px;font-size:13px}' +
    '.ed-search{display:flex;align-items:center;gap:8px;margin-top:8px;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:0 10px}' +
    '.ed-search i{color:#64748b}.ed-search input{flex:1;border:0;outline:0;padding:9px 0;font:inherit;font-size:14px;background:transparent;min-width:0}' +
    '.ed-clear{background:transparent;color:#64748b;padding:4px 6px;font-size:15px}' +
    '.ed-prog{height:2px;margin-top:8px;background:linear-gradient(90deg,transparent,var(--primary),transparent);background-size:200% 100%;animation:edProg 1.2s linear infinite}' +
    '@keyframes edProg{from{background-position:200% 0}to{background-position:-200% 0}}' +
    '.ed-copy{margin-top:8px;font-size:12.5px;color:#92400e;background:#fffbeb;border:1px solid #92400e30;border-radius:10px;padding:6px 10px}' +
    '.ed-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:8px 12px calc(24px + env(safe-area-inset-bottom));max-width:860px;width:100%;margin:0 auto;box-sizing:border-box}' +
    '.ed-center{text-align:center;color:#475569;padding:40px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;font-size:15px;line-height:1.7}' +
    '.ed-big{font-size:30px;color:#94a3b8}' +
    '.ed-btn{display:inline-flex;align-items:center;gap:8px;border-radius:22px;padding:10px 16px;font-size:14px;font-weight:600}' +
    '.ed-outline{background:#fff;color:var(--primary);border:1px solid var(--primary-line,#c6dafc)}' +
    '.ed-sum{background:#fff;border:1px solid #dbe4f0;border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px}' +
    '.ed-muted{font-size:12.5px;color:#475569;line-height:1.6}.ed-pad{padding:4px 2px 8px}' +
    '.ed-tiles{display:flex;gap:8px}' +
    '.ed-tile{flex:1;border-radius:12px;padding:10px 4px;text-align:center;display:flex;flex-direction:column}.ed-tile b{font-size:22px}.ed-tile span{font-size:12px}' +
    '.ed-tile.ok{background:#E7F3EA;color:#1E5631}.ed-tile.retake{background:#FFEDD5;color:#9A3412}.ed-tile.idle{background:#EEF2F7;color:#475569}' +
    '.ed-enrol{flex:1;border-radius:12px;padding:8px 10px;display:flex;flex-direction:column}.ed-enrol b{font-size:12px}.ed-enrol span{font-size:13px}' +
    '.ed-enrol.reg{background:#E0F2F1;color:#115E59}.ed-enrol.extra{background:#EDE9FE;color:#5B21B6}' +
    '.ed-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}' +
    '.ed-chip{background:#fff;color:#334155;border:1px solid #cbd5e1;border-radius:18px;padding:6px 12px;font:inherit;font-size:13px}' +
    '.ed-chip.on{background:var(--primary-wash,#e8f0fe);color:var(--primary-dark,#0d47a1);border-color:var(--primary);font-weight:700}' +
    '.ed-empty{text-align:center;color:#475569;padding:28px 0;font-size:14px}.ed-empty i{font-size:34px;color:#93c5fd;display:block;margin-bottom:8px}' +
    '.ed-circle{margin-top:12px}' +
    '.ed-ch{display:flex;align-items:center;gap:8px;padding:4px}.ed-ch>i{color:#00796b}' +
    '.ed-cht{flex:1;min-width:0}.ed-cht b{font-size:15px}.ed-cht small{display:block;font-size:12px;color:#475569}' +
    '.ed-cnt{font-size:12px;color:#475569;flex-shrink:0;max-width:40%;text-align:end}' +
    '.ed-pill{display:inline-block;border-radius:8px;padding:1px 7px;font-size:11px;font-weight:700;vertical-align:middle}' +
    '.ed-pill.reg{background:#E0F2F1;color:#115E59}.ed-pill.extra{background:#EDE9FE;color:#5B21B6}.ed-pill.idle{background:#EEF2F7;color:#475569}' +
    '.ed-row{display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #dbe4f0;border-radius:14px;padding:10px 6px 10px 10px;margin-top:8px;cursor:pointer}' +
    '.ed-mark{width:54px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;flex-shrink:0;direction:ltr}' +
    '.ed-mark.pass{background:#F6EBD9;color:#8A5A14}.ed-mark.affirm{background:#FFF4C2;color:#8A5A14}.ed-mark.retake{background:#FFEDD5;color:#9A3412}' +
    '.ed-rt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.ed-rt b{font-size:14px}.ed-rt>span{font-size:13px}' +
    '.ed-rt small{font-size:12px;color:#475569}.ed-rt small.is-retake{color:#9A3412}' +
    '.ed-cert{background:transparent;color:#00796b;display:flex;flex-direction:column;align-items:center;gap:2px;padding:4px 6px;font-size:12px;flex-shrink:0}.ed-cert i{font-size:18px}' +
    '.ed-share{color:#00796b;width:36px;height:36px}' +
    '.ed-note{font-size:11px;color:#475569;text-align:center;line-height:1.3;padding:0 4px;flex-shrink:0}' +
    '.ed-center-h{display:flex;align-items:center;gap:8px;width:100%;text-align:start;background:#E2E8F0;color:#0f172a;border-radius:12px;padding:8px 10px;margin-top:12px}' +
    '.ed-center-h i{color:#475569}.ed-center-h span{flex:1;display:flex;flex-direction:column}.ed-center-h b{font-size:15px}.ed-center-h small{font-size:12px;color:#475569}' +
    '.ed-indent{padding-inline-start:14px}' +
    '.ed-fold{margin-top:14px;background:#F8FAFC;border:1px solid #dbe4f0;border-radius:12px;overflow:hidden}' +
    '.ed-fold.ed-ab{background:#fff;margin-top:8px}' +
    '.ed-fold summary{display:flex;align-items:center;gap:10px;padding:12px;cursor:pointer;list-style:none;color:#475569;font-size:14px}' +
    '.ed-fold summary::-webkit-details-marker{display:none}' +
    '.ed-fold summary span{flex:1;display:flex;flex-direction:column}.ed-fold summary small{font-size:12px}' +
    '.ed-fold.ed-ab summary i{color:#115E59}.ed-fold.ed-ab summary b{color:#0f172a}' +
    '.ed-fold>.ed-muted{padding:0 16px 4px}' +
    '.ed-sub-h{padding:10px 16px 2px;font-size:13px;font-weight:700;color:#475569}' +
    '.ed-sub-h.reg{color:#115E59}.ed-sub-h.pass{color:#8A5A14}.ed-sub-h.retake{color:#9A3412}' +
    '.ed-idle-row{padding:6px 16px}.ed-idle-row div{font-size:14px}.ed-idle-row small{font-size:12px;color:#475569}' +
    '.ed-idle-row:last-child{padding-bottom:12px}' +
    '.ed-ab-n{float:left;font-size:12px;color:#115E59}' +
    '.ed-box{text-align:start;max-width:480px;max-height:90vh;overflow:auto}' +
    '.ed-kvs{display:flex;flex-direction:column;gap:6px;margin:6px 0 10px}' +
    '.ed-kv{display:flex;gap:8px;font-size:13.5px}.ed-kv span{width:96px;flex-shrink:0;color:#475569}.ed-kv b{font-weight:500}' +
    '.ed-box .modal-actions{flex-wrap:wrap}' +
    '.ed-tpl{display:flex;align-items:center;gap:12px;margin:4px 0 10px}' +
    '.ed-pick-list{max-height:45vh;overflow:auto;border-top:1px solid #eef0f3;border-bottom:1px solid #eef0f3;margin-bottom:8px}' +
    '.ed-chk{display:flex;align-items:center;gap:10px;padding:8px 4px;font-size:14px;cursor:pointer}' +
    '.ed-chk input{width:18px;height:18px;margin:0;flex-shrink:0}.ed-chk span{flex:1;display:flex;flex-direction:column}.ed-chk small{font-size:12px;color:#64748b}' +
    '.ed-cam{color:#64748b;font-size:13px}' +
    '.ed-sw{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 4px;font-size:14px}.ed-sw input{width:20px;height:20px}' +
    '.ed-wait{text-align:center;color:#6b7280;padding:24px;line-height:1.7}' +
    '.ed-cards{display:flex;flex-direction:column;gap:8px;align-items:center}.ed-cards img{width:100%;max-width:320px;border-radius:12px;box-shadow:0 2px 8px #0002}' +
    'a.modal-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;text-decoration:none}';
  var st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);

  window.openExamsDone = openExamsDone;
  window.closeExamsDone = closeExamsDone;
  window.QmcExamsDone = {
    anyVisible: anyVisible,
    // للفحص
    _parse: parseData, _set: function (j) { ui.data = parseData(j); ui.loading = false; ui.error = ''; render(); },
    _card: function (c, e, tpl, photo) { return buildCard(c, e, tpl || 'light', !!photo); },
    _posters: function (list, tpl) { return buildPosters(list, tpl || 'light'); },
    _ui: ui,
  };
})();
