/* =========================================================================
   StudyFlow – ứng dụng tự học từ dữ liệu Excel (data/data.js)
   ========================================================================= */
const ORDER = ['N5', 'N4', 'N3', 'N2', 'TOEIC'];
const VIEWS = { home: 'Tổng quan', lessons: 'Bài học', vocab: 'Từ vựng', flashcards: 'Flashcards', quiz: 'Luyện tập', tracker: 'Theo dõi', guide: 'Lộ trình', notes: 'Ghi chú' };
const state = { course: null, view: 'home', lesson: 0, search: '', listOpen: false,
  deck: 0, scope: 'all', flash: 0, flipped: false, order: null,
  quizTab: 'lesson', quiz: null, vSearch: '', vLesson: '', vStatus: 'all', vLimit: 60, sheet: 0 };
let courses = {}, ids = [];

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isSmall = () => matchMedia('(max-width: 900px)').matches;
const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.。]$/, '');
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]] } return a };
const colN = c => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const fmt = (v, label = '') => /^\d{5}$/.test(String(v)) && +v > 30000 && +v < 70000 && /ngày|date/i.test(label) ? new Date(Date.UTC(1899, 11, 30) + v * 864e5).toLocaleDateString('vi-VN') : v;
const today = () => new Date().toISOString().slice(0, 10);

/* ===================== Lưu trữ (localStorage) ===================== */
const KEY = (k, id) => `studyflow:${k}:${id}`;
const cache = {};
function store(kind, id = state.course, fallback = {}) {
  const k = KEY(kind, id);
  if (!(k in cache)) { try { cache[k] = JSON.parse(localStorage.getItem(k)) ?? fallback } catch { cache[k] = fallback } }
  return cache[k];
}
function save(kind, id = state.course) {
  const k = KEY(kind, id);
  try { localStorage.setItem(k, JSON.stringify(cache[k])) } catch (e) { toast('Không lưu được: bộ nhớ trình duyệt đã đầy') }
  const days = store('days', 'all', []); if (!days.includes(today())) { days.push(today()); localStorage.setItem(KEY('days', 'all'), JSON.stringify(days)) }
}
const done = (id = state.course) => store('done', id);
const answers = (id = state.course) => store('in', id);       // { "B01!H40": "A" }
const learned = (id = state.course) => store('learned', id);  // { "あい": true }

/* ===================== Dữ liệu ===================== */
const course = () => courses[state.course];
const lessonAt = i => course().lessons[i];
const lessonIndex = (c, id) => courses[c].lessons.findIndex(l => l.id === id);
const nextLesson = id => { const c = courses[id], d = done(id); return Math.max(0, c.lessons.findIndex(l => !d[l.id])) };
const percent = id => Math.round(Object.values(done(id)).filter(Boolean).length / (courses[id].lessons.length || 1) * 100);
const theme = () => state.view === 'home' ? 'home' : (state.course === 'TOEIC' ? 'us' : 'jp');

function isCorrect(given, ans) {
  if (given == null || given === '') return null;
  const alts = String(ans).split(/\s*[\/|;]\s*/).map(norm);
  return alts.includes(norm(given)) || norm(given) === norm(ans);
}
function lessonScore(cid, l) {
  const a = answers(cid); let total = 0, answered = 0, correct = 0;
  for (const [ref, inp] of Object.entries(l.inputs || {})) {
    if (!('a' in inp)) continue; total++;
    const v = a[l.id + '!' + ref]; if (v == null || v === '') continue;
    answered++; if (isCorrect(v, inp.a)) correct++;
  }
  return { total, answered, correct };
}
function courseScore(cid) {
  return courses[cid].lessons.reduce((s, l) => { const x = lessonScore(cid, l); s.total += x.total; s.answered += x.answered; s.correct += x.correct; return s }, { total: 0, answered: 0, correct: 0 });
}

/* ----- Bộ từ vựng từ sheet "Từ vựng…" / "Kanji…" ----- */
const deckCache = {};
function decks(cid = state.course) {
  if (deckCache[cid]) return deckCache[cid];
  const c = courses[cid], prefix = c.lessons[0]?.id[0] || 'B';
  return deckCache[cid] = c.sheets.filter(s => s.kind === 'vocab').map(s => {
    const head = s.rows[0]?.c || {}, cols = Object.keys(head);
    const H = k => cols.find(x => new RegExp(k, 'i').test(head[x]));
    const meta = x => /^#$|buổi|^ngày|nguồn|đã thuộc|^stt/i.test(String(head[x]).trim());
    const content = cols.filter(x => !meta(x));
    const front = (/kanji/i.test(s.name) ? H('^kanji') : H('kana|từ|word|vocab')) || content[0];
    const meaning = H('nghĩa|meaning') || content[content.length - 1];
    const lessonCol = H('buổi|^ngày');
    const items = s.rows.slice(1).filter(r => r.c[front]).map(r => {
      let les = lessonCol ? String(r.c[lessonCol] || '').trim() : '';
      if (/^\d+$/.test(les)) les = prefix + les.padStart(2, '0');
      return { term: r.c[front], meaning: r.c[meaning] || '', lesson: les,
        fields: content.filter(x => x !== front && r.c[x]).map(x => [head[x], r.c[x]]) };
    });
    return { name: s.name, frontLabel: head[front], meaningLabel: head[meaning], items };
  });
}
const allTerms = cid => decks(cid).reduce((n, d) => n + d.items.length, 0);
const learnedCount = cid => { const L = learned(cid); return decks(cid).reduce((n, d) => n + d.items.filter(i => L[i.term]).length, 0) };

/* ===================== Phân tích nội dung sheet thành khối ===================== */
const isHeading = t => /^\p{Extended_Pictographic}|^[①-⑳■▶●◆★✏✍📝]/u.test(t.trim()) || (t === t.toUpperCase() && /[A-ZÀ-Ỹ]/.test(t) && t.length > 6 && t.length < 110);
function parseBlocks(rows, inputs, mode) {
  const out = []; const hasIn = r => Object.keys(inputs || {}).some(k => k.replace(/[A-Z]+/, '') == r.n);
  const cellsOf = r => Object.keys(r.c).length + Object.keys(inputs || {}).filter(k => k.replace(/[A-Z]+/, '') == r.n).length;
  for (let i = 0; i < rows.length;) {
    const r = rows[i], vals = Object.values(r.c), n = cellsOf(r);
    if (n === 0) { i++; continue }
    if (n === 1 && vals.length === 1) {
      const t = String(vals[0]);
      out.push({ type: isHeading(t) ? 'heading' : 'para', text: t }); i++; continue;
    }
    const next = rows[i + 1];
    const startsTable = vals.length >= 2 && ((next && next.n === r.n + 1 && cellsOf(next) >= 1 && !(cellsOf(next) === 1 && isHeading(String(Object.values(next.c)[0] || ''))))
      || (mode === 'tracker' && vals.length >= 3));
    if (startsTable && !hasIn(r)) {
      const body = []; let j = i + 1;
      while (j < rows.length && rows[j].n === rows[j - 1].n + 1) {
        const rv = Object.values(rows[j].c);
        if (cellsOf(rows[j]) === 1 && rv.length === 1 && (isHeading(String(rv[0])) || String(rv[0]).length > 80)) break;
        body.push(rows[j]); j++;
      }
      out.push({ type: 'table', head: r, body }); i = j; continue;
    }
    out.push({ type: 'kv', row: r }); i++;
  }
  return out;
}

/* ===================== Render khối ===================== */
let CTX = null; // { cid, scope: lessonId | sheetName, inputs, mode }
function inputHTML(ref, inp) {
  const key = CTX.scope + '!' + ref, v = answers(CTX.cid)[key] ?? '';
  const ok = 'a' in inp ? isCorrect(v, inp.a) : null;
  const cls = ok === null ? '' : ok ? 'ok' : 'bad';
  const fb = ok === null ? '' : ok ? '<span class="fb ok">✓</span>' : `<span class="fb bad">✗ <small>Đáp án: ${esc(inp.a)}</small></span>`;
  if (inp.o) return `<span class="xin ${cls}"><select data-in="${esc(key)}" aria-label="Chọn đáp án"><option value="">— Chọn —</option>${inp.o.map(o => `<option ${o == v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>${fb}</span>`;
  return `<span class="xin ${cls}"><input data-in="${esc(key)}" value="${esc(v)}" placeholder="${'a' in inp ? 'Nhập đáp án…' : 'Nhập…'}" autocomplete="off" autocapitalize="off" spellcheck="false" />${fb}</span>`;
}
function learnBtn(term) { const on = !!learned(CTX.cid)[term]; return `<button type="button" class="learn ${on ? 'on' : ''}" data-learn="${esc(term)}">${on ? '✓ Đã thuộc' : 'Chưa thuộc'}</button>` }

function tableHTML(b, bi) {
  const inputs = CTX.inputs || {};
  const inRow = n => Object.entries(inputs).filter(([k]) => k.replace(/[A-Z]+/, '') == n);
  let cols = [...new Set([...Object.keys(b.head.c), ...b.body.flatMap(r => [...Object.keys(r.c), ...inRow(r.n).map(([k]) => k.replace(/\d+/, ''))])])].sort((a, c) => colN(a) - colN(c));
  const head = b.head.c, H = c => String(head[c] ?? '');
  const inputCols = new Set(b.body.flatMap(r => inRow(r.n).map(([k]) => k.replace(/\d+/, ''))));
  const learnCol = cols.find(c => /đã thuộc/i.test(H(c)));
  const termCol = cols.find(c => /kana|^từ|word|kanji/i.test(H(c)) && c !== learnCol);
  const tracker = CTX.mode === 'tracker';
  cols = cols.filter(c => c === learnCol || inputCols.has(c) || tracker || b.body.some(r => r.c[c]) || !head[c] && false || b.body.length === 0);
  const revealCol = c => /đáp án|giải thích|kết quả|explain|answer/i.test(H(c)) && !inputCols.has(c);
  const rowAnswered = r => inRow(r.n).some(([k, inp]) => 'a' in inp && (answers(CTX.cid)[CTX.scope + '!' + k] ?? '') !== '');

  // --- Dạng thẻ trắc nghiệm A/B/C/D ---
  const letterCols = {}; cols.forEach(c => { const m = H(c).trim().match(/^\(?([A-H])[.)]?$/); if (m) letterCols[m[1]] = c });
  const isMCQ = b.body.length && b.body.every(r => { const ins = inRow(r.n); return ins.length === 1 && ins[0][1].o && ins[0][1].o.every(o => /^[A-H]$/.test(o)) }) && Object.keys(letterCols).length >= 2;
  if (isMCQ) {
    const numCol = cols.find(c => /^#|^stt|^câu$/i.test(H(c).trim()));
    return `<div class="mcq" data-block="${bi}">${b.body.map((r, qi) => {
      const [[ref, inp]] = inRow(r.n), key = CTX.scope + '!' + ref, v = answers(CTX.cid)[key] ?? '', ok = isCorrect(v, inp.a ?? '');
      const qText = cols.filter(c => !Object.values(letterCols).includes(c) && c !== numCol && !inputCols.has(c) && !revealCol(c) && r.c[c]).map(c => esc(r.c[c])).join('<br>');
      const reveal = cols.filter(c => revealCol(c) && r.c[c]).map(c => `<div class="reveal"><b>${esc(H(c))}:</b> ${esc(r.c[c])}</div>`).join('');
      return `<div class="qcard ${v ? (ok === null ? 'picked' : ok ? 'ok' : 'bad') : ''}"><div class="qnum">Câu ${esc(r.c[numCol] || qi + 1)}</div><div class="qtext">${qText || '&nbsp;'}</div>
        <div class="qopts">${inp.o.map(L => { const st = v === L ? ('a' in inp ? (isCorrect(L, inp.a) ? 'ok' : 'bad') : 'picked') : (v && 'a' in inp && isCorrect(L, inp.a) ? 'ok' : ''); return `<button type="button" class="optbtn ${st}" data-pick="${esc(key)}" data-val="${esc(L)}" ${v && 'a' in inp ? 'disabled' : ''}><b>${L}</b><span>${esc(r.c[letterCols[L]] ?? '')}</span></button>` }).join('')}</div>
        ${v && 'a' in inp ? `<div class="qfb ${ok ? 'ok' : 'bad'}">${ok ? '✓ Chính xác!' : '✗ Chưa đúng — đáp án: <b>' + esc(inp.a) + '</b>'}</div>${reveal}` : ''}</div>`;
    }).join('')}</div>`;
  }

  // --- Bảng thường (có thể chứa ô chọn / ô nhập) ---
  const userRows = tracker ? (store('rows')[CTX.scope + '@' + b.head.n] || []) : [];
  const lessonLink = r => { const t = String(Object.values(r.c)[0] ?? '').trim(); const m = t.match(/^([BD]\d{2,3})\b/); return m && lessonIndex(CTX.cid, m[1]) >= 0 ? m[1] : null };
  const cell = (r, c) => {
    const ref = c + r.n, inp = inputs[ref];
    if (inp) return inputHTML(ref, inp);
    if (c === learnCol && termCol && r.c[termCol]) return learnBtn(r.c[termCol]);
    if (tracker) {
      const lid = lessonLink(r);
      if (lid && /quiz|điểm/i.test(H(c))) { const s = lessonScore(CTX.cid, lessonAt(lessonIndex(CTX.cid, lid))); return s.total ? `<b>${s.correct}/${s.total}</b>` : '—' }
      if (lid && /tiến độ|hoàn thành|xong/i.test(H(c))) return done(CTX.cid)[lid] ? '<span class="fb ok">✓ Xong</span>' : '<span class="muted">Chưa</span>';
      if (!r.c[c] && c !== cols[0]) { const key = CTX.scope + '!' + ref, v = answers(CTX.cid)[key] ?? ''; return `<input class="tin" data-in="${esc(key)}" value="${esc(v)}" placeholder="…" />` }
    }
    const v = r.c[c] ?? '';
    return revealCol(c) && inRow(r.n).some(([, i]) => 'a' in i) && !rowAnswered(r) ? '<span class="hidden-ans">Trả lời để xem</span>' : esc(fmt(v, H(c)));
  };
  const openCol = CTX.mode === 'guide' && /ngày|buổi|bài/i.test(H(cols[0]));
  return `<div class="tablewrap" data-block="${bi}"><table class="xt ${tracker ? 'tracker' : ''}"><thead><tr>${cols.map(c => `<th>${esc(H(c))}</th>`).join('')}${openCol || tracker ? '<th></th>' : ''}</tr></thead><tbody>
    ${b.body.map(r => { const ans = rowAnswered(r); const first = String(r.c[cols[0]] ?? '').trim(); const li = openCol && /^\d+$/.test(first) && course().lessons[+first - 1];
      return `<tr class="${ans ? 'answered' : ''}">${cols.map(c => `<td data-label="${esc(H(c))}" class="${inputs[c + r.n] ? 'has-in' : ''} ${c === termCol ? 'term' : ''}">${cell(r, c)}</td>`).join('')}${openCol ? `<td>${li ? `<button type="button" class="btn ghost sm" data-goto="${+first - 1}">Mở bài →</button>` : ''}</td>` : tracker ? '<td></td>' : ''}</tr>` }).join('')}
    ${userRows.map((ur, ri) => `<tr class="userrow">${cols.map(c => `<td data-label="${esc(H(c))}"><input class="tin" data-urow="${esc(CTX.scope + '@' + b.head.n)}" data-ri="${ri}" data-col="${c}" value="${esc(ur[c] ?? '')}" placeholder="${esc(H(c))}" /></td>`).join('')}<td><button type="button" class="delrow" data-del="${esc(CTX.scope + '@' + b.head.n)}" data-ri="${ri}" aria-label="Xóa dòng">✕</button></td></tr>`).join('')}
    </tbody></table>${tracker ? `<button type="button" class="btn secondary sm addrow" data-add="${esc(CTX.scope + '@' + b.head.n)}">＋ Thêm dòng</button>` : ''}</div>`;
}
function kvHTML(r, bi) {
  const inputs = CTX.inputs || {};
  const parts = [...Object.entries(r.c), ...Object.keys(inputs).filter(k => k.replace(/[A-Z]+/, '') == r.n).map(k => [k.replace(/\d+/, ''), null])].sort((a, b) => colN(a[0]) - colN(b[0]));
  return `<div class="kv" data-block="${bi}">${parts.map(([c, v], i) => `<div class="${i === 0 ? 'k' : 'v'}">${v === null ? inputHTML(c + r.n, inputs[c + r.n]) : esc(fmt(v, String(parts[0][1] ?? '')))}</div>`).join('')}</div>`;
}
function blockHTML(b, bi) {
  if (b.type === 'heading') return `<h3 class="sechead" data-block="${bi}">${esc(b.text)}</h3>`;
  if (b.type === 'para') return `<p class="para" data-block="${bi}">${esc(b.text)}</p>`;
  if (b.type === 'table') return tableHTML(b, bi);
  return kvHTML(b.row, bi);
}
function sheetHTML(cid, scope, rows, inputs, mode) {
  CTX = { cid, scope, inputs, mode, blocks: parseBlocks(rows, inputs, mode) };
  return CTX.blocks.map(blockHTML).join('');
}
function rerenderBlock(el) {
  const blk = el.closest('[data-block]'); if (!blk || !CTX) return;
  const i = +blk.dataset.block, tmp = document.createElement('div'); tmp.innerHTML = blockHTML(CTX.blocks[i], i);
  blk.replaceWith(tmp.firstElementChild);
}

/* ===================== Điều hướng ===================== */
function nav() {
  $('#courseNav').innerHTML = ids.map(id => `<button type="button" class="courseNav ${id === state.course ? 'selected' : ''}" data-course="${id}" title="${esc(courses[id].name)}"><span class="cicon">${id === 'TOEIC' ? 'EN' : id}</span><span class="clabel">${esc(courses[id].name)}</span><span class="cpct">${percent(id)}%</span></button>`).join('');
  $$('.nav,.tab').forEach(x => x.classList.toggle('active', x.dataset.view === state.view));
  $('#crumb').textContent = VIEWS[state.view] + (state.view !== 'home' ? ' · ' + course().name : '');
}
function openMenu(open) { $('#sidebar').classList.toggle('open', open); $('#backdrop').classList.toggle('show', open); document.body.classList.toggle('lock', open) }
function go(view, cid, opts = {}) {
  if (cid && cid !== state.course) { state.course = cid; state.lesson = nextLesson(cid); state.deck = 0; state.sheet = 0; state.quiz = null }
  Object.assign(state, { view, search: '', listOpen: false, flash: 0, flipped: false, order: null, vLimit: 60 }, opts);
  localStorage.setItem(KEY('last', 'all'), JSON.stringify({ course: state.course, lesson: state.lesson }));
  render(); window.scrollTo(0, 0); openMenu(false);
}
const courseSelect = () => `<select class="select" id="courseSelect" aria-label="Chọn khóa học">${ids.map(id => `<option value="${id}" ${id === state.course ? 'selected' : ''}>${esc(courses[id].name)}</option>`).join('')}</select>`;
function banner(eyebrow, title, sub) {
  const t = theme();
  const art = t === 'jp' ? `<div class="art jp-art" aria-hidden="true"><span class="sun"></span><span class="vt">日本語</span><span class="hanko">${state.course}</span></div>`
    : `<div class="art us-art" aria-hidden="true"><span class="flag"><i></i></span><span class="badge">★ TOEIC ★</span></div>`;
  return `<section class="cbanner"><div class="cbtext"><div class="eyebrow">${t === 'jp' ? 'がんばって！ · ' : "LET'S GO! · "}${eyebrow}</div><h1>${title}</h1><p class="muted">${sub}</p></div>${art}</section>`;
}
function render() {
  document.body.dataset.theme = theme();
  $('meta[name=theme-color]').content = { home: '#ffffff', jp: '#fbf7f0', us: '#f5f8ff' }[theme()];
  nav();
  const t = $('#content'); t.classList.remove('view-enter'); void t.offsetWidth; t.classList.add('view-enter');
  t.innerHTML = ({ home, lessons, vocab, flashcards, quiz, tracker, guide, notes })[state.view]();
  fx.after();
}

/* ===================== Tổng quan ===================== */
function home() {
  const total = ids.reduce((a, id) => a + courses[id].lessons.length, 0);
  const completed = ids.reduce((a, id) => a + Object.values(done(id)).filter(Boolean).length, 0);
  const sc = ids.map(courseScore).reduce((s, x) => ({ answered: s.answered + x.answered, correct: s.correct + x.correct }), { answered: 0, correct: 0 });
  const words = ids.reduce((a, id) => a + allTerms(id), 0), lw = ids.reduce((a, id) => a + learnedCount(id), 0);
  const days = store('days', 'all', []), streak = (() => { let n = 0, d = new Date(); for (;;) { const k = d.toISOString().slice(0, 10); if (days.includes(k)) { n++; d.setDate(d.getDate() - 1) } else if (n === 0 && k === today()) { d.setDate(d.getDate() - 1) } else break } return n })();
  const last = (() => { try { return JSON.parse(localStorage.getItem(KEY('last', 'all'))) } catch { return null } })();
  const lc = last && courses[last.course] ? last.course : null, ll = lc && courses[lc].lessons[last.lesson];
  return `<div class="hero"><div><div class="eyebrow">WELCOME BACK · STUDYFLOW</div><h1>Hôm nay, mình học <mark>gì</mark>? ✨</h1><p class="muted">Học bài, làm bài tập tự chấm, ôn từ vựng bằng flashcard và theo dõi tiến độ — tất cả từ giáo trình Excel của bạn.</p>
    ${ll ? `<button type="button" class="btn resume" data-resume="${lc}" data-li="${last.lesson}">▶ Học tiếp: ${esc(courses[lc].name)} · ${esc(ll.id)}</button>` : ''}</div>
    <div class="herobadge" aria-hidden="true"><span class="hl h1">あ</span><span class="hl h2">A</span><span class="hl h3">✎</span></div></div>
  <div class="stats">
    <div class="stat"><div class="symbol">▤</div><small>Bài đã hoàn thành</small><strong>${completed}</strong><small>trên ${total} bài · ${Math.round(completed / (total || 1) * 100)}%</small></div>
    <div class="stat"><div class="symbol">✓</div><small>Độ chính xác bài tập</small><strong>${sc.answered ? Math.round(sc.correct / sc.answered * 100) : 0}%</strong><small>${sc.correct}/${sc.answered} câu đúng</small></div>
    <div class="stat"><div class="symbol">▧</div><small>Từ đã thuộc</small><strong>${lw}</strong><small>trên ${words.toLocaleString('vi-VN')} từ / Kanji</small></div>
    <div class="stat"><div class="symbol">🔥</div><small>Chuỗi ngày học</small><strong>${streak}</strong><small>${days.length} ngày đã học</small></div>
  </div>
  <div class="sectionline"><h2>Khóa học của bạn</h2><span class="muted hide-sm">Chọn một khóa để bắt đầu →</span></div>
  <div class="coursegrid">${ids.map(id => {
    const c = courses[id], p = percent(id), s = courseScore(id);
    return `<div class="card coursecard ${id === 'TOEIC' ? 'cc-us' : 'cc-jp'}"><span class="ccart" aria-hidden="true">${id === 'TOEIC' ? '<i></i>' : '<b>' + ({ N5: '一', N4: '二', N3: '三', N2: '四' }[id] || '学') + '</b>'}</span><span class="chip">${id === 'TOEIC' ? '🇺🇸 ENGLISH · TOEIC' : '🇯🇵 日本語 · JLPT ' + id}</span><h3>${esc(c.name)}</h3>
      <p class="muted">${c.lessons.length} bài · ${allTerms(id)} từ · ${s.total} câu bài tập</p>
      <div class="progresslabel"><span>Tiến độ</span><b>${p}%</b></div><div class="progress"><i style="width:${p}%"></i></div>
      <div class="ccbtns"><button type="button" class="btn" data-open="${id}">${p ? 'Học tiếp →' : 'Bắt đầu →'}</button><button type="button" class="btn ghost sm" data-openview="flashcards" data-c="${id}">▧ Thẻ</button></div></div>`
  }).join('')}</div>`;
}

/* ===================== Bài học ===================== */
const filteredLessons = () => course().lessons.map((x, i) => ({ ...x, i })).filter(x => (x.title + ' ' + x.id).toLowerCase().includes(state.search.toLowerCase()));
function lessonItems(arr) {
  const d = done();
  return arr.map(x => { const s = lessonScore(state.course, x); return `<button type="button" class="lessonitem ${x.i === state.lesson ? 'active' : ''}" data-lesson="${x.i}"><small>${x.id}${s.total ? `<span class="qs ${s.answered === s.total ? (s.correct / s.total >= .8 ? 'good' : 'mid') : ''}">${s.correct}/${s.total}</span>` : ''}<span class="check">${d[x.id] ? '✓' : ''}</span></small>${esc(String(x.title).replace(/^.*?·\s*/, ''))}</button>` }).join('') || '<p class="empty">Không tìm thấy bài học.</p>';
}
function scoreBadge(l) { const s = lessonScore(state.course, l); return s.total ? `<span class="pill score" id="lessonScore">📝 Bài tập: ${s.correct}/${s.total} đúng${s.answered < s.total ? ` · còn ${s.total - s.answered} câu` : ''}</span>` : '' }
function lessons() {
  const c = course(), l = lessonAt(state.lesson) || c.lessons[0], complete = !!done()[l.id];
  const lnotes = store('lnotes');
  return `${banner(c.id + ' · LỘ TRÌNH HỌC TẬP', esc(c.name), `${c.lessons.length} bài · ${percent(c.id)}% hoàn thành`)}
  <button type="button" class="btn secondary listToggle" id="listToggle" aria-expanded="${state.listOpen}">☰ Danh sách bài <span class="pill">${state.lesson + 1}/${c.lessons.length}</span></button>
  <div class="layout">
    <div class="panel lessonlist ${state.listOpen ? 'show' : ''}"><input class="search" id="lessonSearch" placeholder="Tìm bài học..." value="${esc(state.search)}" /><div id="lessonItems">${lessonItems(filteredLessons())}</div></div>
    <div class="panel lessonbody">
      <div class="lessonhead"><div class="pills"><span class="pill">BÀI ${state.lesson + 1} / ${c.lessons.length}</span>${scoreBadge(l)}</div><h2>${esc(l.title)}</h2><p class="muted">${esc(l.objective)}</p>
        <div class="toolbar lessonactions"><button type="button" class="btn ${complete ? 'secondary' : ''}" id="completeBtn">${complete ? '✓ Đã hoàn thành' : '✓ Đánh dấu hoàn thành'}</button><button type="button" class="btn ghost" id="prevBtn" ${state.lesson === 0 ? 'disabled' : ''}>← Trước</button><button type="button" class="btn ghost" id="nextBtn" ${state.lesson === c.lessons.length - 1 ? 'disabled' : ''}>Tiếp →</button></div>
      </div>
      <div class="lessoncontent">${sheetHTML(c.id, l.id, l.rows, l.inputs, 'lesson')}</div>
      ${lessonScore(c.id, l).total ? `<div class="toolbar endbar"><button type="button" class="btn ghost" id="resetLesson">↺ Làm lại bài tập</button></div>` : ''}
      <div class="lnote"><h3>📝 Ghi chú cho bài ${esc(l.id)}</h3><textarea class="textarea" data-lnote="${esc(l.id)}" placeholder="Điều cần nhớ, lỗi hay gặp, câu hỏi…">${esc(lnotes[l.id] || '')}</textarea><small class="muted savestate">Tự động lưu</small></div>
    </div>
  </div>`;
}

/* ===================== Từ vựng ===================== */
function deckPicker() { const D = decks(); return D.length > 1 ? `<div class="seg" role="tablist">${D.map((d, i) => `<button type="button" class="${i === state.deck ? 'on' : ''}" data-deck="${i}">${esc(d.name)} <small>${d.items.length}</small></button>`).join('')}</div>` : '' }
function lessonOptions(sel) { return `<option value="">Tất cả bài</option>` + course().lessons.map(l => `<option value="${l.id}" ${sel === l.id ? 'selected' : ''}>${l.id}</option>`).join('') }
function scopedItems(d, scope = state.scope) {
  const L = learned();
  if (scope === 'new') return d.items.filter(i => !L[i.term]);
  if (scope === 'learned') return d.items.filter(i => L[i.term]);
  if (scope.startsWith('L:')) return d.items.filter(i => i.lesson === scope.slice(2));
  return d.items;
}
function vocab() {
  const d = decks()[state.deck];
  if (!d) return banner('TỪ VỰNG', 'Từ vựng', 'Khóa này chưa có sheet từ vựng.') + '<div class="panel empty">Không có dữ liệu.</div>';
  const L = learned(), q = norm(state.vSearch);
  const list = d.items.filter(i => (!state.vLesson || i.lesson === state.vLesson) && (state.vStatus === 'all' || (state.vStatus === 'new') !== !!L[i.term]) && (!q || norm(i.term + ' ' + i.meaning + ' ' + i.fields.map(f => f[1]).join(' ')).includes(q)));
  const nL = d.items.filter(i => L[i.term]).length;
  return `${banner('TỪ VỰNG · ' + esc(d.name), 'Kho từ vựng', `${d.items.length} mục · đã thuộc ${nL} (${Math.round(nL / (d.items.length || 1) * 100)}%)`)}
  ${deckPicker()}
  <div class="toolbar"><input class="search grow" id="vSearch" placeholder="Tìm từ, nghĩa…" value="${esc(state.vSearch)}" /><select class="select" id="vLesson">${lessonOptions(state.vLesson)}</select>
    <select class="select" id="vStatus"><option value="all">Tất cả</option><option value="new" ${state.vStatus === 'new' ? 'selected' : ''}>Chưa thuộc</option><option value="learned" ${state.vStatus === 'learned' ? 'selected' : ''}>Đã thuộc</option></select></div>
  <div class="progress vbar"><i style="width:${nL / (d.items.length || 1) * 100}%"></i></div>
  <p class="muted">${list.length} kết quả</p>
  <div class="vlist">${list.slice(0, state.vLimit).map(i => `<div class="vitem ${L[i.term] ? 'is-learned' : ''}"><div class="vterm">${esc(i.term)}${i.lesson ? `<small>${esc(i.lesson)}</small>` : ''}</div><div class="vbody"><div class="vmean">${esc(i.meaning)}</div>${i.fields.filter(f => f[1] !== i.meaning).map(f => `<div class="vf"><span>${esc(f[0])}</span>${esc(f[1])}</div>`).join('')}</div>${(CTX = { cid: state.course }, learnBtn(i.term))}</div>`).join('') || '<div class="panel empty">Không có kết quả.</div>'}</div>
  ${list.length > state.vLimit ? `<div class="center"><button type="button" class="btn secondary" id="vMore">Xem thêm (${list.length - state.vLimit})</button></div>` : ''}`;
}

/* ===================== Flashcards ===================== */
function flashList() { const d = decks()[state.deck]; if (!d) return []; const items = scopedItems(d); if (!state.order || state.order.length !== items.length) state.order = items.map((_, i) => i); return state.order.map(i => items[i]) }
function flashcards() {
  const d = decks()[state.deck];
  if (!d) return banner('GHI NHỚ CHỦ ĐỘNG', 'Flashcards', 'Khóa này chưa có sheet từ vựng.');
  const list = flashList(), n = list.length, f = list[state.flash % Math.max(1, n)], L = learned();
  return `${banner('GHI NHỚ CHỦ ĐỘNG · ' + esc(d.name), 'Flashcards', 'Chạm để lật · vuốt trái/phải để chuyển · phím ← → Space')}
  ${deckPicker()}
  <div class="toolbar"><select class="select" id="fScope"><option value="all">Tất cả (${d.items.length})</option><option value="new" ${state.scope === 'new' ? 'selected' : ''}>Chưa thuộc</option><option value="learned" ${state.scope === 'learned' ? 'selected' : ''}>Đã thuộc</option>${course().lessons.map(l => `<option value="L:${l.id}" ${state.scope === 'L:' + l.id ? 'selected' : ''}>Bài ${l.id}</option>`).join('')}</select>
    <button type="button" class="btn ghost" id="fShuffle">🔀 Trộn thẻ</button><span class="pill">${n ? state.flash + 1 : 0} / ${n}</span></div>
  ${f ? `<div class="progress fbar"><i style="width:${(state.flash + 1) / n * 100}%"></i></div>
  <div class="flashwrap"><div class="flash ${state.flipped ? 'flipped' : ''}" id="flipCard" role="button" tabindex="0" aria-label="Lật thẻ">
    <div class="face front"><div class="eyebrow">${esc(d.frontLabel || 'TỪ VỰNG')}</div><div class="term">${esc(f.term)}</div><div class="hint">Chạm để lật ↻</div>${L[f.term] ? '<span class="lmark">✓ Đã thuộc</span>' : ''}</div>
    <div class="face back"><div class="eyebrow">${esc(d.meaningLabel || 'NGHĨA')}</div><div class="term small">${esc(f.meaning)}</div><div class="backfields">${f.fields.filter(x => x[1] !== f.meaning).slice(0, 5).map(x => `<div><span>${esc(x[0])}</span>${esc(x[1])}</div>`).join('')}</div></div>
  </div></div>
  <div class="toolbar cardnav"><button type="button" class="btn secondary" id="backCard" aria-label="Thẻ trước">←</button><button type="button" class="btn ${L[f.term] ? 'secondary' : ''}" id="knowBtn" data-term="${esc(f.term)}">${L[f.term] ? '↺ Chưa thuộc' : '✓ Đã thuộc'}</button><button type="button" class="btn secondary" id="nextCard" aria-label="Thẻ sau">→</button></div>`
    : `<div class="panel empty">${state.scope === 'new' ? '🎉 Bạn đã thuộc hết thẻ trong bộ này!' : 'Không có thẻ nào phù hợp.'}</div>`}`;
}
function moveCard(delta) { const n = flashList().length; if (!n) return; state.flash = (state.flash + delta + n) % n; state.flipped = false; render() }

/* ===================== Luyện tập ===================== */
function quiz() {
  const c = course();
  const tabs = `<div class="seg"><button type="button" class="${state.quizTab === 'lesson' ? 'on' : ''}" data-qtab="lesson">📝 Bài tập theo bài</button><button type="button" class="${state.quizTab === 'vocab' ? 'on' : ''}" data-qtab="vocab">🎯 Trắc nghiệm từ vựng</button></div>`;
  let body = '';
  if (state.quizTab === 'lesson') {
    const ls = c.lessons.map((l, i) => ({ l, i, s: lessonScore(c.id, l) })).filter(x => x.s.total);
    const t = courseScore(c.id);
    body = ls.length ? `<div class="stats mini"><div class="stat"><small>Đã làm</small><strong>${t.answered}/${t.total}</strong></div><div class="stat"><small>Đúng</small><strong>${t.correct}</strong></div><div class="stat"><small>Độ chính xác</small><strong>${t.answered ? Math.round(t.correct / t.answered * 100) : 0}%</strong></div></div>
      <div class="exgrid">${ls.map(({ l, i, s }) => `<button type="button" class="exitem ${s.answered === s.total ? 'full' : ''}" data-goto="${i}" data-ex="1"><b>${l.id}</b><span>${esc(String(l.title).replace(/^.*?·\s*/, ''))}</span><div class="progress"><i style="width:${s.correct / s.total * 100}%"></i></div><small>${s.answered ? `${s.correct}/${s.total} đúng` : `${s.total} câu · chưa làm`}</small></button>`).join('')}</div>`
      : '<div class="panel empty">Không tìm thấy bài tập tự chấm trong file Excel của khóa này.<br><small>Web nhận bài tập từ các ô có danh sách chọn (Data Validation) hoặc ô được công thức so sánh với đáp án.</small></div>';
  } else body = vocabQuiz();
  return `${banner('LUYỆN TẬP', 'Luyện tập', 'Làm bài tập của từng bài học hoặc kiểm tra từ vựng.')}${tabs}${body}`;
}
function vocabQuiz() {
  const D = decks(), Q = state.quiz;
  if (!D.length) return '<div class="panel empty">Khóa này chưa có sheet từ vựng.</div>';
  if (!Q) {
    const hist = store('qhist', state.course, []).slice(-8).reverse();
    return `<div class="panel quizpanel"><h3>Tạo bài kiểm tra</h3>
      <div class="formgrid">
        <label>Bộ từ<select class="select" id="qDeck">${D.map((d, i) => `<option value="${i}" ${i === state.deck ? 'selected' : ''}>${esc(d.name)} (${d.items.length})</option>`).join('')}</select></label>
        <label>Dạng câu hỏi<select class="select" id="qDir"><option value="f2m">${esc(D[state.deck]?.frontLabel || 'Từ')} → Nghĩa</option><option value="m2f">Nghĩa → ${esc(D[state.deck]?.frontLabel || 'Từ')}</option><option value="type">Gõ nghĩa → ${esc(D[state.deck]?.frontLabel || 'Từ')} (tự luận)</option></select></label>
        <label>Phạm vi<select class="select" id="qScope"><option value="all">Tất cả</option><option value="new">Chưa thuộc</option>${course().lessons.map(l => `<option value="L:${l.id}">Bài ${l.id}</option>`).join('')}</select></label>
        <label>Số câu<select class="select" id="qCount"><option>10</option><option>20</option><option>30</option></select></label>
      </div><button type="button" class="btn" id="qStart">Bắt đầu ▶</button></div>
      ${hist.length ? `<div class="panel quizpanel"><h3>Lịch sử gần đây</h3>${hist.map(h => `<div class="histrow"><span>${esc(h.date)} · ${esc(h.deck)}</span><b>${h.score}/${h.total}</b></div>`).join('')}</div>` : ''}`;
  }
  const q = Q.qs[Q.i];
  if (!q) {
    const wrong = Q.qs.filter(x => !x.ok);
    return `<div class="panel quizpanel center"><h2>Hoàn thành!</h2><div class="bigscore">${Q.score}/${Q.qs.length}</div><p class="muted">${Q.score / Q.qs.length >= .8 ? 'Tuyệt vời! 🎉' : 'Ôn lại các từ sai bên dưới nhé.'}</p>
      ${wrong.length ? `<div class="wronglist">${wrong.map(x => `<div><b>${esc(x.item.term)}</b> — ${esc(x.item.meaning)}</div>`).join('')}</div><button type="button" class="btn secondary" id="qMarkWrong">Đánh dấu các từ sai là "chưa thuộc"</button>` : ''}
      <div class="toolbar center-row"><button type="button" class="btn" id="qAgain">Làm bài mới</button></div></div>`;
  }
  const prompt = Q.dir === 'f2m' ? q.item.term : q.item.meaning;
  return `<div class="panel quizpanel"><div class="progresslabel"><span>Câu ${Q.i + 1} / ${Q.qs.length}</span><b>Đúng ${Q.score}</b></div><div class="progress quizbar"><i style="width:${(Q.i + 1) / Q.qs.length * 100}%"></i></div>
    <p class="muted">${Q.dir === 'f2m' ? 'Chọn nghĩa đúng:' : Q.dir === 'm2f' ? 'Chọn từ đúng:' : 'Gõ từ tương ứng:'}</p><div class="question">${esc(prompt)}</div>
    ${Q.dir === 'type' ? `<form id="qTypeForm" class="typeform"><input class="search" id="qType" autocomplete="off" autocapitalize="off" ${q.picked != null ? 'disabled' : ''} value="${esc(q.picked ?? '')}" placeholder="Nhập câu trả lời…" /><button class="btn" ${q.picked != null ? 'disabled' : ''}>Kiểm tra</button></form>`
      : `<div class="quizoptions">${q.options.map((v, i) => `<button type="button" class="option ${q.picked != null ? (v === q.correct ? 'correct' : i === q.picked ? 'wrong' : '') : ''}" data-answer="${i}" ${q.picked != null ? 'disabled' : ''}><b>${String.fromCharCode(65 + i)}</b><span>${esc(v)}</span></button>`).join('')}</div>`}
    ${q.picked != null ? `<p class="feedback ${q.ok ? 'ok' : 'bad'}">${q.ok ? '✓ Chính xác!' : '✗ Đáp án đúng: ' + esc(q.correct)}</p><button type="button" class="btn full-sm" id="qNext">${Q.i === Q.qs.length - 1 ? 'Xem kết quả' : 'Câu tiếp →'}</button>` : ''}</div>`;
}
function startQuiz() {
  const di = +$('#qDeck').value, d = decks()[di], dir = $('#qDir').value, count = +$('#qCount').value;
  const pool = scopedItems(d, $('#qScope').value).filter(i => i.term && i.meaning);
  if (pool.length < 2) return toast('Không đủ từ trong phạm vi đã chọn');
  const uniq = [...new Map(pool.map(x => [x.term + '|' + x.meaning, x])).values()];
  const key = dir === 'f2m' ? 'meaning' : 'term', all = [...new Set(d.items.map(x => x[key]).filter(Boolean))];
  state.deck = di;
  state.quiz = { dir, deck: d.name, i: 0, score: 0, qs: shuffle(uniq).slice(0, count).map(item => ({ item, correct: item[key], options: shuffle([item[key], ...shuffle(all.filter(x => x !== item[key])).slice(0, 3)]) })) };
  render();
}

/* ===================== Theo dõi ===================== */
function tracker() {
  const c = course(), sheets = c.sheets.filter(s => s.kind === 'tracker');
  const rowsAuto = c.lessons.map((l, i) => ({ l, i, s: lessonScore(c.id, l) }));
  return `${banner('THEO DÕI', 'Theo dõi tiến độ', 'Nhập kết quả thi thử, nhật ký lỗi… dữ liệu lưu trên trình duyệt.')}
  ${sheets.map(s => `<div class="panel sheetpanel">${sheetHTML(c.id, s.name, s.rows, s.inputs, 'tracker')}</div>`).join('')}
  <div class="panel sheetpanel"><h3 class="sechead">📊 Kết quả từng bài (tự động)</h3><div class="tablewrap"><table class="xt"><thead><tr><th>Bài</th><th>Chủ đề</th><th>Bài tập</th><th>Hoàn thành</th><th></th></tr></thead><tbody>
    ${rowsAuto.map(({ l, i, s }) => `<tr><td data-label="Bài"><b>${l.id}</b></td><td data-label="Chủ đề">${esc(String(l.title).replace(/^.*?·\s*/, ''))}</td><td data-label="Bài tập">${s.total ? `${s.correct}/${s.total}` : '—'}</td><td data-label="Hoàn thành">${done()[l.id] ? '<span class="fb ok">✓</span>' : ''}</td><td><button type="button" class="btn ghost sm" data-goto="${i}">Mở →</button></td></tr>`).join('')}
  </tbody></table></div></div>`;
}

/* ===================== Lộ trình / Hướng dẫn ===================== */
function guide() {
  const c = course(), sheets = c.sheets.filter(s => s.kind === 'guide');
  if (!sheets.length) return banner('LỘ TRÌNH', 'Lộ trình', 'Không có sheet hướng dẫn.');
  const s = sheets[Math.min(state.sheet, sheets.length - 1)];
  return `${banner('LỘ TRÌNH & HƯỚNG DẪN', esc(s.name), esc(c.source || ''))}
  ${sheets.length > 1 ? `<div class="seg">${sheets.map((x, i) => `<button type="button" class="${x === s ? 'on' : ''}" data-sheet="${i}">${esc(x.name)}</button>`).join('')}</div>` : ''}
  <div class="panel sheetpanel">${sheetHTML(c.id, s.name, s.rows, s.inputs, 'guide')}</div>`;
}

/* ===================== Ghi chú ===================== */
function notes() {
  const c = course(), ln = store('lnotes'), list = c.lessons.filter(l => (ln[l.id] || '').trim());
  return `${banner('SỔ TAY HỌC TẬP', 'Ghi chú', 'Ghi chú chung của khóa và ghi chú theo từng bài.')}
  <div class="toolbar">${courseSelect()}<button type="button" class="btn secondary" id="exportProgress">⤓ Sao lưu dữ liệu</button><label class="btn ghost filebtn">⤒ Khôi phục<input type="file" id="importProgress" accept=".json" hidden /></label></div>
  <div class="panel"><h3>✎ Ghi chú chung · ${esc(c.name)}</h3><textarea id="noteText" class="textarea">${esc(store('notes', c.id, '') || '')}</textarea><small class="muted savestate" id="saveStatus">Tự động lưu</small></div>
  <div class="sectionline"><h2>Ghi chú theo bài (${list.length})</h2></div>
  ${list.length ? `<div class="notegrid">${list.map(l => `<div class="panel"><div class="notehead"><b>${l.id}</b><button type="button" class="btn ghost sm" data-goto="${lessonIndex(c.id, l.id)}">Mở bài →</button></div><p class="muted small">${esc(String(l.title).replace(/^.*?·\s*/, ''))}</p><textarea class="textarea short" data-lnote="${l.id}">${esc(ln[l.id])}</textarea></div>`).join('')}</div>`
    : '<div class="panel empty">Chưa có ghi chú theo bài. Mở một bài học và ghi ở cuối trang.</div>'}`;
}

/* ===================== Sự kiện (ủy quyền) ===================== */
const content = () => $('#content');
let noteTimer;
function setAnswer(key, value, el) {
  const a = answers(); if (value === '' || value == null) delete a[key]; else a[key] = value; save('in');
  rerenderBlock(el);
  if (state.view === 'lessons') {
    const l = lessonAt(state.lesson), s = lessonScore(state.course, l);
    const b = $('#lessonScore'); if (b) b.outerHTML = scoreBadge(l);
    $('#lessonItems').innerHTML = lessonItems(filteredLessons());
    if (s.total && s.answered === s.total && !done()[l.id] && s.correct / s.total >= .8) { done()[l.id] = true; save('done'); $('#completeBtn').outerHTML = '<button type="button" class="btn secondary" id="completeBtn">✓ Đã hoàn thành</button>'; fx.confetti(); toast(`Hoàn thành ${l.id}: ${s.correct}/${s.total} câu đúng 🎉`) }
  }
}
document.addEventListener('change', e => {
  const t = e.target;
  if (t.matches('select[data-in]')) setAnswer(t.dataset.in, t.value, t);
  else if (t.matches('input[data-in]')) setAnswer(t.dataset.in, t.value.trim(), t);
  else if (t.matches('[data-urow]')) { const R = store('rows'); R[t.dataset.urow][+t.dataset.ri][t.dataset.col] = t.value; save('rows') }
  else if (t.id === 'courseSelect') go(state.view, t.value);
  else if (t.id === 'vLesson') { state.vLesson = t.value; state.vLimit = 60; render() }
  else if (t.id === 'vStatus') { state.vStatus = t.value; state.vLimit = 60; render() }
  else if (t.id === 'fScope') { state.scope = t.value; state.flash = 0; state.order = null; state.flipped = false; render() }
  else if (t.id === 'importProgress') importData(t.files[0]);
});
document.addEventListener('keydown', e => {
  const t = e.target;
  if (e.key === 'Enter' && t.matches('input[data-in]')) { e.preventDefault(); t.blur() }
  if (e.key === 'Escape') openMenu(false);
  if (state.view !== 'flashcards' || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
  if (e.key === 'ArrowRight') moveCard(1);
  if (e.key === 'ArrowLeft') moveCard(-1);
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip() }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'lessonSearch') { state.search = t.value; $('#lessonItems').innerHTML = lessonItems(filteredLessons()) }
  else if (t.id === 'vSearch') { state.vSearch = t.value; clearTimeout(noteTimer); noteTimer = setTimeout(() => { const p = t.selectionStart; state.vLimit = 60; render(); const s = $('#vSearch'); s.focus(); s.setSelectionRange(p, p) }, 250) }
  else if (t.id === 'noteText') { cache[KEY('notes', state.course)] = t.value; save('notes'); $('#saveStatus').textContent = '✓ Đã lưu' }
  else if (t.dataset.lnote) { store('lnotes')[t.dataset.lnote] = t.value; save('lnotes'); const s = t.parentElement.querySelector('.savestate'); if (s) s.textContent = '✓ Đã lưu' }
});
const flip = () => { state.flipped = !state.flipped; $('#flipCard')?.classList.toggle('flipped', state.flipped) };
document.addEventListener('submit', e => {
  if (e.target.id !== 'qTypeForm') return; e.preventDefault();
  const Q = state.quiz, q = Q.qs[Q.i], v = $('#qType').value.trim(); if (!v) return;
  q.picked = v; q.ok = isCorrect(v, q.item.term); if (q.ok) Q.score++; render();
});
document.addEventListener('click', e => {
  const t = e.target.closest('button,[data-goto],.flash'); if (!t) return;
  const d = t.dataset;
  if (t.classList.contains('nav') || t.classList.contains('tab')) { if (d.view === 'more') return openMenu(true); return go(d.view) }
  if (t.classList.contains('courseNav')) return go(state.view === 'home' ? 'lessons' : state.view, d.course);
  if (d.open) return go('lessons', d.open);
  if (d.openview) return go(d.openview, d.c);
  if (d.resume) { go('lessons', d.resume); state.lesson = Math.min(+d.li, course().lessons.length - 1); return render() }
  if (d.goto != null) { state.lesson = +d.goto; go('lessons'); if (d.ex) setTimeout(() => $('.xin,.mcq')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }), 200); return }
  if (d.lesson != null) { state.lesson = +d.lesson; state.listOpen = false; render(); $('.lessonbody')?.scrollIntoView({ block: 'start' }); return }
  if (d.pick) { const a = answers(); if (a[d.pick] && t.disabled) return; return setAnswer(d.pick, d.val, t) }
  if (d.learn != null) { const L = learned(); L[d.learn] ? delete L[d.learn] : L[d.learn] = true; save('learned'); t.outerHTML = (CTX = { ...(CTX || {}), cid: state.course }, learnBtn(d.learn)); if (state.view === 'vocab') render(); return }
  if (d.deck != null) { state.deck = +d.deck; state.flash = 0; state.order = null; state.flipped = false; state.quiz = null; state.vLesson = ''; return render() }
  if (d.qtab) { state.quizTab = d.qtab; state.quiz = null; return render() }
  if (d.sheet != null) { state.sheet = +d.sheet; return render() }
  if (d.answer != null) { const Q = state.quiz, q = Q.qs[Q.i]; if (q.picked != null) return; q.picked = +d.answer; q.ok = q.options[q.picked] === q.correct; if (q.ok) Q.score++; return render() }
  if (d.add) { const R = store('rows'); (R[d.add] ||= []).push({}); save('rows'); return render() }
  if (d.del) { const R = store('rows'); R[d.del].splice(+d.ri, 1); save('rows'); return render() }
  switch (t.id) {
    case 'menuBtn': return openMenu(true);
    case 'closeMenu': return openMenu(false);
    case 'listToggle': state.listOpen = !state.listOpen; $('.lessonlist').classList.toggle('show', state.listOpen); return;
    case 'completeBtn': { const D = done(), id = lessonAt(state.lesson).id; D[id] = !D[id]; save('done'); render(); if (D[id]) fx.confetti(); return }
    case 'prevBtn': case 'nextBtn': state.lesson = Math.min(course().lessons.length - 1, Math.max(0, state.lesson + (t.id === 'nextBtn' ? 1 : -1))); go('lessons'); return;
    case 'resetLesson': { if (!confirm('Xóa toàn bộ câu trả lời của bài này?')) return; const a = answers(), id = lessonAt(state.lesson).id; Object.keys(a).filter(k => k.startsWith(id + '!')).forEach(k => delete a[k]); save('in'); return render() }
    case 'vMore': state.vLimit += 120; return render();
    case 'flipBtn': case 'flipCard': return;
    case 'fShuffle': state.order = shuffle(scopedItems(decks()[state.deck]).map((_, i) => i)); state.flash = 0; state.flipped = false; return render();
    case 'nextCard': return moveCard(1);
    case 'backCard': return moveCard(-1);
    case 'knowBtn': { const L = learned(), term = d.term; L[term] ? delete L[term] : L[term] = true; save('learned'); if (state.scope === 'new' && L[term]) { state.order = null; state.flipped = false; const n = flashList().length; state.flash = n ? state.flash % n : 0; render() } else moveCard(1); return }
    case 'qStart': return startQuiz();
    case 'qNext': { const Q = state.quiz; Q.i++; if (Q.i >= Q.qs.length) { const h = store('qhist', state.course, []); h.push({ date: new Date().toLocaleString('vi-VN'), deck: Q.deck, score: Q.score, total: Q.qs.length }); save('qhist'); if (Q.score / Q.qs.length >= .7) fx.confetti() } return render() }
    case 'qAgain': state.quiz = null; return render();
    case 'qMarkWrong': { const L = learned(); state.quiz.qs.filter(x => !x.ok).forEach(x => delete L[x.item.term]); save('learned'); toast('Đã đánh dấu chưa thuộc'); return }
    case 'exportProgress': return exportData();
  }
});
// Flashcard: chạm để lật, vuốt để chuyển
let sx = 0, sy = 0, swiped = false;
document.addEventListener('pointerdown', e => { if (e.target.closest('#flipCard')) { sx = e.clientX; sy = e.clientY; swiped = false } });
document.addEventListener('pointerup', e => { if (!e.target.closest('#flipCard')) return; const dx = e.clientX - sx, dy = e.clientY - sy; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { swiped = true; moveCard(dx < 0 ? 1 : -1) } });
document.addEventListener('click', e => { if (e.target.closest('#flipCard') && !swiped) flip(); if (e.target.closest('#flipBtn')) flip() });

/* ===================== Sao lưu / khôi phục ===================== */
function exportData() {
  const data = { app: 'studyflow', version: 2, createdAt: new Date().toISOString(), items: {} };
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('studyflow:')) data.items[k] = localStorage.getItem(k) }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `studyflow-backup-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'studyflow' || !data.items) throw Error('File không đúng định dạng StudyFlow');
    Object.entries(data.items).forEach(([k, v]) => { if (k.startsWith('studyflow:')) localStorage.setItem(k, v) });
    Object.keys(cache).forEach(k => delete cache[k]); toast('Đã khôi phục dữ liệu'); render();
  } catch (err) { alert('Không thể khôi phục: ' + err.message) }
}
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.classList.add('out'), 2200); setTimeout(() => t.remove(), 2700) }

/* ===================== Animation ===================== */
const fx = {
  after() {
    $$('#content .stat,#content .coursecard,#content > .panel,#content .layout > .panel,#content .exitem,#content .option').forEach((el, i) => { el.style.setProperty('--i', Math.min(i, 12)); el.classList.add('rise') });
    $$('#content .progress i').forEach(bar => { const w = bar.style.width; bar.style.width = '0'; requestAnimationFrame(() => requestAnimationFrame(() => bar.style.width = w)) });
    $$('#content .stat strong').forEach(el => {
      const raw = el.textContent; if (!/^\d+%?$/.test(raw) || reduce) return; const target = parseInt(raw), suf = raw.endsWith('%') ? '%' : '';
      const t0 = performance.now(); const step = t => { const p = Math.min(1, (t - t0) / 1000); el.textContent = Math.round(target * (1 - Math.pow(1 - p, 4))) + suf; if (p < 1) requestAnimationFrame(step) }; requestAnimationFrame(step);
    });
  },
  confetti() {
    if (reduce) return;
    const colors = { jp: ['#f7b6c8', '#ffd1dc', '#d7263d', '#f9c0cf', '#ffffff'], us: ['#c8102e', '#1d3c78', '#f2b134', '#c8102e', '#9fb6e6'] }[theme()] || ['#4f6bff', '#ffc93c', '#ff7a6b', '#8b6cff', '#2bb5a0'];
    const box = document.createElement('div'), spread = Math.min(innerWidth, 900); box.className = 'confetti';
    for (let i = 0; i < (innerWidth < 640 ? 50 : 90); i++) { const s = document.createElement('i'); s.style.cssText = `border-radius:${theme() === 'jp' ? '80% 0 80% 0' : '2px'};left:${50 + (Math.random() - .5) * 30}%;background:${colors[i % 5]};--x:${(Math.random() - .5) * spread}px;--y:${-200 - Math.random() * innerHeight * .5}px;--r:${Math.random() * 900}deg;animation-delay:${Math.random() * .15}s;width:${6 + Math.random() * 6}px;height:${8 + Math.random() * 10}px`; box.appendChild(s) }
    document.body.appendChild(box); setTimeout(() => box.remove(), 2300);
  }
};
document.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const c = e.target.closest?.('.card,.stat'); if (!c) return; const r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px') });
document.addEventListener('pointerdown', e => {
  const b = e.target.closest?.('.btn,.nav,.courseNav,.option,.lessonitem,.tab,.optbtn,.exitem'); if (!b || reduce || b.disabled) return;
  const r = b.getBoundingClientRect(), s = document.createElement('span'), size = Math.max(r.width, r.height) * 2;
  s.className = 'ripple'; s.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`; b.appendChild(s); setTimeout(() => s.remove(), 650);
});
$('#backdrop').addEventListener('click', () => openMenu(false));
addEventListener('resize', () => { if (innerWidth > 640) openMenu(false) });

/* ===================== Khởi động ===================== */
(function boot() {
  if (!window.STUDY_DATA) { $('#content').innerHTML = '<div class="panel empty"><h2>Chưa có dữ liệu</h2><p>Chép 5 file Excel vào thư mục <b>excel/</b> rồi chạy <b>build.bat</b> (hoặc <code>python tools/build_data.py</code>) để tạo <b>data/data.js</b>.</p></div>'; return }
  ids = ORDER.filter(id => window.STUDY_DATA[id]); ids.forEach(id => courses[id] = window.STUDY_DATA[id]);
  if (!ids.length) return;
  let last = null; try { last = JSON.parse(localStorage.getItem(KEY('last', 'all'))) } catch { }
  state.course = last && courses[last.course] ? last.course : ids[0];
  state.lesson = last && courses[last.course] ? Math.min(last.lesson || 0, courses[state.course].lessons.length - 1) : nextLesson(state.course);
  render();
})();
