/* Küche: offene Bestellungen, älteste zuerst. „Vorbereiten“ zeigt der Kasse, dass daran gearbeitet wird, „Fertig“ meldet den Pager. */
(function () {
  'use strict';
  var CFG = window.STAND, $ = UI.$, esc = UI.esc;
  var SLOW = 5 * 60000, LATE = 10 * 60000;       // ab 5 Minuten orange, ab 10 Minuten rot
  var key = StandSync.findKey();
  if (!key) { UI.setup('kueche'); return; }
  var sync = new StandSync.Sync('kueche', key), started = false, shown = null, tap = UI.guard(), ids = [];

  $('app').innerHTML = '<header class="top"><h1>Küche</h1><div class="link" id="link" role="status"></div><time class="now" id="now"></time></header><div class="todo" id="todo"></div><main class="tickets" id="tickets" aria-label="Offene Bestellungen"></main><footer class="done" id="done"></footer>' +
    '<button type="button" class="start" id="start"><div><span>Küche starten</span><small>Einmal tippen, dann klingelt das iPad bei jeder neuen Bestellung.</small></div></button>';

  /** Offen ist, was noch zu machen ist. Eine Stornierung bleibt stehen, bis die Küche sie bestätigt hat. */
  function tickets() { return sync.orders().filter(function (o) { return !o.closed && !o.ready && (!o.cancelled || o.seen); }); }
  /** Foto des Cones, bei selbst angelegten Produkten ein Farbpunkt. */
  function pic(i) { var p = CFG.products.filter(function (x) { return x.id === i.id; })[0]; return p ? '<img src="../terminal/bilder/' + p.img + '.webp" alt="">' : '<i class="dot" style="background:' + esc(i.color || '#c51d21') + '"></i>'; }
  function who(o) { return o.pager ? 'Pager ' + o.pager : 'Nr. ' + (o.no || '…'); }
  function draw() {
    if (UI.isSetup) return;
    var now = sync.now(), list = tickets(), sum = {}, order = [];
    // Fällt eine Karte weg, rücken die übrigen nach: kurz keine Tipps annehmen.
    var cur = list.map(function (o) { return o.id; }); if (ids.some(function (id, i) { return cur[i] !== id; })) tap.block(400); ids = cur;
    list.forEach(function (o) { if (!o.cancelled) o.items.forEach(function (i) { if (!sum[i.name]) { sum[i.name] = { q: 0, color: i.color }; order.push(i.name); } sum[i.name].q += i.q; }); });
    UI.html($('todo'), order.length ? '<em>' + list.filter(function (o) { return !o.cancelled; }).length + ' offen</em>' + order.map(function (n) { return '<span><i class="dot" style="background:' + esc(sum[n].color || '#c51d21') + '"></i>' + sum[n].q + '× ' + esc(n) + '</span>'; }).join('') : '<em>Alles fertig</em>');
    if (!list.length) { $('tickets').textContent = ''; $('tickets')._html = null; $('tickets').innerHTML = '<div class="idle"><div><b>Keine offene Bestellung</b>Neue Bestellungen erscheinen hier von selbst.</div></div>'; }
    else {
      var idle = $('tickets').querySelector('.idle'); if (idle) $('tickets').removeChild(idle);
      UI.keyed($('tickets'), list, function (o) { return o.id; }, 'article', function (o) {
        var age = now - o.at, cls = 'ticket' + (o.prep && !o.cancelled ? ' is-prep' : '') + (o.cancelled ? ' is-void' : age > LATE ? ' is-late' : age > SLOW ? ' is-slow' : '') + (now - (o.seen || now) < 1500 ? ' is-new' : '');
        return { cls: cls, html: '<header>' + (o.pager ? '<em>Pager</em><b class="n">' + o.pager + '</b>' : '<b class="is-none">Nr. ' + (o.no || '…') + '</b>') + '<time data-at="' + o.at + '"></time></header>' + (o.prep && !o.cancelled ? '<p class="prep">Wird vorbereitet <time data-at="' + o.prep + '"></time></p>' : '') + '<ul>' +
          o.items.map(function (i) { return '<li><b class="n">' + (Number(i.q) || 0) + '×</b>' + pic(i) + '<span>' + esc(i.name) + '</span></li>'; }).join('') + '</ul>' +
          (o.note ? '<p class="note">' + esc(o.note) + '</p>' : '') +
          (o.cancelled ? '<button type="button" data-gone="' + o.id + '">Storniert · OK</button>' : o.prep ? '<button type="button" data-ready="' + o.id + '">Fertig</button>' : '<button type="button" data-prep="' + o.id + '">Vorbereiten</button>') };
      });
    }
    var done = sync.orders().filter(function (o) { return o.ready && !o.cancelled; }).sort(function (a, b) { return b.ready - a.ready; }).slice(0, 10);
    UI.html($('done'), done.length ? '<em>Zuletzt fertig:</em>' + done.map(function (o) { return '<button type="button" data-back="' + o.id + '"><b class="n">' + (o.pager || '#' + (o.no || '')) + '</b>' + (o.closed ? 'abgeholt' : o.called ? 'gerufen' : sync.waiting(o.id, 'ready') ? 'wartet auf Verbindung' : 'gemeldet') + '</button>'; }).join('') : '<em>Fertige Bestellungen stehen hier unten.</em>');
    UI.tick(now);
  }
  function drawLink() {
    if (UI.isSetup || sync.stopped && !sync.keyError) return;
    var s = sync.status(), cls = 'link', txt;
    if (s.keyError) { UI.setup('kueche', true); return; }
    if (!s.everOnline && !sync.fails) { cls += ' is-warn'; txt = 'Verbinde …'; }
    else if (!s.online) { cls += ' is-bad'; txt = 'Keine Verbindung: neue Bestellungen kommen nicht an' + (s.pending ? ' · ' + s.pending + ' wartet' : ''); }
    else if (!s.other) { cls += ' is-warn'; txt = 'Kasse nicht verbunden'; }
    else txt = 'Mit der Kasse verbunden' + (started && !UI.soundOn() ? ' · Ton aus, bitte einmal tippen' : '');
    $('link').className = cls; UI.html($('link'), '<i></i>' + esc(txt));
    $('now').textContent = UI.clock(sync.now());
  }
  /** Neues erkennen, der Kasse den Empfang bestätigen und klingeln. */
  function receive() {
    if (!started) return;
    var fresh = [], voided = false, cur = {};
    tickets().forEach(function (o) {
      cur[o.id] = o.cancelled ? 2 : 1;
      if (!o.cancelled && !o.seen) fresh.push(o.id);
      if (o.cancelled && shown && shown[o.id] === 1) voided = true;
    });
    shown = cur;
    if (fresh.length) UI.play('neu'); else if (voided) UI.play('storno');
    if (fresh.length) sync.batch(function () { fresh.forEach(function (id) { sync.set(id, 'seen'); }); });
  }

  $('start').onclick = function () { UI.unlock(); started = true; $('start').hidden = true; setTimeout(function () { UI.play('neu'); drawLink(); }, 60); receive(); draw(); };
  $('app').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var d = b.dataset;
    if (d.prep) {
      // Danach steht an derselben Stelle „Fertig“: Ein Doppeltipp darf nicht beides auslösen.
      if (!tap.free()) return;
      var n = sync.orders().filter(function (x) { return x.id === d.prep; })[0]; if (!n) return;
      sync.set(d.prep, 'prep'); tap.block(700); UI.play('tipp');
      UI.toast(who(n) + ' wird vorbereitet', 'Rückgängig', function () { sync.set(d.prep, 'prep', false); });
    } else if (d.ready) {
      // Nach „Fertig“ rückt die nächste Bestellung nach: Ein Doppeltipp darf sie nicht gleich mit erledigen.
      if (!tap.free()) return;
      var o = sync.orders().filter(function (x) { return x.id === d.ready; })[0]; if (!o) return;
      sync.batch(function () { if (o.called) sync.set(d.ready, 'called', false); sync.set(d.ready, 'ready'); });
      tap.block(700); UI.play('tipp');
      UI.toast(who(o) + (sync.status().online ? ' ist fertig gemeldet' : ' ist fertig. Keine Verbindung: bitte der Kasse zurufen'), 'Rückgängig', function () { sync.batch(function () { sync.set(d.ready, 'ready', false); sync.set(d.ready, 'called', false); }); });
    } else if (d.gone) { if (!tap.free()) return; sync.set(d.gone, 'closed'); tap.block(700); }
    else if (d.back) UI.confirmTap(b, 'Zurückholen?', function () { var x = sync.orders().filter(function (y) { return y.id === d.back; })[0]; if (x && x.closed) { UI.toast('Schon abgeholt'); return; } sync.set(d.back, 'ready', false); if (x && x.called) sync.set(d.back, 'called', false); });
  });
  sync.on('orders', function () { receive(); draw(); }).on('status', drawLink).on('replaced', UI.replaced).on('newday', function () { shown = null; draw(); });
  setInterval(function () { UI.tick(sync.now()); drawLink(); }, 1000);
  setInterval(draw, 10000);                      // Farben nach Wartezeit
  draw(); drawLink(); sync.start(); UI.registerSW();
  window.__stand = { sync: sync };               // für die Tests
})();
