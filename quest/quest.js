(function () {
  const { h, $, lobby, screen, rnd, shuffle } = FG;
  const root = document.getElementById('app');
  const SYM = ['🐪', '🦅', '🌙', '⭐', '🔥', '🌊'];
  let net, host = null, ui = {}, my = {};
  lobby({ key: 'quest', title: 'كنز اللؤلؤ', icon: '🦪', tag: 'مغامرة تعاونية: كل واحد يشوف جزء من اللغز', min: 2, max: 8, root, onReady: start });

  function start(n) {
    net = n;
    net.on((from, m) => { if (from !== 'H') { if (net.isHost && host) hostMsg(from, m); return; } if (m.t[0] !== '_') onMsg(m); });
    if (net.isHost) { host = { stage: 0, t0: Date.now() }; setTimeout(() => begin(1), 400); }
  }
  const pl = (id) => net.players.find((p) => p.id === id) || { name: '؟', avatar: '' };

  /* ---------- host ---------- */
  function begin(stage) {
    host.stage = stage; host.in = [];
    const ids = net.players.map((p) => p.id);
    if (stage === 1) {
      host.seq = Array.from({ length: 4 }, () => SYM[rnd(6)]); host.reader = ids[rnd(ids.length)];
      net.bcast({ t: 'stage', n: 1, reader: host.reader });
      net.sendTo(host.reader, { t: 'secret', seq: host.seq });
    } else if (stage === 2) {
      const nums = shuffle(ids.map((_, i) => i + 1)); host.nums = {}; ids.forEach((id, i) => (host.nums[id] = nums[i])); host.pulled = [];
      net.bcast({ t: 'stage', n: 2, total: ids.length });
      ids.forEach((id) => net.sendTo(id, { t: 'secret', num: host.nums[id] }));
    } else if (stage === 3) {
      host.hold = {}; host.prog = 0;
      net.bcast({ t: 'stage', n: 3 });
      clearInterval(host.iv);
      host.iv = setInterval(() => {
        const all = net.players.length && net.players.every((p) => host.hold[p.id]);
        host.prog = all ? host.prog + 0.2 : Math.max(0, host.prog - 0.4);
        net.bcast({ t: 'prog', v: Math.min(1, host.prog / 2.5), n: Object.values(host.hold).filter(Boolean).length });
        if (host.prog >= 2.5) { clearInterval(host.iv); hostWin(); }
      }, 200);
    }
  }
  function hostWin() { net.bcast({ t: 'win', time: Date.now() - host.t0 }); }
  function hostMsg(from, m) {
    if (host.stage === 1 && m.t === 'sym') {
      if (m.s === host.seq[host.in.length]) { host.in.push(m.s); net.bcast({ t: 'prog1', in: host.in, who: from, ok: 1 });
        if (host.in.length === 4) setTimeout(() => begin(2), 1200); }
      else { host.in = []; net.bcast({ t: 'prog1', in: [], who: from, ok: 0 }); }
    } else if (host.stage === 2 && m.t === 'pull') {
      if (host.pulled.includes(from)) return;
      const expect = host.pulled.length + 1;
      if (host.nums[from] === expect) { host.pulled.push(from); net.bcast({ t: 'prog2', pulled: host.pulled, ok: 1, who: from });
        if (host.pulled.length === net.players.length) setTimeout(() => begin(3), 1200); }
      else { host.pulled = []; net.bcast({ t: 'prog2', pulled: [], ok: 0, who: from }); }
    } else if (host.stage === 3 && m.t === 'hold') host.hold[from] = !!m.v;
  }

  /* ---------- client ---------- */
  const bubbles = () => [0, 1, 2, 3, 4].map((i) => h('i', { class: 'bub', style: `left:${10 + i * 19}%;bottom:0;width:${10 + i * 4}px;height:${10 + i * 4}px;animation-delay:${i * 1.1}s` }));
  function toast(t) { const e = h('div', { class: 'toast' }, t); document.body.append(e); setTimeout(() => e.remove(), 2200); }
  function stg(n) { return h('div', { class: 'stg' }, [1, 2, 3].map((i) => h('span', { class: i <= n ? 'on' : '' }))); }
  function onMsg(m) {
    if (m.t === 'stage') stage(m);
    else if (m.t === 'secret') secret(m);
    else if (m.t === 'prog1') { if (ui.seq) { ui.seq.forEach((e, i) => e.className = i < m.in.length ? 'on' : 'q'); if (!m.ok) { toast('❌ ' + pl(m.who).name + ' غلط! نبدأ من جديد'); FG.sfx('bad'); } else FG.sfx('ok'); } }
    else if (m.t === 'prog2') { if (ui.lev) renderLev(m.pulled); if (!m.ok) { toast('❌ الترتيب غلط! ' + pl(m.who).name + ' سحب بدري. نعيد'); FG.sfx('bad'); } else FG.sfx('key'); }
    else if (m.t === 'prog') { if (ui.bar) { ui.bar.style.width = m.v * 100 + '%'; ui.cnt.textContent = m.n + '/' + net.players.length + ' ضاغطين'; } }
    else if (m.t === 'win') { FG.sfx('win'); win(m); }
  }
  function stage(m) {
    my = {}; ui = {};
    if (m.n === 1) {
      ui.seq = [0, 1, 2, 3].map(() => h('span', { class: 'q' }, '؟'));
      ui.secret = h('div', { class: 'seq' });
      const reader = m.reader === net.myId;
      screen(root, stg(1), h('div', { class: 'scene' }, bubbles(), h('div', { class: 'big' }, '🦪'), h('h2', null, 'ختم المعبد البحري'),
        h('p', null, reader ? 'أنت اللي تشوف الرموز! قول لهم بالترتيب بدون ما تشاركهم الشاشة' : pl(m.reader).avatar + ' ' + pl(m.reader).name + ' يشوف الرموز السرية. اسألوه وادخلوها بالترتيب')),
        h('div', { class: 'panel' }, reader ? h('div', null, h('div', { class: 'lbl' }, 'الرموز السرية (لك أنت بس)'), ui.secret) : null,
          h('div', { class: 'lbl' }, 'اللي دخلتوه'), h('div', { class: 'seq' }, ui.seq),
          h('div', { class: 'syms' }, SYM.map((s) => h('button', { type: 'button', onclick: () => net.send({ t: 'sym', s }) }, s)))));
    } else if (m.n === 2) {
      ui.num = h('div', { class: 'numb' }, '؟'); ui.lev = h('div', { class: 'lev' });
      screen(root, stg(2), h('div', { class: 'scene s2' }, bubbles(), h('div', { class: 'big' }, '🔮'), h('h2', null, 'رافعات الكهف'),
        h('p', null, 'كل واحد معه رقم سري. اسحبوا الرافعات بالترتيب من 1 لين ' + m.total + '. تفاهموا بالكلام!')),
        h('div', { class: 'panel' }, h('div', { class: 'lbl' }, 'رقمك (سر!)'), ui.num, ui.lev,
          h('button', { class: 'btn big', onclick: () => net.send({ t: 'pull' }) }, '🪢 اسحب رافعتي')));
      renderLev([]);
    } else if (m.n === 3) {
      ui.bar = h('i'); ui.cnt = h('div', { class: 'hint' }, '0/' + net.players.length + ' ضاغطين');
      const b = h('button', { class: 'btn hold', type: 'button' }, '✋ اضغط وامسك');
      const set = (v) => { b.classList.toggle('on', v); b.textContent = v ? '👏 ممسك! لا تترك' : '✋ اضغط وامسك'; net.send({ t: 'hold', v }); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); set(true); });
      ['pointerup', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => set(false)));
      screen(root, stg(3), h('div', { class: 'scene s3' }, bubbles(), h('div', { class: 'big' }, '💎'), h('h2', null, 'باب الكنز'), h('p', null, 'كلكم اضغطوا وامسكوا بنفس الوقت لين ينفتح الباب!')),
        h('div', { class: 'panel' }, b, h('div', { class: 'bar' }, ui.bar), ui.cnt));
    }
  }
  function renderLev(pulled) {
    ui.lev.innerHTML = '';
    net.players.forEach((p) => ui.lev.append(h('div', { class: pulled.includes(p.id) ? 'pulled' : '' }, p.avatar)));
  }
  function secret(m) {
    if (m.seq && ui.secret) ui.secret.append(...m.seq.map((s) => h('span', null, s)));
    if (m.num && ui.num) ui.num.textContent = m.num;
  }
  function win(m) {
    const s = Math.round(m.time / 1000);
    screen(root, h('div', { class: 'hero' }, h('div', { class: 'hero-ic' }, '🏆'), h('h1', null, 'لقيتوا كنز اللؤلؤ!'), h('p', null, 'الوقت: ' + Math.floor(s / 60) + ' د ' + (s % 60) + ' ث')),
      h('div', { class: 'card center' }, h('div', { style: 'font-size:60px' }, '🦪✨'), h('p', null, 'شغل فريق ممتاز يا شباب!'), h('div', { class: 'plist' }, net.players.map((p) => h('div', { class: 'pl', style: 'border-color:' + p.color }, h('span', { class: 'pa' }, p.avatar), p.name))),
        h('button', { class: 'btn big', onclick: () => location.reload() }, 'العب مرة ثانية')));
  }
})();
