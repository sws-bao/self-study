/* StudyFlow PWA – đăng ký service worker, nút "Cài ứng dụng", hướng dẫn iPhone, mở nhanh theo ?view= */
(function () {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(e => console.warn('[pwa]', e)));
  }
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  const KEY = 'sfpwa:dismiss';
  let deferred = null;

  const css = `.pwa-bar{position:fixed;left:50%;bottom:calc(84px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:85;display:flex;align-items:center;gap:12px;
    width:min(460px,calc(100vw - 24px));background:#fff;color:#1c2240;border:1px solid #e3e6f0;border-radius:16px;padding:12px 12px 12px 14px;
    box-shadow:0 20px 50px -18px rgba(28,34,64,.45);font:13.5px/1.45 Inter,system-ui,sans-serif;animation:pwain .4s cubic-bezier(.22,1,.36,1)}
    @media(min-width:641px){.pwa-bar{bottom:24px}}
    @keyframes pwain{from{opacity:0;transform:translate(-50%,16px)}}
    .pwa-bar img{width:42px;height:42px;border-radius:11px;flex-shrink:0}
    .pwa-bar div{flex:1;min-width:0}.pwa-bar b{display:block}.pwa-bar small{color:#6b7290}
    .pwa-bar button{border:0;border-radius:10px;padding:9px 13px;font-weight:700;cursor:pointer}
    .pwa-go{background:#4f6bff;color:#fff}.pwa-x{background:none;color:#9aa1b8;padding:6px!important;font-size:16px}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function bar(html, onGo) {
    if (standalone || localStorage.getItem(KEY) > Date.now()) return;
    document.querySelector('.pwa-bar')?.remove();
    const b = document.createElement('div'); b.className = 'pwa-bar'; b.setAttribute('role', 'dialog');
    b.innerHTML = `<img src="icons/icon-192.png" alt=""><div>${html}</div>${onGo ? '<button type="button" class="pwa-go">Cài đặt</button>' : ''}<button type="button" class="pwa-x" aria-label="Đóng">✕</button>`;
    b.querySelector('.pwa-x').onclick = () => { b.remove(); localStorage.setItem(KEY, Date.now() + 14 * 864e5) };   // ẩn 14 ngày
    b.querySelector('.pwa-go')?.addEventListener('click', onGo);
    document.body.appendChild(b);
  }
  // Android / Chrome / Edge: dùng hộp thoại cài đặt của trình duyệt
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); deferred = e;
    setTimeout(() => bar('<b>Cài StudyFlow lên máy</b><small>Mở nhanh từ màn hình chính, học được cả khi mất mạng.</small>', async () => {
      document.querySelector('.pwa-bar')?.remove(); deferred.prompt(); await deferred.userChoice; deferred = null;
    }), 4000);
  });
  addEventListener('appinstalled', () => document.querySelector('.pwa-bar')?.remove());
  // iPhone / iPad Safari: không có hộp thoại → hướng dẫn thủ công
  if (ios && !standalone) setTimeout(() => bar('<b>Thêm StudyFlow vào màn hình chính</b><small>Bấm <b>Chia sẻ</b> <span aria-hidden="true">⬆︎</span> rồi chọn <b>Thêm vào MH chính</b>.</small>'), 4000);

  // Phím tắt từ icon (?view=flashcards / quiz): bấm mục menu tương ứng sau khi app vẽ xong
  const view = new URLSearchParams(location.search).get('view');
  if (view) {
    const t = setInterval(() => { const b = document.querySelector(`.nav[data-view="${view}"]`); if (b && document.querySelector('#content').children.length) { b.click(); clearInterval(t) } }, 200);
    setTimeout(() => clearInterval(t), 8000);
  }
})();
