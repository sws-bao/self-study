/* =========================================================================
   StudyFlow – Tài khoản & lưu dữ liệu học trên Supabase
   -------------------------------------------------------------------------
   • Dữ liệu học (tiến độ, câu trả lời, từ đã thuộc, ghi chú, bảng theo dõi…)
     được lưu trên Supabase – bảng public.user_data. Đây là BẢN CHÍNH.
   • localStorage chỉ là bộ nhớ đệm để web chạy nhanh / học được khi rớt mạng:
       - Đăng nhập  → tải toàn bộ dữ liệu của tài khoản từ máy chủ về.
       - Mỗi thay đổi → tự gửi lên máy chủ sau ~1 giây.
       - Đăng xuất  → xóa sạch bộ nhớ đệm trên máy.
       - Quay lại tab / mỗi 2 phút → kiểm tra dữ liệu mới từ thiết bị khác.
   • Quên mật khẩu (không cần email): dùng MÃ KHÔI PHỤC cấp lúc đăng ký.
   • Ảnh đại diện & ảnh bìa: cắt/thu nhỏ ngay trên trình duyệt rồi lưu vào
     Supabase Storage (bucket "profiles"), đường dẫn lưu trong hồ sơ người dùng.
   • Không sửa app.js: tự bắt mọi lần ghi localStorage có key "studyflow:*".
   ========================================================================= */
(function () {
  const CFG = Object.assign({ REQUIRE_LOGIN: true, ALLOW_SIGNUP: true, USERNAME_DOMAIN: 'studyflow.app' }, window.STUDYFLOW_CONFIG || {});
  CFG.SUPABASE_URL = String(CFG.SUPABASE_URL || '').trim().replace(/\/(rest|auth)\/v1\/?.*$/i, '').replace(/\/+$/, '');
  const PREFIX = 'studyflow:';
  const META_TS = 'sfsync:ts', META_DIRTY = 'sfsync:dirty', META_USER = 'sfsync:user';
  const SKIP = k => k === 'studyflow:last:all';
  const rawSet = Storage.prototype.setItem, rawRemove = Storage.prototype.removeItem;
  const J = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } };
  const W = (k, v) => rawSet.call(localStorage, k, JSON.stringify(v));
  const enabled = !!(CFG.SUPABASE_URL && CFG.SUPABASE_KEY);
  let client = null, user = null, flushTimer = null, busy = false, lastPull = 0, status = 'idle', handlingAuth = false;

  /* ---------- Tiện ích ---------- */
  const USER_RE = /^[a-z0-9](?:[a-z0-9._-]{1,28})[a-z0-9]$/;
  const toEmail = u => `${u}@${CFG.USERNAME_DOMAIN}`;
  const username = u => u?.user_metadata?.username || String(u?.email || '').split('@')[0];
  const displayName = u => (u?.user_metadata?.display_name || '').trim() || username(u);
  const initials = n => { const w = String(n).trim().split(/\s+/).filter(Boolean); return ((w.length > 1 ? w[0][0] + w[w.length - 1][0] : (w[0] || '?').slice(0, 2)) || '?').toUpperCase() };
  const fmtDate = s => s ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const avatarUrl = u => u?.user_metadata?.avatar_url || '';
  const coverUrl = u => u?.user_metadata?.cover_url || '';
  const avatarHTML = (u, cls = '') => {
    const url = avatarUrl(u);
    return `<span class="avatar sf-av ${cls}">${url ? `<img src="${esc(url)}" alt="" loading="lazy" />` : esc(u ? initials(displayName(u)) : '?')}</span>`;
  };
  const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function newRecoveryCode() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint32Array(12));
    const s = [...r].map(x => A[x % A.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
  }
  const viErr = e => {
    const m = String(e?.message || e);
    if (/invalid login credentials/i.test(m)) return 'Sai tên đăng nhập hoặc mật khẩu.';
    if (/already registered|already exists/i.test(m)) return 'Tên đăng nhập này đã có người dùng.';
    if (/password.*(at least|characters)|weak/i.test(m)) return 'Mật khẩu quá yếu (tối thiểu 6 ký tự).';
    if (/email not confirmed/i.test(m)) return 'Tài khoản chưa được kích hoạt. Admin cần TẮT "Confirm email" trong Supabase.';
    if (/signups? not allowed|disabled/i.test(m)) return 'Hệ thống đang tắt đăng ký. Liên hệ admin để được cấp tài khoản.';
    if (/rate limit/i.test(m)) return 'Thao tác quá nhiều lần, vui lòng thử lại sau ít phút.';
    if (/same.*password|different from the old/i.test(m)) return 'Mật khẩu mới phải khác mật khẩu cũ.';
    if (/could not find the function|schema cache/i.test(m)) return 'Máy chủ chưa cài chức năng mã khôi phục. Admin cần chạy lại file supabase.sql.';
    if (/permission denied/i.test(m)) return 'Máy chủ chưa cấp quyền. Admin cần chạy lại file supabase.sql.';
    if (/fetch|network/i.test(m)) return 'Không kết nối được máy chủ. Kiểm tra mạng.';
    return m;
  };

  /* ---------- Bắt các lần ghi dữ liệu học tập ---------- */
  function markDirty(key) {
    if (!key || !key.startsWith(PREFIX) || SKIP(key)) return;
    const ts = J(META_TS, {}); ts[key] = Date.now(); W(META_TS, ts);
    const d = J(META_DIRTY, []); if (!d.includes(key)) { d.push(key); W(META_DIRTY, d) }
    scheduleFlush();
  }
  Storage.prototype.setItem = function (k, v) { rawSet.call(this, k, v); if (this === localStorage) markDirty(k) };
  Storage.prototype.removeItem = function (k) { rawRemove.call(this, k); if (this === localStorage) markDirty(k) };
  function scheduleFlush(ms = 1000) { if (!user) return; setStatus('saving'); clearTimeout(flushTimer); flushTimer = setTimeout(flush, ms) }

  /* ---------- Gửi thay đổi lên Supabase ---------- */
  async function flush() {
    if (!user || busy) return;
    const dirty = J(META_DIRTY, []); if (!dirty.length) return setStatus('synced');
    busy = true; setStatus('saving');
    const ts = J(META_TS, {});
    const rows = dirty.map(key => ({ user_id: user.id, key, value: localStorage.getItem(key), updated_at: new Date(ts[key] || Date.now()).toISOString() }));
    const { error } = await client.from('user_data').upsert(rows, { onConflict: 'user_id,key' });
    busy = false;
    if (error) { console.warn('[sync] upsert', error); setStatus(navigator.onLine ? 'error' : 'offline', error); return }
    const nowTs = J(META_TS, {});
    const left = J(META_DIRTY, []).filter(k => !dirty.includes(k) || ts[k] !== nowTs[k]);
    W(META_DIRTY, left); setStatus(left.length ? 'saving' : 'synced'); if (left.length) scheduleFlush(300);
  }

  /* ---------- Tải dữ liệu từ Supabase về ---------- */
  async function pull({ initial = false } = {}) {
    if (!user) return false;
    setStatus('saving');
    const { data, error } = await client.from('user_data').select('key,value,updated_at').eq('user_id', user.id);
    if (error) { console.warn('[sync] select', error); setStatus(navigator.onLine ? 'error' : 'offline', error); return false }
    lastPull = Date.now();
    const ts = J(META_TS, {}), dirty = new Set(J(META_DIRTY, [])), server = new Set(); let changed = false;
    for (const r of data) {
      server.add(r.key);
      const st = Date.parse(r.updated_at), lt = ts[r.key] || 0;
      if (st > lt) {                       // bản trên máy chủ mới hơn → lấy về
        if (r.value == null) rawRemove.call(localStorage, r.key); else rawSet.call(localStorage, r.key, r.value);
        ts[r.key] = st; dirty.delete(r.key); changed = true;
      } else if (lt > st) dirty.add(r.key); // máy này sửa lúc mất mạng → gửi lên
    }
    // Mục chỉ có trên máy (chưa từng gửi lên) → gửi lên
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PREFIX) && !SKIP(k) && !server.has(k)) { dirty.add(k); ts[k] = ts[k] || Date.now() } }
    W(META_TS, ts); W(META_DIRTY, [...dirty]);
    await flush();
    if (changed) { if (initial) { location.reload(); return true } showBanner('Có dữ liệu mới từ thiết bị khác.', 'Cập nhật', () => location.reload()) }
    setStatus('synced');
    return changed;
  }

  /* ---------- Phiên đăng nhập ---------- */
  function clearLocal() {
    const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PREFIX) || k.startsWith('sfsync:')) keys.push(k) }
    keys.forEach(k => rawRemove.call(localStorage, k));
  }
  async function onUser(u, initial) {
    user = u; renderUser();
    if (!u) { hideLoading(); if (CFG.REQUIRE_LOGIN) authModal(); return false }
    document.querySelector('.sf-modal.gate')?.remove();
    const owner = localStorage.getItem(META_USER);
    // Bộ nhớ đệm không phải của tài khoản này → xóa, lấy dữ liệu từ máy chủ
    if (owner !== u.id && (owner || CFG.REQUIRE_LOGIN)) clearLocal();
    rawSet.call(localStorage, META_USER, u.id);
    const reloading = await pull({ initial: true });
    if (!reloading) hideLoading();
    return reloading;
  }
  async function logout() {
    await flush();
    if (J(META_DIRTY, []).length && !confirm('Có thay đổi chưa lưu lên máy chủ (đang mất mạng?).\nĐăng xuất bây giờ sẽ MẤT các thay đổi đó. Vẫn đăng xuất?')) return;
    try { await client.auth.signOut() } catch (e) { console.warn(e) }
    clearLocal();                                                      // dữ liệu đã nằm trên máy chủ
    Object.keys(localStorage).filter(k => /^sb-.*-auth-token/.test(k)).forEach(k => rawRemove.call(localStorage, k));
    location.reload();
  }
  async function signIn(name, pass) { const { error } = await client.auth.signInWithPassword({ email: toEmail(name), password: pass }); if (error) throw error }
  async function signUp(name, pass, display) {
    const { data, error } = await client.auth.signUp({ email: toEmail(name), password: pass, options: { data: { username: name, display_name: display || name } } });
    if (error) throw error;
    if (!data.session) throw new Error('Email not confirmed');
  }
  async function hasRecovery() { const { data, error } = await client.rpc('has_recovery_code'); return error ? null : !!data }
  async function createRecovery() {
    const code = newRecoveryCode();
    const { error } = await client.rpc('set_recovery_code', { p_code: normCode(code) });
    if (error) throw error;
    return code;
  }

  /* ---------- CSS ---------- */
  const css = `
  .sf-login{border:0;background:var(--primary,#4f6bff);color:#fff;border-radius:999px;padding:9px 16px;font-weight:700;cursor:pointer}
  .sf-st{display:inline-flex;align-items:center;gap:7px;margin-right:12px;color:var(--muted,#6b7290);font-size:12px;white-space:nowrap;border:0;background:none;cursor:pointer;padding:4px 6px;border-radius:8px}
  .sf-st:hover{background:var(--soft,#eef1ff)}
  .sf-st i{width:7px;height:7px;border-radius:50%;background:#9aa1b8}
  .sf-st[data-s=synced] i{background:#22b59c}.sf-st[data-s=saving] i{background:#ffc93c;animation:sfp 1s infinite}
  .sf-st[data-s=error] i,.sf-st[data-s=offline] i{background:#ff7a6b}
  @keyframes sfp{50%{opacity:.3}}
  .sf-avatar-btn{border:0;background:none;padding:0;border-radius:50%;cursor:pointer;transition:transform .2s,box-shadow .2s}
  .sf-avatar-btn .avatar{margin:0!important;width:36px!important;height:36px!important;overflow:hidden}
  .sf-avatar-btn:hover{transform:scale(1.08);box-shadow:0 0 0 4px rgba(79,107,255,.18)}
  .sf-foot-btn{display:flex;align-items:center;gap:10px;width:100%;border:0;background:none;padding:6px;border-radius:12px;cursor:pointer;text-align:left;color:inherit;font:inherit;font-weight:700}
  .sf-foot-btn:hover{background:var(--soft,#eef1ff)}
  .sf-foot-btn .foottext{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  @media(max-width:1024px) and (min-width:641px){.sf-foot-btn{justify-content:center}}
  @media(max-width:640px){.sf-st span{display:none}.sf-st{margin-right:6px}}
  .sf-loading{position:fixed;inset:0;z-index:75;background:var(--bg,#f6f7fb);display:grid;place-items:center;font:600 14px Inter,system-ui,sans-serif;color:#6b7290}
  .sf-loading div{display:grid;justify-items:center;gap:14px}
  .sf-spin{width:38px;height:38px;border-radius:50%;border:4px solid #e3e6f0;border-top-color:#4f6bff;animation:sfr .8s linear infinite}
  @keyframes sfr{to{transform:rotate(360deg)}}
  .sf-modal{position:fixed;inset:0;z-index:70;background:rgba(28,34,64,.42);backdrop-filter:blur(6px);display:grid;place-items:center;padding:16px;overflow:auto}
  .sf-modal.gate{background:rgba(246,247,251,.92)}
  .sf-box{background:#fff;color:#1c2240;border-radius:22px;padding:26px;width:min(420px,100%);box-shadow:0 30px 70px -20px rgba(28,34,64,.45);font:14px/1.6 Inter,system-ui,sans-serif;animation:sfin .35s cubic-bezier(.22,1,.36,1)}
  @keyframes sfin{from{opacity:0;transform:translateY(12px) scale(.98)}}
  .sf-logo{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;color:#fff;font-size:20px;font-weight:800;margin-bottom:12px;background:conic-gradient(from 200deg,#4f6bff,#8b6cff,#ff7a6b,#ffc93c,#4f6bff)}
  .sf-box h3{margin:0 0 4px;font-size:21px}.sf-box p{margin:0 0 14px;color:#6b7290}
  .sf-tabs{display:flex;background:#f2f4fa;border-radius:12px;padding:4px;margin-bottom:14px}
  .sf-tabs button{flex:1;border:0;background:none;border-radius:9px;padding:9px;font-weight:700;color:#6b7290;cursor:pointer;margin:0!important;min-height:0!important}
  .sf-tabs button.on{background:#fff;color:#1c2240;box-shadow:0 2px 6px rgba(28,34,64,.1)}
  .sf-box label{display:block;font-size:12px;font-weight:700;color:#6b7290;margin:0 0 4px}
  .sf-box input{width:100%;box-sizing:border-box;border:1.5px solid #e3e6f0;border-radius:12px;padding:11px 12px;font-size:16px;margin-bottom:10px;background:#fff;color:#1c2240}
  .sf-box input:focus{outline:none;border-color:#4f6bff;box-shadow:0 0 0 3px rgba(79,107,255,.15)}
  .sf-box input:disabled{background:#f6f7fb;color:#9aa1b8}
  .sf-box input.code{font-family:ui-monospace,Consolas,monospace;letter-spacing:2px;text-transform:uppercase}
  .sf-pw{position:relative}.sf-pw button{position:absolute;right:6px;top:6px;width:auto!important;margin:0!important;min-height:32px!important;padding:4px 10px!important;background:#f2f4fa!important;color:#6b7290!important;font-size:12px!important}
  .sf-box button{width:100%;border:0;border-radius:12px;padding:12px;font-weight:700;font-size:14px;cursor:pointer;margin-top:6px;min-height:44px}
  .sf-box button:disabled{opacity:.55;cursor:not-allowed}
  .sf-p{background:#4f6bff;color:#fff}.sf-s{background:#eef1ff;color:#4f6bff}
  .sf-link{background:none!important;color:#4f6bff!important;min-height:0!important;padding:6px!important;font-weight:600!important;text-decoration:underline}
  .sf-msg{min-height:20px;font-size:13px;margin-top:8px}.sf-msg.err{color:#e0503f}.sf-msg.ok{color:#139a82}
  .sf-hint{font-size:12px;color:#9aa1b8;margin:-4px 0 10px}
  .sf-av{overflow:hidden;position:relative}
  .sf-av img{width:100%;height:100%;object-fit:cover;display:block;border-radius:50%}
  .sf-profile{padding-top:0!important;overflow:hidden}
  .sf-cover{position:relative;height:130px;margin:0 -26px;background:linear-gradient(120deg,#c9d3ff,#efe9ff 45%,#ffe7d6);background-size:cover;background-position:center}
  .sf-cover::after{content:"";position:absolute;inset:0;background:linear-gradient(transparent 55%,rgba(0,0,0,.18))}
  .sf-cover-btn{position:absolute;right:12px;bottom:12px;z-index:1;width:auto!important;margin:0!important;min-height:34px!important;padding:6px 12px!important;border-radius:10px!important;background:rgba(255,255,255,.9)!important;color:#1c2240!important;font-size:12.5px!important;box-shadow:0 4px 12px rgba(0,0,0,.15);backdrop-filter:blur(6px)}
  .sf-cover-del{position:absolute;right:12px;top:12px;z-index:1;width:32px!important;height:32px;min-height:32px!important;margin:0!important;padding:0!important;border-radius:50%!important;background:rgba(0,0,0,.45)!important;color:#fff!important;font-size:13px!important}
  .sf-prof-head .sf-prof-name{padding-top:34px;min-width:0}
  .sf-prof-head .sf-prof-name h3{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .sf-av-edit{position:relative;width:auto!important;margin:-34px 0 0!important;padding:0!important;min-height:0!important;background:none!important;border-radius:50%!important;flex-shrink:0}
  .sf-av-edit .avatar.sf-big{width:84px!important;height:84px!important;font-size:26px!important;border:4px solid #fff;box-shadow:0 10px 24px -10px rgba(28,34,64,.5)}
  .sf-av-edit .cam{position:absolute;right:0;bottom:2px;width:28px;height:28px;border-radius:50%;background:#fff;display:grid;place-items:center;font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.2);transition:transform .2s}
  .sf-av-edit:hover .cam{transform:scale(1.15)}
  .sf-av-del{display:block;width:auto!important;margin:2px 0 0!important;padding:0!important;font-size:12px!important;color:#e0503f!important}
  .sf-cropbox{width:min(520px,100%)}
  .sf-crop{position:relative;width:100%;border-radius:14px;overflow:hidden;background:#1c2240;touch-action:none;cursor:grab;user-select:none}
  .sf-crop:active{cursor:grabbing}
  .sf-crop canvas{display:block}
  .sf-crop.round .mask{position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at center,transparent 0,transparent calc(50% - 1px),rgba(10,14,30,.55) 50%);box-shadow:inset 0 0 0 2px rgba(255,255,255,.6)}
  .sf-crop.round{max-width:320px;margin:0 auto}
  .sf-crop.wide .mask{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 2px rgba(255,255,255,.7);background:linear-gradient(rgba(255,255,255,.25),rgba(255,255,255,.25)) 33.3% 0/1px 100% no-repeat,linear-gradient(rgba(255,255,255,.25),rgba(255,255,255,.25)) 66.6% 0/1px 100% no-repeat}
  .sf-zoom{display:flex;align-items:center;gap:10px;margin:14px 0 6px;color:#6b7290;font-weight:700}
  .sf-zoom input{flex:1;margin:0!important;padding:0!important;border:0!important;accent-color:#4f6bff;min-height:24px}
  .sf-prof-head{display:flex;align-items:center;gap:14px;margin-bottom:16px}
  .sf-prof-head h3{margin:0;font-size:20px;line-height:1.3}.sf-prof-head small{color:#6b7290}
  .avatar.sf-big{width:60px!important;height:60px!important;font-size:20px!important;margin:0!important;box-shadow:0 10px 24px -10px rgba(79,107,255,.7)}
  .sf-meta{display:grid;gap:8px;margin:14px 0 6px;padding:12px 14px;background:#f7f8fc;border-radius:12px;font-size:13px}
  .sf-meta div{display:flex;justify-content:space-between;gap:12px}.sf-meta span{color:#6b7290}
  .sf-meta b.ok{color:#139a82}.sf-meta b.warn{color:#b07d00}.sf-meta b.bad{color:#e0503f}
  .sf-sec{margin-top:16px;padding-top:14px;border-top:1px solid #eef0f6}
  .sf-sec h4{margin:0 0 4px;font-size:15px}
  .sf-warnbox{background:#fff7e0;color:#7a5a00;border-radius:12px;padding:10px 12px;font-size:13px;margin:8px 0}
  .sf-codebox{font-family:ui-monospace,Consolas,monospace;font-size:26px;font-weight:800;letter-spacing:3px;text-align:center;padding:18px 10px;border:2px dashed #4f6bff;border-radius:14px;background:#f5f7ff;color:#1c2240;margin:8px 0 10px;user-select:all;word-break:break-all}
  .sf-row{display:flex;gap:8px}.sf-row button{margin:0!important}
  .sf-check{display:flex!important;gap:8px;align-items:center;font-size:13px!important;color:#1c2240!important;margin:12px 0 4px!important;cursor:pointer}
  .sf-check input{width:18px!important;height:18px;margin:0!important}
  .sf-foot-actions{display:flex;gap:8px;margin-top:14px;padding-top:14px;border-top:1px solid #eef0f6}
  .sf-foot-actions button{margin:0!important}
  .sf-out{background:#fff0ee;color:#e0503f}.sf-out:hover{background:#ffe2dd}
  .sf-close{background:#f2f4fa;color:#1c2240}
  .sf-banner{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:80;background:#1c2240;color:#fff;border-radius:12px;padding:10px 12px 10px 16px;display:flex;gap:12px;align-items:center;font:600 13px Inter,system-ui,sans-serif;box-shadow:0 20px 40px -15px rgba(0,0,0,.5);max-width:92vw}
  .sf-banner button{border:0;background:#4f6bff;color:#fff;border-radius:8px;padding:7px 12px;font-weight:700;cursor:pointer}`;

  /* ---------- Header + sidebar ---------- */
  let ui = null, lastErr = null;
  function ensureUI() {
    if (ui) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const top = document.querySelector('.topright');
    if (top) top.innerHTML = '<button type="button" class="sf-st" id="sfSt" title="Trạng thái lưu dữ liệu"><i></i><span></span></button><span id="sfUserSlot"></span>';
    ui = { st: document.getElementById('sfSt'), slot: document.getElementById('sfUserSlot'), foot: document.querySelector('.sidebarfoot') };
    ui.st?.addEventListener('click', () => { if (!user) return authModal(); if (status === 'error' && lastErr) alert('Lỗi lưu dữ liệu:\n' + viErr(lastErr)); else pull() });
    renderUser();
  }
  function setStatus(s, err) { status = s; if (err) lastErr = err; renderStatus() }
  function renderStatus() {
    if (!ui?.st) return;
    ui.st.dataset.s = user ? status : 'idle';
    ui.st.querySelector('span').textContent = !user ? 'Chưa đăng nhập' : ({ saving: 'Đang lưu lên máy chủ…', error: 'Lỗi lưu – bấm để xem', offline: 'Mất mạng – sẽ lưu khi có mạng', synced: 'Đã lưu trên máy chủ' }[status] || 'Đã đăng nhập');
  }
  function renderUser() {
    if (!ui) return;
    renderStatus();
    if (ui.slot) {
      ui.slot.innerHTML = user
        ? `<button type="button" class="sf-avatar-btn" id="sfUserBtn" title="Hồ sơ của bạn" aria-label="Mở hồ sơ">${avatarHTML(user, 'small')}</button>`
        : `<button type="button" class="sf-login" id="sfLoginBtn">Đăng nhập</button>`;
      ui.slot.querySelector('#sfUserBtn')?.addEventListener('click', () => profileModal());
      ui.slot.querySelector('#sfLoginBtn')?.addEventListener('click', () => authModal());
    }
    if (ui.foot) {
      ui.foot.innerHTML = user
        ? `<button type="button" class="sf-foot-btn" id="sfFootBtn" title="Hồ sơ của bạn">${avatarHTML(user)}<span class="foottext">${esc(displayName(user))}<small>@${esc(username(user))}</small></span></button>`
        : `<button type="button" class="sf-foot-btn" id="sfFootBtn"><span class="avatar">?</span><span class="foottext">Khách<small>Bấm để đăng nhập</small></span></button>`;
      ui.foot.querySelector('#sfFootBtn').addEventListener('click', () => user ? profileModal() : authModal());
    }
  }
  function showLoading() {
    if (document.querySelector('.sf-loading')) return;
    const d = document.createElement('div'); d.className = 'sf-loading';
    d.innerHTML = '<div><span class="sf-spin"></span><span>Đang tải dữ liệu học từ máy chủ…</span></div>';
    document.body.appendChild(d);
  }
  const hideLoading = () => document.querySelector('.sf-loading')?.remove();

  /* ---------- Modal chung ---------- */
  function modal(html, { gate = false, locked = false } = {}) {
    document.querySelector('.sf-modal')?.remove();
    const m = document.createElement('div'); m.className = 'sf-modal' + (gate ? ' gate' : '');
    m.innerHTML = `<div class="sf-box" role="dialog" aria-modal="true">${html}</div>`;
    if (!gate && !locked) m.addEventListener('click', e => { if (e.target === m || e.target.dataset.close != null) m.remove() });
    document.body.appendChild(m); setTimeout(() => m.querySelector('input:not([disabled])')?.focus(), 60);
    m.querySelectorAll('[data-eye]').forEach(b => b.onclick = () => { const i = m.querySelector('#' + b.dataset.eye); i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Hiện' : 'Ẩn' });
    m.msg = (t, ok) => { const e = m.querySelector('.sf-msg'); if (e) { e.textContent = t; e.className = 'sf-msg ' + (ok ? 'ok' : 'err') } };
    return m;
  }
  const pwField = (id, ph, ac) => `<div class="sf-pw"><input type="password" id="${id}" placeholder="${ph}" autocomplete="${ac}" minlength="6" /><button type="button" data-eye="${id}">Hiện</button></div>`;

  /* ---------- Đăng nhập / Đăng ký ---------- */
  function authModal(tab = 'in') {
    const gate = CFG.REQUIRE_LOGIN && !user, up = tab === 'up';
    const m = modal(`<div class="sf-logo">✦</div><h3>${up ? 'Tạo tài khoản' : 'Đăng nhập StudyFlow'}</h3><p>${up ? 'Chỉ cần tên đăng nhập và mật khẩu.' : 'Dữ liệu học được lưu trên máy chủ – đăng nhập ở đâu cũng học tiếp được.'}</p>
      ${CFG.ALLOW_SIGNUP ? `<div class="sf-tabs"><button type="button" class="${up ? '' : 'on'}" data-tab="in">Đăng nhập</button><button type="button" class="${up ? 'on' : ''}" data-tab="up">Đăng ký</button></div>` : ''}
      <form id="sfF" novalidate>
        <label for="sfU">Tên đăng nhập</label><input id="sfU" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="vd: giabao" />
        ${up ? '<div class="sf-hint">3–30 ký tự: chữ thường không dấu, số, dấu . _ -</div><label for="sfN">Tên hiển thị (tùy chọn)</label><input id="sfN" placeholder="vd: Gia Bảo" maxlength="40" />' : ''}
        <label for="sfP">Mật khẩu</label>${pwField('sfP', up ? 'Tối thiểu 6 ký tự' : 'Mật khẩu', up ? 'new-password' : 'current-password')}
        ${up ? `<label for="sfP2">Nhập lại mật khẩu</label>${pwField('sfP2', 'Nhập lại mật khẩu', 'new-password')}` : ''}
        <button class="sf-p" id="sfGo">${up ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
      </form>
      ${!up ? '<button type="button" class="sf-link" id="sfForgot">Quên mật khẩu?</button>' : ''}
      ${gate ? '' : '<button class="sf-s" data-close>Để sau</button>'}
      <div class="sf-msg" aria-live="polite"></div>`, { gate });
    m.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => authModal(b.dataset.tab));
    m.querySelector('#sfForgot')?.addEventListener('click', () => forgotModal(m.querySelector('#sfU').value.trim().toLowerCase()));
    m.querySelector('#sfF').addEventListener('submit', async e => {
      e.preventDefault();
      const name = m.querySelector('#sfU').value.trim().toLowerCase(), pass = m.querySelector('#sfP').value;
      if (!USER_RE.test(name)) return m.msg('Tên đăng nhập 3–30 ký tự, chỉ gồm chữ thường không dấu, số, dấu . _ -');
      if (pass.length < 6) return m.msg('Mật khẩu tối thiểu 6 ký tự.');
      if (up && pass !== m.querySelector('#sfP2').value) return m.msg('Hai mật khẩu không khớp.');
      const btn = m.querySelector('#sfGo'); btn.disabled = true; m.msg(up ? 'Đang tạo tài khoản…' : 'Đang đăng nhập…', true);
      handlingAuth = true;
      try {
        if (up) {
          await signUp(name, pass, m.querySelector('#sfN').value.trim());
          try { stashCode(await createRecovery()) } catch (err) { console.warn(err) }
          await afterLogin();
        } else {
          await signIn(name, pass);
          await afterLogin();
        }
      } catch (err) { m.msg(viErr(err)); btn.disabled = false }
      finally { handlingAuth = false }
    });
  }
  async function afterLogin() {
    const { data } = await client.auth.getSession();
    showLoading();
    if (!(await onUser(data.session.user, true))) showStashedCode();   // nếu trang tải lại, mã sẽ hiện sau khi tải lại
  }
  // Giữ mã khôi phục qua lần tải lại trang (sessionStorage, tự xóa khi đóng tab)
  const stashCode = (code, intro) => sessionStorage.setItem('sfsync:code', JSON.stringify({ code, intro }));
  function showStashedCode() {
    const raw = sessionStorage.getItem('sfsync:code'); if (!raw || !user) return;
    sessionStorage.removeItem('sfsync:code');
    try { const { code, intro } = JSON.parse(raw); recoveryCodeModal(code, true, intro) } catch { }
  }

  /* ---------- Quên mật khẩu (mã khôi phục) ---------- */
  function forgotModal(prefill = '') {
    const gate = CFG.REQUIRE_LOGIN && !user;
    const m = modal(`<div class="sf-logo">🔑</div><h3>Quên mật khẩu</h3><p>Nhập <b>mã khôi phục</b> bạn đã lưu khi tạo tài khoản để đặt mật khẩu mới.</p>
      <form id="sfRF" novalidate>
        <label for="sfRU">Tên đăng nhập</label><input id="sfRU" autocapitalize="none" spellcheck="false" value="${esc(prefill)}" placeholder="vd: giabao" />
        <label for="sfRC">Mã khôi phục</label><input id="sfRC" class="code" placeholder="XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" />
        <label>Mật khẩu mới</label>${pwField('sfRP', 'Tối thiểu 6 ký tự', 'new-password')}
        <label>Nhập lại mật khẩu mới</label>${pwField('sfRP2', 'Nhập lại', 'new-password')}
        <button class="sf-p" id="sfRGo">Đặt lại mật khẩu</button>
      </form>
      <button type="button" class="sf-link" id="sfBack">← Quay lại đăng nhập</button>
      <div class="sf-hint" style="margin-top:8px">Không có mã khôi phục? Liên hệ quản trị viên để được đặt lại mật khẩu.</div>
      <div class="sf-msg" aria-live="polite"></div>`, { gate });
    m.querySelector('#sfBack').onclick = () => authModal('in');
    m.querySelector('#sfRF').addEventListener('submit', async e => {
      e.preventDefault();
      const name = m.querySelector('#sfRU').value.trim().toLowerCase(), code = normCode(m.querySelector('#sfRC').value);
      const p = m.querySelector('#sfRP').value;
      if (!USER_RE.test(name)) return m.msg('Tên đăng nhập không hợp lệ.');
      if (code.length < 12) return m.msg('Mã khôi phục gồm 12 ký tự (dạng XXXX-XXXX-XXXX).');
      if (p.length < 6) return m.msg('Mật khẩu mới tối thiểu 6 ký tự.');
      if (p !== m.querySelector('#sfRP2').value) return m.msg('Hai mật khẩu không khớp.');
      const btn = m.querySelector('#sfRGo'); btn.disabled = true; m.msg('Đang kiểm tra…', true);
      try {
        const { data, error } = await client.rpc('reset_password_with_code', { p_email: toEmail(name), p_code: code, p_new_password: p });
        if (error) throw error;
        if (data === 'locked') throw new Error('Nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.');
        if (data === 'weak_password') throw new Error('Mật khẩu mới tối thiểu 6 ký tự.');
        if (data !== 'ok') throw new Error('Tên đăng nhập hoặc mã khôi phục không đúng.');
        m.msg('✓ Đã đặt lại mật khẩu. Đang đăng nhập…', true);
        handlingAuth = true;
        await signIn(name, p);
        stashCode(await createRecovery(), 'Mã khôi phục cũ đã hết hiệu lực. Đây là mã mới của bạn:');   // mã cũ đã dùng → cấp mã mới
        await afterLogin();
      } catch (err) { m.msg(viErr(err)); btn.disabled = false }
      finally { handlingAuth = false }
    });
  }
  function recoveryCodeModal(code, mustConfirm, intro) {
    const m = modal(`<div class="sf-logo">🛟</div><h3>Mã khôi phục tài khoản</h3>
      <p>${esc(intro || 'Dùng mã này để đặt lại mật khẩu nếu bạn quên. Mã chỉ hiển thị MỘT lần.')}</p>
      <div class="sf-codebox" id="sfCode">${esc(code)}</div>
      <div class="sf-row"><button type="button" class="sf-s" id="sfCopy">📋 Sao chép</button><button type="button" class="sf-s" id="sfSave">⤓ Tải file .txt</button></div>
      <div class="sf-warnbox">⚠️ Hãy lưu mã ở nơi an toàn (chụp màn hình, ghi chú điện thoại…). Không có mã này thì chỉ quản trị viên mới đặt lại được mật khẩu.</div>
      ${mustConfirm ? '<label class="sf-check"><input type="checkbox" id="sfOk" /> Tôi đã lưu mã khôi phục</label>' : ''}
      <button type="button" class="sf-p" id="sfDone" ${mustConfirm ? 'disabled' : ''}>Tiếp tục học →</button>
      <div class="sf-msg"></div>`, { locked: mustConfirm });
    m.querySelector('#sfCopy').onclick = async () => { try { await navigator.clipboard.writeText(code); m.msg('✓ Đã sao chép', true) } catch { m.msg('Không sao chép được, hãy bôi đen mã để copy.') } };
    m.querySelector('#sfSave').onclick = () => {
      const txt = `StudyFlow – Mã khôi phục tài khoản\nTên đăng nhập: ${username(user)}\nMã khôi phục: ${code}\nTạo lúc: ${new Date().toLocaleString('vi-VN')}\n`;
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = `studyflow-ma-khoi-phuc-${username(user)}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    m.querySelector('#sfOk')?.addEventListener('change', e => m.querySelector('#sfDone').disabled = !e.target.checked);
    m.querySelector('#sfDone').onclick = () => m.remove();
  }

  /* ---------- Popup hồ sơ ---------- */
  async function profileModal(tab = 'info') {
    const n = J(META_DIRTY, []).length, dn = displayName(user);
    const m = modal(`
      <div class="sf-cover ${coverUrl(user) ? 'has' : ''}" id="sfCover" ${coverUrl(user) ? `style="background-image:url('${esc(coverUrl(user))}')"` : ''}>
        <button type="button" class="sf-cover-btn" id="sfCoverBtn" title="Đổi ảnh bìa">📷 <span>${coverUrl(user) ? 'Đổi ảnh bìa' : 'Thêm ảnh bìa'}</span></button>
        ${coverUrl(user) ? '<button type="button" class="sf-cover-del" id="sfCoverDel" title="Xóa ảnh bìa" aria-label="Xóa ảnh bìa">✕</button>' : ''}
      </div>
      <div class="sf-prof-head">
        <button type="button" class="sf-av-edit" id="sfAvBtn" title="Đổi ảnh đại diện" aria-label="Đổi ảnh đại diện">${avatarHTML(user, 'sf-big')}<span class="cam">📷</span></button>
        <div class="sf-prof-name"><h3>${esc(dn)}</h3><small>@${esc(username(user))}</small>${avatarUrl(user) ? '<button type="button" class="sf-link sf-av-del" id="sfAvDel">Xóa ảnh đại diện</button>' : ''}</div>
      </div>
      <input type="file" id="sfFileAv" accept="image/*" hidden /><input type="file" id="sfFileCv" accept="image/*" hidden />
      <div class="sf-tabs"><button type="button" class="${tab === 'info' ? 'on' : ''}" data-ptab="info">Hồ sơ</button><button type="button" class="${tab === 'sec' ? 'on' : ''}" data-ptab="sec">Bảo mật</button></div>
      ${tab === 'info' ? `
      <form id="sfNF">
        <label for="sfNN">Tên hiển thị</label><input id="sfNN" maxlength="40" value="${esc(dn)}" />
        <label>Tên đăng nhập</label><input value="${esc(username(user))}" disabled />
        <button class="sf-p" id="sfNGo">Lưu thay đổi</button>
      </form>
      <div class="sf-meta">
        <div><span>Ngày tạo</span><b>${fmtDate(user.created_at)}</b></div>
        <div><span>Đăng nhập gần nhất</span><b>${fmtDate(user.last_sign_in_at)}</b></div>
        <div><span>Dữ liệu học</span><b class="${status === 'error' ? 'bad' : n ? 'warn' : 'ok'}">${status === 'error' ? '✗ Lỗi lưu lên máy chủ' : n ? '⏳ ' + n + ' thay đổi đang lưu' : '✓ Đã lưu trên máy chủ'}</b></div>
      </div>
      <button type="button" class="sf-s" id="sfSyncNow">🔄 Tải lại dữ liệu từ máy chủ</button>` : `
      <h4 style="margin:0 0 8px">Đổi mật khẩu</h4>
      <form id="sfPF"><label>Mật khẩu hiện tại</label>${pwField('sfOld', 'Mật khẩu hiện tại', 'current-password')}
        <label>Mật khẩu mới</label>${pwField('sfNew', 'Tối thiểu 6 ký tự', 'new-password')}
        <label>Nhập lại mật khẩu mới</label>${pwField('sfNew2', 'Nhập lại', 'new-password')}
        <button class="sf-p" id="sfPGo">Đổi mật khẩu</button></form>
      <div class="sf-sec"><h4>Mã khôi phục</h4><p style="margin:0 0 6px" id="sfRecState">Đang kiểm tra…</p>
        <button type="button" class="sf-s" id="sfNewCode">🛟 Tạo mã khôi phục mới</button>
        <div class="sf-hint" style="margin-top:6px">Tạo mã mới sẽ làm mã cũ hết hiệu lực.</div></div>`}
      <div class="sf-msg" aria-live="polite"></div>
      <div class="sf-foot-actions"><button type="button" class="sf-out" id="sfOut">⎋ Đăng xuất</button><button type="button" class="sf-close" data-close>Đóng</button></div>`);
    m.querySelector('.sf-box').classList.add('sf-profile');
    m.querySelectorAll('[data-ptab]').forEach(b => b.onclick = () => profileModal(b.dataset.ptab));
    // Ảnh đại diện / ảnh bìa
    [['#sfFileAv', 'avatar', '#sfAvBtn'], ['#sfFileCv', 'cover', '#sfCoverBtn']].forEach(([id, kind, btn]) => {
      const inp = m.querySelector(id);
      inp.onchange = () => { const f = inp.files[0]; inp.value = ''; if (f) cropModal(f, kind, tab) };
      m.querySelector(btn).onclick = () => inp.click();
    });
    m.querySelector('#sfAvDel')?.addEventListener('click', async () => { if (!confirm('Xóa ảnh đại diện?')) return; try { await removePhoto('avatar'); profileModal(tab) } catch (err) { m.msg(viErr(err)) } });
    m.querySelector('#sfCoverDel')?.addEventListener('click', async () => { if (!confirm('Xóa ảnh bìa?')) return; try { await removePhoto('cover'); profileModal(tab) } catch (err) { m.msg(viErr(err)) } });
    m.querySelector('#sfOut').onclick = () => { m.remove(); logout() };
    m.querySelector('#sfSyncNow')?.addEventListener('click', async () => { m.msg('Đang tải…', true); const ch = await pull(); m.msg(status === 'error' ? viErr(lastErr) : ch ? '✓ Có dữ liệu mới – bấm "Cập nhật" ở đầu trang' : '✓ Dữ liệu đã mới nhất', status !== 'error') });
    m.querySelector('#sfNF')?.addEventListener('submit', async e => {
      e.preventDefault(); const v = m.querySelector('#sfNN').value.trim(); if (!v) return m.msg('Tên hiển thị không được để trống.');
      const btn = m.querySelector('#sfNGo'); btn.disabled = true;
      const { data, error } = await client.auth.updateUser({ data: { display_name: v } });
      btn.disabled = false;
      if (error) return m.msg(viErr(error));
      user = data.user || user; renderUser();
      m.querySelector('.sf-prof-head h3').textContent = v; if (!avatarUrl(user)) m.querySelector('.sf-prof-head .avatar').textContent = initials(v);
      m.msg('✓ Đã lưu', true);
    });
    m.querySelector('#sfPF')?.addEventListener('submit', async e => {
      e.preventDefault();
      const o = m.querySelector('#sfOld').value, nw = m.querySelector('#sfNew').value;
      if (nw.length < 6) return m.msg('Mật khẩu mới tối thiểu 6 ký tự.');
      if (nw !== m.querySelector('#sfNew2').value) return m.msg('Hai mật khẩu mới không khớp.');
      const btn = m.querySelector('#sfPGo'); btn.disabled = true; m.msg('Đang kiểm tra…', true);
      try {
        const chk = await client.auth.signInWithPassword({ email: user.email, password: o });
        if (chk.error) throw new Error('Mật khẩu hiện tại không đúng.');
        const { error } = await client.auth.updateUser({ password: nw }); if (error) throw error;
        m.querySelector('#sfPF').reset(); m.msg('✓ Đã đổi mật khẩu', true);
      } catch (err) { m.msg(viErr(err)) }
      btn.disabled = false;
    });
    if (tab === 'sec') {
      const has = await hasRecovery(), el = m.querySelector('#sfRecState');
      if (el) el.innerHTML = has === null ? '<span style="color:#e0503f">Máy chủ chưa cài chức năng mã khôi phục (admin chạy lại supabase.sql).</span>'
        : has ? '✓ Tài khoản đã có mã khôi phục.' : '<span style="color:#b07d00">⚠️ Chưa có mã khôi phục – nếu quên mật khẩu sẽ không tự lấy lại được.</span>';
      m.querySelector('#sfNewCode')?.addEventListener('click', async () => {
        if (has && !confirm('Tạo mã mới sẽ làm mã cũ hết hiệu lực. Tiếp tục?')) return;
        try { const c = await createRecovery(); recoveryCodeModal(c, true) } catch (err) { m.msg(viErr(err)) }
      });
    }
  }
  /* ---------- Ảnh đại diện & ảnh bìa ---------- */
  const BUCKET = 'profiles';
  const PHOTO = { avatar: { w: 400, h: 400, label: 'ảnh đại diện', round: true }, cover: { w: 1500, h: 500, label: 'ảnh bìa', round: false } };
  function loadImage(file) {
    return new Promise((res, rej) => {
      if (!/^image\//.test(file.type)) return rej(new Error('File không phải hình ảnh.'));
      if (file.size > 15 * 1024 * 1024) return rej(new Error('Ảnh quá lớn (tối đa 15 MB).'));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => res(img); img.onerror = () => rej(new Error('Không đọc được ảnh này (thử ảnh JPG/PNG khác).'));
      img.src = url;
    });
  }
  const toBlob = (canvas) => new Promise(res => canvas.toBlob(b => b && b.type === 'image/webp' ? res(b) : canvas.toBlob(res, 'image/jpeg', .88), 'image/webp', .86));
  async function uploadPhoto(kind, blob) {
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg', dir = user.id;
    const path = `${dir}/${kind}-${Date.now()}.${ext}`;
    const st = client.storage.from(BUCKET);
    const { error } = await st.upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
    if (error) throw error;
    const url = st.getPublicUrl(path).data.publicUrl;
    const old = (await st.list(dir)).data?.filter(f => f.name.startsWith(kind + '-') && `${dir}/${f.name}` !== path).map(f => `${dir}/${f.name}`) || [];
    const { data, error: e2 } = await client.auth.updateUser({ data: { [kind + '_url']: url } });
    if (e2) throw e2;
    if (old.length) st.remove(old);            // dọn ảnh cũ
    user = data.user || user; renderUser();
  }
  async function removePhoto(kind) {
    const st = client.storage.from(BUCKET), dir = user.id;
    const { data, error } = await client.auth.updateUser({ data: { [kind + '_url']: null } });
    if (error) throw error;
    const old = (await st.list(dir)).data?.filter(f => f.name.startsWith(kind + '-')).map(f => `${dir}/${f.name}`) || [];
    if (old.length) await st.remove(old);
    user = data.user || user; renderUser();
  }
  // Khung cắt ảnh: kéo để chọn vị trí, thanh trượt để phóng to
  async function cropModal(file, kind, backTab) {
    const P = PHOTO[kind]; let img;
    try { img = await loadImage(file) } catch (err) { alert(err.message); return }
    const m = modal(`<h3>Cắt ${P.label}</h3><p>Kéo ảnh để chọn vị trí, dùng thanh trượt để phóng to.</p>
      <div class="sf-crop ${P.round ? 'round' : 'wide'}" id="sfCrop"><canvas id="sfCv"></canvas><div class="mask"></div></div>
      <div class="sf-zoom"><span>－</span><input type="range" id="sfZoom" min="1" max="4" step="0.01" value="1" aria-label="Phóng to" /><span>＋</span></div>
      <div class="sf-row"><button type="button" class="sf-s" id="sfCropCancel">Hủy</button><button type="button" class="sf-p" id="sfCropOk">Lưu ${P.label}</button></div>
      <div class="sf-msg" aria-live="polite"></div>`, { locked: true });
    m.querySelector('.sf-box').classList.add('sf-cropbox');
    const box = m.querySelector('#sfCrop'), cv = m.querySelector('#sfCv'), ctx = cv.getContext('2d');
    const ratio = P.w / P.h; let W, H, zoom = 1, ox = 0, oy = 0;
    const base = () => Math.max(W / img.width, H / img.height);          // tỉ lệ để ảnh phủ kín khung
    const clamp = () => { const s = base() * zoom, iw = img.width * s, ih = img.height * s; ox = Math.min(0, Math.max(W - iw, ox)); oy = Math.min(0, Math.max(H - ih, oy)) };
    const draw = () => { clamp(); const s = base() * zoom; ctx.clearRect(0, 0, W, H); ctx.drawImage(img, ox, oy, img.width * s, img.height * s) };
    const layout = () => {
      W = Math.round(box.clientWidth); H = Math.round(W / ratio);
      const dpr = devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); box.style.height = H + 'px';
      const s = base(); ox = (W - img.width * s) / 2; oy = (H - img.height * s) / 2; draw();
    };
    requestAnimationFrame(layout);
    const zr = m.querySelector('#sfZoom');
    const setZoom = (z, cx = W / 2, cy = H / 2) => { const s0 = base() * zoom; zoom = Math.min(4, Math.max(1, z)); const s1 = base() * zoom; ox = cx - (cx - ox) * s1 / s0; oy = cy - (cy - oy) * s1 / s0; zr.value = zoom; draw() };
    zr.oninput = () => setZoom(+zr.value);
    box.addEventListener('wheel', e => { e.preventDefault(); const r = box.getBoundingClientRect(); setZoom(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top) }, { passive: false });
    const pts = new Map(); let lastDist = 0;
    box.addEventListener('pointerdown', e => { box.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }) });
    box.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) { ox += e.clientX - prev.x; oy += e.clientY - prev.y; draw() }
      else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (lastDist) { const r = box.getBoundingClientRect(); setZoom(zoom * d / lastDist, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top) } lastDist = d }
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) lastDist = 0 };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    m.querySelector('#sfCropCancel').onclick = () => profileModal(backTab);
    m.querySelector('#sfCropOk').onclick = async () => {
      const btn = m.querySelector('#sfCropOk'); btn.disabled = true; m.msg('Đang tải ảnh lên…', true);
      try {
        const out = document.createElement('canvas'); out.width = P.w; out.height = P.h;
        const k = P.w / W, s = base() * zoom, o = out.getContext('2d');
        o.imageSmoothingQuality = 'high';
        o.drawImage(img, ox * k, oy * k, img.width * s * k, img.height * s * k);
        await uploadPhoto(kind, await toBlob(out));
        profileModal(backTab);
      } catch (err) {
        m.msg(/bucket not found/i.test(err.message) ? 'Chưa có bucket "profiles". Admin cần chạy lại supabase.sql.' : /row-level security|unauthorized|403/i.test(err.message) ? 'Không có quyền tải ảnh lên. Admin cần chạy lại supabase.sql.' : viErr(err));
        btn.disabled = false;
      }
    };
  }

  function showBanner(text, btn, fn) {
    document.querySelector('.sf-banner')?.remove();
    const b = document.createElement('div'); b.className = 'sf-banner'; b.innerHTML = `<span>${esc(text)}</span><button type="button">${esc(btn)}</button>`;
    b.querySelector('button').onclick = () => { b.remove(); fn() }; document.body.appendChild(b);
  }

  /* ---------- Khởi động ---------- */
  async function start() {
    if (!enabled) return;
    if (!window.supabase?.createClient) { console.warn('[sync] Không tải được thư viện Supabase'); return }
    client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    ensureUI();
    const { data } = await client.auth.getSession();
    if (data.session) showLoading();
    if (!(await onUser(data.session?.user || null, true))) showStashedCode();
    client.auth.onAuthStateChange((ev, session) => {
      const u = session?.user || null;
      if ((ev === 'USER_UPDATED' || ev === 'TOKEN_REFRESHED') && u) { user = u; renderUser() }
      if (ev === 'SIGNED_OUT' && !handlingAuth) { user = null; renderUser(); if (CFG.REQUIRE_LOGIN) authModal() }
    });
    addEventListener('online', () => { if (user) { setStatus('saving'); flush() } });
    addEventListener('offline', () => user && setStatus('offline'));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
      else if (user && Date.now() - lastPull > 30000) pull();
    });
    setInterval(() => { if (user && document.visibilityState === 'visible' && Date.now() - lastPull > 120000) pull() }, 30000);
  }
  window.StudyFlowSync = { flush, pull, logout, get user() { return user } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
