/* Abgleich zwischen Kasse und Küche.
   Jede Änderung wird zuerst auf dem Gerät gespeichert (Ausgangsliste) und dann übertragen. Fällt das Netz aus, bleibt sie
   in der Liste und geht hinaus, sobald es wieder da ist. Der Server verarbeitet jede Änderung genau einmal (laufende
   Nummer je Gerät). Benachrichtigt wird über eine offene Verbindung (WebSocket); zusätzlich fragt jedes Gerät regelmäßig
   nach, damit auch ohne diese Verbindung nichts liegen bleibt. */
(function () {
  'use strict';
  var CFG = window.STAND;

  function randomId() {
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  /** Schlüssel in die Form XXXXX-XXXXX-XXXXX-XXXXX bringen; leer, wenn er nicht passt. */
  function cleanKey(s) {
    var t = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return t.length === 20 ? t.match(/.{5}/g).join('-') : '';
  }
  function shortHash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }

  /** Schlüssel aus dem Link (#…) oder vom letzten Mal. Er bleibt im Link stehen, damit auch ein Symbol auf dem
      Home-Bildschirm (eigener Speicher!) ihn mitbekommt. */
  function findKey() {
    var key = ''; try { key = cleanKey(decodeURIComponent(location.hash.slice(1))); } catch (e) { /* beschädigter Link */ }
    if (!key) key = cleanKey(read('stand.key'));
    if (key) { try { localStorage.setItem('stand.key', JSON.stringify(key)); } catch (e) { /* privater Modus */ } if (location.hash.slice(1) !== key) history.replaceState(null, '', '#' + key); }
    return key;
  }

  function Sync(role, key) {
    var self = this;
    this.role = role; this.key = key;
    this.ns = 'stand.' + role + '.' + shortHash(key);
    var saved = read(this.ns) || {};
    this.device = saved.device || randomId();
    // Laufende Nummer der Änderungen dieses Geräts. Beim Öffnen ein Sprung nach vorn: Hat das Gerät vor einem Absturz
    // nicht mehr alles gespeichert, wären neue Änderungen sonst für den Server „schon bekannt“.
    this.n = (saved.n || 0) + (saved.n ? 1000 : 0);
    this.epoch = saved.epoch == null ? null : saved.epoch;
    this.seq = saved.seq == null ? null : saved.seq;
    this.base = saved.base || {};                // Stand des Servers: id → Bestellung
    this.products = saved.products || null;
    this.topic = saved.topic || null;
    this.outbox = saved.outbox || [];
    this.offset = saved.offset || 0;             // Serverzeit minus Gerätezeit
    this.fails = 0; this.lastOk = 0; this.otherAt = null; this.keyError = false; this.joined = false; this.stopped = false;
    this.storageOk = true; this.loaded = this.epoch != null;
    this.listeners = {}; this.running = false; this.again = false; this.retried = {};
    this._view = null;
    window.addEventListener('online', function () { self.fails = 0; self.kick(); });
    window.addEventListener('offline', function () { self.emit('status'); });
    document.addEventListener('visibilitychange', function () { // nach dem Aufwecken: neue Verbindung statt auf die alte zu vertrauen
      if (document.hidden) { self.hiddenAt = Date.now(); return; }
      if (self.hiddenAt && Date.now() - self.hiddenAt > 15000) { self.closeSocket(); self.wsNext = 0; }
      self.fails = 0; self.kick();
    });
    window.addEventListener('pageshow', function () { self.kick(); });
    // Dieselbe Seite in zwei Tabs würde sich gegenseitig den Speicher überschreiben: Der zuletzt geöffnete gewinnt.
    var me = randomId(), tab = this.ns + '.tab';
    window.addEventListener('storage', function (e) { if (e.key === tab && e.newValue && e.newValue !== me && !self.stopped) { self.stopped = true; clearTimeout(self.timer); self.closeSocket(); self.emit('replaced'); } });
    try { localStorage.setItem(tab, me); } catch (e) { /* privater Modus */ }
  }
  var P = Sync.prototype;
  P.on = function (type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); return this; };
  P.emit = function (type, arg) { (this.listeners[type] || []).forEach(function (fn) { fn(arg); }); };
  P.now = function () { return Date.now() + this.offset; };
  P.save = function () {
    if (this.stopped) return;
    try {
      localStorage.setItem(this.ns, JSON.stringify({ device: this.device, n: this.n, epoch: this.epoch, seq: this.seq, base: this.base, products: this.products, topic: this.topic, outbox: this.outbox, offset: this.offset }));
      this.storageOk = true;
    } catch (e) { this.storageOk = false; }
  };

  /* ---------- Änderungen ---------- */
  P.push = function (op) {
    if (this.stopped) return;
    op.n = ++this.n; op.at = Math.round(this.now());
    this.outbox.push(op); this._view = null;
    if (this.holding) { this.held = true; return; }
    this.flush();
  };
  P.flush = function () { this.save(); this.emit('orders'); this.emit('status'); this.kick(); };
  /** Mehrere Änderungen auf einmal: nur einmal speichern, anzeigen und senden. */
  P.batch = function (fn) { this.holding = true; this.held = false; try { fn(); } finally { this.holding = false; } if (this.held) this.flush(); };
  /** Wartet diese Änderung noch auf die Übertragung? */
  P.waiting = function (id, f) { return this.outbox.some(function (op) { return op.id === id && (f ? op.f === f : op.t === 'put'); }); };
  P.put = function (o) { var id = randomId(); this.push({ t: 'put', id: id, pager: o.pager, items: o.items, total: o.total, note: o.note || '' }); return id; };
  P.set = function (id, f, v) { this.push({ t: 'set', id: id, f: f, v: v !== false }); };
  P.setProducts = function (list) { this.products = list; this.push({ t: 'products', products: list }); this.emit('products'); };
  P.reset = function () { this.push({ t: 'reset', epoch: this.epoch }); };

  /** Bestellungen, wie sie dieses Gerät gerade sieht: Stand des Servers plus noch nicht übertragene Änderungen. */
  P.orders = function () {
    if (this._view) return this._view;
    var map = {}, id;
    for (id in this.base) map[id] = this.base[id];
    this.outbox.forEach(function (op) {
      if (op.t === 'reset') { map = {}; return; }
      if (op.t === 'put' && !map[op.id]) map[op.id] = { id: op.id, no: null, pager: op.pager, items: op.items, total: op.total, note: op.note || null, at: op.at, seen: null, prep: null, ready: null, called: null, closed: null, cancelled: null, pending: true };
      if (op.t === 'set' && map[op.id]) { var c = Object.assign({}, map[op.id]); c[op.f] = op.v ? (c[op.f] || op.at) : null; map[op.id] = c; }
    });
    this._view = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.at - b.at || (a.no || 1e9) - (b.no || 1e9); });
    return this._view;
  };

  /* ---------- Übertragung ---------- */
  P.start = function () { this.kick(); };
  P.kick = function () { if (this.stopped) return; if (this.running) { this.again = true; return; } clearTimeout(this.timer); this.run(); };
  P.schedule = function () {
    var self = this, ms;
    if (this.stopped) return;
    if (this.fails) ms = Math.min(5000, 700 * this.fails);
    else if (CFG.local) ms = 1000;
    else ms = this.joined ? 5000 : 2500;
    clearTimeout(this.timer); this.timer = setTimeout(function () { self.run(); }, ms);
  };
  P.run = function () {
    var self = this, ops = this.outbox.slice(0, 50), ctl = 'AbortController' in window ? new AbortController() : null;
    this.running = true; this.again = false;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    var headers = { 'Content-Type': 'application/json' }; if (CFG.apikey) headers.apikey = CFG.apikey;
    fetch(CFG.api, { method: 'POST', headers: headers, cache: 'no-store', signal: ctl ? ctl.signal : undefined,
      body: JSON.stringify({ p_key: this.key, p_device: this.device, p_role: this.role, p_epoch: this.epoch, p_since: this.seq, p_ops: ops }) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (r) {
        if (r.error === 'key') { self.keyError = true; self.stopped = true; self.emit('status'); return; }
        if (r.error) throw new Error(r.error);
        self.apply(r, ops); self.fails = 0; self.lastOk = Date.now();
        if (ops.length) self.poke();
        if (self.outbox.length) self.again = true;
      })
      .catch(function () { self.fails++; })
      .then(function () {
        clearTimeout(timer); self.running = false; self.emit('status');
        if (self.stopped) return;
        if (self.again && !self.fails) self.kick(); else self.schedule();
        self.openSocket();
      });
  };
  P.apply = function (r, sent) {
    var self = this, changed = r.full || r.orders.length > 0 || sent.length > 0;
    this.offset = r.now - Date.now(); this.otherAt = r.other; this.loaded = true;
    var newEpoch = this.epoch !== null && this.epoch !== r.epoch;
    if (r.full) this.base = {};
    r.orders.forEach(function (o) { self.base[o.id] = o; });
    this.epoch = r.epoch; this.seq = r.seq; this.topic = r.topic; this.name = r.name;
    if (sent.length) {
      var last = sent[sent.length - 1].n;
      this.outbox = this.outbox.filter(function (op) { return op.n > last; });
      // Sicherheitsnetz: Eine bestätigte Bestellung muss beim Server liegen. Fehlt sie, unter neuer Gerätenummer erneut senden.
      var reset = sent.some(function (op) { return op.t === 'reset'; });
      if (reset && !newEpoch && !this.outbox.some(function (op) { return op.t === 'reset'; })) this.emit('refused');
      var lost = reset ? [] : sent.filter(function (op) { return op.t === 'put' && !self.base[op.id]; });
      if (lost.length) {
        var retry = lost.filter(function (op) { return !self.retried[op.id] && r.bad.indexOf(op.n) < 0; }), dead = lost.filter(function (op) { return retry.indexOf(op) < 0; });
        // samt allem, was in derselben Sendung zu diesen Bestellungen gehört (z. B. ein Storno)
        var again = sent.filter(function (op) { return retry.some(function (x) { return x.id === op.id; }); });
        if (again.length) {
          again.forEach(function (op) { self.retried[op.id] = true; });
          this.device = randomId(); this.n = 0;
          this.outbox = again.concat(this.outbox).map(function (op) { var c = Object.assign({}, op); c.n = ++self.n; return c; });
        }
        if (dead.length) this.emit('lost', dead);
      }
    }
    if (r.products) this.products = r.products;
    this._view = null;
    if (changed || newEpoch) this.save();
    if (newEpoch) this.emit('newday');
    if (r.products) this.emit('products');
    if (changed) this.emit('orders');
  };

  /* ---------- Sofort-Benachrichtigung (Supabase Realtime, Kanal mit geheimem Namen) ---------- */
  P.openSocket = function () {
    var self = this;
    if (CFG.local || !CFG.ws || !this.topic || this.ws || this.stopped || !('WebSocket' in window)) return;
    if (this.wsNext && Date.now() < this.wsNext) return;
    this.wsNext = Date.now() + 5000;
    var ws, ref = 1, topic = 'realtime:' + this.topic, alive = Date.now(), beat;
    try { ws = new WebSocket(CFG.ws + '?apikey=' + encodeURIComponent(CFG.apikey) + '&vsn=1.0.0'); } catch (e) { return; }
    this.ws = ws;
    var send = function (t, event, payload) { if (ws.readyState === 1) ws.send(JSON.stringify({ topic: t, event: event, payload: payload, ref: String(++ref), join_ref: t === topic ? '1' : null })); };
    var gone = function () { if (self.ws !== ws) return; clearInterval(beat); self.ws = null; self.joined = false; self.poke_ = null; self.emit('status'); if (!self.running) self.schedule(); };
    ws.onopen = function () {
      ws.send(JSON.stringify({ topic: topic, event: 'phx_join', ref: '1', join_ref: '1', payload: { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: [], private: false } } }));
      beat = setInterval(function () { if (Date.now() - alive > 45000) { ws.close(); gone(); return; } send('phoenix', 'heartbeat', {}); }, 15000);
    };
    ws.onmessage = function (e) {
      alive = Date.now();
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.event === 'phx_reply' && m.ref === '1') { if (m.payload && m.payload.status === 'ok') { self.joined = true; self.emit('status'); self.kick(); } else ws.close(); }
      else if (m.event === 'broadcast') self.kick();
      else if (m.topic === topic && (m.event === 'phx_close' || m.event === 'phx_error')) ws.close();
    };
    ws.onclose = gone; ws.onerror = function () { try { ws.close(); } catch (e) { /* schon zu */ } gone(); };
    this.poke_ = function () { send(topic, 'broadcast', { type: 'broadcast', event: 'neu', payload: {} }); };
  };
  P.closeSocket = function () { var ws = this.ws; this.ws = null; this.joined = false; this.poke_ = null; if (ws) ws.close(); };
  P.poke = function () { if (this.joined && this.poke_) this.poke_(); };

  /** Zustand für die Anzeige: online = letzter Abgleich gelungen; other = Gegenstelle war in den letzten 25 s da. */
  P.status = function () {
    return { online: this.lastOk > 0 && this.fails < 2, everOnline: this.lastOk > 0, pending: this.outbox.length, instant: this.joined || CFG.local,
      other: this.otherAt != null && this.now() - this.otherAt < 25000, otherAt: this.otherAt, keyError: this.keyError, storageOk: this.storageOk };
  };

  window.StandSync = { Sync: Sync, findKey: findKey, cleanKey: cleanKey, randomId: randomId };
})();
