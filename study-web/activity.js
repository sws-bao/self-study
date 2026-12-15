/* =========================================================================
   StudyFlow Activity – báo cho máy chủ biết ai đang dùng app (cho trang Quản trị)
   • Mở app → 'open' · mở bài học → 'lesson' · đang mở trang → nhịp tim mỗi 60 giây.
   • Tài khoản bị admin khóa → tự đăng xuất.
   • Admin: hiện nút 🛡 Quản trị ở header.
   Gọi thẳng REST bằng token của phiên hiện tại (không tạo thêm client Supabase,
   không làm mới token → không xung đột với sync.js).
   ========================================================================= */
(function () {
  const CFG = window.STUDYFLOW_CONFIG || {};
  const URL_ = String(CFG.SUPABASE_URL || '').trim().replace(/\/(rest|auth)\/v1\/?.*$/i, '').replace(/\/+$/, '');
  const KEY = CFG.SUPABASE_KEY;
  if (!URL_ || !KEY) return;

  function session() {
    const k = Object.keys(localStorage).find(x => /^sb-.*-auth-token$/.test(x)); if (!k) return null;
    try {
      let s = JSON.parse(localStorage.getItem(k)); if (s && s.currentSession) s = s.currentSession;
      return s && s.access_token && (s.expires_at || 0) * 1000 > Date.now() + 15000 ? s : null;
    } catch { return null }
  }
  async function rpc(fn, body) {
    const s = session(); if (!s) return undefined;
    try {
      const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', keepalive: true,
        headers: { apikey: KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      return r.ok ? r.json() : undefined;
    } catch { return undefined }
  }
  function device() {
    const u = navigator.userAgent;
    const os = /iPhone/.test(u) ? 'iPhone' : /iPad|Macintosh.*Mobile/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'iPad'
      : /Android/.test(u) ? (/Mobile/.test(u) ? 'Android' : 'Android tablet') : /Windows/.test(u) ? 'Windows' : /Mac OS X/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'Khác';
    const br = /Edg\//.test(u) ? 'Edge' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /FxiOS|Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Trình duyệt';
    const app = matchMedia('(display-mode: standalone)').matches || navigator.standalone ? ' · App' : '';
    return `${os} · ${br}${app}`;
  }
  const VIEW = { home: 'Tổng quan', lessons: 'Bài học', vocab: 'Từ vựng', flashcards: 'Flashcards', quiz: 'Luyện tập', tracker: 'Theo dõi', guide: 'Lộ trình', notes: 'Ghi chú' };
  const curView = () => VIEW[document.querySelector('.nav.active')?.dataset.view] || null;
  const curCourse = () => document.querySelector('.courseNav.selected')?.dataset.course || null;
  const curLesson = () => { const h = document.querySelector('.lessonhead h2'); return h ? h.textContent.trim().slice(0, 80) : null };

  async function touch(ev, view) {
    const res = await rpc('touch_presence', { p_event: ev, p_view: view ?? curView(), p_course: curCourse(), p_device: device() });
    if (res === 'banned') banned();
    return res;
  }
  function banned() {
    Object.keys(localStorage).filter(k => /^sb-.*-auth-token$/.test(k) || k.startsWith('studyflow:') || k.startsWith('sfsync:')).forEach(k => localStorage.removeItem(k));
    alert('Tài khoản của bạn đã bị quản trị viên tạm khóa. Vui lòng liên hệ quản trị viên.');
    location.reload();
  }

  // Mở app: chờ có phiên đăng nhập (sau khi đăng nhập xong) rồi báo 1 lần / 5 phút / tab
  let opened = false;
  async function tryOpen() {
    if (opened || !session()) return;
    opened = true;
    const last = +sessionStorage.getItem('sfact:open') || 0;
    const r = await touch(Date.now() - last > 5 * 60000 ? 'open' : 'heartbeat');
    if (r === 'ok' || r === 'anon') sessionStorage.setItem('sfact:open', Date.now());
    adminLink();
  }
  setInterval(tryOpen, 3000); setTimeout(tryOpen, 1500);
  // Nhịp tim mỗi 60 giây khi đang mở trang
  setInterval(() => { if (opened && document.visibilityState === 'visible') touch('heartbeat') }, 60000);
  document.addEventListener('visibilitychange', () => { if (opened && document.visibilityState === 'visible') touch('heartbeat') });
  // Mở bài học
  let lastLesson = '';
  new MutationObserver(() => {
    const l = curLesson(); if (!opened || !l || l === lastLesson) return;
    lastLesson = l; clearTimeout(window.__sfLessonT); window.__sfLessonT = setTimeout(() => touch('lesson', l), 1500);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Nút Quản trị cho admin
  async function adminLink() {
    if (document.getElementById('sfAdminLink')) return;
    if ((await rpc('is_admin')) !== true) return;
    const a = document.createElement('a'); a.id = 'sfAdminLink'; a.href = './admin.html'; a.textContent = '🛡 Quản trị'; a.title = 'Trang quản trị';
    a.style.cssText = 'margin-right:10px;padding:6px 11px;border-radius:999px;background:#1c2240;color:#fff;font:700 12px Inter,system-ui,sans-serif;text-decoration:none;white-space:nowrap';
    (document.querySelector('.topright') || document.body).prepend(a);
  }
})();
