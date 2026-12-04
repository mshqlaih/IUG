// ============================================================================
// inbox.js — صندوق الرسائل + إشعارات الجوال (نسخة inbox_service.dart و
//            push_notifications_screen.dart في Flutter)
// ----------------------------------------------------------------------------
// المصدر: Inbox/getMessages/{user} (QMC_INBOX_PKG.messages_json) — إعلانات
//   مُنشأة + تنبيهات محسوبة. درجة الظهور `display` يقرّرها السيرفر:
//   BELL جرس وحده · BANNER شريط أعلى الشاشة · DIALOG نافذة مرّة في اليوم.
// التخزين: localStorage بمفتاح صاحبه (inbox_cache:<user> و inbox_seen:<user>)
//   فلا يرث الحساب التالي على الجهاز رسائل من قبله ولا إقراراته.
// ⚠️ كالأصل: الإقرار بالقراءة فعلُ إنسان ⇒ يُثبَّت محليًّا أوّلًا ولا يُمسح
//   مع السحب، وما لم يصل السيرفر يُعاد مع كل سحب (المفتاح P<id>).
// ⚠️ بلا ?? ولا ?. — متصفحات أندرويد القديمة ترفض الملف كلّه (انظر api.js).
// ============================================================================
(function () {
  var REFRESH_MS = 10 * 60 * 1000;   // سحبٌ عند العودة إلى التطبيق بعد 10 دقائق
  var ROW_LABELS = {                  // kInboxRowLabels
    name: 'الاسم', teacher: 'المعلّم', circle: 'الحلقة',
    last_activity: 'آخر نشاط', missed_days: 'أيام بلا تحفيظ',
    last_session: 'آخر حصة', missed_sessions: 'حصص بلا تسجيل',
    no_appt: 'قرّاء بلا موعد', days_idle: 'الأيام', count: 'العدد'
  };

  function user() { return String(QMC.getUserName() || '').trim(); }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* 📢 (2026-11-22) متن الإعلان منسّقًا — نظير parseAnnouncement/AnnouncementBody
     في lib/widgets/announcement_body.dart (يُعدَّلان معًا):
     السطر الفارغ يفصل الفقرات · سطرٌ يبدأ برقم (1️⃣ · 1. · 1) · 1- · ١.) بندٌ
     مرقّم سطره الأول عنوانه وما تحته وصفه · • أو - نقطة · الفقرة الأولى مقدّمة،
     والمنتهية بـ«:» قبل البنود تمهيد، والأخيرة بعدها خاتمة. */
  var ANN_NUM = new RegExp('^\\s*([0-9\\u0660-\\u0669\\u06F0-\\u06F9]{1,2})\\s*(?:\\uFE0F?\\u20E3|[.)\\-\\u2013])\\s*(.+)$');
  var ANN_BUL = new RegExp('^\\s*[\\u2022\\-\\u2013*\\u00B7\\u25AA\\u25E6]\\s+(.+)$');
  function annLatin(s) {
    return String(s).replace(/[٠-٩۰-۹]/g, function (c) {
      var k = c.charCodeAt(0);
      return String.fromCharCode(48 + (k >= 0x06F0 ? k - 0x06F0 : k - 0x0660));
    });
  }
  function parseAnnouncement(body) {
    var raw = [], item = null, para = [];
    function flushItem() { if (item) { raw.push(item); item = null; } }
    function flushPara() { if (para.length) { raw.push({ kind: 'para', text: para.join('\n') }); para = []; } }
    String(body || '').replace(/\r/g, '').split('\n').forEach(function (l0) {
      var l = l0.trim();
      if (!l) { flushItem(); flushPara(); return; }
      var n = ANN_NUM.exec(l), b = n ? null : ANN_BUL.exec(l);
      if (n || b) {
        flushItem(); flushPara();
        item = n ? { kind: 'item', num: annLatin(n[1]), text: n[2].trim(), detail: [] }
                 : { kind: 'bullet', text: b[1].trim(), detail: [] };
        return;
      }
      if (item) item.detail.push(l); else para.push(l);
    });
    flushItem(); flushPara();
    var first = -1, last = -1, i;
    for (i = 0; i < raw.length; i++) if (raw[i].kind !== 'para') { if (first < 0) first = i; last = i; }
    return raw.map(function (x, i) {
      if (x.kind !== 'para') { x.detail = x.detail.join('\n'); return x; }
      var k = 'para';
      if (first >= 0 && i === first - 1 && /:$/.test(x.text)) k = 'intro';
      else if (i === 0 && raw.length > 1) k = 'lead';
      else if (last >= 0 && i > last && i === raw.length - 1) k = 'closing';
      return { kind: k, text: x.text };
    });
  }
  function annText(s) {
    var h = window.qmcLinkify ? qmcLinkify(s) : esc(s);
    return h.replace(/\n/g, '<br>');
  }
  function annHtml(body) {
    var bl;
    try { bl = parseAnnouncement(body); } catch (_) { return '<div class="ann"><p class="ann-p">' + annText(body) + '</p></div>'; }
    if (bl.length === 1 && bl[0].kind === 'para' && bl[0].text.indexOf('\n') < 0 && bl[0].text.length <= 80) {
      return '<div class="ann ann-short"><p class="ann-p">' + annText(bl[0].text) + '</p></div>';
    }
    return '<div class="ann">' + bl.map(function (b) {
      switch (b.kind) {
        case 'lead': return '<p class="ann-lead">' + annText(b.text) + '</p>';
        case 'intro': return '<p class="ann-intro">' + annText(b.text) + '</p>';
        case 'closing': return '<p class="ann-outro">' + annText(b.text) + '</p>';
        case 'item': return '<div class="ann-item"><span class="ann-num">' + esc(b.num) + '</span><div>' +
          '<div class="ann-title">' + annText(b.text) + '</div>' +
          (b.detail ? '<div class="ann-desc">' + annText(b.detail) + '</div>' : '') + '</div></div>';
        case 'bullet': return '<div class="ann-bul">' + annText(b.text + (b.detail ? '\n' + b.detail : '')) + '</div>';
        default: return '<p class="ann-p">' + annText(b.text) + '</p>';
      }
    }).join('') + '</div>';
  }
  function readJson(key, dflt) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? dflt : v; }
    catch (_) { return dflt; }
  }
  function writeJson(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (_) {}
  }

  /* ---------- المخزن ---------- */
  function cacheKey() { return 'inbox_cache:' + user(); }
  function seenKey() { return 'inbox_seen:' + user(); }
  function loadCache() { return readJson(cacheKey(), { fetchedAt: null, items: [] }); }
  function seen() { return readJson(seenKey(), {}); }
  function putSeen(k, v) {
    var s = seen();
    if (v === null) delete s[k]; else s[k] = v;
    writeJson(seenKey(), s);
  }

  function parseData(m) {
    var d = m.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { d = null; } }
    return (d && typeof d === 'object') ? d : {};
  }

  // الإعلان برقمه، والتنبيه برمزه **ونطاقه** — LAGGING_TEACHERS رسالةٌ لكل (مركز · جنس)
  function localKey(m) {
    if (m.id != null) return 'A' + m.id;
    var d = parseData(m);
    var g = String(d.gender || '').toUpperCase();
    var scope = [d.center_no, (g === 'M' || g === 'F') ? g : null]
      .filter(function (v) { return v != null && v !== ''; }).join('_');
    var base = 'C' + (m.code || m.title || '');
    return scope ? base + '#' + scope : base;
  }

  function normalize(j) {
    var disp = String(j.display || '').toUpperCase();
    var m = {
      id: (j.id == null || j.id === '') ? null : Number(j.id),
      kind: j.kind ? String(j.kind) : 'ANNOUNCEMENT',
      code: j.code ? String(j.code) : null,
      severity: j.severity ? String(j.severity) : 'INFO',
      title: j.title ? String(j.title) : '',
      body: j.body ? String(j.body) : '',
      created_at: j.created_at ? String(j.created_at) : null,
      read: String(j.read || '').toUpperCase() === 'Y',
      data: parseData(j),
      // درجة مجهولة (سيرفر أحدث) ⇒ الجرس: لا نقاطع بما لا نفهمه
      display: (disp === 'DIALOG' || disp === 'BANNER') ? disp : 'BELL'
    };
    m.key = localKey(m);
    return m;
  }

  function isAnn(m) { return m.kind === 'ANNOUNCEMENT'; }
  function isAlert(m) { return m.kind === 'ALERT'; }
  function isRead(m) { return m.read || (isAnn(m) && seen()['R' + m.key] != null); }

  function all() {
    var items = (loadCache().items || []).slice();
    function rank(m) {
      return (m.severity === 'URGENT' ? 4 : 0) + (isRead(m) ? 0 : 2) + (isAlert(m) ? 1 : 0);
    }
    items.sort(function (a, b) {
      var r = rank(b) - rank(a);
      if (r) return r;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
    return items;
  }

  // التنبيهات المحسوبة تُعدّ دائمًا (لا قراءة لها)
  function unreadCount() {
    return all().filter(function (m) { return isAlert(m) || !isRead(m); }).length;
  }

  /* ---------- الشبكة ---------- */
  var inFlight = null;

  // طلبٌ واحد في كل لحظة — الإقلاع وعودة الشبكة قد ينطلقان معًا
  function fetchMessages() {
    if (inFlight) return inFlight;
    loadEmpCenter();
    inFlight = doFetch().then(function (n) { inFlight = null; return n; },
                              function (e) { inFlight = null; throw e; });
    return inFlight;
  }

  async function doFetch() {
    var u = user();
    if (!u || !navigator.onLine) return 0;
    var res = await QMC.apiFetch('Inbox/getMessages/' + encodeURIComponent(u));
    if (res.status !== 200) throw new Error('تعذّر جلب الرسائل (رمز ' + res.status + ')');
    var body = await res.json().catch(function () { return null; });
    if (u !== user()) return 0;   // خرج صاحب الطلب أثناءه
    var items = (body && body.items) || [];
    var raw = [];
    if (items.length) {
      raw = items[0].messages || [];
      if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch (_) { raw = []; } }
      if (!Array.isArray(raw)) raw = [];
    }
    var list = raw.filter(function (x) { return x && typeof x === 'object'; }).map(normalize);
    writeJson(cacheKey(), { fetchedAt: new Date().toISOString(), items: list });
    await flushPendingReads();
    return list.length;
  }

  async function postRead(id) {
    try {
      var res = await QMC.apiFetch('Inbox/markRead', {
        method: 'POST', timeoutMs: 15000,
        // كل مفتاح يذكره المعالج يُرسَل — الغائب لا يُربط ⇒ 555
        body: { username: user(), announcement_id: id }
      });
      if (res.status !== 200) return false;
      var d = await res.json().catch(function () { return null; });
      return !d || typeof d !== 'object' || d.status === 'success';
    } catch (_) { return false; }
  }

  async function markRead(m) {
    if (!isAnn(m) || m.id == null || isRead(m)) return;
    putSeen('R' + m.key, new Date().toISOString());
    if (!(await postRead(m.id))) putSeen('P' + m.id, new Date().toISOString());
  }

  async function flushPendingReads() {
    var s = seen();
    var keys = Object.keys(s).filter(function (k) { return k.charAt(0) === 'P'; });
    for (var i = 0; i < keys.length; i++) {
      var id = parseInt(keys[i].substring(1), 10);
      if (isNaN(id) || (await postRead(id))) putSeen(keys[i], null);
    }
  }

  /* ---------- الأنماط ---------- */
  var CSS = [
    '.inbox-btn{position:relative;background:var(--primary-wash);color:var(--primary);padding:8px 12px}',
    '.inbox-btn:hover{background:#d2e3fc}',
    '.inbox-badge{position:absolute;top:-6px;left:-6px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;',
    'background:#d93025;color:#fff;font-size:11px;font-weight:700;line-height:18px;text-align:center;display:none}',
    '.inbox-banner{display:flex;align-items:flex-start;gap:10px;max-width:1000px;margin:10px auto 0;padding:10px 14px;',
    'border-radius:12px;font-size:14px;line-height:1.6;cursor:pointer}',
    '.inbox-banner .ib-text{flex:1;min-width:0}',
    '.inbox-banner .ib-close{background:transparent;color:inherit;padding:2px 8px;font-size:16px;flex-shrink:0}',
    '.sev-INFO{background:var(--primary-wash);border:1px solid var(--primary-line);color:var(--primary-dark)}',
    '.sev-WARN{background:#fef7e0;border:1px solid #fde293;color:#8a5a00}',
    '.sev-URGENT{background:#fce8e6;border:1px solid #f6aea9;color:#a50e0e}',
        // تحت appModal (3000): نافذة التأكيد تُفتح من فوق الصندوق
    '#inboxSheet{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2900;background:rgba(32,33,36,.45);display:none}',
    '#inboxSheet .is-panel{position:absolute;top:0;bottom:0;right:0;width:100%;max-width:560px;background:#f8f9fa;',
    'display:flex;flex-direction:column;box-shadow:0 0 24px rgba(0,0,0,.2)}',
    '#inboxSheet .is-head{display:flex;align-items:center;gap:8px;padding:12px 16px;background:#fff;border-bottom:1px solid #e0e3e7;',
    'padding-top:calc(12px + env(safe-area-inset-top))}',
    '#inboxSheet .is-head h3{flex:1;margin:0;font-size:17px;color:#202124}',
    '#inboxSheet .is-head button{background:transparent;color:#5f6368;padding:6px 10px;font-size:16px}',
    '#inboxSheet .is-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:12px 16px 32px}',
    '.is-meta{color:#5f6368;font-size:12px;margin:0 0 10px}',
    '.is-card{background:#fff;border:1px solid #e0e3e7;border-radius:14px;padding:12px 14px;margin-bottom:10px}',
    '.is-card.unread{border-right:4px solid var(--primary)}',
    '.is-card.URGENT{border-right:4px solid #d93025}',
    '.is-card .t{font-weight:700;color:#202124;font-size:15px;margin-bottom:2px}',
    '.is-card .s{color:#5f6368;font-size:12px;margin-bottom:6px}',
    '.is-card .b{white-space:pre-wrap;line-height:1.7;color:#3c4043;font-size:14px}',
    '.is-card .f{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;color:#80868b;font-size:12px}',
    '.is-card .f button{background:var(--primary-wash);color:var(--primary);padding:6px 12px;font-size:13px}',
    '.is-rows{margin-top:8px;overflow-x:auto;border:1px solid #e0e3e7;border-radius:8px}',
    '.is-rows table{border-collapse:collapse;width:100%;font-size:12px}',
    '.is-rows th{background:#f1f3f4;font-weight:700;text-align:right;padding:6px;white-space:nowrap}',
    '.is-rows td{padding:5px 6px;border-top:1px solid #f1f3f4}',
    '.is-lt{margin-top:6px;border:1px solid var(--primary-line,#c7d7ef);border-radius:10px;overflow:hidden}',
    '.is-lt summary{display:flex;align-items:center;gap:8px;padding:9px 10px;background:var(--primary-wash,#e8f0fe);',
    'font-size:13.5px;font-weight:700;color:#202124;cursor:pointer;list-style:none}',
    '.is-lt summary::-webkit-details-marker{display:none}',
    '.is-lt summary span{flex:1;min-width:0;line-height:1.5}',
    '.is-lt summary i{color:var(--primary);transition:transform .2s}',
    '.is-lt[open] summary i{transform:rotate(180deg)}',
    '.is-lt-row{display:grid;gap:6px;padding:6px 10px;font-size:13px;line-height:1.4;color:#3c4043}',
    '.is-lt-row:nth-child(odd){background:#f8f9fb}',
    '.is-lt-row span{min-width:0;overflow-wrap:anywhere;text-align:center}',
    '.is-lt-row span:first-child{text-align:start;font-weight:600}',
    '.is-lt-row small{display:block;font-size:11px;color:#80868b;font-weight:normal}',
    '.is-lt-h{background:#f1f3f4 !important;font-size:11.5px;font-weight:700;color:#455a64}',
    '.is-lt-h span:first-child{font-weight:700}',
    '.is-lt-more{padding:6px 10px;font-size:11.5px;color:#80868b}',
    '.is-empty{text-align:center;color:#5f6368;padding:28px 8px;line-height:1.8}',
    '.is-sec{font-weight:700;color:#455a64;font-size:14px;margin:20px 0 8px}',
    '.is-push{background:#fff;border:1px solid #e0e3e7;border-radius:14px;padding:14px;line-height:1.7;font-size:14px;color:#3c4043}',
    '.is-push .btnrow{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
    '.is-push .btnrow button,.is-push .btnrow a{background:var(--primary);color:#fff;padding:9px 14px;border-radius:10px;',
    'text-decoration:none;font-size:14px;font-weight:600;display:inline-flex;align-items:center;gap:6px}',
    '.is-push .btnrow .sec{background:var(--primary-wash);color:var(--primary)}',
    '.is-code{font-size:28px;font-weight:800;letter-spacing:6px;text-align:center;direction:ltr;margin:10px 0;color:#202124}',
    '.is-dev{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid #f1f3f4}',
    '.is-dev:first-child{border-top:0}',
    '.is-dev .n{flex:1}',
    '.is-dev button{background:transparent;color:#c5221f;padding:4px 8px}',
    '.is-steps{margin:6px 0 0;padding-right:18px}',
    // 📢 (2026-11-22) متن الإعلان المنسّق (annHtml) — مواصفة الخبير، بلا color-mix
    '.ann{direction:rtl;text-align:start;font-size:14.5px;line-height:1.7;color:#202124;white-space:normal}',
    '.ann>*{margin:0}',
    '.ann>*+*{margin-top:12px}',
    '.ann.ann-short{text-align:center}',
    '.ann-lead{font-size:16px;font-weight:500;line-height:1.65}',
    '.ann-intro{color:var(--primary);font-weight:700;font-size:14px;margin-top:16px !important}',
    '.ann-intro+.ann-item,.ann-intro+.ann-bul{margin-top:8px}',
    '.ann-item{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:12px;background:var(--primary-wash,#e8f0fe)}',
    '.ann-item+.ann-item,.ann-bul+.ann-bul{margin-top:8px}',
    '.ann-num{flex:0 0 26px;height:26px;margin-top:2px;border-radius:50%;background:var(--primary);color:#fff;',
    'font-size:13px;font-weight:700;line-height:26px;text-align:center}',
    '.ann-title{font-weight:700;font-size:15px;line-height:1.45;color:#202124}',
    '.ann-desc{margin-top:4px;font-size:13.5px;line-height:1.65;color:#5f6368}',
    '.ann-bul{position:relative;padding-inline-start:14px}',
    '.ann-bul::before{content:"";position:absolute;inset-inline-start:0;top:.75em;width:6px;height:6px;border-radius:50%;background:var(--primary)}',
    '.ann-outro{margin-top:16px !important;padding:10px 12px;border-inline-start:3px solid var(--primary);border-radius:8px;',
    'background:var(--primary-wash,#e8f0fe);color:var(--primary-dark,#174ea6);font-weight:500;font-size:14px;line-height:1.6}',
    '.is-card .b .ann{font-size:14px}',
    // النافذة: رأسٌ ثابت · المتن وحده يُمرَّر وتحته تلاشٍ ما بقي نصّ · الأزرار ثابتة
    // (كانت .modal-box تُمرَّر كلّها فينزل زرّ «اطّلعت» تحت الحافّة)
    '.modal-box.ann-modal{display:flex;flex-direction:column;max-height:85vh;max-height:85dvh;overflow:hidden;max-width:480px}',
    '.modal-box.ann-modal .modal-icon{flex:none;width:48px;height:48px;font-size:24px;margin-bottom:8px}',
    '.modal-box.ann-modal .modal-title{flex:none}',
    '.modal-box.ann-modal .modal-message{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;',
    'white-space:normal;text-align:start;margin:0 -20px;padding:4px 20px 12px;position:relative;scrollbar-width:thin;color:#202124}',
    '.modal-box.ann-modal .modal-message::-webkit-scrollbar{width:4px}',
    '.modal-box.ann-modal .modal-message::-webkit-scrollbar-thumb{background:rgba(0,0,0,.25);border-radius:2px}',
    '.modal-box.ann-modal .ann-scope{font-size:12.5px;color:#5f6368;margin:0 0 10px}',
    '.modal-box.ann-modal .ann-fade{position:sticky;bottom:-12px;height:32px;margin-top:-32px;pointer-events:none;',
    'background:linear-gradient(to top,var(--surface,#fff),rgba(255,255,255,0))}',
    '.modal-box.ann-modal .modal-message.at-end .ann-fade{display:none}',
    '.modal-box.ann-modal .modal-actions{flex:none;margin-top:0;padding-top:12px;border-top:1px solid rgba(0,0,0,.1)}'
  ].join('');

  function injectCss() {
    if (document.getElementById('inboxStyle')) return;
    var st = document.createElement('style');
    st.id = 'inboxStyle';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------- الجرس والأشرطة ---------- */
  function renderBadge() {
    var b = document.getElementById('inboxBadge');
    if (!b) return;
    var n = unreadCount();
    b.textContent = n > 99 ? '99+' : String(n);
    b.style.display = n ? 'inline-block' : 'none';
  }

  /* اسم المركز من بيانات الجهاز حين لا يحمله التنبيه:
     حلقات المستخدم، ثم مراكز المشرف، ثم سجلّ الموظّف (يُقرأ مرّةً عند الجلب). */
  var _empCenter = null;
  function loadEmpCenter() {
    try {
      if (typeof getEmpRecord !== 'function') return;
      getEmpRecord().then(function (e) {
        if (e && e.CENTER_NO != null && e.CENTER_NAME) {
          _empCenter = { no: String(e.CENTER_NO), name: String(e.CENTER_NAME) };
        }
      });
    } catch (_) {}
  }
  function centerNameOf(no) {
    var k = String(no), i, c, lists = [];
    try { if (typeof _circlesCache !== 'undefined' && _circlesCache) lists.push(_circlesCache); } catch (_) {}
    try { if (typeof _svCenters !== 'undefined' && _svCenters) lists.push(_svCenters); } catch (_) {}
    for (var L = 0; L < lists.length; L++) {
      for (i = 0; i < lists[L].length; i++) {
        c = lists[L][i];
        if (c && c.centerNo != null && String(c.centerNo) === k && c.centerName &&
            String(c.centerName).indexOf('مركز ') !== 0) return String(c.centerName);
      }
    }
    if (_empCenter && _empCenter.no === k) return _empCenter.name;
    return '';
  }

  function scopeLabel(m) {
    var d = m.data || {};
    var bits = [];
    if (d.center_name) bits.push(String(d.center_name));
    else if (d.center_no != null && d.center_no !== '') bits.push(centerNameOf(d.center_no) || ('مركز ' + d.center_no));
    var g = String(d.gender || '').toUpperCase();
    if (g === 'M') bits.push('حلقات الطلاب');
    if (g === 'F') bits.push('حلقات الطالبات');
    return bits.join(' · ');
  }

  function banners() {
    var s = seen(), t = today();
    return all().filter(function (m) {
      return m.display === 'BANNER' && !(isAnn(m) && isRead(m)) && s['B' + m.key] !== t;
    });
  }

  function renderBanners() {
    var host = document.getElementById('inboxBanners');
    if (!host) return;
    host.innerHTML = banners().map(function (m) {
      var sev = esc(m.severity);
      // (2026-11-14) «اليوم يوم حلقة»: خبرها في بطاقة التحية وزرّها، فتُطوى في الرئيسية وحدها
      //    (body.on-home — openTab)، وتبقى في الجرس وباقي الشاشات
      var dup = /يوم حلقة/.test(m.title) ? ' data-dup="circle-today"' : '';
      return '<div class="inbox-banner sev-' + sev + '" data-key="' + esc(m.key) + '"' + dup + '>' +
        '<i class="fas fa-bullhorn" style="margin-top:4px"></i>' +
        '<div class="ib-text"><b>' + esc(m.title) + '</b>' +
        (m.body ? '<div>' + esc(m.body.length > 160 ? m.body.substring(0, 160) + '…' : m.body) + '</div>' : '') +
        '</div><button type="button" class="ib-close" title="إخفاء لبقيّة اليوم" aria-label="إخفاء">✕</button></div>';
    }).join('');
    Array.prototype.forEach.call(host.querySelectorAll('.inbox-banner'), function (el) {
      var key = el.getAttribute('data-key');
      el.querySelector('.ib-close').onclick = function (e) {
        e.stopPropagation();
        putSeen('B' + key, today());   // يعود غدًا إن بقي سببه قائمًا
        renderBanners();
      };
      el.onclick = function () { openInbox(); };
    });
  }

  function refreshUi() {
    renderBadge();
    renderBanners();
    if (window.QmcWelcome && QmcWelcome.repaintInsights) { try { QmcWelcome.repaintInsights(); } catch (_) {} }
    var sheet = document.getElementById('inboxSheet');
    if (sheet && sheet.style.display === 'block') renderList();
  }

  /* ---------- النافذة اليومية (DIALOG) ---------- */
  var dialogsShown = false;

  async function showPendingDialogs() {
    if (dialogsShown) return;
    dialogsShown = true;
    var s = seen(), t = today();
    // 🚪 (2026-11-17، كالصفوة cdb4bfb) نافذةٌ واحدة على الأكثر عند الدخول:
    //    أهمّ رسالة (all() مرتّبةٌ بالعاجل ثم غير المقروء)، والباقي بطاقاتٌ في
    //    «يحتاج تدخّلك» وفي الصندوق — كانت النوافذ تتتابع واحدةً بعد أخرى
    var m = all().filter(function (x) {
      return x.display === 'DIALOG' && !(isAnn(x) && isRead(x)) && s[x.key] !== t;
    })[0];
    if (m) {
      putSeen(m.key, t);   // مرّةً في اليوم — وإلا تعلّم المستخدم إغلاقها بلا قراءة
      var extra = (m.data && Array.isArray(m.data.rows) && m.data.rows.length)
        ? '\n\n(التفاصيل في «الرسائل»)' : '';
      var scope = scopeLabel(m);
      var tgt = hasTarget(m);
      // 📢 (2026-11-22) الإعلان منسّقًا، والمتن وحده يُمرَّر بتلاشٍ أسفله
      var rich = isAnn(m) && !extra;
      var pOk = showConfirm({
        title: m.title || 'رسالة',
        message: (scope ? scope + '\n\n' : '') + m.body + extra,
        messageHtml: rich ? (scope ? '<p class="ann-scope">' + esc(scope) + '</p>' : '') +
          annHtml(m.body) + '<div class="ann-fade"></div>' : null,
        boxClass: rich ? 'ann-modal' : '',
        linkify: true,
        icon: m.severity === 'URGENT' ? '🔴' : (isAlert(m) ? '🔔' : '📢'),
        confirmText: isAnn(m) ? 'اطّلعت' : (tgt ? targetLabel(m) : 'الرسائل'),
        cancelText: 'لاحقًا'
      });
      if (rich) {
        var mm = document.getElementById('modalMessage');
        if (mm) {
          var atEnd = function () {
            mm.classList.toggle('at-end', mm.scrollTop + mm.clientHeight >= mm.scrollHeight - 4);
          };
          mm.scrollTop = 0;
          mm.onscroll = atEnd;
          setTimeout(atEnd, 0);
        }
      }
      var ok = await pOk;
      if (rich && document.getElementById('modalMessage')) document.getElementById('modalMessage').onscroll = null;
      if (ok) {
        if (isAnn(m)) await markRead(m);
        else if (tgt) openTarget(m);
        else openInbox();
      }
    }
    refreshUi();
  }

  /* ---------- شاشة الرسائل ---------- */
  function ensureSheet() {
    var sheet = document.getElementById('inboxSheet');
    if (sheet) return sheet;
    sheet = document.createElement('div');
    sheet.id = 'inboxSheet';
    sheet.setAttribute('role', 'dialog');
    sheet.innerHTML =
      '<div class="is-panel">' +
        '<div class="is-head">' +
          '<h3><i class="fas fa-bell"></i> الرسائل والإشعارات</h3>' +
          '<button type="button" id="inboxRefreshBtn" title="تحديث"><i class="fas fa-rotate"></i></button>' +
          '<button type="button" id="inboxCloseBtn" title="إغلاق">✕</button>' +
        '</div>' +
        '<div class="is-body"><div id="inboxList"></div><div id="inboxPush"></div></div>' +
      '</div>';
    document.body.appendChild(sheet);
    sheet.addEventListener('click', function (e) { if (e.target === sheet) closeInbox(); });
    document.getElementById('inboxCloseBtn').onclick = closeInbox;
    document.getElementById('inboxRefreshBtn').onclick = function () { refreshNow(true); };
    return sheet;
  }

  function rowsTable(rows) {
    var keys = Object.keys(rows[0]).filter(function (k) {
      return rows.some(function (r) { return r[k] != null && r[k] !== ''; });
    });
    if (!keys.length) return '';
    var h = '<div class="is-rows"><table><tr>' + keys.map(function (k) {
      return '<th>' + esc(ROW_LABELS[k] || k) + '</th>';
    }).join('') + '</tr>';
    rows.forEach(function (r) {
      h += '<tr>' + keys.map(function (k) {
        return '<td>' + esc(r[k] == null || r[k] === '' ? '—' : r[k]) + '</td>';
      }).join('') + '</tr>';
    });
    return h + '</table></div>';
  }

  /* ---------- 🗂 التنبيهات المجمّعة جدولًا مطويًّا (11-19، نظير inbox_list_table.dart) ----------
     المتن نصٌّ يجمعه السيرفر بـLISTAGG (QMC_INBOX_PKG)؛ نمط كل سطرٍ هنا نظيرُ
     _specs في Flutter — أيّ تغييرٍ في العبارة يُنقل إلى الموضعين. وما لم يُفهم
     يبقى نصًّا كما كان. مطويٌّ إلى سطرٍ بالعدد متى زاد على 3. */
  function arCount(n, one, two, few, many, hundred) {
    var a = Math.abs(n);
    if (a === 1) return one;
    if (a === 2) return two;
    var r = a % 100;
    return a + ' ' + (r >= 3 && r <= 10 ? few : r >= 11 ? many : hundred);
  }
  function studentsN(n) { return arCount(n, 'طالب واحد', 'طالبان', 'طلاب', 'طالبًا', 'طالب'); }
  function opt(s) { s = (s || '').trim(); return s || null; }
  var DASH = '\\s+[—–-]\\s+';
  var LIST_SPECS = {
    // «الاسم: الحالة DD/MM — السبب»
    STUDENT_STATUS_CHANGED: {
      headers: ['الطالب', 'الحالة', 'السبب'], flex: [4, 3, 4],
      re: new RegExp('^(.+?):\\s+(.+?)\\s+(\\d{1,2}/\\d{1,2})(?:' + DASH + '(.+))?$'),
      cells: function (m) { return [[m[1].trim()], [m[2].trim(), m[3]], [opt(m[4]) || '—']]; },
      group: 1, lead: studentsN
    },
    // «حلقة «X»: المعتمدون 3 من 5 — رقِّ من الإضافيّين (2)»
    APPROVED_SHORT: {
      headers: ['الحلقة / الدورة', 'المعتمدون', 'الإضافيّون'], flex: [5, 3, 3],
      re: new RegExp('^(حلقة|دورة)\\s+«(.+)»:\\s+المعتمدون\\s+(\\d+)\\s+من\\s+(\\d+)(?:' + DASH + '.*?\\((\\d+)\\))?$'),
      cells: function (m) { return [[m[2].trim(), m[1]], [m[3] + ' من ' + m[4]], [m[5] || '0']]; },
      group: null, lead: function (n) { return 'دون السقف: ' + n; }
    },
    // «"الدورة" DD/MM: العذر»
    COURSE_EXCUSED_DAYS: {
      headers: ['الدورة', 'اليوم', 'العذر'], flex: [4, 2, 5],
      re: /^«(.+?)»\s+(\d{1,2}\/\d{1,2}):\s+(.+)$/,
      cells: function (m) { return [[m[1].trim()], [m[2]], [m[3].trim()]]; },
      group: 0, lead: function (n) { return arCount(n, 'يوم واحد', 'يومان', 'أيام', 'يومًا', 'يوم'); }
    },
    // «الاسم: منقطع — الحلقة»
    STATUS_REQUESTS: {
      headers: ['الطالب', 'الطلب', 'الحلقة'], flex: [4, 3, 4],
      re: new RegExp('^(.+?):\\s+(.+?)' + DASH + '(.+)$'),
      cells: function (m) { return [[m[1].trim()], [m[2].trim()], [m[3].trim()]]; },
      group: 1, lead: studentsN
    },
    // «الاسم: وُوفق (منقطع) — الملاحظة»
    STATUS_REQ_DECIDED: {
      headers: ['الطالب', 'النتيجة', 'الملاحظة'], flex: [4, 3, 4],
      re: new RegExp('^(.+?):\\s+(\\S+)\\s+\\((.+?)\\)(?:' + DASH + '(.+))?$'),
      cells: function (m) { return [[m[1].trim()], [m[2], m[3]], [opt(m[4]) || '—']]; },
      group: 1, lead: studentsN
    },
    // «اليوم: الاسم · غدًا: الاسم»
    GUARDIAN_ABSENCE_NOTICES: {
      headers: ['الطالب', 'الغياب'], flex: [5, 2],
      re: /^(اليوم|غدًا):\s+(.+)$/,
      cells: function (m) { return [[m[2].trim()], [m[1]]]; },
      group: 1, lead: studentsN
    }
  };
  var OVERFLOW = /^(?:\.\.\.|…)\s*(?:\((\d+)\))?$/;

  function listTableHtml(m) {
    var spec = isAlert(m) && LIST_SPECS[m.code];
    if (!spec || !m.body) return null;
    var lines = m.body.split(m.code === 'GUARDIAN_ABSENCE_NOTICES' ? ' · ' : '؛')
      .map(function (s) { return s.trim(); }).filter(Boolean);
    if (lines.length < 2) return null;
    var rows = [], truncated = null;
    for (var i = 0; i < lines.length; i++) {
      var mm = spec.re.exec(lines[i]);
      if (mm) { rows.push(spec.cells(mm)); continue; }
      if (i !== lines.length - 1) return null;   // سطرٌ لا يُفهم في الوسط ⇒ النصّ كما هو
      var o = OVERFLOW.exec(lines[i]);           // الأخير قد يقصّه السيرفر
      truncated = o ? (parseInt(o[1] || '0', 10) || 0) : 0;
    }
    if (rows.length < 2) return null;
    // عمودٌ كلّه «—» لا يُعرض
    var cols = spec.headers.map(function (_, c) { return c; }).filter(function (c) {
      return c === 0 || rows.some(function (r) { return r[c][0] !== '—'; });
    });
    var summary = spec.lead(rows.length);
    if (spec.group != null) {
      var by = {}, order = [];
      rows.forEach(function (r) {
        var k = r[spec.group][0];
        if (!(k in by)) { by[k] = 0; order.push(k); }
        by[k]++;
      });
      if (order.length > 1 || spec.group !== 0) {
        summary += '  ·  ' + order.sort(function (a, b) { return by[b] - by[a]; })
          .map(function (k) { return k + ' ' + by[k]; }).join(' · ');
      }
    }
    var tpl = cols.map(function (c) { return spec.flex[c] + 'fr'; }).join(' ');
    var h = '<details class="is-lt"' + (rows.length <= 3 ? ' open' : '') + '>' +
      '<summary><span>' + esc(summary) + '</span><i class="fas fa-chevron-down"></i></summary>' +
      '<div class="is-lt-row is-lt-h" style="grid-template-columns:' + tpl + '">' +
      cols.map(function (c) { return '<span>' + esc(spec.headers[c]) + '</span>'; }).join('') + '</div>';
    rows.forEach(function (r) {
      h += '<div class="is-lt-row" style="grid-template-columns:' + tpl + '">' + cols.map(function (c) {
        return '<span>' + esc(r[c][0]) + (r[c][1] ? '<small>' + esc(r[c][1]) + '</small>' : '') + '</span>';
      }).join('') + '</div>';
    });
    if (truncated != null) {
      h += '<div class="is-lt-more">' + (truncated > 0 ? 'و' + truncated + ' غيرهم لم يتّسع لهم التنبيه' : 'وغيرهم لم يتّسع لهم التنبيه') + '</div>';
    }
    return h + '</details>';
  }

  /* ---------- 🎯 التنبيه وشاشته (نظير inboxHasTarget/openInboxTarget) ----------
     تنبيهٌ يُنجَز من شاشةٍ بعينها ⇒ زرّه في الصندوق وفي «يحتاج تدخّلك» يفتحها
     مباشرةً. ما ليس في IUG (طلبات التصحيح، المحاضر) يبقى بلا زرّ. */
  function hasTarget(m) {
    if (!m || !isAlert(m)) return false;
    switch (m.code) {
      case 'EMAIL_UNVERIFIED': return typeof openEmailSettings === 'function';
      case 'STATUS_REQUESTS':
      case 'STATUS_REQ_DECIDED': return typeof openStatusRequests === 'function';
      case 'OLD_NOMINATIONS':
      case 'MARKS_UNSAVED': return typeof openOverdueNominations === 'function';
      case 'PARTIAL_DAYS': return !!(window.QmcPartialDays && QmcPartialDays.days(m).length);
    }
    return false;
  }
  function targetLabel(m) {
    switch (m.code) {
      case 'EMAIL_UNVERIFIED': return 'أكّد بريدك';
      case 'PARTIAL_DAYS': return 'أكمل التسجيل';
      case 'OLD_NOMINATIONS': return 'اعرض الترشيحات';
      case 'MARKS_UNSAVED': return 'افتحها واحفظها';
      case 'STATUS_REQ_DECIDED': return 'اعرض طلباتي';
    }
    return 'افتح الطلبات';
  }
  function targetIcon(m) {
    switch (m.code) {
      case 'EMAIL_UNVERIFIED': return 'fa-at';
      case 'PARTIAL_DAYS': return 'fa-list-check';
      case 'OLD_NOMINATIONS':
      case 'MARKS_UNSAVED': return 'fa-clipboard-check';
    }
    return 'fa-id-card';
  }
  function openTarget(m) {
    closeInbox();
    if (m.code === 'EMAIL_UNVERIFIED') openEmailSettings();
    else if (m.code === 'STATUS_REQUESTS' || m.code === 'STATUS_REQ_DECIDED') {
      var id = parseInt(m.data && m.data.req_id != null ? m.data.req_id : '', 10);
      openStatusRequests(isNaN(id) ? null : id);
    } else if (m.code === 'OLD_NOMINATIONS' || m.code === 'MARKS_UNSAVED') openOverdueNominations();
    else if (m.code === 'PARTIAL_DAYS') QmcPartialDays.open(m);
    else openInbox();
  }

  function stamp(iso) {
    var s = String(iso || '');
    return s.length >= 16 ? s.substring(0, 16).replace('T', ' ') : s;
  }

  var listMsg = '';

  // ✅ (2026-12-01) الإعلان المقروء يُطوى في «المقروءة (N)» أسفل القائمة — نظير
  //    inbox_screen.dart. وما قُرئ في هذه الزيارة يبقى مكانه حتى تُغلق اللوحة.
  var showRead = false, readThisVisit = {};

  function renderList() {
    var host = document.getElementById('inboxList');
    if (!host) return;
    var everything = all();
    var folded = function (m) { return isAnn(m) && isRead(m) && !readThisVisit[m.key]; };
    var items = everything.filter(function (m) { return !folded(m); });
    var readOld = everything.filter(folded);
    if (showRead) items = items.concat(readOld);
    var fetched = loadCache().fetchedAt;
    var h = '<p class="is-meta">' +
      (fetched ? 'آخر تحديث: ' + esc(stamp(new Date(fetched).toLocaleString('sv-SE'))) : 'لم تُجلب الرسائل بعد') +
      (navigator.onLine ? '' : ' · دون اتصال') +
      (listMsg ? ' · ' + esc(listMsg) : '') + '</p>';
    if (!items.length) {
      h += '<div class="is-empty"><i class="fas fa-inbox" style="font-size:30px;opacity:.5"></i><br>' +
           (readOld.length ? 'لا رسائل جديدة.' : 'لا رسائل الآن.') + '</div>';
    }
    var foldBtn = readOld.length
      ? '<div style="text-align:center;margin:6px 0"><button type="button" id="inboxFoldBtn" ' +
        'style="background:none;border:0;color:var(--primary);font:inherit;cursor:pointer;padding:8px">' +
        '<i class="fas fa-chevron-' + (showRead ? 'up' : 'down') + '"></i> ' +
        (showRead ? 'إخفاء المقروءة' : 'المقروءة (' + readOld.length + ')') + '</button></div>'
      : '';
    items.forEach(function (m, i) {
      // زرّ الطيّ قبل أوّل مقروءةٍ قديمة متى فُتحت
      if (showRead && foldBtn && i === items.length - readOld.length) { h += foldBtn; foldBtn = ''; }
      var read = isRead(m), scope = scopeLabel(m), lt = listTableHtml(m);
      var rows = (m.data && Array.isArray(m.data.rows)) ? m.data.rows.filter(function (r) {
        return r && typeof r === 'object';
      }) : [];
      h += '<div class="is-card' + (m.severity === 'URGENT' ? ' URGENT' : (!read && isAnn(m) ? ' unread' : '')) + '"' +
        (folded(m) ? ' style="opacity:.75"' : '') + '>' +
        '<div class="t">' + (isAlert(m) ? '🔔 ' : '📢 ') + esc(m.title) + '</div>' +
        (scope ? '<div class="s">' + esc(scope) + '</div>' : '') +
        (lt || (m.body ? '<div class="b">' + (isAnn(m) && !rows.length ? annHtml(m.body)
          : (window.qmcLinkify ? qmcLinkify(m.body) : esc(m.body))) + '</div>' : '')) +
        (rows.length ? rowsTable(rows) : '') +
        '<div class="f"><span>' + esc(m.created_at ? stamp(m.created_at) : (isAlert(m) ? 'تنبيه محسوب' : '')) +
        (m.data && m.data.end_at ? ' · حتى ' + esc(m.data.end_at) : '') + '</span>' +
        (isAnn(m) && !read && m.id != null
          ? '<button type="button" data-read="' + esc(m.key) + '">تمّ الاطلاع</button>'
          : (isAnn(m) ? '<span>✓ مقروءة</span>'
            // 🎯 تنبيهٌ له شاشةٌ تُنجزه ⇒ زرّها (hasTarget — مصدرٌ واحد مع الرئيسية)
            : (hasTarget(m)
                ? '<button type="button" data-target="' + esc(m.key) + '"><i class="fas ' + targetIcon(m) + '"></i> ' +
                  esc(targetLabel(m)) + '</button>' : ''))) +
        // 🗂 (2026-11-08) رسالة إجراءٍ إداريّ ⇒ الردّ من «سجلّي الإداريّ» (adm_record.js)
        (isAnn(m) && window.QmcAdm && QmcAdm.letterOf(m.body) != null
          ? '<button type="button" data-adm="' + esc(QmcAdm.letterOf(m.body)) + '"><i class="fas fa-reply"></i> ردّك</button>' : '') +
        '</div></div>';
    });
    h += foldBtn;
    host.innerHTML = h;
    var fb = document.getElementById('inboxFoldBtn');
    if (fb) fb.onclick = function () { showRead = !showRead; renderList(); };
    Array.prototype.forEach.call(host.querySelectorAll('button[data-adm]'), function (b) {
      b.onclick = async function () {
        // الردّ اطّلاعٌ ضمنًا — يُقرّ بالقراءة أوّلًا كي لا تبقى الرسالة «جديدة»
        var key = b.parentNode.querySelector('button[data-read]');
        if (key) {
          var m = all().filter(function (x) { return x.key === key.getAttribute('data-read'); })[0];
          if (m) { readThisVisit[m.key] = true; await markRead(m); refreshUi(); }
        }
        QmcAdm.open(b.getAttribute('data-adm') || null);
      };
    });
    Array.prototype.forEach.call(host.querySelectorAll('button[data-target]'), function (b) {
      b.onclick = function () {
        var key = b.getAttribute('data-target');
        var m = all().filter(function (x) { return x.key === key; })[0];
        if (m) openTarget(m);
      };
    });
    Array.prototype.forEach.call(host.querySelectorAll('button[data-read]'), function (b) {
      b.onclick = async function () {
        var key = b.getAttribute('data-read');
        var m = all().filter(function (x) { return x.key === key; })[0];
        if (!m) return;
        b.disabled = true;
        readThisVisit[m.key] = true;
        await markRead(m);
        refreshUi();
      };
    });
  }

  async function refreshNow(manual) {
    if (!navigator.onLine) {
      listMsg = manual ? 'تحتاج اتصالًا للتحديث' : '';
      refreshUi();
      return;
    }
    listMsg = manual ? 'جارٍ التحديث…' : '';
    if (manual) renderList();
    try {
      await fetchMessages();
      listMsg = '';
      try { localStorage.setItem('inbox_last_try', String(Date.now())); } catch (_) {}
    } catch (e) {
      listMsg = (e && e.message) ? e.message : 'تعذّر التحديث';
      console.warn('inbox:', e);
    }
    refreshUi();
  }

  function openInbox() {
    injectCss();
    var sheet = ensureSheet();
    sheet.style.display = 'block';
    document.body.style.overflow = 'hidden';
    renderList();
    renderPush();
    refreshNow(false);
  }

  // 📱 (2026-11-14) «إشعارات الجوال» بندٌ وحده في «المزيد» (كأندرويد): الصندوق نفسه مفتوحًا
  //    على قسم الإشعارات
  function openPushSettings() {
    openInbox();
    setTimeout(function () {
      var el = document.getElementById('inboxPush');
      if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (_) { el.scrollIntoView(); } }
    }, 120);
  }

  function closeInbox() {
    var sheet = document.getElementById('inboxSheet');
    if (sheet) sheet.style.display = 'none';
    document.body.style.overflow = '';
    readThisVisit = {}; showRead = false;
  }

  /* ---------- إشعارات الجوال (push/* — QMC_PUSH_PKG، التطبيق 102) ----------
     الاشتراك لا يتمّ هنا: يتمّ في صفحة «إشعارات الصفوة» (APEX 102)، ودورنا
     رابطٌ يُدخل إليها بلا كلمة مرور + رمز 6 أرقام للآيفون (الصفحة المثبَّتة
     على الشاشة الرئيسية لا تشارك Safari جلسته). */
  function isIOS() {
    var ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }

  async function pushCall(path, body) {
    try {
      var res = await QMC.apiFetch('push/' + path, body
        ? { method: 'POST', body: body, timeoutMs: 40000 }
        : { timeoutMs: 20000 });
      var d = await res.json().catch(function () { return null; });
      if (!d || typeof d !== 'object') d = {};
      var ok = res.status === 200 && d.status === 'success';
      var msg = d.message ? String(d.message)
        : (res.status === 404 ? 'الخدمة لم تُفعَّل على الخادم بعد'
                              : 'تعذّر إتمام الطلب (رمز ' + res.status + ')');
      return { ok: ok, message: msg, data: d };
    } catch (_) {
      return { ok: false, message: 'تعذّر الاتصال بالخادم — تحقّق من الإنترنت وأعد المحاولة', data: {} };
    }
  }

  var pushState = { devices: undefined, url: null, code: null, until: 0, msg: '' };

  function browserName(b) {
    // 'App' = تطبيق الصفوة على أندرويد (FCM — docs/push_fcm، 2026-12-03)
    return { Edge: 'متصفّح Edge', Chrome: 'متصفّح Chrome', Firefox: 'متصفّح Firefox',
             Safari: 'آيفون (Safari)', App: 'تطبيق الصفوة (أندرويد)' }[b] || 'متصفّح آخر';
  }

  function renderPush() {
    var host = document.getElementById('inboxPush');
    if (!host) return;
    var ios = isIOS();
    var codeValid = pushState.code && Date.now() < pushState.until;
    var h = '<div class="is-sec">🔔 إشعارات الجوال</div><div class="is-push">' +
      'تصلك رسائل البرنامج وإعلاناته في إشعارات الجوال ولو كان التطبيق مغلقًا. ' +
      'تُفعَّل لكل جهازٍ مرّةً واحدة.';

    var d = pushState.devices;
    h += '<div style="margin-top:10px">';
    if (d === undefined) h += '<span style="color:#5f6368">جارٍ جلب أجهزتك…</span>';
    else if (d === null) h += '<span style="color:#5f6368">تعذّر جلب أجهزتك الآن — تحتاج اتصالًا.</span>';
    else if (!d.length) h += '<span style="color:#5f6368">لا يصلك إشعارٌ على أيّ جهازٍ بعد.</span>';
    else d.forEach(function (x) {
      // الاسم الذي سمّاه الجهاز نفسه («صفحة الصفوة · آيفون») أوضح من نوع المتصفّح
      var mob = x.browser === 'Safari' || x.browser === 'App' || /آيفون|أندرويد/.test(x.name || '');
      h += '<div class="is-dev"><i class="fas ' + (mob ? 'fa-mobile-screen-button' : 'fa-display') + '"></i>' +
        '<span class="n">' + esc(x.name || browserName(x.browser)) +
        (x.created_on ? ' <small style="color:#80868b">منذ ' + esc(String(x.created_on).substring(0, 10)) + '</small>' : '') +
        '</span><button type="button" data-dev="' + esc(x.id) + '" title="إيقاف على هذا الجهاز"><i class="fas fa-bell-slash"></i></button></div>';
    });
    h += '</div>';

    // 🔔 (12-04) التفعيل من التطبيق نفسه (push_fcm.js) — والرابط ورمز 102 للأجهزة الأخرى
    var direct = !!(window.QmcPush && QmcPush.direct());
    if (direct) h += QmcPush.sectionHtml();

    if (codeValid) {
      h += '<div style="margin-top:12px;padding-top:10px;border-top:1px solid #f1f3f4">' +
        (ios
          ? '<b>على الآيفون (iOS 16.4 فأحدث):</b><ol class="is-steps">' +
            '<li>اضغط «فتح صفحة الإشعارات» فتُفتح في Safari.</li>' +
            '<li>من Safari: زرّ المشاركة <i class="fas fa-arrow-up-from-bracket"></i> ثم «إضافة إلى الشاشة الرئيسية».</li>' +
            '<li>افتح «إشعارات الصفوة» من الشاشة الرئيسية، وادخل برقم هويّتك والرمز أدناه.</li>' +
            '<li>اضغط «تفعيل» ثم «سماح».</li></ol>'
          : 'اضغط «فتح صفحة الإشعارات» ثم «تفعيل» و«سماح». إن طلبت الصفحة الدخول فاستعمل رقم هويّتك والرمز:') +
        '<div class="is-code">' + esc(pushState.code.split('').join(' ')) + '</div>' +
        '<div style="text-align:center;color:#80868b;font-size:12px">الرمز صالحٌ حتى ' +
        esc(new Date(pushState.until).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })) + '</div>' +
        '<div class="btnrow">' +
          '<a href="' + esc(pushState.url) + '" target="_blank" rel="noopener"><i class="fas fa-up-right-from-square"></i> فتح صفحة الإشعارات</a>' +
          '<button type="button" class="sec" id="pushCopyCode"><i class="fas fa-copy"></i> نسخ الرمز</button>' +
          '<button type="button" class="sec" id="pushCopyLink"><i class="fas fa-link"></i> نسخ الرابط</button>' +
        '</div></div>';
    }

    h += '<div class="btnrow">' +
      '<button type="button" id="pushEnableBtn"' + (direct ? ' class="sec"' : '') + '><i class="fas ' +
      (direct ? 'fa-link' : 'fa-bell') + '"></i> ' +
      (codeValid ? 'رابط ورمز جديدان' : (direct ? 'تفعيلها على حاسوبٍ أو جهازٍ آخر (رابط)' : 'تفعيل الإشعارات على جهاز')) + '</button>' +
      (d && d.length ? '<button type="button" class="sec" id="pushTestBtn"><i class="fas fa-paper-plane"></i> إشعارٌ تجريبيّ</button>' : '') +
      '</div>' +
      (pushState.msg ? '<div style="margin-top:8px;color:#5f6368">' + esc(pushState.msg) + '</div>' : '') +
      '<div style="margin-top:10px;color:#5f6368;font-size:13px">لم يصلك الإشعار؟ تأكّد أنّ الإشعارات مسموحةٌ في إعدادات الجهاز ' +
      (ios ? '(الإعدادات ⇐ الإشعارات ⇐ ' + (direct ? 'الصفوة' : 'إشعارات الصفوة') + ').' : 'للمتصفّح وللموقع.') + '</div>' +
      '</div>';
    host.innerHTML = h;

    if (direct) QmcPush.wire(function () { loadDevices(); });
    var en = document.getElementById('pushEnableBtn');
    if (en) en.onclick = enablePush;
    var tb = document.getElementById('pushTestBtn');
    if (tb) tb.onclick = async function () {
      tb.disabled = true;
      var r = await pushCall('test', {});
      pushState.msg = r.ok ? ('✅ ' + r.message) : ('❌ ' + r.message);
      renderPush();
    };
    var cc = document.getElementById('pushCopyCode');
    if (cc) cc.onclick = function () { copyText(pushState.code); };
    var cl = document.getElementById('pushCopyLink');
    if (cl) cl.onclick = function () { copyText(pushState.url); };
    Array.prototype.forEach.call(host.querySelectorAll('button[data-dev]'), function (b) {
      b.onclick = async function () {
        var ok = await showConfirm({ title: 'إيقاف الإشعارات', message: 'إيقاف الإشعارات على هذا الجهاز؟',
                                     confirmText: 'إيقاف', danger: true, icon: '🔕' });
        if (!ok) return;
        var r = await pushCall('device/remove', { id: b.getAttribute('data-dev') });
        pushState.msg = r.ok ? '' : ('❌ ' + r.message);
        loadDevices();
      };
    });

    if (d === undefined) loadDevices();
  }

  function copyText(t) {
    if (!t) return;
    var done = function () { showToast('✅ نُسخ'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(done, function () { prompt('انسخ:', t); });
    } else {
      prompt('انسخ:', t);
    }
  }

  var loadingDevices = false;
  async function loadDevices() {
    if (loadingDevices) return;
    loadingDevices = true;
    var r = navigator.onLine ? await pushCall('devices') : { ok: false };
    loadingDevices = false;
    pushState.devices = r.ok
      ? ((r.data.items || []).map(function (m) {
          return { id: String(m.id == null ? '' : m.id), browser: String(m.browser || 'other'), created_on: m.created_on,
                   name: m.name ? String(m.name) : '' };
        }))
      : null;
    renderPush();
  }

  async function enablePush() {
    var b = document.getElementById('pushEnableBtn');
    if (b) b.disabled = true;
    pushState.msg = '';
    var r = await pushCall('token', {});
    if (!r.ok || !r.data.url) {
      pushState.msg = '❌ ' + r.message;
      renderPush();
      return;
    }
    pushState.url = String(r.data.url);
    pushState.code = String(r.data.code || '');
    pushState.until = Date.now() + (Number(r.data.code_ttl_sec) || 600) * 1000;
    // ⚠️ لا window.open هنا: بعد انتظار الشبكة يحجبه Safari (ليس ضغطة المستخدم
    //    مباشرةً) — فيُعرض رابطٌ يضغطه هو.
    renderPush();
  }

  /* ---------- الإقلاع ---------- */
  async function boot() {
    if (!user()) return;
    injectCss();
    refreshUi();   // المخزون أوّلًا ليعمل دون اتصال
    if (!navigator.onLine) return;
    await refreshNow(false);
    showPendingDialogs();
  }

  window.addEventListener('load', function () { setTimeout(boot, 1500); });
  window.addEventListener('online', function () { refreshNow(false); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !user()) return;
    var last = 0;
    try { last = Number(localStorage.getItem('inbox_last_try') || 0); } catch (_) {}
    if (Date.now() - last > REFRESH_MS) refreshNow(false);
  });
  document.addEventListener('keydown', function (e) {
    var sheet = document.getElementById('inboxSheet');
    if (e.key === 'Escape' && sheet && sheet.style.display === 'block' &&
        !(typeof _modalResolve !== 'undefined' && _modalResolve)) closeInbox();
  });

  window.openInbox = openInbox;
  window.closeInbox = closeInbox;
  window.openPushSettings = openPushSettings;
  window.QMC_INBOX = { fetch: fetchMessages, all: all, unreadCount: unreadCount, refreshUi: refreshUi,
                       banners: banners, scopeLabel: scopeLabel, isAlert: isAlert,
                       hasTarget: hasTarget, targetLabel: targetLabel, openTarget: openTarget,
                       parseAnnouncement: parseAnnouncement, annHtml: annHtml, injectCss: injectCss };
})();
