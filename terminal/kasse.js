/* Kasse: Sweets antippen, Summe und Rückgeld sehen, Pager vergeben, an die Küche schicken, fertige Pager rufen. */
(function () {
  'use strict';
  var CFG = window.STAND, $ = UI.$, esc = UI.esc, money = UI.money;
  var LATE = 12 * 60000;                         // ab dann gilt eine Bestellung in der Küche als überfällig
  var key = StandSync.findKey();
  if (!key) { UI.setup('kasse'); return; }
  var sync = new StandSync.Sync('kasse', key), CART = sync.ns + '.bon';

  /* ---------- Bon ---------- */
  function empty() { return { lines: [], note: '', pager: null }; }   // pager: null = Vorschlag, 0 = ohne Pager
  var cart; try { cart = JSON.parse(localStorage.getItem(CART)) || empty(); } catch (e) { cart = empty(); }
  function saveCart() { try { localStorage.setItem(CART, JSON.stringify(cart)); } catch (e) { /* voll oder privat */ } }
  var paid = null;                               // zuletzt gesendet: Summe und Rückgeld bleiben bis zum nächsten Antippen stehen
  function total() { return cart.lines.reduce(function (s, l) { return s + l.p * l.q; }, 0); }
  function count(id) { return cart.lines.reduce(function (s, l) { return s + (l.id === id ? l.q : 0); }, 0); }
  function products() { return sync.products || CFG.products; }
  function change(id, d) {
    var l = cart.lines.filter(function (x) { return x.id === id; })[0], p; paid = null;
    // Mit dem ersten Produkt steht der Pager fest: Der Gast hat ihn vielleicht schon in der Hand, wenn ein anderer frei wird.
    if (!cart.lines.length && cart.pager === null) cart.pager = suggest();
    if (!l) { p = products().filter(function (x) { return x.id === id; })[0]; if (!p || d < 0) return; l = { id: p.id, name: p.name, p: p.price, q: 0, color: p.color }; cart.lines.push(l); }
    l.q = Math.min(99, l.q + d); if (l.q <= 0) cart.lines = cart.lines.filter(function (x) { return x !== l; });
    if (!cart.lines.length) { cart.note = ''; cart.pager = null; }
    saveCart(); draw();
  }

  /* ---------- Pager ---------- */
  var open = function (o) { return !o.closed && !o.cancelled; };
  function busy() { var m = {}; sync.orders().forEach(function (o) { if (o.pager && open(o)) m[o.pager] = o; }); return m; }
  /** Immer die kleinste freie Nummer: 1, 2, 3 … 30. Mit „Abgeholt“ ist eine Nummer frei und steht sofort wieder zur Wahl. */
  function suggest() { var b = busy(), p; for (p = 1; p <= CFG.pagers; p++) if (!b[p]) return p; return null; }
  function pager() { return cart.pager === null ? suggest() : cart.pager; }
  function label(o) { return o.pager ? 'Pager ' + o.pager : 'Nr. ' + (o.no || '…'); }

  var tap = UI.guard();                          // Doppeltipp auf „Fertig“ darf weder „Abgeholt“ noch den Nachbarn auslösen

  /* ---------- Aufbau ---------- */
  $('app').innerHTML =
    '<header class="top"><h1>Kasse</h1><div class="link" id="link" role="status"></div><nav><button type="button" id="b-orders">Bestellungen</button><button type="button" id="b-stats">Umsatz</button><button type="button" id="b-set">Einstellungen</button></nav></header>' +
    '<section class="board" id="board" aria-label="Pager"></section><button type="button" class="count" id="count"></button>' +
    '<main class="till"><section class="tiles" id="tiles" aria-label="Produkte"></section><section class="bon" aria-label="Bon">' +
    '<button type="button" class="bon__pager" id="pager"></button><ul class="lines" id="lines"></ul>' +
    '<div class="bon__tools"><button type="button" id="b-note"></button><button type="button" id="b-clear">Leeren</button></div>' +
    '<div class="sum"><em id="sum-l"></em><b class="n" id="sum"></b></div><div class="change" id="change"></div>' +
    '<button type="button" class="send" id="send"></button><p class="last" id="last"></p></section></main>' +
    '<div class="alarm" id="alarm" role="alert" hidden></div>';

  /** Lange Listen (Drinks) haben Bereiche: oben Reiter, darunter nur die Tasten des gewählten Bereichs. „*“ steht in jedem Bereich. */
  var tab = null;
  function many() { return products().some(function (p) { return p.cat; }); }
  function cat(p) { return p.cat || 'Weitere'; }
  function tabs(list) {
    var names = [], n = {}; list.forEach(function (p) { var c = cat(p); if (c !== '*' && names.indexOf(c) < 0) names.push(c); n[c] = (n[c] || 0) + count(p.id); });
    if (names.indexOf(tab) < 0) tab = names[0];
    return '<div class="tabs">' + names.map(function (c) { return '<button type="button" data-tab="' + esc(c) + '" aria-pressed="' + (c === tab) + '">' + esc(c) + (n[c] ? '<b class="n">' + n[c] + '</b>' : '') + '</button>'; }).join('') + '</div>';
  }
  function drawTiles() {
    var list = products().filter(function (p) { return !p.hidden; }), m = many(), head = m ? tabs(list) : '';
    $('tiles').className = 'tiles' + (m ? ' is-many' : ''); document.body.classList.toggle('many', m);
    if (m) list = list.filter(function (p) { return cat(p) === tab || p.cat === '*'; });
    UI.html($('tiles'), head + list.map(function (p) {
      var q = count(p.id);
      return '<div class="tile' + (p.img ? '' : ' no-img') + (p.out ? ' is-out' : '') + (q ? ' has-q' : '') + '"' + (m ? ' style="--c:' + esc(p.color || '#c51d21') + '"' : '') + '><button type="button" class="tile__add" data-add="' + esc(p.id) + '"' + (p.out ? ' disabled' : '') + '>' +
        (p.img ? '<img src="../terminal/bilder/' + esc(p.img) + '.webp" alt="" draggable="false">' : '') +
        '<span class="tile__cap"><b>' + esc(p.name) + '<small class="n" data-n="' + esc(p.id) + '"></small></b><span>' + (p.out ? 'Ausverkauft' : money(p.price)) + '</span></span></button>' +
        (q ? '<span class="tile__q">' + q + '</span>' + (m ? '' : '<button type="button" class="tile__less" data-less="' + esc(p.id) + '" aria-label="' + esc(p.name) + ' einmal weniger">−</button>') : '') + '</div>';
    }).join(''));
  }
  /** Übliche Scheine über der Summe, dazu das fertige Rückgeld. */
  function notes(t) {
    var c = function (n) { return Math.ceil((t + 1) / n) * n; }, out = [];
    [c(500), c(1000), c(5000), c(10000), c(2000), c(20000)].forEach(function (v) { if (out.length < 4 && out.indexOf(v) < 0) out.push(v); });
    return out.sort(function (a, b) { return a - b; });
  }
  function drawBon() {
    var has = cart.lines.length > 0, t = has ? total() : paid ? paid.total : 0, p = pager();
    UI.html($('pager'), '<em>' + (!p ? '' : has || cart.pager !== null ? 'Pager' : 'Nächster<br>Pager') + '</em>' + (p ? '<b class="n">' + p + '</b>' : '<b class="is-none">' + (p === 0 ? 'Ohne Pager' : 'Kein Pager frei') + '</b>') + '<span>ändern</span>');
    $('pager').setAttribute('aria-label', (p ? 'Pager ' + p : 'Ohne Pager') + ', ändern');
    UI.html($('lines'), has ? cart.lines.map(function (l) {
      return '<li class="line"><div class="line__q"><button type="button" data-less="' + esc(l.id) + '" aria-label="weniger">−</button><b class="n">' + l.q + '</b><button type="button" data-more="' + esc(l.id) + '" aria-label="mehr">+</button></div><p>' + esc(l.name) + (l.q > 1 ? '<small>je ' + money(l.p) + '</small>' : '') + '</p><span class="n">' + UI.num(l.p * l.q) + '</span></li>';
    }).join('') : '<li class="lines__empty">' + (many() ? 'Drinks' : 'Sweets') + ' antippen,<br>die Summe rechnet sich von selbst.</li>');
    UI.html($('b-note'), cart.note ? 'Notiz: ' + esc(cart.note) : 'Notiz für die Küche'); $('b-note').className = cart.note ? 'has-note' : '';
    $('b-note').disabled = $('b-clear').disabled = !has;
    UI.html($('sum'), money(t)); UI.html($('sum-l'), has || !paid ? 'Summe' : 'Zu zahlen<small>' + esc(paid.label) + ', schon gesendet</small>');
    UI.html($('change'), t ? notes(t).map(function (v) { return '<div>von ' + v / 100 + '<b class="n">' + UI.num(v - t) + '</b>zurück</div>'; }).join('') + '<button type="button" id="b-given"><b>Anderer<br>Betrag</b></button>' : '<div></div><div></div><div></div><div></div><div></div>');
    $('send').disabled = !has;
    UI.html($('send'), !has ? 'An die Küche' : p ? 'An die Küche · Pager ' + p : p === 0 ? 'An die Küche · ohne Pager' : 'Pager wählen');
  }
  /** Mitzählen: laufende (noch nicht abgeholte) und alle Bestellungen seit „Neu beginnen“, dazu jeder Artikel auf seiner Kachel.
      Nur die Zahlen werden ersetzt, nie die Kachel: Sonst ginge ein Fingertipp verloren, der gerade darauf liegt. */
  function drawCount() {
    var r = stats(), n = function (c, one, many) { return '<b class="n">' + c + '</b> ' + (c === 1 ? one : many); };
    var line = function (label, o, p, done) { return '<span><em>' + label + '</em> ' + n(o, 'Bestellung', 'Bestellungen') + ', ' + n(p, 'Artikel', 'Artikel') + (done ? ', <b class="n">' + done + '</b> fertig' : '') + '</span>'; };
    UI.html($('count'), line('Laufend', r.open, r.openPieces, r.ready) + line('Gesamt', r.n, r.pieces));
    [].forEach.call(document.querySelectorAll('[data-n]'), function (el) { var c = r.ids[el.dataset.n] || { q: 0, open: 0 }, t = c.open + ' laufend, ' + c.q + ' gesamt'; if (el.textContent !== t) el.textContent = t; });
  }
  /** Was der Gast bekommt: steht auf der Karte, damit an der Kasse beim Herausgeben niemand nachsehen muss. */
  function give(o) { return o.items.map(function (i) { return '<span><i class="n">' + (Number(i.q) || 0) + '×</i> ' + esc(i.name) + '</span>'; }).join('') + (o.note ? '<span class="pg__note">' + esc(o.note) + '</span>' : ''); }
  var boardIds = '';
  function drawBoard() {
    if (UI.isSetup) return;
    var list = sync.orders().filter(open), ready = list.filter(function (o) { return o.ready; }), wait = list.filter(function (o) { return !o.ready; });
    ready.sort(function (a, b) { return (a.called ? 1 : 0) - (b.called ? 1 : 0) || a.ready - b.ready; });
    var now = sync.now(), order = ready.concat(wait).map(function (o) { return o.id + (o.ready ? 'r' : o.prep ? 'p' : '') + (o.called ? 'c' : ''); }).join();
    if (order !== boardIds) { boardIds = order; tap.block(350); }                // Nummern sind verrutscht: kurz keine Tipps annehmen
    UI.html($('board'), !list.length ? '<p class="board__empty">Hier stehen die Pager: was in der Küche ist und was fertig ist.</p>' :
      ready.map(function (o) {
        var who = o.pager || '#' + (o.no || '');
        // Bleibt stehen, bis „Abgeholt“ getippt ist. Ein Tipp auf die Nummer („gerufen“) ist freiwillig und beendet nur das Erinnern.
        return '<div class="pg ' + (o.called ? 'is-called"><div class="pg__no">' : 'is-ready"><button type="button" class="pg__no" data-call="' + o.id + '">') + '<b class="n">' + who + '</b><span class="pg__w"><span class="pg__s"><strong>' + (o.called ? 'Gerufen' : 'Fertig') + '</strong> ' +
          (o.called ? 'vor <time data-at="' + o.called + '"></time>' : o.pager ? 'Pager auslösen' : 'Gast rufen') + '</span><span class="pg__i">' + give(o) + '</span></span>' + (o.called ? '</div>' : '</button>') + '<button type="button" class="pg__got" data-close="' + o.id + '" aria-label="' + esc(label(o)) + ' abgeholt">Abgeholt</button></div>';
      }).join('') + wait.map(function (o) {
        // Auch ohne Küchen-Gerät bedienbar: „Vorbereiten“ und danach „Abgeholt“ direkt an der Kasse. Ein Tipp auf die Nummer zeigt Ändern und Storno.
        return '<div class="pg is-wait' + (o.prep ? ' is-prep' : '') + (now - o.at > LATE ? ' is-late' : '') + '"><button type="button" class="pg__no" data-info="' + o.id + '"><b class="n">' + (o.pager || '#' + (o.no || '')) + '</b><span class="pg__w"><span class="pg__s">' + (o.prep ? 'wird vorbereitet <time data-at="' + o.prep + '">' : 'wartet <time data-at="' + o.at + '">') + '</time></span><span class="pg__i">' + give(o) + '</span></span></button>' +
          (o.prep ? '<button type="button" class="pg__got" data-close="' + o.id + '" aria-label="' + esc(label(o)) + ' abgeholt">Abgeholt</button>' : '<button type="button" class="pg__got" data-prep="' + o.id + '" aria-label="' + esc(label(o)) + ' vorbereiten">Vorbereiten</button>') + '</div>';
      }).join(''));
    drawCount(); UI.tick(now);
  }
  function status(o) { return o.cancelled ? 'storniert' : o.closed ? 'abgeholt' : o.called ? 'gerufen' : o.ready ? 'fertig' : o.prep ? 'wird vorbereitet' : o.pending ? 'wird gesendet' : o.seen ? 'in der Küche' : 'gesendet'; }
  function drawLink() {
    if (UI.isSetup || sync.stopped && !sync.keyError) return;
    var s = sync.status(), el = $('link'), cls = 'link', txt;
    if (s.keyError) { UI.setup('kasse', true); return; }
    if (!s.storageOk) { cls += ' is-bad'; txt = 'Speicher voll: Seite nicht schließen'; }
    else if (!s.everOnline && !sync.fails) { cls += ' is-warn'; txt = 'Verbinde …'; }
    else if (!s.online) { cls += ' is-bad'; txt = 'Keine Verbindung' + (s.pending ? ' · ' + s.pending + ' wartet' : ''); }
    else if (!s.other) { cls += ' is-warn'; txt = 'Küche nicht verbunden'; }
    else txt = 'Küche verbunden';
    if (UI.muted) txt += ' · Ton aus'; else if (!UI.soundOn()) txt += ' · einmal tippen für den Ton';
    el.className = cls; UI.html(el, '<i></i>' + esc(txt));
    var orders = sync.orders(), o = orders[orders.length - 1];
    UI.html($('last'), o ? 'Zuletzt: <b>' + esc(label(o)) + ' · ' + money(o.total) + '</b> · ' + status(o) : '');
    drawAlarm(orders, s);
  }
  /** Bestellung ist nach 15 Sekunden nicht auf dem Küchen-iPad: Das muss an der Kasse auffallen. */
  var muted = {};
  function drawAlarm(orders, s) {
    // War seit 10 Minuten keine Küche verbunden, arbeitet die Kasse allein: Dann gibt es niemanden zum Zurufen.
    var now = sync.now(), alone = sync.lastOk > 0 && (s.otherAt == null || (s.online ? now : sync.lastOk + sync.offset) - s.otherAt > 600000);
    var late = orders.filter(function (o) { return !alone && open(o) && !o.seen && !o.prep && !o.ready && !muted[o.id] && now - o.at > 15000; }), el = $('alarm');
    var by = {}, twice = []; orders.forEach(function (o) { if (o.pager && open(o)) { if (by[o.pager] && !muted['p' + o.pager]) twice.push(o.pager); by[o.pager] = 1; } });
    el.hidden = !late.length && !twice.length;
    if (twice.length) {
      UI.html(el, '<span>Pager ' + twice.join(', ') + ' ist doppelt vergeben (zwei Kassen). Bitte eine der Bestellungen ändern.</span><button type="button" id="b-told">Verstanden</button>');
      $('b-told').onclick = function () { twice.forEach(function (p) { muted['p' + p] = 1; }); drawLink(); }; return;
    }
    if (!late.length) return;
    UI.html(el, '<span>' + esc(late.map(label).join(', ')) + (late.length > 1 ? ' sind' : ' ist') + ' noch nicht in der Küche angekommen' + (s.online ? ' (Küchen-iPad prüfen)' : ' (keine Verbindung)') + '. Bitte zurufen.</span><button type="button" id="b-told">Zugerufen</button>');
    $('b-told').onclick = function () { late.forEach(function (o) { muted[o.id] = 1; }); drawLink(); };
  }
  function draw() { drawTiles(); drawBon(); drawBoard(); drawLink(); }

  /* ---------- Senden ---------- */
  function send() {
    var p = pager();
    if (!cart.lines.length) return;
    if (p === null) { pickPager(); return; }
    var b = p && busy()[p]; if (b) { UI.toast('Pager ' + p + ' ist noch vergeben'); pickPager(); return; }
    var t = total();
    sync.put({ pager: p || null, items: cart.lines.map(function (l) { return { id: l.id, name: l.name, q: l.q, p: l.p, color: l.color }; }), total: t, note: cart.note });
    cart = empty(); saveCart(); paid = { total: t, label: p ? 'Pager ' + p : 'Ohne Pager' }; UI.play('tipp'); draw();
  }

  /* ---------- Fenster ---------- */
  function pickPager() {
    var b = busy(), cur = pager(), html = '<div class="pagers">';
    for (var i = 1; i <= CFG.pagers; i++) html += '<button type="button" data-p="' + i + '"' + (b[i] ? ' disabled' : '') + ' class="' + (cur === i ? 'is-on' : '') + '">' + i + (b[i] ? '<small>' + (b[i].ready ? 'fertig' : 'vergeben') + '</small>' : '') + '</button>';
    var el = UI.sheet('Pager wählen', html + '</div><div class="row-b"><button type="button" class="b b--soft" data-p="0">Ohne Pager</button><button type="button" class="b b--soft" data-p="auto">Nächster freier</button></div>');
    el.onclick = function (e) { var x = e.target.closest('[data-p]'); if (!x || x.disabled) return; cart.pager = x.dataset.p === 'auto' ? suggest() : Number(x.dataset.p); saveCart(); UI.closeSheet(); draw(); };
  }
  function noteSheet() {
    var quick = many() ? ['Ohne Eis', 'Wenig Eis', 'Allergie! Bitte nachfragen', 'Zum Mitnehmen'] : ['Ohne Nüsse', 'Extra Schokolade', 'Ohne Deko', 'Allergie! Bitte nachfragen', 'Zum Mitnehmen'];
    var el = UI.sheet('Notiz für die Küche', '<input class="field" id="note" maxlength="120" value="' + esc(cart.note) + '" placeholder="z. B. ohne ' + (many() ? 'Eis' : 'Nüsse') + '"><div class="quick">' + quick.map(function (q) { return '<button type="button" class="b b--soft" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div><div class="row-b"><button type="button" class="b b--red" id="note-ok">Übernehmen</button><button type="button" class="b b--soft" id="note-no">Notiz entfernen</button></div>', 'is-small');
    var val = cart.note, done = function (v) { val = v; UI.closeSheet(); };
    UI.onClose = function () { cart.note = val.trim(); saveCart(); draw(); };       // auch „Schließen“ übernimmt: Eine Allergie-Notiz darf nicht verloren gehen
    el.onclick = function (e) { var q = e.target.closest('[data-q]'); if (q) { var f = $('note'); f.value = f.value.trim() ? f.value.trim() + ', ' + q.dataset.q : q.dataset.q; val = f.value; } };
    $('note').oninput = function (e) { val = e.target.value; };
    $('note-ok').onclick = function () { done($('note').value); }; $('note-no').onclick = function () { done(''); };
    $('note').onkeydown = function (e) { if (e.key === 'Enter') done(e.target.value); };
  }
  function givenSheet() {
    var t = total() || (paid ? paid.total : 0), v = '';
    var el = UI.sheet('Rückgeld', '<div class="pad__out"><span>Summe</span><b class="n">' + money(t) + '</b></div><div class="pad__out"><span>Gegeben</span><b class="n" id="g-in"></b></div><div class="pad__out" id="g-row"><span id="g-lab"></span><b class="n" id="g-out"></b></div><div class="pad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map(function (k) { return '<button type="button" data-k="' + k + '">' + k + '</button>'; }).join('') + '</div>', 'is-small');
    var show = function () { var g = Number(v || 0), d = g - t; $('g-in').textContent = money(g); $('g-row').className = 'pad__out ' + (g ? (d >= 0 ? 'is-back' : 'is-less') : ''); $('g-lab').textContent = d >= 0 || !g ? 'Zurück' : 'Fehlt noch'; $('g-out').textContent = g ? money(Math.abs(d)) : '–'; };
    el.onclick = function (e) { var k = e.target.closest('[data-k]'); if (!k) return; k = k.dataset.k; v = k === '⌫' ? v.slice(0, -1) : (v + k).replace(/^0+/, '').slice(0, 6); show(); };
    show();
  }
  function what(o) { return o.items.map(function (i) { return (Number(i.q) || 0) + '× ' + esc(i.name); }).join(', ') + (o.note ? '<small>Notiz: ' + esc(o.note) + '</small>' : ''); }
  var ordersOpen = false;
  function ordersHTML() {
    var list = sync.orders().slice().reverse();
    if (!list.length) return '<p>Noch keine Bestellungen.</p>';
    return list.map(function (o) {
      var acts = o.cancelled ? '<button type="button" class="b b--soft" data-unvoid="' + o.id + '">Zurückholen</button>' : o.closed ? '<button type="button" class="b b--soft" data-reopen="' + o.id + '">Zurückholen</button>' : '<button type="button" class="b b--soft" data-edit="' + o.id + '">Ändern</button><button type="button" class="b b--soft" data-void="' + o.id + '">Storno</button>';
      return '<div class="ord' + (o.cancelled ? ' is-void' : '') + '"><span class="n">' + UI.clock(o.at) + '</span><b class="n">' + (o.pager || '–') + '</b><p>' + what(o) + '<small><span class="tag ' + (o.ready && open(o) ? 'is-ready' : o.pending ? 'is-warn' : '') + '">' + status(o) + '</span> Nr. ' + (o.no || '…') + '</small></p><span class="n">' + money(o.total) + '</span><div>' + acts + '</div></div>';
    }).join('');
  }
  function ordersSheet() {
    var el = UI.sheet('Bestellungen', ordersHTML()); el._html = null; ordersOpen = el; UI.onClose = function () { ordersOpen = false; };
    el.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var d = b.dataset;
      if (d.void) UI.confirmTap(b, 'Wirklich?', function () { sync.set(d.void, 'cancelled'); });
      if (d.unvoid) {
        var v = byId(d.unvoid); if (v.pager && busy()[v.pager]) { UI.toast('Pager ' + v.pager + ' ist schon wieder vergeben'); return; }
        // Als neue Bestellung: Ein „Storniert · OK“ der Küche, das erst später eintrifft, könnte die alte sonst still schließen.
        sync.put({ pager: v.pager, items: v.items, total: v.total, note: v.note || '' }); UI.closeSheet(); draw(); UI.toast((v.pager ? 'Pager ' + v.pager : 'Bestellung') + ' ist wieder in der Küche');
      }
      if (d.reopen) reopen(d.reopen);
      if (d.edit) UI.confirmTap(b, cart.lines.length ? 'Bon ersetzen?' : 'Wirklich?', function () { edit(byId(d.edit)); });
    };
  }
  /** „Abgeholt“ zurücknehmen. Geht nur, solange die Nummer nicht schon beim nächsten Gast ist. */
  function reopen(id) {
    var o = byId(id); if (!o) return;
    if (o.pager && busy()[o.pager]) { UI.toast('Pager ' + o.pager + ' ist schon wieder vergeben'); return; }
    sync.set(id, 'closed', false);
    if (o.pager && cart.pager === o.pager) { cart.pager = suggest(); saveCart(); draw(); UI.toast('Der neue Bon hat jetzt ' + (cart.pager ? 'Pager ' + cart.pager : 'keinen Pager')); }   // Nummer war für den nächsten Gast schon vorgemerkt
  }
  function byId(id) { return sync.orders().filter(function (o) { return o.id === id; })[0]; }
  /** Ändern: Die alte Bestellung wird storniert und liegt wieder im Bon, mit demselben Pager. */
  function edit(o) {
    if (!o) return;
    sync.set(o.id, 'cancelled');
    cart = { lines: o.items.map(function (i) { return { id: i.id, name: i.name, p: i.p, q: i.q, color: i.color }; }), note: o.note || '', pager: o.pager || 0 };
    paid = null; saveCart(); UI.closeSheet(); draw(); UI.toast(label(o) + ' liegt wieder im Bon. Ändern und neu senden.');
  }
  function infoSheet(id) {
    var o = byId(id); if (!o) return;
    var el = UI.sheet(label(o), '<p>' + what(o) + '</p><p style="margin-top:10px"><span class="tag">' + status(o) + '</span> bestellt um ' + UI.clock(o.at) + (o.prep ? ', in Vorbereitung seit ' + UI.clock(o.prep) : '') + ' · ' + money(o.total) + '</p><div class="row-b"><button type="button" class="b" data-ready>Ist fertig</button><button type="button" class="b b--soft" data-edit>Ändern</button><button type="button" class="b b--soft" data-void>Storno</button></div><p class="hint">„Ist fertig“ nur, wenn das Küchen-iPad ausfällt.</p>', 'is-small');
    el.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if ('ready' in b.dataset) { sync.set(id, 'ready'); UI.closeSheet(); }
      if ('edit' in b.dataset) UI.confirmTap(b, cart.lines.length ? 'Bon ersetzen?' : 'Wirklich?', function () { edit(byId(id)); });
      if ('void' in b.dataset) UI.confirmTap(b, 'Wirklich?', function () { sync.set(id, 'cancelled'); UI.closeSheet(); });
    };
  }
  function stats() {
    var r = { n: 0, sum: 0, pieces: 0, open: 0, openPieces: 0, ready: 0, voids: 0, by: {}, ids: {}, wait: 0, waits: 0 };
    sync.orders().forEach(function (o) {
      if (o.cancelled) { r.voids++; return; }
      var run = open(o); r.n++; r.sum += o.total; if (run) r.open++; if (run && o.ready) r.ready++; if (o.ready) { r.wait += o.ready - o.at; r.waits++; }
      o.items.forEach(function (i) { var b = r.by[i.name] = r.by[i.name] || { q: 0, sum: 0, open: 0 }, c = r.ids[i.id] = r.ids[i.id] || { q: 0, open: 0 }; b.q += i.q; c.q += i.q; b.sum += i.q * i.p; r.pieces += i.q; if (run) { b.open += i.q; c.open += i.q; r.openPieces += i.q; } });
    });
    return r;
  }
  function csv() {
    var q = function (s) { return '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"'; }, rows = [['Nr', 'Datum', 'Uhrzeit', 'Pager', 'Produkte', 'Stück', 'Summe EUR', 'Status', 'Notiz'].map(q).join(';')];
    sync.orders().forEach(function (o) {
      var d = new Date(o.at);
      rows.push([o.no, ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.' + d.getFullYear(), UI.clock(o.at), o.pager, o.items.map(function (i) { return i.q + 'x ' + i.name; }).join(', '), o.items.reduce(function (s, i) { return s + i.q; }, 0), UI.num(o.cancelled ? 0 : o.total), status(o), o.note].map(q).join(';'));
    });
    return '\ufeff' + rows.join('\r\n') + '\r\n';
  }
  function statsSheet() {
    var r = stats(), names = Object.keys(r.by).sort(function (a, b) { return r.by[b].q - r.by[a].q; });
    var el = UI.sheet('Umsatz', '<div class="stats"><div><b class="n">' + money(r.sum) + '</b>Umsatz</div><div><b class="n">' + r.n + '</b>Bestellungen</div><div><b class="n">' + r.pieces + '</b>Artikel</div></div><p class="hint">Davon laufend, also noch nicht abgeholt: ' + r.open + (r.open === 1 ? ' Bestellung' : ' Bestellungen') + ' mit ' + r.openPieces + ' Artikeln</p>' +
      '<h3>Nach Produkt</h3><table><tr><th>Produkt</th><th class="r">Laufend</th><th class="r">Gesamt</th><th class="r">Summe</th></tr>' + (names.map(function (n) { return '<tr><td>' + esc(n) + '</td><td class="r">' + r.by[n].open + '</td><td class="r">' + r.by[n].q + '</td><td class="r">' + money(r.by[n].sum) + '</td></tr>'; }).join('') || '<tr><td colspan="4">Noch nichts verkauft.</td></tr>') + '</table>' +
      '<p class="hint">Storniert: ' + r.voids + (r.waits ? ' · Zeit bis „Fertig“ im Schnitt: ' + UI.dur(r.wait / r.waits) + ' Minuten' : '') + '</p>' +
      '<div class="row-b"><button type="button" class="b" id="st-csv">Liste speichern (Excel)</button><button type="button" class="b b--soft" id="st-new">Neu beginnen</button></div>' +
      '<p class="hint">„Neu beginnen“ leert Kasse und Küche für den nächsten Tag. Vorher die Liste speichern. Diese Übersicht ist eine Hilfe zum Abzählen und ersetzt weder Registrierkasse noch Beleg.</p>');
    $('st-csv').onclick = function () {
      var d = new Date(), name = (many() ? 'drinks-' : 'sweets-') + d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + '.csv', blob = new Blob([csv()], { type: 'text/csv;charset=utf-8' }), file = null;
      try { file = new File([blob], name, { type: 'text/csv' }); } catch (e) { /* ältere iPads */ }
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) { navigator.share({ files: [file] }).catch(function () { /* abgebrochen */ }); return; }
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    };
    $('st-new').onclick = function (e) {
      if (sync.orders().some(open)) { UI.toast('Es sind noch Pager offen. Zuerst abschließen oder stornieren.'); return; }
      UI.confirmTap(e.target, 'Alles leeren? Noch einmal tippen', function () { sync.reset(); UI.closeSheet(); UI.toast('Neu begonnen'); });
    };
    return el;
  }
  function qrSVG(text) { var q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); }
  function linkFor(page) { return location.href.split('#')[0].replace(/kasse\/(index\.html)?(\?.*)?$/, page + '/') + '#' + key; }
  function settingsSheet() {
    var list = products().map(function (p) { return Object.assign({}, p); });
    var row = function (p, i) {
      return '<div class="prod" data-i="' + i + '"><input class="field" data-f="name" maxlength="40" value="' + esc(p.name) + '" aria-label="Name" placeholder="Name"><input class="field" data-f="price" inputmode="decimal" value="' + (p.price ? UI.num(p.price) : '') + '" aria-label="Preis in Euro" placeholder="0,00"><select class="field" data-f="state" aria-label="Zustand"><option value="">Im Verkauf</option><option value="out"' + (p.out ? ' selected' : '') + '>Ausverkauft</option><option value="hidden"' + (p.hidden ? ' selected' : '') + '>Ausgeblendet</option></select><button type="button" data-del="' + i + '">Löschen</button></div>';
    };
    var el = UI.sheet('Einstellungen', '<h3>Küchen-iPad verbinden</h3><div class="qr"><div id="qr"></div><div><p>Mit der Kamera des zweiten iPads scannen. Es öffnet sich die Küche.</p><p class="hint">Code zum Eintippen:</p><p class="code">' + esc(key) + '</p><div class="row-b"><button type="button" class="b b--soft" id="cp">Küchen-Link kopieren</button></div></div></div>' +
      '<h3>Produkte und Preise</h3><div id="prods">' + list.map(row).join('') + '</div><p class="err" id="p-err" role="alert"></p><div class="row-b"><button type="button" class="b b--red" id="p-save">Speichern</button><button type="button" class="b b--soft" id="p-add">Produkt hinzufügen</button>' + (many() ? '' : '<button type="button" class="b b--soft" id="p-std">Auf die vier Cones zurücksetzen</button>') + '</div><p class="hint">Neue Preise gelten ab der nächsten Bestellung.</p>' +
      '<h3>Ton</h3><p>Die Kasse klingelt, wenn die Küche etwas fertig meldet.</p><div class="row-b"><button type="button" class="b b--soft" id="snd">Ton testen</button><button type="button" class="b b--soft" id="mut">' + (UI.muted ? 'Ton einschalten' : 'Ton ausschalten') + '</button></div>');
    $('qr').innerHTML = qrSVG(linkFor('kueche'));
    $('cp').onclick = function () { var l = linkFor('kueche'); if (navigator.clipboard) navigator.clipboard.writeText(l).then(function () { UI.toast('Link kopiert'); }, function () { UI.toast('Kopieren nicht möglich'); }); };
    $('snd').onclick = function () { UI.unlock(); setTimeout(function () { UI.play('fertig'); if (!UI.soundOn()) UI.toast('Kein Ton möglich. Lautstärke am iPad prüfen.'); }, 80); };
    $('mut').onclick = function () { UI.muted = !UI.muted; try { localStorage.setItem('stand.kasse.stumm', UI.muted ? '1' : ''); } catch (e) { /* egal */ } $('mut').textContent = UI.muted ? 'Ton einschalten' : 'Ton ausschalten'; };
    var collect = function () { [].forEach.call(el.querySelectorAll('.prod'), function (r) { var p = list[r.dataset.i], v = function (f) { return r.querySelector('[data-f=' + f + ']').value; }; p.name = v('name').trim(); p.raw = v('price').trim(); p.out = v('state') === 'out'; p.hidden = v('state') === 'hidden'; }); };
    var redraw = function () { $('prods').innerHTML = list.map(function (p, i) { return row(p, i); }).join(''); };
    var toCents = function (s) { return /^\d{1,4}([.,]\d{1,2})?$/.test(s) ? Math.round(parseFloat(s.replace(',', '.')) * 100) : 0; };
    $('p-add').onclick = function () { collect(); list.forEach(function (p) { p.price = toCents(p.raw) || p.price; }); list.push({ id: 'p-' + StandSync.randomId().slice(0, 10), name: '', price: 0, img: null, color: '#c51d21' }); redraw(); var f = el.querySelectorAll('.prod [data-f=name]'); f[f.length - 1].focus(); };
    $('prods').onclick = function (e) { var b = e.target.closest('[data-del]'); if (b) UI.confirmTap(b, 'Sicher?', function () { collect(); list.forEach(function (p) { p.price = toCents(p.raw) || p.price; }); list.splice(Number(b.dataset.del), 1); redraw(); }); };
    if ($('p-std')) $('p-std').onclick = function (e) { UI.confirmTap(e.target, 'Wirklich zurücksetzen?', function () { list = CFG.products.map(function (p) { return Object.assign({}, p); }); redraw(); }); };
    $('p-save').onclick = function () {
      collect(); var err = '';
      list.forEach(function (p) { var c = toCents(p.raw); if (!p.name) err = 'Jedes Produkt braucht einen Namen.'; else if (!c) err = 'Der Preis von „' + p.name + '“ passt nicht (Beispiel: 12,90).'; else p.price = c; });
      if (!list.length) err = 'Mindestens ein Produkt muss bleiben.';
      $('p-err').textContent = err; if (err) return;
      list.forEach(function (p) { delete p.raw; if (!p.out) delete p.out; if (!p.hidden) delete p.hidden; });
      sync.setProducts(list); UI.closeSheet(); UI.toast('Gespeichert');
    };
  }

  /* ---------- Bedienung ---------- */
  $('app').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || b.disabled) return;
    var d = b.dataset;
    if (d.tab) { tab = d.tab; drawTiles(); drawCount(); $('tiles').scrollTop = 0; } else if (d.add) { UI.play('tipp'); change(d.add, 1); } else if (d.more) change(d.more, 1); else if (d.less) change(d.less, -1);
    else if (d.call) { if (!tap.free()) return; var c = byId(d.call); sync.set(d.call, 'called'); tap.block(800); UI.toast(label(c) + ' ist gerufen', 'Rückgängig', function () { sync.set(d.call, 'called', false); }); }
    else if (d.close) { if (!tap.free()) return; tap.block(800); var o = byId(d.close); sync.set(d.close, 'closed'); UI.toast(label(o) + ' abgeholt' + (o.pager ? ', Pager ist wieder frei' : ''), 'Rückgängig', function () { reopen(d.close); }); }
    else if (d.prep) { if (!tap.free()) return; tap.block(800); sync.set(d.prep, 'prep'); UI.play('tipp'); UI.toast(label(byId(d.prep)) + ' wird vorbereitet', 'Rückgängig', function () { sync.set(d.prep, 'prep', false); }); }   // danach steht dort „Abgeholt“: Doppeltipp sperren
    else if (d.info) { if (tap.free()) infoSheet(d.info); }
    else if (b.id === 'send') send(); else if (b.id === 'pager') pickPager(); else if (b.id === 'b-note') noteSheet(); else if (b.id === 'b-given') givenSheet();
    else if (b.id === 'b-clear') UI.confirmTap(b, 'Wirklich?', function () { cart = empty(); saveCart(); draw(); });
    else if (b.id === 'b-orders') ordersSheet(); else if (b.id === 'b-stats' || b.id === 'count') statsSheet(); else if (b.id === 'b-set') settingsSheet();
  });

  /* ---------- Meldungen aus der Küche ---------- */
  var known = null, lastRing = 0, rings = {};
  function watch() {
    var now = {}, fresh = [];
    sync.orders().forEach(function (o) { if (open(o) && o.ready && !o.called) { now[o.id] = 1; if (known && !known[o.id]) { fresh.push(o); rings[o.id] = 0; } } });
    known = now;
    if (fresh.length) { UI.play('fertig'); lastRing = Date.now(); }
  }
  setInterval(function () { // Fertiges, das weder gerufen noch abgeholt ist: dreimal erinnern, alle 20 Sekunden. Danach blinkt nur noch die Karte.
    var due = known && !sync.stopped ? Object.keys(known).filter(function (id) { return (rings[id] || 0) < 3; }) : [];
    if (due.length && Math.abs(Date.now() - lastRing) > 20000) { due.forEach(function (id) { rings[id] = (rings[id] || 0) + 1; }); UI.play('fertig'); lastRing = Date.now(); }
  }, 1000);

  try { UI.muted = localStorage.getItem('stand.kasse.stumm') === '1'; } catch (e) { /* egal */ }
  sync.on('orders', function () { watch(); drawBoard(); drawBon(); drawLink(); if (ordersOpen && !ordersOpen.querySelector('[data-sure]')) UI.html(ordersOpen, ordersHTML()); })
    .on('products', function () { drawTiles(); drawBon(); drawCount(); }).on('status', drawLink).on('replaced', UI.replaced)
    .on('newday', function () { muted = {}; draw(); })
    .on('refused', function () { UI.toast('Nicht geleert: Es gibt noch offene Bestellungen.'); draw(); })
    .on('lost', function (ops) { UI.sheet('Bestellung nicht gespeichert', '<p>Der Server hat diese Bestellung nicht angenommen. Bitte der Küche zurufen und noch einmal eingeben:</p>' + ops.map(function (o) { return '<p><b>Pager ' + (o.pager || '–') + '</b>: ' + what(o) + ' · ' + money(o.total) + '</p>'; }).join(''), 'is-small'); });
  setInterval(function () { UI.tick(sync.now()); drawLink(); }, 1000);
  draw(); watch(); sync.start(); UI.registerSW();
  window.__stand = { sync: sync, cart: function () { return cart; }, suggest: suggest, notes: notes, csv: csv, stats: stats };   // für die Tests
})();
