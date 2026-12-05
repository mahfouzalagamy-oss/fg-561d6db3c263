(function () {
  const { h, $, lobby, screen, scoreboard, rnd, shuffle } = FG;
  const root = document.getElementById('app');
  let net, host = null;
  const ROOMS = [
    { id: 'living', n: 'الصالة', bg: 'linear-gradient(180deg,#ffd9c0,#ffc6a0)', items: ['sofa', 'painting', 'plant', 'tv'] },
    { id: 'kitchen', n: 'المطبخ', bg: 'linear-gradient(180deg,#d9f2d0,#b8e6a8)', items: ['jar', 'fridge', 'pan', 'tea'] },
    { id: 'bed', n: 'غرفة النوم', bg: 'linear-gradient(180deg,#e0d4ff,#c8b6ff)', items: ['clock', 'bed', 'lamp', 'shirt'] },
    { id: 'kids', n: 'غرفة الأطفال', bg: 'linear-gradient(180deg,#ffe9a8,#ffd86b)', items: ['toybox', 'blocks', 'ball', 'bear'] },
    { id: 'bath', n: 'الحمام', bg: 'linear-gradient(180deg,#cdeffd,#a6dcf5)', items: ['tub', 'mirror', 'duck'] },
    { id: 'study', n: 'المكتب', bg: 'linear-gradient(180deg,#f3d7c4,#e2b999)', items: ['books', 'safe', 'pc'] },
  ];
  const IT = {
    sofa: ['🛋️', 'تحت المخدة...'], painting: ['🖼️', 'لوحة جميلة'], plant: ['🪴', 'تراب وبس، ولا شي!'], tv: ['📺', 'برنامج كرتون... مو وقته!'],
    jar: ['🍪', 'برطمان البسكويت'], fridge: ['🧊', 'عصير بارد وجبن. ولا مفتاح.'], pan: ['🍳', 'مقلاة فاضية'], tea: ['🫖', 'ريحة شاي كرك، بس مفتاح لا'],
    clock: ['⏰', 'ساعة المنبه'], bed: ['🛏️', 'مخدة ناعمة... زززز. لا شي'], lamp: ['💡', 'لمبة. ما فيها شي'], shirt: ['👕', 'غسيل نظيف، ولا شي مخبى'],
    toybox: ['🧸', 'صندوق الألعاب'], blocks: ['🧱', 'مكعبات! لا مفتاح بينها'], ball: ['⚽', 'كورة... محد يخبي مفتاح فيها'], bear: ['🐻', 'دبدوب نايم'],
    tub: ['🛁', 'فقاعات! لا شي'], mirror: ['🪞', 'مرآة'], duck: ['🦆', 'بطة مطاط تقول كواك'],
    books: ['📚', 'رف الكتب'], safe: ['🔐', 'الخزنة'], pc: ['💻', 'كمبيوتر مقفل بكلمة سر'],
  };
  const HINTS = ['ابحثوا في كل غرفة. المفتاح الأول مخبّأ في غرض عادي، جربوا الأغراض الصغيرة', 'في مكان ما أداة 🪛 تفتح الشي المقفول بالمسامير', 'الخزنة تحتاج 3 أرقام: اللوحة والمنبه والكتب. كل رقم يشوفه أول واحد يلمسه فقط، تبادلوا الأرقام!', 'اكتبوا الأرقام بالترتيب: الصالة ثم غرفة النوم ثم المكتب'];
  let S = { keys: 0, tool: false, opened: {}, seen: {}, t0: 0, finds: {} }, notes = {}, noteEl, keysEl, toolEl, houseEl, pending = null;

  lobby({ key: 'house', title: 'مفاتيح البيت', icon: '🔑', tag: 'تعاونوا وابحثوا عن المفاتيح الثلاثة لتفتحوا الباب', min: 2, max: 8, root, onReady: start });

  function start(n) {
    net = n;
    if (net.isHost) hostInit();
    net.on((from, m) => { if (from !== 'H') { if (net.isHost && host) hostMsg(from, m); return; } if (m.t[0] !== '_') onMsg(m); });
    S.t0 = Date.now(); render();
  }
  const nm = (id) => (net.players.find((p) => p.id === id) || { name: '؟', avatar: '' });

  /* host */
  function hostInit() { host = { k1: shuffle(['jar', 'plant', 'pan', 'lamp', 'ball', 'tea'])[0], tool: shuffle(['sofa', 'bed', 'blocks', 'tub', 'shirt'])[0], k2: shuffle(['toybox', 'pc', 'duck', 'fridge'])[0], code: [1 + rnd(9), rnd(10), rnd(10)], hint: 0, done: false }; }
  function pub() { return { keys: S.keys, tool: S.tool, opened: S.opened, seen: S.seen, finds: S.finds }; }
  function toastTo(id, t) { net.sendTo(id, { t: 'toast', x: t }); }
  function hostMsg(from, m) {
    if (host.done) return;
    if (m.t === 'tap') tap(from, m.id);
    else if (m.t === 'code') {
      if (S.opened.safe) return;
      if (String(m.c) === host.code.join('')) { S.opened.safe = 1; S.keys++; find(from); net.bcast({ t: 'state', s: pub(), ev: 'safe', who: from }); }
      else toastTo(from, '❌ الكود غلط!');
    } else if (m.t === 'hint') { net.bcast({ t: 'toast', x: '💡 ' + HINTS[Math.min(host.hint++, HINTS.length - 1)] }); }
    else if (m.t === 'door') {
      if (S.keys >= 3) { host.done = true; net.bcast({ t: 'win', time: Date.now() - S.t0, finds: S.finds }); }
      else toastTo(from, '🚪 الباب مقفول! نحتاج ' + (3 - S.keys) + ' مفاتيح إضافية');
    }
  }
  function find(id) { S.finds[id] = (S.finds[id] || 0) + 1; }
  function tap(from, id) {
    const st = (ev) => net.bcast({ t: 'state', s: pub(), ev, who: from });
    if (id === host.k1) { if (!S.opened[id]) { S.opened[id] = 1; S.keys++; find(from); st(id); } else toastTo(from, 'فاضي الحين'); return; }
    if (id === host.tool) { if (!S.tool) { S.tool = true; S.opened[id] = 1; find(from); st(id); } else toastTo(from, 'ما فيه غير غبار'); return; }
    if (id === host.k2) {
      if (S.opened[id]) return toastTo(from, 'فاضي الحين');
      if (!S.tool) return toastTo(from, '🔒 هذا مقفول بمسامير! نحتاج أداة');
      S.opened[id] = 1; S.keys++; find(from); st(id); return;
    }
    const digits = { painting: 0, clock: 1, books: 2 };
    if (id in digits) {
      if (S.seen[id]) return toastTo(from, S.seen[id] === from ? 'رقمك محفوظ في الدفتر 📝' : '👀 ' + nm(S.seen[id]).name + ' شاف الرقم هنا. اسأله!');
      S.seen[id] = from; S.opened[id] = 1; find(from);
      net.sendTo(from, { t: 'note', k: id, d: host.code[digits[id]], pos: digits[id] + 1 });
      st(id); return;
    }
    if (id === 'safe') { if (S.opened.safe) return toastTo(from, 'الخزنة فاضية'); return net.sendTo(from, { t: 'keypad' }); }
    if (id === 'mirror') return toastTo(from, '🪞 المفتاح الأخير في الخزنة. أرقامها مخبّأة في اللوحة والمنبه والكتب');
    toastTo(from, IT[id][0] + ' ' + IT[id][1]);
  }

  /* client */
  function onMsg(m) {
    if (m.t === 'state') {
      const prev = S; S = Object.assign(S, m.s); update(m.ev, m.who);
    } else if (m.t === 'toast') { toast(m.x); FG.sfx(/❌|🔒|مقفول/.test(m.x) ? 'bad' : 'tap'); }
    else if (m.t === 'note') { notes[m.pos] = m.d; toast('📝 سجّلت رقم! (الخانة ' + m.pos + ')'); update(); }
    else if (m.t === 'keypad') keypad();
    else if (m.t === 'win') { FG.sfx('win'); win(m); }
  }
  function toast(t) { const e = h('div', { class: 'toast' }, t); document.body.append(e); setTimeout(() => e.remove(), 2600); }

  function render() {
    keysEl = h('div', { class: 'keys' }, [0, 1, 2].map(() => h('span', null, '🔑')));
    toolEl = h('span', { class: 'pill' }, '🎒 فاضية');
    noteEl = h('div', { class: 'note' });
    houseEl = h('div', { class: 'grid' }, ROOMS.map(roomEl));
    screen(root,
      h('div', { class: 'hud' }, keysEl, toolEl, h('button', { class: 'btn small alt', onclick: () => net.send({ t: 'hint' }) }, '💡 تلميح')),
      h('div', { class: 'rf' }), h('div', { class: 'house' }, houseEl,
        h('button', { class: 'btn door', onclick: () => net.send({ t: 'door' }) }, '🚪 الباب الرئيسي')),
      noteEl,
      h('div', { class: 'who' }, net.players.map((p) => p.avatar + ' ' + p.name).join('  •  ')));
    update();
  }
  function roomEl(r) {
    return h('div', { class: 'room', style: 'background:' + r.bg }, h('div', { class: 'win' }), h('div', { class: 'rn' }, r.n),
      h('div', { class: 'items' }, r.items.map((id) => h('button', { class: 'it', id: 'i-' + id, type: 'button', onclick: () => net.send({ t: 'tap', id }) }, IT[id][0]))), h('div', { class: 'floor' }));
  }
  function update(ev, who) {
    if (!keysEl) return;
    [...keysEl.children].forEach((k, i) => k.classList.toggle('on', i < S.keys));
    toolEl.textContent = S.tool ? '🎒 🪛 مفك' : '🎒 فاضية';
    for (const id in S.opened) { const e = $('#i-' + id); if (e) e.classList.add('done'); }
    if (ev) { const e = $('#i-' + ev); if (e) { e.classList.remove('new'); void e.offsetWidth; e.classList.add('new'); } }
    if (S.keys > (S.pk || 0)) { FG.sfx('key'); toast('🔑 ' + nm(who).name + ' لقى مفتاح! (' + S.keys + '/3)'); }
    else if (S.tool && !S.pt) { FG.sfx('ok'); toast('🪛 ' + nm(who).name + ' لقى مفك!'); }
    else if (ev) FG.sfx('tap');
    S.pk = S.keys; S.pt = S.tool;
    const n = [1, 2, 3].map((i) => (notes[i] != null ? notes[i] : '؟')).join(' - ');
    const seenMine = Object.keys(notes).length;
    noteEl.textContent = '📝 دفتري (كود الخزنة): ' + n + (seenMine < 3 ? '   —   اسألوا بعض عن الأرقام الناقصة' : '');
  }
  function keypad() {
    let v = '';
    const disp = h('div', { class: 'disp' }, '');
    const close = () => m.remove();
    const press = (d) => { if (v.length < 3) { v += d; disp.textContent = v; } if (v.length === 3) { net.send({ t: 'code', c: v }); setTimeout(close, 150); } };
    const m = h('div', { class: 'modal' }, h('div', { class: 'card' }, h('h3', null, '🔐 كود الخزنة'), disp,
      h('div', { class: 'pad' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => h('button', { onclick: () => press(d) }, d)), h('button', { onclick: close }, '✖'), h('button', { onclick: () => press(0) }, 0), h('button', { onclick: () => { v = v.slice(0, -1); disp.textContent = v; } }, '⌫'))));
    document.body.append(m);
  }
  function win(m) {
    const s = Math.round(m.time / 1000);
    const rows = net.players.map((p) => ({ p, f: m.finds[p.id] || 0 }));
    screen(root, h('div', { class: 'hero' }, h('div', { class: 'hero-ic' }, '🎉'), h('h1', null, 'فتحتوا الباب!'), h('p', null, 'الوقت: ' + Math.floor(s / 60) + ' د ' + (s % 60) + ' ث')),
      h('div', { class: 'card' }, h('div', { class: 'lbl' }, 'كل واحد كم اكتشف'), h('div', { class: 'sb' }, rows.map((r) => h('div', { class: 'sbr' }, h('span', { class: 'pa' }, r.p.avatar), h('span', { class: 'nm' }, r.p.name), h('span', { class: 'pts' }, r.f)))),
        h('button', { class: 'btn big', onclick: () => location.reload() }, 'العب مرة ثانية')));
  }
})();
