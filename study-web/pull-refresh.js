/* =========================================================================
   StudyFlow – Vuốt xuống để tải lại (pull-to-refresh) cho điện thoại / tablet
   • Chỉ hoạt động trên màn hình cảm ứng, khi trang đang ở trên cùng.
   • Khi thả tay: lưu dữ liệu đang chờ (sync.js) → tải dữ liệu mới từ máy chủ → tải lại trang.
   • Bỏ qua khi đang mở menu / popup / flashcard / ô nhập / vùng cuộn riêng.
   • Dùng được cho cả index.html và admin.html.
   ========================================================================= */
(function () {
  if (!('ontouchstart' in window) && !(navigator.maxTouchPoints > 0)) return;
  const THRESHOLD = 72, MAX = 120;
  const IGNORE = '.sidebar.open, .sf-modal, .sp-panel, .overlay, .drawer, .flash, .flashwrap, input, textarea, select, [contenteditable], .sf-crop, .tablewrap, .lessonlist, .vlist';

  const css = `
  html,body{overscroll-behavior-y:contain}
  .ptr{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 8px);z-index:95;width:40px;height:40px;margin-left:-20px;border-radius:50%;
    background:#fff;box-shadow:0 6px 18px -6px rgba(28,34,64,.45);display:grid;place-items:center;pointer-events:none;
    transform:translateY(-70px);opacity:0;transition:opacity .15s}
  .ptr svg{width:22px;height:22px;color:var(--primary,#4f6bff)}
  .ptr.ready svg{color:var(--c-teal,#22b59c)}
  .ptr.spin svg{animation:ptrspin .8s linear infinite}
  .ptr.back{transition:transform .3s cubic-bezier(.22,1,.36,1),opacity .3s}
  @keyframes ptrspin{to{transform:rotate(360deg)}}
  @media(max-width:640px){.ptr{top:calc(env(safe-area-inset-top,0px) + 58px)}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const el = document.createElement('div'); el.className = 'ptr'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
  document.body.appendChild(el);

  let startY = 0, startX = 0, dist = 0, active = false, busy = false;
  const atTop = () => (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
  function show(d) {
    const y = Math.min(d, MAX);
    el.classList.remove('back'); el.classList.toggle('ready', d >= THRESHOLD);
    el.style.opacity = Math.min(1, d / 40);
    el.style.transform = `translateY(${y - 50}px) rotate(${d * 3}deg)`;
  }
  function hide() { el.classList.add('back'); el.classList.remove('ready', 'spin'); el.style.opacity = 0; el.style.transform = 'translateY(-70px)' }

  addEventListener('touchstart', e => {
    if (busy || e.touches.length !== 1 || !atTop() || e.target.closest(IGNORE)) { active = false; return }
    active = true; dist = 0; startY = e.touches[0].clientY; startX = e.touches[0].clientX;
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (!active) return;
    const dy = e.touches[0].clientY - startY, dx = Math.abs(e.touches[0].clientX - startX);
    if (dy <= 0 || dx > dy || !atTop()) { if (dist) hide(); active = dist > 0 && dy > 0; dist = 0; return }
    dist = dy * 0.5;                                  // lực cản
    if (dist > 6 && e.cancelable) e.preventDefault(); // chặn kéo cả trang / nảy của iOS
    show(dist);
  }, { passive: false });
  addEventListener('touchend', () => {
    if (!active) return; active = false;
    if (dist >= THRESHOLD) refresh(); else hide();
    dist = 0;
  }, { passive: true });
  addEventListener('touchcancel', () => { active = false; dist = 0; hide() }, { passive: true });

  async function refresh() {
    busy = true;
    el.classList.remove('back'); el.classList.add('spin'); el.style.opacity = 1; el.style.transform = 'translateY(14px)';
    navigator.vibrate?.(10);
    const S = window.StudyFlowSync;
    try {
      if (S?.user) { await S.flush(); await Promise.race([S.pull(), new Promise(r => setTimeout(r, 6000))]) }
      else await new Promise(r => setTimeout(r, 300));
    } catch (e) { console.warn('[ptr]', e) }
    location.reload();
  }
  window.StudyFlowPullRefresh = { refresh };
})();
