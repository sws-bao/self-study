/* =========================================================================
   StudyFlow Speech – đọc to tiếng Nhật / tiếng Anh bằng giọng có sẵn của trình duyệt
   -------------------------------------------------------------------------
   • Không cần file âm thanh, không sửa app.js: tự gắn nút 🔊 sau mỗi lần trang vẽ lại.
   • Khóa N5–N2 đọc tiếng Nhật (ja-JP), khóa TOEIC đọc tiếng Anh (en-US).
   • Nút 🔊 có ở: bảng trong bài học (từ vựng, ví dụ, Kanji…), đoạn văn, danh sách từ,
     flashcard, câu hỏi trắc nghiệm. Kịch bản hội thoại (男：/女：…) có nút ▶ phát cả bài.
   • Cài đặt (lưu trên máy): tốc độ, giọng đọc, tự đọc khi lật flashcard.
   ========================================================================= */
(function () {
  const synth = window.speechSynthesis;
  const SKEY = 'sfspeech:settings';
  const S = Object.assign({ rate: 1, auto: true, voice: { ja: '', en: '' } }, (() => { try { return JSON.parse(localStorage.getItem(SKEY)) || {} } catch { return {} } })());
  const saveS = () => { try { Storage.prototype.setItem.call(localStorage, SKEY, JSON.stringify(S)) } catch { } };
  const supported = !!(synth && window.SpeechSynthesisUtterance);

  /* ---------- Ngôn ngữ & trích văn bản cần đọc ---------- */
  const lang = () => document.body.dataset.theme === 'us' ? 'en' : 'ja';
  const JP = /[\u3040-\u30ff\u3400-\u9fff々〆ヶ]/;
  const VN = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
  function jpText(t) {
    t = String(t || '')
      .replace(/([\u3400-\u9fff々])[（(]([\u3040-\u309f・]+)[)）]/g, '$1')   // 国際(こくさい) → 国際
      .replace(/_{2,}|＿+/g, '、');                                            // chỗ trống __
    const segs = t.match(/[\u3000-\u30ff\u3400-\u9fff\uff01-\uff9f々〆ヶ〜～ー0-9０-９]+/g) || [];
    return segs.filter(s => JP.test(s)).join('、').replace(/、+/g, '、').replace(/^、|、$/g, '').trim();
  }
  function enText(t) {
    const parts = String(t || '').split(/→|\n|・|;|\|/).map(s => s.trim()).filter(s => /[A-Za-z]{2,}/.test(s) && !VN.test(s));
    return parts.join('. ').replace(/_{2,}/g, ' blank ').trim();
  }
  const extract = t => lang() === 'en' ? enText(t) : jpText(t);

  /* ---------- Giọng đọc ---------- */
  let voices = [];
  const loadVoices = () => { voices = supported ? synth.getVoices() : [] };
  if (supported) { loadVoices(); synth.addEventListener?.('voiceschanged', loadVoices) }
  const langVoices = l => voices.filter(v => v.lang.replace('_', '-').toLowerCase().startsWith(l));
  const rank = v => (/natural|online|neural/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 3 : 0) + (/nanami|kyoko|o-ren|aria|jenny|samantha/i.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
  function pickVoice(l, alt = false) {
    const list = langVoices(l).sort((a, b) => rank(b) - rank(a));
    if (!list.length) return null;
    const chosen = list.find(v => v.name === S.voice[l]) || list[0];
    if (!alt) return chosen;
    return list.find(v => v !== chosen) || chosen;       // giọng thứ 2 cho vai còn lại trong hội thoại
  }

  /* ---------- Phát ---------- */
  let current = null;
  function stop() { if (supported) synth.cancel(); document.querySelectorAll('.sp-btn.on,.sp-play.on').forEach(b => b.classList.remove('on')); current = null }
  function chunks(text) {                                  // tránh lỗi Chrome dừng khi câu quá dài
    return String(text).split(/(?<=[。！？!?.])\s*/).reduce((a, s) => { if (a.length && (a[a.length - 1] + s).length < 160) a[a.length - 1] += s; else if (s.trim()) a.push(s); return a }, []);
  }
  function speak(items, btn) {
    if (!supported) return note('Trình duyệt này không hỗ trợ đọc văn bản. Hãy dùng Chrome, Edge hoặc Safari bản mới.');
    const l = lang(); loadVoices();
    if (!langVoices(l).length && voices.length) return note(l === 'ja'
      ? 'Máy chưa có giọng tiếng Nhật. Windows: Cài đặt › Thời gian & ngôn ngữ › Giọng nói › Thêm giọng › 日本語. iPhone: Cài đặt › Trợ năng › Nội dung được đọc › Giọng nói › Tiếng Nhật.'
      : 'Máy chưa có giọng tiếng Anh. Hãy thêm giọng English trong cài đặt giọng nói của hệ điều hành.');
    if (btn && btn.classList.contains('on')) return stop();
    stop();
    const token = {}; current = token;
    btn?.classList.add('on');
    const queue = [];
    for (const it of items) for (const c of chunks(it.text)) queue.push({ text: c, alt: it.alt });
    const next = () => {
      if (current !== token) return;
      const it = queue.shift();
      if (!it) { btn?.classList.remove('on'); current = null; return }
      const u = new SpeechSynthesisUtterance(it.text);
      u.lang = l === 'ja' ? 'ja-JP' : 'en-US';
      const v = pickVoice(l, it.alt); if (v) u.voice = v;
      u.rate = S.rate; u.pitch = it.alt && v === pickVoice(l) ? 1.25 : 1;
      u.onend = next; u.onerror = next;
      synth.speak(u);
    };
    next();
  }
  window.StudyFlowSpeech = { speak: (text) => speak([{ text: extract(text) }]), stop };

  /* ---------- Gắn nút 🔊 ---------- */
  const TARGETS = ['.xt td', '.para', '.kv .k', '.kv .v', '.vterm', '.vf', '.face .term', '.backfields > div', '.question', '.qtext', '.reveal'];
  const mkBtn = (text, title = 'Nghe') => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sp-btn'; b.dataset.say = text; b.title = title; b.setAttribute('aria-label', title + ': ' + text);
    b.innerHTML = '<span aria-hidden="true">🔊</span>';
    return b;
  };
  const DIALOG = /^\s*([^\s：:]{1,6})[：:]/;
  function decorate() {
    const root = document.getElementById('content'); if (!root) return;
    const lessonCtx = !!root.querySelector('.lessoncontent,.vlist,.flashwrap,.mcq,.quizpanel,.sheetpanel');
    if (!lessonCtx) return;
    root.querySelectorAll(TARGETS.join(',')).forEach(el => {
      if (el.dataset.sp) return; el.dataset.sp = '1';
      if (el.querySelector('input,select,textarea,button') || el.closest('button,.optbtn,thead')) return;
      const raw = el.textContent || '';
      // Hội thoại: nhiều dòng bắt đầu bằng 男：/女：/A： …
      const lines = raw.split('\n').filter(s => s.trim());
      if (lines.length >= 2 && lines.filter(s => DIALOG.test(s)).length >= 2 && extract(raw)) {
        const roles = []; const items = lines.map(s => {
          const m = s.match(DIALOG); const who = m ? m[1] : roles[roles.length - 1];
          if (who && !roles.includes(who)) roles.push(who);
          return { text: extract(m ? s.slice(m[0].length) : s), alt: roles.indexOf(who) % 2 === 1 };
        }).filter(x => x.text);
        const p = document.createElement('button'); p.type = 'button'; p.className = 'sp-play'; p.innerHTML = '▶ Phát hội thoại';
        p._items = items; el.prepend(p); return;
      }
      if (el.matches('.xt td') && /nghĩa|meaning|dịch|loại|romaji|^#$|ngày|buổi|đã thuộc|kết quả|giải thích|hán việt/i.test(el.dataset.label || '')) return;
      if (el.matches('.vf') && /nghĩa|dịch|romaji|hán việt|loại/i.test(el.querySelector('span')?.textContent || '')) return;
      const say = extract(raw);
      if (!say || say.length > 400) return;
      if (lang() === 'en' && el.matches('.xt td') && say.length < 3) return;
      el.classList.add('sp-host'); el.appendChild(mkBtn(say));
    });
    // Tự đọc mặt trước flashcard khi chuyển thẻ
    const front = root.querySelector('.flash .face.front .term');
    if (front && S.auto && front.dataset.auto !== front.textContent) {
      front.dataset.auto = front.textContent;
      const t = extract(front.textContent); if (t && !root.querySelector('.flash.flipped')) setTimeout(() => speak([{ text: t }]), 250);
    }
    settingsPill();
  }

  /* ---------- Cài đặt (nút trong banner) ---------- */
  function settingsPill() {
    const ban = document.querySelector('#content .cbanner .cbtext'); if (!ban || ban.querySelector('.sp-set')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sp-set';
    b.innerHTML = `🔊 Âm thanh · ${S.rate}x`; ban.appendChild(b);
  }
  function settingsPanel(anchor) {
    document.querySelector('.sp-panel')?.remove();
    loadVoices(); const l = lang(), list = langVoices(l).sort((a, b) => rank(b) - rank(a)), cur = pickVoice(l);
    const p = document.createElement('div'); p.className = 'sp-panel'; p.setAttribute('role', 'dialog');
    p.innerHTML = `<b>🔊 Cài đặt âm thanh (${l === 'ja' ? 'tiếng Nhật' : 'tiếng Anh'})</b>
      <label>Tốc độ</label><div class="sp-rates">${[0.6, 0.8, 1, 1.2].map(r => `<button type="button" data-rate="${r}" class="${S.rate == r ? 'on' : ''}">${r}x</button>`).join('')}</div>
      <label>Giọng đọc</label>${list.length ? `<select id="spVoice">${list.map(v => `<option ${v === cur ? 'selected' : ''}>${v.name}</option>`).join('')}</select>` : '<p class="sp-warn">Máy chưa có giọng cho ngôn ngữ này.</p>'}
      <label class="sp-chk"><input type="checkbox" id="spAuto" ${S.auto ? 'checked' : ''}/> Tự đọc khi chuyển flashcard</label>
      <button type="button" class="sp-test" data-test="1">▶ Nghe thử</button>`;
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect();
    p.style.top = Math.min(innerHeight - p.offsetHeight - 12, r.bottom + 8) + 'px';
    p.style.left = Math.max(12, Math.min(innerWidth - p.offsetWidth - 12, r.left)) + 'px';
    p.addEventListener('change', e => {
      if (e.target.id === 'spVoice') { S.voice[l] = e.target.value; saveS() }
      if (e.target.id === 'spAuto') { S.auto = e.target.checked; saveS() }
    });
  }

  /* ---------- Sự kiện (capture để không kích hoạt lật thẻ / chọn đáp án) ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('.sp-btn,.sp-play,.sp-set,.sp-panel [data-rate],.sp-panel [data-test]');
    if (!b) { if (!e.target.closest('.sp-panel')) document.querySelector('.sp-panel')?.remove(); return }
    e.stopPropagation(); e.preventDefault();
    if (b.classList.contains('sp-btn')) speak([{ text: b.dataset.say }], b);
    else if (b.classList.contains('sp-play')) speak(b._items, b);
    else if (b.classList.contains('sp-set')) document.querySelector('.sp-panel') ? document.querySelector('.sp-panel').remove() : settingsPanel(b);
    else if (b.dataset.rate) {
      S.rate = +b.dataset.rate; saveS();
      b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      document.querySelectorAll('.sp-set').forEach(x => x.innerHTML = `🔊 Âm thanh · ${S.rate}x`);
    } else if (b.dataset.test) speak([{ text: lang() === 'ja' ? 'こんにちは。今日も一緒に日本語を勉強しましょう。' : "Hello! Let's practice English for the TOEIC test today." }], b);
  }, true);
  ['pointerdown', 'pointerup'].forEach(ev => document.addEventListener(ev, e => { if (e.target.closest('.sp-btn,.sp-play')) e.stopPropagation() }, true));
  // Lật flashcard sang mặt sau → đọc nghĩa? Không: chỉ đọc tiếng Nhật/Anh ở mặt trước. Rời trang → dừng.
  addEventListener('pagehide', stop);

  /* ---------- CSS ---------- */
  const css = `
  .sp-host{position:relative}
  .sp-btn{display:inline-grid;place-items:center;vertical-align:middle;margin-left:6px;width:26px;height:26px;padding:0;border:0;border-radius:50%;
    background:var(--soft,#eef1ff);color:var(--primary,#4f6bff);font-size:12px;line-height:1;cursor:pointer;flex-shrink:0;transition:transform .2s,background .2s;opacity:.85}
  .sp-btn:hover{opacity:1;transform:scale(1.12)}
  .sp-btn.on{background:var(--primary,#4f6bff);color:#fff;opacity:1;animation:sppulse 1s infinite}
  @keyframes sppulse{0%{box-shadow:0 0 0 0 rgba(79,107,255,.5)}100%{box-shadow:0 0 0 8px rgba(79,107,255,0)}}
  .face .sp-btn{width:38px;height:38px;font-size:17px;margin-left:10px}
  .question .sp-btn{width:32px;height:32px;font-size:14px}
  .sp-play{display:inline-flex;align-items:center;gap:6px;margin:0 0 8px;padding:7px 14px;border:0;border-radius:999px;background:var(--primary,#4f6bff);color:#fff;font-weight:700;cursor:pointer}
  .sp-play.on{background:#e0503f}
  .sp-play.on::after{content:" (bấm để dừng)";font-weight:500}
  .sp-set{margin-top:10px;border:1px solid var(--line,#e3e6f0);background:#fff;color:var(--text,#1c2240);border-radius:999px;padding:6px 12px;font-weight:700;font-size:12.5px;cursor:pointer;position:relative;z-index:2}
  .sp-panel{position:fixed;z-index:90;width:min(300px,calc(100vw - 24px));background:#fff;color:#1c2240;border:1px solid #e3e6f0;border-radius:16px;padding:16px;
    box-shadow:0 24px 60px -20px rgba(28,34,64,.45);font:13.5px/1.5 Inter,system-ui,sans-serif;display:grid;gap:6px}
  .sp-panel label{font-size:12px;font-weight:700;color:#6b7290;margin-top:6px}
  .sp-rates{display:flex;gap:6px}.sp-rates button{flex:1;border:1px solid #e3e6f0;background:#fff;border-radius:10px;padding:7px 0;font-weight:700;cursor:pointer}
  .sp-rates button.on{background:#4f6bff;color:#fff;border-color:#4f6bff}
  .sp-panel select{border:1px solid #e3e6f0;border-radius:10px;padding:8px;font:inherit;max-width:100%}
  .sp-chk{display:flex!important;gap:8px;align-items:center;color:#1c2240!important;font-weight:600!important}
  .sp-test{border:0;background:#eef1ff;color:#4f6bff;border-radius:10px;padding:9px;font-weight:700;cursor:pointer;margin-top:6px}
  .sp-test.on{background:#4f6bff;color:#fff}
  .sp-warn{margin:0;color:#b07d00;font-size:12.5px}
  .sp-note{position:fixed;left:50%;bottom:calc(var(--tabbar,0px) + 24px);transform:translateX(-50%);z-index:95;max-width:min(520px,92vw);background:#1c2240;color:#fff;
    border-radius:12px;padding:12px 16px;font:600 13px/1.5 Inter,system-ui,sans-serif;box-shadow:0 20px 40px -15px rgba(0,0,0,.5)}
  @media(max-width:640px){.xt td .sp-btn{width:30px;height:30px}.sp-note{bottom:calc(84px + env(safe-area-inset-bottom,0px))}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  function note(msg) {
    document.querySelector('.sp-note')?.remove();
    const n = document.createElement('div'); n.className = 'sp-note'; n.textContent = msg; document.body.appendChild(n);
    setTimeout(() => n.remove(), 7000);
  }

  /* ---------- Theo dõi thay đổi nội dung ---------- */
  let raf = 0;
  const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(decorate) };
  const start = () => {
    const c = document.getElementById('content'); if (!c) return;
    new MutationObserver(m => { if (m.some(x => x.addedNodes.length)) run() }).observe(c, { childList: true, subtree: true });
    run();
  };
  // Đổi trang / bài → dừng đọc
  document.addEventListener('click', e => { if (e.target.closest('.nav,.tab,.courseNav,[data-lesson],#prevBtn,#nextBtn,[data-goto]')) stop() });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
