/* Family Games shared lib: tiny room-code multiplayer over WebRTC (PeerJS), Arabic UI helpers */
(function () {
  const AVATARS = ['🐪', '🦅', '🐎', '🐢', '🐬', '🦊', '🐯', '🐼', '🦁', '🐸', '🦄', '🐙'];
  const COLORS = ['#ff5d73', '#ffb703', '#2ec4b6', '#4cc9f0', '#9b5de5', '#f15bb5', '#80ed99', '#ff8c42', '#00bbf9', '#e63946', '#06d6a0', '#8d99ae'];
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const $ = (s, r) => (r || document).querySelector(s);
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'html') e.innerHTML = v;
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
    return e;
  }
  const rnd = (n) => Math.floor(Math.random() * n);
  function makeCode() { let s = ''; for (let i = 0; i < 4; i++) s += CODE_CHARS[rnd(CODE_CHARS.length)]; return s; }

  /* ---------- networking ---------- */
  // net: {isHost, myId, players[], onmsg(from,msg), send(msg) (client->host), bcast(msg) (host->all incl. self), sendTo(id,msg)}
  function createNet(gameKey) {
    const net = {
      isHost: false, myId: null, code: null, players: [], conns: {}, peer: null, hostConn: null,
      handlers: [], onplayers: null, onclose: null,
      on(fn) { net.handlers.push(fn); },
      emit(from, msg) { net.handlers.forEach((f) => f(from, msg)); },
      send(msg) { if (net.isHost) net.emit(net.myId, msg); else if (net.hostConn && net.hostConn.open) net.hostConn.send(msg); },
      bcast(msg) { Object.values(net.conns).forEach((c) => c.open && c.send(msg)); net.emit('H', msg); },
      sendTo(id, msg) { if (id === net.myId) net.emit('H', msg); else { const c = net.conns[id]; c && c.open && c.send(msg); } },
      me() { return net.players.find((p) => p.id === net.myId); },
      pushPlayers() { net.bcast({ t: '_players', players: net.players }); },
    };
    const pid = (code) => 'fgq-' + gameKey + '-' + code;
    net.host = function (profile, cb, tries) {
      tries = tries || 0;
      const code = makeCode();
      const peer = new Peer(pid(code), { debug: 0 });
      peer.on('open', () => {
        net.isHost = true; net.peer = peer; net.code = code; net.myId = 'p0';
        net.players = [Object.assign({ id: 'p0', host: true }, profile)];
        cb(null, code);
      });
      peer.on('error', (e) => {
        if (e.type === 'unavailable-id' && tries < 5) { peer.destroy(); return net.host(profile, cb, tries + 1); }
        if (!net.isHost) cb(e); else if (net.onclose) net.onclose('error');
      });
      let n = 0;
      peer.on('connection', (conn) => {
        conn.on('open', () => {
          if (net.locked || net.players.length >= (net.max || 8)) { conn.send({ t: '_full' }); setTimeout(() => conn.close(), 300); return; }
          const id = 'p' + (++n);
          conn._pid = id; net.conns[id] = conn;
        });
        conn.on('data', (m) => {
          if (m.t === '_hello') {
            const id = conn._pid; if (!id) return;
            const used = net.players.map((p) => p.avatar);
            let av = m.avatar; if (used.includes(av)) av = AVATARS.find((a) => !used.includes(a)) || av;
            const p = { id, name: String(m.name || 'لاعب').slice(0, 14), avatar: av, color: COLORS[net.players.length % COLORS.length] };
            net.players.push(p);
            conn.send({ t: '_welcome', id, code: net.code });
            net.pushPlayers();
            return;
          }
          if (conn._pid) net.emit(conn._pid, m);
        });
        conn.on('close', () => {
          const id = conn._pid; if (!id) return;
          delete net.conns[id];
          net.players = net.players.filter((p) => p.id !== id);
          net.pushPlayers();
          net.emit(id, { t: '_left' });
        });
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    };
    net.join = function (code, profile, cb) {
      code = code.trim().toUpperCase();
      const peer = new Peer({ debug: 0 });
      let done = false;
      const fail = (why) => { if (!done) { done = true; cb(why); try { peer.destroy(); } catch (e) {} } };
      const to = setTimeout(() => fail('timeout'), 15000);
      peer.on('error', (e) => fail(e.type === 'peer-unavailable' ? 'nocode' : 'net'));
      peer.on('open', () => {
        const conn = peer.connect(pid(code), { reliable: true });
        net.peer = peer; net.hostConn = conn; net.code = code;
        conn.on('open', () => conn.send({ t: '_hello', name: profile.name, avatar: profile.avatar }));
        conn.on('data', (m) => {
          if (m.t === '_welcome') { net.myId = m.id; if (!done) { done = true; clearTimeout(to); cb(null, code); } return; }
          if (m.t === '_full') return fail('full');
          if (m.t === '_players') { net.players = m.players; }
          net.emit('H', m);
        });
        conn.on('close', () => { if (net.onclose) net.onclose('host-left'); });
      });
    };
    return net;
  }

  /* ---------- screens / lobby ---------- */
  function screen(root, ...kids) { root.innerHTML = ''; root.append(...kids); }

  // Lobby flow. opts: {key, title, icon, min, max, root, onReady(net) } -> calls onReady(net) when host presses start (all get it)
  function lobby(opts) {
    const root = opts.root;
    const net = createNet(opts.key); net.max = opts.max || 8;
    let avatar = AVATARS[rnd(AVATARS.length)];
    const saved = (() => { try { return localStorage.getItem('fg_name') || ''; } catch (e) { return ''; } })();
    function profile() { const v = ($('#nm') && $('#nm').value.trim()) || 'لاعب'; try { localStorage.setItem('fg_name', v); } catch (e) {} return { name: v, avatar }; }
    function home() {
      screen(root,
        h('div', { class: 'hero' }, h('div', { class: 'hero-ic' }, opts.icon), h('h1', null, opts.title), h('p', null, opts.tag || '')),
        h('div', { class: 'card' },
          h('label', null, 'اسمك'),
          h('input', { id: 'nm', maxlength: 14, placeholder: 'اكتب اسمك', value: saved, autocomplete: 'off' }),
          h('label', null, 'اختر شخصيتك'),
          h('div', { class: 'avs' }, AVATARS.map((a) => h('button', { type: 'button', class: 'av' + (a === avatar ? ' sel' : ''), onclick: (e) => { avatar = a; root.querySelectorAll('.av').forEach((b) => b.classList.remove('sel')); e.currentTarget.classList.add('sel'); } }, a))),
          h('button', { class: 'btn big', onclick: makeRoom }, 'إنشاء غرفة'),
          h('div', { class: 'or' }, 'أو انضم بكود'),
          h('div', { class: 'row' }, h('input', { id: 'cd', class: 'code', maxlength: 4, placeholder: 'XXXX', autocomplete: 'off', autocapitalize: 'characters', dir: 'ltr' }), h('button', { class: 'btn alt', onclick: joinRoom }, 'انضم')),
          h('div', { id: 'err', class: 'err' })));
    }
    function err(t) { const e = $('#err'); if (e) e.textContent = t; }
    function makeRoom() {
      const p = profile(); err('جاري إنشاء الغرفة...');
      net.host(p, (e) => { if (e) return err('تعذر إنشاء الغرفة. تأكد من الإنترنت وحاول مرة أخرى'); waiting(); });
    }
    function joinRoom() {
      const c = $('#cd').value.trim(); if (c.length < 4) return err('اكتب كود الغرفة (4 حروف)');
      const p = profile(); err('جاري الاتصال...');
      net.join(c, p, (e) => {
        if (e) return err(e === 'nocode' ? 'الكود غير صحيح أو الغرفة مغلقة' : e === 'full' ? 'الغرفة ممتلئة' : 'تعذر الاتصال. تأكد من الإنترنت وحاول مرة أخرى');
        waiting();
      });
    }
    function waiting() {
      const draw = () => {
        screen(root,
          h('div', { class: 'hero small' }, h('div', { class: 'hero-ic' }, opts.icon), h('h2', null, opts.title)),
          h('div', { class: 'card center' },
            h('div', { class: 'lbl' }, 'كود الغرفة'),
            h('div', { class: 'bigcode', dir: 'ltr' }, net.code),
            h('div', { class: 'hint' }, 'اطلب من العيلة تفتح نفس الرابط وتكتب الكود'),
            h('div', { class: 'plist' }, net.players.map((p) => h('div', { class: 'pl', style: 'border-color:' + p.color }, h('span', { class: 'pa' }, p.avatar), h('span', null, p.name), p.host ? h('small', null, 'المضيف') : null))),
            net.isHost
              ? h('button', { class: 'btn big', disabled: net.players.length < opts.min, onclick: () => { net.locked = true; net.bcast({ t: '_start' }); } }, net.players.length < opts.min ? 'بانتظار لاعبين (' + opts.min + ' على الأقل)' : 'ابدأ اللعبة')
              : h('div', { class: 'hint' }, 'بانتظار المضيف يبدأ اللعبة...')));
      };
      draw();
      net.on((from, m) => {
        if (m.t === '_players' || m.t === '_left') if (!started) draw();
        if (m.t === '_start' && !started) { started = true; opts.onReady(net); }
      });
      net.onclose = (why) => { if (!started || true) { screen(root, h('div', { class: 'card center' }, h('h2', null, 'انقطع الاتصال'), h('p', null, why === 'host-left' ? 'المضيف خرج من الغرفة' : 'حدثت مشكلة في الشبكة'), h('button', { class: 'btn big', onclick: () => location.reload() }, 'رجوع'))); } };
    }
    let started = false;
    home();
    return net;
  }

  function scoreboard(net, scores, opts) {
    opts = opts || {};
    const rows = net.players.map((p) => ({ p, s: scores[p.id] || 0 })).sort((a, b) => b.s - a.s);
    return h('div', { class: 'sb' }, rows.map((r, i) => h('div', { class: 'sbr' + (i === 0 && opts.crown ? ' first' : '') },
      h('span', { class: 'rk' }, i === 0 && opts.crown ? '👑' : i + 1), h('span', { class: 'pa' }, r.p.avatar), h('span', { class: 'nm' }, r.p.name), h('span', { class: 'pts' }, r.s))));
  }

  function norm(s) {
    return String(s).replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  
  let AC=null;
  function sfx(kind){try{
    AC=AC||new (window.AudioContext||window.webkitAudioContext)();if(AC.state==='suspended')AC.resume();
    const T={ok:[[660,.09],[880,.12]],bad:[[220,.15],[160,.2]],win:[[523,.12],[659,.12],[784,.12],[1047,.3]],tap:[[440,.05]],key:[[784,.1],[988,.1],[1319,.25]],jump:[[300,.06],[480,.08]]}[kind]||[];
    let t=AC.currentTime;T.forEach(([f,d])=>{const o=AC.createOscillator(),g=AC.createGain();o.type=kind==='bad'?'sawtooth':'sine';o.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.18,t+.02);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g);g.connect(AC.destination);o.start(t);o.stop(t+d+.02);t+=d*.9;});
  }catch(e){}}
  document.addEventListener('pointerdown',()=>{try{AC=AC||new (window.AudioContext||window.webkitAudioContext)();AC.resume&&AC.resume()}catch(e){}},{once:true});
  window.FG = { sfx, h, $, rnd, lobby, screen, scoreboard, norm, shuffle, AVATARS, COLORS, createNet };
})();
