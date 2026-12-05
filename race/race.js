(function () {
  const { h, $, lobby, screen, scoreboard, rnd } = FG;
  const root = document.getElementById('app');
  const LEN = 7500, RACES = 3, VW = 640; // track length, races, view width (world units)
  const PTS = [10, 7, 5, 4, 3, 2, 1, 1];
  let net; const S = { scores: {}, race: 0, racers: {}, fin: {}, order: [] };
  let host = null, cv, ctx, raf, me, track, goAt = 0, running = false, W = 0, H = 0, bar;

  lobby({ key: 'race', title: 'سباق الصحراء', icon: '🐪', tag: 'اقفز فوق العقبات وسبق العيلة للنهاية', min: 2, max: 8, root, onReady: start });

  function start(n) {
    net = n;
    net.players.forEach((p) => (S.scores[p.id] = 0));
    net.on((from, m) => {
      if (from !== 'H') { if (net.isHost && host) hostMsg(from, m); else if (net.isHost && m.t === 'fin') {} return; }
      if (m.t[0] !== '_') onMsg(m);
    });
    if (net.isHost) { host = { fin: [], timer: null }; setTimeout(newRace, 500); }
  }
  /* ---- host ---- */
  function newRace() {
    S.race++;
    host.fin = []; host.done = false;
    net.bcast({ t: 'ready', race: S.race, seed: 1 + rnd(1e6), goIn: 4000, total: RACES });
    clearTimeout(host.timer); host.timer = setTimeout(() => finish('انتهى الوقت'), 4000 + 70000);
  }
  function hostMsg(from, m) {
    if (m.t === 'pos') net.bcast({ t: 'pos', id: from, x: m.x, y: m.y, s: m.s });
    else if (m.t === 'fin' && !host.fin.includes(from)) {
      host.fin.push(from);
      net.bcast({ t: 'fin', id: from, place: host.fin.length, time: m.time });
      if (host.fin.length === 1) { clearTimeout(host.timer); host.timer = setTimeout(() => finish('x'), 25000); }
      if (host.fin.length >= net.players.length) { clearTimeout(host.timer); finish('الكل وصل'); }
    }
  }
  function finish() {
    if (host.done) return; host.done = true; clearTimeout(host.timer);
    host.fin.forEach((id, i) => (S.scores[id] = (S.scores[id] || 0) + (PTS[i] || 1)));
    const rest = net.players.map((p) => p.id).filter((id) => !host.fin.includes(id));
    rest.forEach((id) => (S.scores[id] = (S.scores[id] || 0) + 0));
    net.bcast({ t: 'result', order: host.fin.concat(rest), scores: S.scores, last: S.race >= RACES });
    if (S.race < RACES) host.timer = setTimeout(newRace, 7000);
  }
  /* ---- client ---- */
  function onMsg(m) {
    if (m.t === 'ready') readyScreen(m);
    else if (m.t === 'pos') { const r = S.racers[m.id]; if (r && m.id !== net.myId) { r.tx = m.x; r.ty = m.y; r.st = m.s; } }
    else if (m.t === 'fin') { S.fin[m.id] = m.place; if (m.id === net.myId) me.place = m.place; toast(nameOf(m.id) + ' وصل المركز ' + m.place); }
    else if (m.t === 'result') { FG.sfx('win'); S.scores = m.scores; cancelAnimationFrame(raf); running = false; resultScreen(m); }
  }
  const pl = (id) => net.players.find((p) => p.id === id) || { name: '؟', avatar: '🐪', color: '#fff' };
  const nameOf = (id) => pl(id).name;
  function toast(t) { const e = h('div', { class: 'toast' }, t); document.body.append(e); setTimeout(() => e.remove(), 1800); }

  function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  function makeTrack(seed) {
    const r = rng(seed), obs = [], pads = [];
    let x = 900;
    while (x < LEN - 500) {
      const k = r();
      if (k < 0.62) obs.push({ x, t: r() < 0.5 ? 'rock' : 'cactus', w: 46 });
      else if (k < 0.8) pads.push({ x, w: 80 });
      else { obs.push({ x, t: 'rock', w: 46 }); obs.push({ x: x + 90, t: 'cactus', w: 46 }); }
      x += 280 + r() * 260;
    }
    return { obs, pads };
  }

  function readyScreen(m) {
    S.fin = {}; S.race = m.race; track = makeTrack(m.seed);
    S.racers = {}; net.players.forEach((p) => (S.racers[p.id] = { x: 0, y: 0, tx: 0, ty: 0, st: 0 }));
    me = { x: 0, y: 0, vy: 0, speed: 0, stumble: 0, boost: 0, place: 0, done: false, t0: 0, jumps: 0, lastSend: 0 };
    goAt = performance.now() + m.goIn; running = true;
    cv = h('canvas', { id: 'cv' }); ctx = cv.getContext('2d');
    bar = h('div', { class: 'prog' }, h('span', { class: 'fl' }, '🏁'),
      net.players.map((p) => h('span', { class: 'pm', id: 'pm' + p.id, style: 'left:2%' }, p.avatar)));
    const jb = h('button', { class: 'btn big jbtn', onpointerdown: (e) => { e.preventDefault(); jump(); } }, '⬆️ اقفز');
    screen(root, h('div', { class: 'top' }, h('span', { class: 'pill' }, 'السباق ' + m.race + '/' + m.total), h('span', { class: 'pill' }, pl(net.myId).avatar + ' ' + pl(net.myId).name)), bar, cv, jb);
    sizeCanvas(); window.onresize = sizeCanvas;
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); jump(); });
    window.onkeydown = (e) => { if (e.code === 'Space' || e.key === 'ArrowUp') { e.preventDefault(); jump(); } };
    last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  }
  function sizeCanvas() {
    const r = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = cv.clientWidth || 360; const cssH = Math.round(cssW * 0.92);
    cv.style.height = cssH + 'px'; cv.width = Math.round(cssW * r); cv.height = Math.round(cssH * r); W = cv.width; H = cv.height;
  }
  function jump() { if (!running || performance.now() < goAt || me.done) return; if (me.y === 0 && me.stumble <= 0) { me.vy = 900; me.jumps++; FG.sfx('jump'); } }

  let last = 0, ghostT = 0;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const going = now >= goAt;
    if (going && !me.done) {
      if (!me.t0) me.t0 = now;
      const base = 330;
      me.stumble = Math.max(0, me.stumble - dt); me.boost = Math.max(0, me.boost - dt);
      const target = base * (me.boost > 0 ? 1.55 : 1) * (me.stumble > 0 ? 0.3 : 1);
      me.speed += (target - me.speed) * Math.min(1, dt * 6);
      me.x += me.speed * dt;
      me.vy -= 2500 * dt; me.y += me.vy * dt; if (me.y <= 0) { me.y = 0; me.vy = 0; }
      for (const o of track.obs) if (!o.hit && Math.abs(o.x - me.x) < o.w * 0.55 && me.y < 38) { o.hit = true; me.stumble = 0.8; }
      for (const p of track.pads) if (!p.used && Math.abs(p.x - me.x) < p.w / 2 && me.y < 20) { p.used = true; me.boost = 1.3; }
      if (me.x >= LEN) { me.done = true; me.x = LEN; net.send({ t: 'fin', time: Math.round(now - me.t0) }); }
      if (now - me.lastSend > 90) { me.lastSend = now; net.send({ t: 'pos', x: Math.round(me.x), y: Math.round(me.y), s: me.stumble > 0 ? 1 : me.boost > 0 ? 2 : 0 }); }
    }
    for (const id in S.racers) if (id !== net.myId) { const r = S.racers[id]; r.x += (r.tx - r.x) * Math.min(1, dt * 8); r.y += (r.ty - r.y) * Math.min(1, dt * 8); }
    S.racers[net.myId].x = me.x;
    for (const p of net.players) { const e = document.getElementById('pm' + p.id); if (e) e.style.left = (3 + 94 * Math.min(1, (p.id === net.myId ? me.x : S.racers[p.id].x) / LEN)) + '%'; }
    draw(now, going);
  }

  function draw(now, going) {
    const sc = W / VW, g = H * 0.72;
    const camX = me.x - 150;
    // sky
    let gr = ctx.createLinearGradient(0, 0, 0, g); gr.addColorStop(0, '#2b1f6b'); gr.addColorStop(0.45, '#e0568a'); gr.addColorStop(1, '#ffc46b');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    // sun
    ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(W * 0.75, g * 0.55, W * 0.12, 0, 7); ctx.fill();
    ctx.globalAlpha = .25; ctx.beginPath(); ctx.arc(W * 0.75, g * 0.55, W * 0.18, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    // stars
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    for (let i = 0; i < 18; i++) { const sx = ((i * 97 - camX * 0.03) % 640 + 640) % 640; ctx.fillRect(sx * sc, (i * 37 % 100) / 100 * g * 0.4, 2, 2); }
    // far skyline (Doha towers)
    ctx.fillStyle = '#6b3a7a';
    for (let i = -1; i < 14; i++) { const bx = (i * 120 - (camX * 0.12) % 120) * sc, bh = (40 + ((i + 99) * 53 % 70)) * sc; ctx.fillRect(bx, g - bh, 34 * sc, bh); if (i % 3 === 0) ctx.fillRect(bx + 10 * sc, g - bh - 22 * sc, 8 * sc, 22 * sc); }
    // dunes parallax
    dune('#d9824f', 0.25, 70, 0.012, g, camX, sc, 0); dune('#eaa05f', 0.45, 45, 0.02, g, camX, sc, 2);
    // ground
    gr = ctx.createLinearGradient(0, g, 0, H); gr.addColorStop(0, '#f6c77a'); gr.addColorStop(1, '#e3a24f'); ctx.fillStyle = gr; ctx.fillRect(0, g, W, H - g);
    ctx.fillStyle = 'rgba(160,90,30,.18)';
    for (let i = -1; i < 14; i++) { const gx = (i * 80 - camX % 80) * sc; ctx.fillRect(gx, g + (H - g) * 0.35, 40 * sc, 3 * sc); ctx.fillRect(gx + 30 * sc, g + (H - g) * 0.7, 30 * sc, 3 * sc); }
    // finish & start lines
    const fx = (LEN - camX) * sc + 150 * 0; flag(fx, g, sc); 
    // pads
    for (const p of track.pads) { const x = (p.x - camX) * sc; if (x < -100 || x > W + 100) continue; ctx.fillStyle = p.used ? '#9aa' : '#4cc9f0'; ctx.beginPath(); ctx.ellipse(x, g + 18 * sc, 44 * sc, 9 * sc, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = 16 * sc + 'px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('»»', x, g + 22 * sc); }
    // obstacles
    for (const o of track.obs) { const x = (o.x - camX) * sc; if (x < -80 || x > W + 80) continue; (o.t === 'rock' ? rock : cactus)(x, g + 6 * sc, sc, o.hit); }
    // racers: others behind, me front
    const ids = net.players.map((p) => p.id).filter((i) => i !== net.myId).concat(net.myId);
    ids.forEach((id, k) => {
      const isMe = id === net.myId, r = isMe ? me : S.racers[id];
      const x = (r.x - camX) * sc; if (x < -60 || x > W + 60) return;
      const y = g + (isMe ? 12 : 2 + (k % 4) * 5) * sc - (r.y || 0) * sc * 0.55;
      ctx.globalAlpha = isMe ? 1 : 0.7;
      ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(x, g + (isMe ? 16 : 6 + (k % 4) * 5) * sc, 24 * sc * (1 - (r.y || 0) / 400), 6 * sc, 0, 0, 7); ctx.fill();
      const bob = (r.st === 1 ? Math.sin(now / 40) * 4 : Math.sin(now / 90 + k) * 3) * sc;
      ctx.font = (isMe ? 46 : 36) * sc + 'px sans-serif'; ctx.textAlign = 'center'; ctx.save(); ctx.translate(x, y + bob - 8 * sc); if (r.st === 1) ctx.rotate(Math.sin(now / 50) * .25); ctx.scale(-1, 1); ctx.fillText(pl(id).avatar, 0, 0); ctx.restore();
      if (r.st === 2 || (isMe && me.boost > 0)) { ctx.fillStyle = '#4cc9f0'; for (let i = 0; i < 4; i++) ctx.fillRect(x - (30 + i * 12) * sc, y - (10 + i * 6) * sc, 14 * sc, 3 * sc); }
      if (r.st === 1 || (isMe && me.stumble > 0)) { ctx.font = 18 * sc + 'px sans-serif'; ctx.fillText('💫', x, y - 56 * sc); }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff'; ctx.font = 'bold ' + 12 * sc + 'px sans-serif'; ctx.fillText(pl(id).name, x, y - (isMe ? 62 : 50) * sc + 14 * sc * 0);
    });
    // countdown
    if (!going) { const n = Math.ceil((goAt - now) / 1000); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.font = 'bold ' + 110 * sc + 'px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(n > 3 ? 'استعد' : n, W / 2, H * 0.5); ctx.font = 'bold ' + 22 * sc + 'px sans-serif'; ctx.fillText('اضغط للقفز فوق الصخور والصبار', W / 2, H * 0.62); }
    else if (now - goAt < 800) { ctx.fillStyle = '#fff'; ctx.font = 'bold ' + 90 * sc + 'px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('انطلق!', W / 2, H * 0.45); }
    if (me.done) { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, H * .35, W, H * .25); ctx.fillStyle = '#fff'; ctx.font = 'bold ' + 40 * sc + 'px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🏁 المركز ' + (me.place || '...'), W / 2, H * .5); }
  }
  function dune(col, par, amp, fq, g, camX, sc, ph) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, g);
    for (let x = 0; x <= W; x += 8) { const wx = x / sc + camX * par; ctx.lineTo(x, g - (amp + Math.sin(wx * fq + ph) * amp * 0.5 + Math.sin(wx * fq * 2.3) * amp * 0.2) * sc * 0.6); }
    ctx.lineTo(W, g); ctx.fill();
  }
  function rock(x, y, sc, hit) { ctx.fillStyle = hit ? '#9a8a7a' : '#8d6e63'; ctx.beginPath(); ctx.moveTo(x - 26 * sc, y); ctx.quadraticCurveTo(x - 22 * sc, y - 34 * sc, x - 4 * sc, y - 32 * sc); ctx.quadraticCurveTo(x + 22 * sc, y - 34 * sc, x + 26 * sc, y); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.ellipse(x - 8 * sc, y - 22 * sc, 8 * sc, 4 * sc, -0.5, 0, 7); ctx.fill(); }
  function cactus(x, y, sc, hit) { ctx.fillStyle = hit ? '#7a9a7a' : '#2e9e5b'; rr(x - 7 * sc, y - 44 * sc, 14 * sc, 44 * sc, 7 * sc); rr(x - 22 * sc, y - 30 * sc, 10 * sc, 20 * sc, 5 * sc); rr(x + 12 * sc, y - 36 * sc, 10 * sc, 20 * sc, 5 * sc); ctx.fillRect(x - 20 * sc, y - 14 * sc, 16 * sc, 8 * sc); ctx.fillRect(x + 4 * sc, y - 20 * sc, 16 * sc, 8 * sc); }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.fill(); }
  function flag(x, g, sc) {
    if (x < -40 || x > W + 40) return;
    ctx.fillStyle = '#fff'; ctx.fillRect(x - 3 * sc, g - 110 * sc, 6 * sc, 120 * sc);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { ctx.fillStyle = (i + j) % 2 ? '#222' : '#fff'; ctx.fillRect(x + i * 12 * sc, g - 110 * sc + j * 12 * sc, 12 * sc, 12 * sc); }
  }

  function resultScreen(m) {
    window.onkeydown = null;
    const rows = m.order.map((id, i) => h('div', { class: 'sbr' + (i === 0 ? ' first' : '') }, h('span', { class: 'rk' }, i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1), h('span', { class: 'pa' }, pl(id).avatar), h('span', { class: 'nm' }, pl(id).name)));
    screen(root, h('div', { class: 'hero small' }, h('div', { class: 'hero-ic' }, m.last ? '🏆' : '🏁'), h('h2', null, m.last ? 'نتيجة البطولة' : 'ترتيب السباق ' + S.race)),
      h('div', { class: 'card' }, m.last ? null : h('div', { class: 'sb' }, rows), h('div', { class: 'lbl' }, 'مجموع النقاط'), scoreboard(net, S.scores, { crown: m.last }),
        m.last ? h('button', { class: 'btn big', onclick: () => location.reload() }, 'العب مرة ثانية') : h('div', { class: 'hint' }, 'السباق الجاي بعد لحظات...')));
  }
})();
