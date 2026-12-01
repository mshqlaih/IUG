/* 🟩 «الرصد بيومه» يومًا يومًا (2026-12-01، docs/ontime_days/) — نظير
 * OnTimeCalendarScreen في Flutter: تقويم الشهر لحلقات المعلّم، كل يومٍ مربّعٌ
 * بلونه، واللمس يفتح تفصيله. البيانات من org/harvest/days (ontime_days في
 * القاعدة — المصدر نفسه لنسبة الحصاد ووسامه). يُفتح من «المزيد ← الرصد بيومه»
 * ومن زرّ تحت بطاقة «الرصد بيومه» في الحصاد. */
(function () {
  'use strict';

  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  // رمز اليوم كما في CIRCLE_DAYS: 1 الأحد … 6 الجمعة · 7 السبت
  var DAY_NAMES = { 7: 'السبت', 1: 'الأحد', 2: 'الإثنين', 3: 'الثلاثاء', 4: 'الأربعاء', 5: 'الخميس', 6: 'الجمعة' };
  var HEADS = ['سبت', 'أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];
  var ORDER = ['OT', 'LATE', 'MISS', 'UNK', 'XOT', 'XLATE', 'OFF'];
  var LABEL = {
    OT: 'رُصد في يومه', LATE: 'رُصد متأخرًا', MISS: 'لم يُرصد', UNK: 'وقت رصده غير معروف',
    XOT: 'خارج أيام الحلقة، في يومه', XLATE: 'خارج أيام الحلقة، متأخرًا', OFF: 'عطلة أو لم تنعقد'
  };
  var EFFECT = {
    OT: 'يُحسب لك في نسبة «الرصد بيومه».',
    LATE: 'يُحسب في النسبة يومًا متأخرًا.',
    MISS: 'يوم من أيام الحلقة لم يُرصد فيه شيء، فيُحسب متأخرًا.',
    UNK: 'رُصد بنسخةٍ قديمة من التطبيق ورُفع لاحقًا، فلا يُعرف وقت رصده — لا يُحسب لك ولا عليك.',
    XOT: 'ليس من أيام الحلقة في جدولها، ورُصد في يومه فيُحسب لك.',
    XLATE: 'ليس من أيام الحلقة في جدولها، ورُصد بعد يومه فلا يُحسب عليك.',
    OFF: 'لا يُحسب لك ولا عليك.'
  };

  var st = { ym: null, circle: null, data: null, sel: null, loading: false, err: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ymOf(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function parseDay(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function key(d) { return ymOf(d) + '-' + String(d.getDate()).padStart(2, '0'); }
  function code(d) { var w = d.getDay(); return w === 0 ? 1 : w === 6 ? 7 : w + 1; }
  function daysWord(n) { return n === 1 ? 'يومٌ واحد' : n === 2 ? 'يومان' : n <= 10 ? n + ' أيام' : n + ' يومًا'; }
  function times(n) { return n === 2 ? 'مرّتين' : n <= 10 ? n + ' مرّات' : n + ' مرّة'; }
  function recWord(n) { return n === 1 ? 'سجلٌّ واحد' : n === 2 ? 'سجلّان' : n <= 10 ? n + ' سجلّات' : n + ' سجلًّا'; }
  /** «4:00 عصرًا» — بالفترة كما في ApptClock */
  function clock(t) {
    var h = t.getHours(), m = t.getMinutes();
    var per = h < 4 ? 'ليلًا' : h < 12 ? 'صباحًا' : h < 15 ? 'ظهرًا' : h < 18 ? 'عصرًا' : 'مساءً';
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + String(m).padStart(2, '0') + ' ' + per;
  }
  function parseAt(s) {
    if (!s) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
  }
  function sameDate(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function whenLine(a, b, day) {
    function date(t) { return sameDate(t, day) ? 'في يومه' : DAY_NAMES[code(t)] + ' ' + t.getDate() + (t.getMonth() === day.getMonth() ? '' : ' ' + MONTHS[t.getMonth()]); }
    if (sameDate(a, b) && a.getHours() === b.getHours() && a.getMinutes() === b.getMinutes()) return 'رُصد ' + date(a) + ' الساعة ' + clock(a) + '.';
    if (sameDate(a, b)) return 'رُصد ' + date(a) + ' بين ' + clock(a) + ' و' + clock(b) + '.';
    return 'رُصد بين ' + date(a) + ' الساعة ' + clock(a) + ' و' + date(b) + ' الساعة ' + clock(b) + '.';
  }

  async function load() {
    st.loading = true; st.err = null; render();
    var cacheKey = 'ontime:' + (st.circle || '-') + ':' + st.ym + ':' + ((window.QMC && QMC.getUserName()) || '');
    try {
      var r = await QMC.apiFetch('org/harvest/days?circle=' + encodeURIComponent(st.circle || '') +
        '&center=&ym=' + encodeURIComponent(st.ym), { timeoutMs: 25000 });
      var d = await r.json().catch(function () { return null; });
      if (d && d.status === 'success') {
        st.data = d; st.cached = false;
        try { localStorage.setItem(cacheKey, JSON.stringify(d)); } catch (_) {}
      } else {
        st.err = (d && d.message) || 'تعذّر جلب أيام الرصد — أعِد المحاولة';
      }
    } catch (_) {
      var c = null;
      try { c = JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch (_) {}
      if (c) { st.data = c; st.cached = true; } else st.err = 'لا اتصال — أعِد المحاولة حين يعود';
    }
    st.loading = false;
    var cs = (st.data && st.data.circles) || [];
    if (cs.length && !cs.some(function (x) { return x.no === st.sel; })) st.sel = cs[0].no;
    render();
  }

  function ensureScreen() {
    var el = document.getElementById('ontimeScreen');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ontimeScreen';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.style.display = 'none';
    el.addEventListener('click', onClick);
    document.body.appendChild(el);
    return el;
  }

  function cellHtml(k, opts) {
    var cls = 'ot-cell' + (k ? ' ot-' + k : '') + (opts.today ? ' ot-today' : '') +
      (opts.future ? ' ot-future' : '') + (opts.sched && !k ? (opts.future ? ' ot-sched-f' : ' ot-sched') : '');
    return '<button type="button" class="' + cls + '"' + (opts.data ? ' data-act="day" data-d="' + opts.data + '"' : ' disabled') + '>' +
      (opts.label || '') + '</button>';
  }

  function render() {
    var el = ensureScreen();
    var cur = parseDay(st.ym + '-01');
    var now = new Date();
    var canNext = cur < new Date(now.getFullYear(), now.getMonth(), 1);
    var h = '<div class="ot-bar"><button type="button" class="ot-icon" data-act="close" title="رجوع" aria-label="رجوع"><i class="fas fa-arrow-right"></i></button>' +
      '<div class="ot-title">الرصد بيومه</div></div><div class="ot-body">' +
      '<div class="ot-month"><button type="button" class="ot-icon" data-act="prev" title="الشهر السابق"' + (st.loading ? ' disabled' : '') + '><i class="fas fa-chevron-right"></i></button>' +
      '<b>' + MONTHS[cur.getMonth()] + ' ' + cur.getFullYear() + '</b>' +
      '<button type="button" class="ot-icon" data-act="next" title="الشهر التالي"' + (canNext && !st.loading ? '' : ' disabled') + '><i class="fas fa-chevron-left"></i></button></div>';
    var d = st.data;
    if (st.loading && !d) h += '<div class="ot-note"><i class="fas fa-spinner fa-spin"></i></div>';
    else if (st.err && (!d || d.ym !== st.ym)) h += '<div class="ot-note">' + esc(st.err) + '<br><button type="button" class="ot-link" data-act="retry">أعِد المحاولة</button></div>';
    else if (!d || !d.circles || !d.circles.length) h += '<div class="ot-note">لا حلقة لك تُعرض أيامها هنا — تظهر الحلقات التي تعلّمها</div>';
    else {
      if (st.loading) h += '<div class="ot-prog"></div>';
      else if (st.cached) h += '<div class="ot-small">بلا اتصال — آخر ما حُفظ على جهازك</div>';
      if (d.circles.length > 1) {
        h += '<div class="ot-chips">' + d.circles.map(function (c) {
          return '<button type="button" data-act="sel" data-no="' + c.no + '" class="' + (c.no === st.sel ? 'on' : '') + '">' + esc(c.name) + '</button>';
        }).join('') + '</div>';
      }
      var c = d.circles.filter(function (x) { return x.no === st.sel; })[0];
      if (c) h += circleHtml(d, c);
    }
    el.innerHTML = h + '</div><div id="otSheet" class="ot-sheet-wrap" style="display:none" data-act="sheetbg"></div>';
  }

  function circleHtml(d, c) {
    var s = c.sum || {};
    var today = parseDay(d.today);
    var first = parseDay(d.ym + '-01');
    var isCur = today.getFullYear() === first.getFullYear() && today.getMonth() === first.getMonth();
    var sched = String(c.days || '').split(':').map(Number).filter(Boolean);
    var byDay = {};
    (c.d || []).forEach(function (x) { byDay[x.d] = x; });
    var pct = s.of > 0 ? Math.round(100 * s.ot / s.of) : null;
    var next = new Date(first.getFullYear(), first.getMonth() + 1, 1);
    var h = '<div class="ot-sum"><b class="ot-name">' + esc(c.name) + '</b>' + (c.center ? '<div class="ot-small">' + esc(c.center) + '</div>' : '');
    if (pct == null) h += '<div class="ot-small">لا يوم محسوبًا بعد في ' + MONTHS[first.getMonth()] + '</div>';
    else h += '<div class="ot-pct ' + (pct >= 90 ? 'good' : 'warn') + '">' + pct + '٪</div><div>' + s.ot + ' من ' + s.of + ' ' + (s.of <= 10 ? 'أيام' : 'يومًا') + ' رُصدت في يومها</div>';
    h += '<div class="ot-small' + (s.badge ? ' ot-gold' : '') + '">' + (s.badge ? '🏅 على طريق وسام «الرصد بيومه»'
      : !sched.length ? 'الوسام لحلقةٍ محدّدة الأيام — أضِف موعد حلقتك'
      : c.students < 3 ? 'الوسام لحلقةٍ فيها 3 طلاب فأكثر'
      : s.of < 8 ? 'يُقاس الوسام من 8 أيام في الشهر' : 'الوسام عند 90٪ من أيام الحلقة في يومها') + '</div>';
    if (s.unk > 0) h += '<div class="ot-small">' + daysWord(s.unk) + ' لم يُعرف وقت رصده (نسخةٌ قديمة من التطبيق رفعته لاحقًا) فلم يُحسب</div>';
    if (s.xlate > 0) h += '<div class="ot-small">' + daysWord(s.xlate) + ' خارج أيام الحلقة رُصد متأخرًا فلم يُحسب عليك</div>';
    if (isCur) h += '<div class="ot-small">حتى اليوم — ويُعلن الشهر كاملًا صباح 1 ' + MONTHS[next.getMonth()] + ' إن شاء الله</div>';
    h += '</div>';
    h += '<div class="ot-small ot-start">' + (sched.length ? 'أيام الحلقة: ' + [7, 1, 2, 3, 4, 5, 6].filter(function (x) { return sched.indexOf(x) >= 0; }).map(function (x) { return DAY_NAMES[x]; }).join(' · ') : 'أيام الحلقة غير محدّدة في النظام') + '</div>';

    // التقويم — السبت أوّلًا
    var lead = (first.getDay() + 1) % 7;
    var n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    h += '<div class="ot-grid">' + HEADS.map(function (x) { return '<span class="ot-head">' + x + '</span>'; }).join('');
    for (var i = 0; i < lead; i++) h += '<span></span>';
    var kinds = {};
    var showToday = false;
    for (var dd = 1; dd <= n; dd++) {
      var day = new Date(first.getFullYear(), first.getMonth(), dd);
      var x = byDay[key(day)];
      var isToday = isCur && sameDate(day, today);
      var future = day > today;
      var sc = sched.indexOf(code(day)) >= 0;
      if (x) kinds[x.k] = 1;
      if (isToday && sc && !x) showToday = true;
      var label = '<span class="ot-dn">' + dd + '</span>' + (x && x.late > 0 && (x.k === 'LATE' || x.k === 'XLATE') ? '<span class="ot-late" dir="ltr">+' + x.late + '</span>' : '');
      h += cellHtml(x ? x.k : null, { today: isToday, future: future, sched: sc, label: label, data: future && !isToday ? null : key(day) });
    }
    h += '</div>';
    // المفتاح
    h += '<div class="ot-legend">' + ORDER.filter(function (k) { return kinds[k]; }).map(function (k) {
      return '<span><i class="ot-cell ot-' + k + '"></i>' + LABEL[k] + '</span>';
    }).join('') + (showToday ? '<span><i class="ot-cell ot-today"></i>اليوم — ما زال أمامك</span>' : '') + '</div>';
    // الجدول في النظام ناقص؟
    if (!sched.length) {
      h += hintHtml('لا أيام محدّدة لحلقتك في النظام، فكل يومٍ رصدتَ فيه يُعدّ من أيامها، ولا يُمنح الوسام حتى يُحدَّد موعدها.');
    } else {
      var rep = {};
      (c.d || []).forEach(function (y) {
        if (y.k === 'XOT' || y.k === 'XLATE') { var cc = code(parseDay(y.d)); if (sched.indexOf(cc) < 0) rep[cc] = (rep[cc] || 0) + 1; }
      });
      Object.keys(rep).forEach(function (k) {
        if (rep[k] >= 2) h += hintHtml('رُصد يوم ' + DAY_NAMES[k] + ' ' + times(rep[k]) + ' وليس من أيام الحلقة في جدولها. إن كانت حلقتك تجتمع فيه فأضِفه إلى موعدها، فيُحسب يومًا من أيامها.');
      });
    }
    return h;
  }

  function hintHtml(t) {
    return '<div class="ot-hint">' + esc(t) + (typeof window.openCircleSchedule === 'function'
      ? '<button type="button" class="ot-link" data-act="schedule"><i class="fas fa-calendar-days"></i> موعد الحلقة</button>' : '') + '</div>';
  }

  function sheet(dkey) {
    var d = st.data;
    var c = d && d.circles.filter(function (x) { return x.no === st.sel; })[0];
    if (!c) return;
    var day = parseDay(dkey);
    var today = parseDay(d.today);
    var first = parseDay(d.ym + '-01');
    var isCur = today.getFullYear() === first.getFullYear() && today.getMonth() === first.getMonth();
    var sched = String(c.days || '').split(':').map(Number).indexOf(code(day)) >= 0;
    var x = (c.d || []).filter(function (y) { return y.d === dkey; })[0];
    var lines = [];
    if (!x) {
      var isToday = isCur && sameDate(day, today);
      lines.push(isToday ? (sched ? 'اليوم من أيام الحلقة — ما زال أمامك حتى منتصف الليل لترصده في يومه.' : 'اليوم ليس من أيام الحلقة في جدولها.')
        : sched ? 'من أيام الحلقة ولا رصد فيه — يبدو أنه عطلة أو أُبلغ أنها لم تنعقد.' : 'ليس من أيام الحلقة في جدولها، ولم يُرصد فيه شيء.');
    } else {
      lines.push(EFFECT[x.k]);
      if (x.n > 0) lines.push(recWord(x.n) + ' في هذا اليوم.');
      if (x.kn > 0 && x.ok > 0 && (x.k === 'LATE' || x.k === 'XLATE')) lines.push('رُصد منها في يومه ' + x.ok + ' من ' + x.kn + '، واليوم يُعدّ في يومه إذا رُصد 90٪ من سجلّاته فيه.');
      var a = parseAt(x.t1), b = parseAt(x.t2);
      if (a && b) lines.push(whenLine(a, b, day));
      if (x.dev != null && x.n > 0) lines.push(x.dev === x.n ? 'الوقت من جهاز الراصد نفسه.' : x.dev === 0 ? 'الوقت هو وقت وصوله إلى السيرفر — رُصد بنسخةٍ قديمة من التطبيق.' : x.dev + ' بوقت جهاز الراصد، والباقي بوقت وصوله إلى السيرفر.');
      if (x.by && x.by.length) lines.push('رصده: ' + x.by.join(' · '));
    }
    var chip = x ? '<span class="ot-chip ot-' + x.k + '">' + LABEL[x.k] + (x.late > 0 && (x.k === 'LATE' || x.k === 'XLATE') ? ' بـ' + daysWord(x.late) : '') + '</span>' : '';
    var w = document.getElementById('otSheet');
    w.innerHTML = '<div class="ot-sheet"><b class="ot-sheet-t">' + DAY_NAMES[code(day)] + ' ' + day.getDate() + ' ' + MONTHS[day.getMonth()] + '</b>' + chip +
      lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') +
      '<button type="button" class="ot-link" data-act="sheetclose">إغلاق</button></div>';
    w.style.display = 'flex';
  }

  function onClick(e) {
    var b = e.target.closest && e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    switch (b.dataset.act) {
      case 'close': return close();
      case 'retry': return load();
      case 'prev': case 'next': {
        var cur = parseDay(st.ym + '-01');
        st.ym = ymOf(new Date(cur.getFullYear(), cur.getMonth() + (b.dataset.act === 'next' ? 1 : -1), 1));
        return load();
      }
      case 'sel': st.sel = Number(b.dataset.no); return render();
      case 'day': return sheet(b.dataset.d);
      case 'schedule': close(); return window.openCircleSchedule();
      case 'sheetbg': if (e.target === b) { b.style.display = 'none'; } return;
      case 'sheetclose': { var w = document.getElementById('otSheet'); if (w) w.style.display = 'none'; return; }
    }
  }

  /** [circleNo] فارغ ⇒ حلقات المعلّم · [ym] فارغ ⇒ الشهر الجاري */
  function open(circleNo, ym) {
    st = { ym: ym || ymOf(new Date()), circle: circleNo || null, data: null, sel: circleNo || null, loading: false, err: null };
    ensureScreen().style.display = 'flex';
    document.body.classList.add('ot-open');
    load();
  }

  function close() {
    var el = document.getElementById('ontimeScreen');
    if (el) el.style.display = 'none';
    document.body.classList.remove('ot-open');
  }

  document.addEventListener('keydown', function (e) {
    var el = document.getElementById('ontimeScreen');
    if (el && el.style.display !== 'none' && e.key === 'Escape') close();
  });

  var CSS =
    '#ontimeScreen{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2100;background:var(--bg,#f8f9fa);flex-direction:column}' +
    'body.ot-open{overflow:hidden}' +
    '.ot-bar{display:flex;align-items:center;gap:6px;padding:10px 12px;padding-top:calc(10px + env(safe-area-inset-top));background:#fff;border-bottom:1px solid #e2e8f0}' +
    '.ot-title{flex:1;font-size:18px;font-weight:700;color:#0f172a}' +
    '.ot-icon{background:transparent;color:#334155;width:40px;height:40px;border-radius:50%;padding:0;font-size:17px}.ot-icon:disabled{opacity:.35}' +
    '.ot-body{flex:1;overflow-y:auto;padding:6px 14px calc(18px + env(safe-area-inset-bottom));max-width:560px;width:100%;margin:0 auto;box-sizing:border-box}' +
    '.ot-month{display:flex;align-items:center;justify-content:space-between}.ot-month b{font-size:16px}' +
    '.ot-note{text-align:center;color:#00000089;padding:48px 10px;line-height:1.6}' +
    '.ot-prog{height:2px;background:var(--primary,#1a73e8);opacity:.5;margin-bottom:6px}' +
    '.ot-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}' +
    '.ot-chips button{background:#fff;color:#334155;border:1px solid #cbd5e1;border-radius:20px;padding:6px 12px;font-size:13.5px}' +
    '.ot-chips button.on{background:var(--primary-wash,#e8f0fe);border-color:var(--primary,#1a73e8);font-weight:700}' +
    '.ot-sum{background:#fff;border:1px solid #0000001f;border-radius:14px;padding:12px 14px;text-align:center;margin:8px 0 10px}' +
    '.ot-name{font-size:15px}.ot-pct{font-size:34px;font-weight:800;direction:ltr}' +
    '.ot-small{font-size:12.5px;color:#00000089;line-height:1.45;margin-top:2px}.ot-gold{color:#8a6a10;font-weight:700}.ot-start{text-align:right;margin-bottom:8px}' +
    '.ot-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}' +
    '.ot-head{text-align:center;font-size:12px;color:#00000089}' +
    '.ot-cell{aspect-ratio:1;border-radius:8px;border:none;background:transparent;padding:0;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#00000061;font-size:15px;position:relative;min-width:0}' +
    '.ot-sched-f{box-shadow:inset 0 0 0 1px #0000001f}.ot-cell:disabled{cursor:default}.ot-sched{background:#f7f8f9;color:#00000089}.ot-future{color:#00000042}' +
    '.ot-dn{line-height:1.1}.ot-late{font-size:10.5px;line-height:1}' +
    '.ot-OT,.ot-LATE,.ot-MISS,.ot-UNK,.ot-XOT,.ot-XLATE{font-weight:700}' +

    '.ot-today{outline:1.8px dashed var(--primary,#1a73e8);outline-offset:-2px}' +
    '.ot-legend{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:10px;font-size:12px;color:#00000089}' +
    '.ot-legend span{display:inline-flex;align-items:center;gap:5px}.ot-legend .ot-cell{width:14px;height:14px;border-radius:3px;display:inline-block}' +
    '.ot-hint{margin-top:12px;border-radius:12px;padding:10px 12px;font-size:13.5px;line-height:1.5}' +
    '.ot-link{background:none;border:none;color:var(--primary,#1a73e8);font-weight:600;padding:6px 0 0;display:block;margin-inline-start:auto}' +
    '.ot-sheet-wrap{position:fixed;inset:0;background:#00000059;align-items:flex-end;justify-content:center;z-index:2200}' +
    '.ot-sheet{background:#fff;border-radius:18px 18px 0 0;padding:16px 18px calc(16px + env(safe-area-inset-bottom));width:100%;max-width:560px;box-sizing:border-box;max-height:80vh;overflow-y:auto}' +
    '.ot-sheet-t{display:block;font-size:17px;margin-bottom:8px}.ot-sheet p{margin:0 0 6px;font-size:14px;line-height:1.5}' +
    '.ot-chip{display:inline-block;border-radius:20px;padding:4px 10px;font-size:13px;margin-bottom:8px;aspect-ratio:auto}';
  /* 🎨 (12-01، نظير OtColors في Flutter) لوحتان صريحتان نهاريّة وليليّة — خارج محوّل
   * الألوان (data-no-remap) فلا يُبهت «في يومه»: وحده تعبئةٌ مصمتة بارزة، وما سواه سطحٌ
   * هادئ معناه في لون رقمه. الأرقام نفسها في lib/widgets/ontime_cell.dart ومحروسة
   * بالتباين في test/ontime_days_test.dart */
  var PALETTE =
    '.ot-OT{background:#2e7d4f;color:#fff}.ot-LATE{background:#ffe2b3;color:#7a3f00}' +
    '.ot-MISS{background:#fadbd8;color:#9b2c24}' +
    '.ot-UNK{background:repeating-linear-gradient(135deg,#eef1f3 0 4px,#dce2e6 4px 6px);color:#4e5d66}' +
    '.ot-XOT{background:#d3e4fa;color:#164a87}.ot-XLATE{background:transparent;box-shadow:inset 0 0 0 1.5px #6f98cc;color:#164a87}' +
    '.ot-OFF{background:#f0f2f3;color:#5f686d}.ot-sched{background:#f5f6f7}' +
    '.ot-pct.good{color:#1e6b3f}.ot-pct.warn{color:#8a4b00}' +
    '.ot-hint{background:#d3e4fa;color:#164a87}' +
    'html.qmc-dark .ot-OT{background:#4cc17e;color:#06210f}html.qmc-dark .ot-LATE{background:#4d3410;color:#ffc774}' +
    'html.qmc-dark .ot-MISS{background:#4a2523;color:#ffb3aa}' +
    'html.qmc-dark .ot-UNK{background:repeating-linear-gradient(135deg,#2b3134 0 4px,#394147 4px 6px);color:#b4c0c6}' +
    'html.qmc-dark .ot-XOT{background:#22446b;color:#b9d5f7}html.qmc-dark .ot-XLATE{box-shadow:inset 0 0 0 1.5px #6d98cc;color:#b9d5f7}' +
    'html.qmc-dark .ot-OFF{background:#262a2c;color:#9aa3a8}html.qmc-dark .ot-sched{background:#ffffff14}' +
    'html.qmc-dark .ot-pct.good{color:#6fd39a}html.qmc-dark .ot-pct.warn{color:#f2b66a}' +
    'html.qmc-dark .ot-hint{background:#22446b;color:#b9d5f7}';
  (function injectCss() {
    var s = document.createElement('style');
    s.id = 'ontimeStyle';
    s.textContent = CSS;
    document.head.appendChild(s);
    var pal = document.createElement('style');
    pal.id = 'ontimePalette';
    pal.setAttribute('data-no-remap', '');
    pal.textContent = PALETTE;
    document.head.appendChild(pal);
  })();

  window.QmcOntime = { open: open, close: close };
  window.openOnTimeDays = function () { open(null, null); };
})();
