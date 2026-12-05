(function () {
  const { h, $, lobby, screen, scoreboard, norm, shuffle } = FG;
  const root = document.getElementById('app');
  const TURN_MS = 75000, CHOOSE_MS = 12000;
  const PALETTE = ['#2a2140', '#e63946', '#ff8c42', '#ffd166', '#2ec4b6', '#4cc9f0', '#3a5bd9', '#9b5de5', '#f15bb5', '#8d5a2b', '#ffffff'];
  let net;
  const S = { scores: {}, drawer: null, strokes: [], word: '', len: 0, hint: '', endsAt: 0, phase: 'lobby', guessed: {}, feed: [], round: 0, total: 0 };
  let host = null; // host-only state
  let timerEl, feedEl, cv, ctx, wordEl;

  lobby({ key: 'draw', title: 'ارسم وخمّن', icon: '🎨', tag: 'واحد يرسم والباقي يخمنون الكلمة', min: 2, max: 8, root, onReady: start });

  function start(n) {
    net = n;
    if (net.isHost) hostInit();
    net.on((from, m) => { if (m.t[0] !== '_') onMsg(from, m); else if (m.t === '_left' && net.isHost) hostLeft(from); });
  }

  /* ------------ host logic ------------ */
  function hostInit() {
    const ps = net.players.map((p) => p.id);
    const turns = [];
    const rounds = ps.length < 4 ? 2 : 1;
    for (let r = 0; r < rounds; r++) ps.forEach((id) => turns.push(id));
    host = { turns, i: -1, words: shuffle(WORDS), word: '', guessed: {}, timeout: null, cur: null, hintTimer: null, picking: false };
    ps.forEach((id) => (S.scores[id] = 0));
    net.bcast({ t: 'init', scores: S.scores, total: turns.length });
    setTimeout(nextTurn, 600);
  }
  function hostLeft(id) {
    if (!host) return;
    if (host.cur === id) { endTurn('خرج الرسام'); }
    else checkAll();
  }
  function nextTurn() {
    clearTimeout(host.timeout);
    host.i++;
    while (host.i < host.turns.length && !net.players.find((p) => p.id === host.turns[host.i])) host.i++;
    if (host.i >= host.turns.length) return net.bcast({ t: 'final', scores: S.scores });
    const d = host.turns[host.i]; host.cur = d; host.guessed = {}; host.picking = true;
    const choices = host.words.splice(0, 3);
    host.choices = choices;
    net.bcast({ t: 'pre', drawer: d, n: host.i + 1, total: host.turns.length });
    net.sendTo(d, { t: 'choose', words: choices });
    host.timeout = setTimeout(() => pick(choices[0]), CHOOSE_MS);
  }
  function pick(w) {
    if (!host.picking) return; host.picking = false; clearTimeout(host.timeout);
    host.word = w; host.start = Date.now(); host.hintN = 0;
    net.bcast({ t: 'turn', drawer: host.cur, len: w.length, spaces: [...w].map((c, i) => (c === ' ' ? i : -1)).filter((i) => i >= 0), ms: TURN_MS });
    net.sendTo(host.cur, { t: 'word', w });
    host.timeout = setTimeout(() => endTurn('انتهى الوقت'), TURN_MS);
    clearTimeout(host.hintTimer);
    host.hintTimer = setTimeout(sendHint, TURN_MS * 0.45);
  }
  function sendHint() {
    if (host.picking || !host.word) return;
    const chars = [...host.word]; const idx = chars.map((c, i) => (c === ' ' ? -1 : i)).filter((i) => i >= 0);
    const i = idx[FG.rnd(idx.length)];
    net.bcast({ t: 'hint', i, c: chars[i] });
    host.hintTimer = setTimeout(sendHint, TURN_MS * 0.25);
  }
  function checkAll() {
    if (!host || host.picking || !host.word) return;
    const guessers = net.players.filter((p) => p.id !== host.cur);
    if (guessers.length && guessers.every((p) => host.guessed[p.id])) endTurn('الكل خمّن الكلمة');
  }
  function endTurn(why) {
    if (!host.word) return;
    clearTimeout(host.timeout); clearTimeout(host.hintTimer);
    const w = host.word; host.word = '';
    net.bcast({ t: 'end', word: w, why, scores: S.scores });
    host.timeout = setTimeout(nextTurn, 4500);
  }
  function hostMsg(from, m) {
    if (m.t === 'pick' && from === host.cur && host.choices.includes(m.w)) pick(m.w);
    else if (m.t === 'seg' && from === host.cur && host.word) net.bcast(m);
    else if ((m.t === 'clr' || m.t === 'undo') && from === host.cur && host.word) net.bcast(m);
    else if (m.t === 'guess' && from !== host.cur && host.word && !host.guessed[from]) {
      const g = String(m.g || '').slice(0, 40);
      if (norm(g) === norm(host.word)) {
        const left = Math.max(0, TURN_MS - (Date.now() - host.start));
        const pts = 50 + Math.round((left / TURN_MS) * 100);
        host.guessed[from] = true;
        S.scores[from] = (S.scores[from] || 0) + pts;
        S.scores[host.cur] = (S.scores[host.cur] || 0) + 40;
        net.bcast({ t: 'ok', id: from, pts, scores: S.scores });
        checkAll();
      } else net.bcast({ t: 'chat', id: from, g });
    }
  }

  /* ------------ client logic ------------ */
  function onMsg(from, m) {
    if (from !== 'H') { if (net.isHost && host) hostMsg(from, m); return; }
    switch (m.t) {
      case 'init': S.scores = m.scores; S.total = m.total; waitScreen('جاهزين؟'); break;
      case 'pre': S.drawer = m.drawer; S.round = m.n; S.total = m.total; S.phase = 'pre';
        if (m.drawer !== net.myId) waitScreen(nameOf(m.drawer) + ' يختار كلمة...'); break;
      case 'choose': chooseScreen(m.words); break;
      case 'turn': turnScreen(m); break;
      case 'word': S.word = m.w; if (wordEl) { wordEl.textContent = m.w; wordEl.className = 'word big'; } break;
      case 'hint': if (S.drawer !== net.myId) { S.hintChars[m.i] = m.c; renderHint(); } break;
      case 'seg': addSeg(m); break;
      case 'clr': S.strokes = []; redraw(); break;
      case 'undo': S.strokes.pop(); redraw(); break;
      case 'chat': feed(nameOf(m.id) + ': ' + m.g); break;
      case 'ok': S.scores = m.scores; S.guessed[m.id] = true;
        FG.sfx('ok'); feed('🎉 ' + nameOf(m.id) + ' خمّن الكلمة! +' + m.pts, 'ok');
        if (m.id === net.myId) { const i = $('#gi'); if (i) { i.disabled = true; i.value = ''; i.placeholder = 'أحسنت! جاوبت صح ✅'; } }
        break;
      case 'end': S.scores = m.scores; clearInterval(S.tick); revealScreen(m); break;
      case 'final': FG.sfx('win'); S.scores = m.scores; clearInterval(S.tick); finalScreen(); break;
    }
  }
  const nameOf = (id) => (net.players.find((p) => p.id === id) || { name: '؟' }).name;
  const avOf = (id) => (net.players.find((p) => p.id === id) || { avatar: '' }).avatar;

  function waitScreen(t) { screen(root, h('div', { class: 'hero' }, h('div', { class: 'hero-ic' }, '🎨'), h('h2', null, t))); }
  function chooseScreen(words) {
    const end = Date.now() + CHOOSE_MS;
    screen(root, h('div', { class: 'hero small' }, h('h2', null, 'دورك ترسم! اختر كلمة')),
      h('div', { class: 'card' }, h('div', { class: 'choose' }, words.map((w) => h('button', { class: 'btn big alt', onclick: () => net.send({ t: 'pick', w }) }, w)))));
  }

  function turnScreen(m) {
    S.phase = 'turn'; S.drawer = m.drawer; S.strokes = []; S.guessed = {}; S.feed = []; S.word = '';
    S.hintChars = {}; S.len = m.len; S.spaces = m.spaces;
    S.endsAt = Date.now() + m.ms;
    const me = m.drawer === net.myId;
    timerEl = h('div', { class: 'timer' }, '');
    wordEl = h('div', { class: me ? 'word big' : 'word' }, me ? S.word || '...' : '');
    cv = h('canvas', { width: 640, height: 640 });
    ctx = cv.getContext('2d');
    feedEl = h('div', { class: 'feed' });
    const kids = [
      h('div', { class: 'top' }, h('span', { class: 'pill' }, 'الجولة ' + S.round + '/' + S.total), h('span', { class: 'pill' }, avOf(m.drawer) + ' ' + nameOf(m.drawer) + ' يرسم'), timerEl),
      wordEl, h('div', { class: 'cv-wrap' }, cv)];
    if (me) kids.push(drawTools());
    else kids.push(feedEl, h('div', { class: 'guess' }, h('input', { id: 'gi', placeholder: 'اكتب تخمينك', autocomplete: 'off', enterkeyhint: 'send', onkeydown: (e) => { if (e.key === 'Enter') sendGuess(); } }), h('button', { class: 'btn', onclick: sendGuess }, 'خمّن')));
    if (me) kids.push(feedEl);
    screen(root, ...kids);
    if (me) bindDraw();
    renderHint(); redraw();
    clearInterval(S.tick);
    S.tick = setInterval(() => {
      const s = Math.max(0, Math.ceil((S.endsAt - Date.now()) / 1000));
      timerEl.textContent = s; timerEl.classList.toggle('low', s <= 10);
    }, 250);
  }
  function renderHint() {
    if (S.drawer === net.myId || !wordEl) return;
    let s = '';
    for (let i = 0; i < S.len; i++) s += S.spaces.includes(i) ? '   ' : (S.hintChars[i] || '_') + ' ';
    wordEl.textContent = s;
  }
  function feed(t, cls) { if (!feedEl) return; feedEl.append(h('div', { class: cls || '' }, t)); feedEl.scrollTop = 1e6; }
  function sendGuess() { const i = $('#gi'); if (!i || i.disabled) return; const g = i.value.trim(); if (!g) return; i.value = ''; net.send({ t: 'guess', g }); }

  /* drawing */
  const D = { color: PALETTE[0], w: 8, eraser: false, id: 0, cur: null };
  function drawTools() {
    const sws = PALETTE.map((c, i) => h('button', { type: 'button', class: 'sw' + (i === 0 ? ' sel' : ''), style: 'background:' + c, onclick: (e) => { D.color = c; D.eraser = false; document.querySelectorAll('.sw').forEach((x) => x.classList.remove('sel')); e.currentTarget.classList.add('sel'); } }));
    return h('div', null, h('div', { class: 'tools' }, sws),
      h('div', { class: 'tools' },
        [[4, '·'], [9, '●'], [18, '⬤']].map(([w, t]) => h('button', { type: 'button', class: 'tb', onclick: () => (D.w = w) }, t)),
        h('button', { type: 'button', class: 'tb', onclick: () => { D.color = '#fffdf6'; D.w = 26; document.querySelectorAll('.sw').forEach((x) => x.classList.remove('sel')); } }, '🧽'),
        h('button', { type: 'button', class: 'tb', onclick: () => net.send({ t: 'undo' }) }, '↩️'),
        h('button', { type: 'button', class: 'tb', onclick: () => net.send({ t: 'clr' }) }, '🗑️')));
  }
  function bindDraw() {
    let drawing = false, buf = [], last = 0, sid = 0;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const flush = (first) => { if (!buf.length) return; net.send({ t: 'seg', id: sid, c: D.color, w: D.w, p: buf, n: first }); buf = []; };
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); drawing = true; sid = Date.now() + '' + net.myId; const [x, y] = pos(e); buf = [x, y, x + 0.0001, y]; flush(true); last = Date.now(); });
    cv.addEventListener('pointermove', (e) => { if (!drawing) return; const [x, y] = pos(e); buf.push(x, y); if (Date.now() - last > 50) { flush(false); buf.push(x, y); last = Date.now(); } });
    const up = () => { if (!drawing) return; drawing = false; flush(false); buf = []; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  function addSeg(m) {
    let st = S.strokes.find((s) => s.id === m.id);
    if (!st) { st = { id: m.id, c: m.c, w: m.w, p: [] }; S.strokes.push(st); }
    const startAt = st.p.length ? st.p.length - 2 : 0;
    st.p.push(...m.p);
    if (ctx) drawStroke(st, Math.max(0, startAt));
  }
  function drawStroke(st, from) {
    const W = cv.width;
    ctx.strokeStyle = st.c; ctx.lineWidth = st.w * (W / 640) * 0.75; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(st.p[from] * W, st.p[from + 1] * W);
    for (let i = from + 2; i < st.p.length; i += 2) ctx.lineTo(st.p[i] * W, st.p[i + 1] * W);
    ctx.stroke();
  }
  function redraw() { if (!ctx) return; ctx.fillStyle = '#fffdf6'; ctx.fillRect(0, 0, cv.width, cv.height); S.strokes.forEach((s) => drawStroke(s, 0)); }

  function revealScreen(m) {
    screen(root, h('div', { class: 'card reveal' }, h('div', { class: 'lbl' }, m.why), h('div', null, 'الكلمة كانت'), h('div', { class: 'w' }, m.word), scoreboard(net, S.scores), h('div', { class: 'hint' }, 'الجولة الجاية بعد لحظات...')));
  }
  function finalScreen() {
    screen(root, h('div', { class: 'hero' }, h('div', { class: 'hero-ic' }, '🏆'), h('h1', null, 'النتيجة النهائية')),
      h('div', { class: 'card' }, scoreboard(net, S.scores, { crown: true }), h('button', { class: 'btn big', onclick: () => location.reload() }, 'العب مرة ثانية')));
  }
})();
