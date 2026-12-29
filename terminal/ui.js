/* Gemeinsames für Kasse und Küche: Anzeige-Hilfen, Töne, Bildschirm wach halten, Fenster, Einrichtung. */
(function () {
  'use strict';
  var UI = {};
  UI.$ = function (id) { return document.getElementById(id); };
  UI.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  UI.num = function (cents) { return (cents / 100).toFixed(2).replace('.', ','); };
  UI.money = function (cents) { return '€\u00a0' + UI.num(cents); };
  UI.clock = function (ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
  UI.dur = function (ms) { var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600); return (h ? h + ':' + ('0' + Math.floor(s / 60) % 60).slice(-2) : Math.floor(s / 60)) + ':' + ('0' + s % 60).slice(-2); };
  /** Inhalt nur ersetzen, wenn er sich geändert hat: Ein Fingertipp geht sonst verloren, wenn die Taste unter ihm neu entsteht. */
  UI.html = function (el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } };
  /** Liste mit festen Elementen je Schlüssel abgleichen. */
  UI.keyed = function (box, list, key, tag, render) {
    var old = {}, i, n;
    for (i = 0; i < box.children.length; i++) old[box.children[i].dataset.key] = box.children[i];
    list.forEach(function (item, idx) {
      var k = key(item); n = old[k];
      if (!n) { n = document.createElement(tag); n.dataset.key = k; }
      delete old[k];
      var r = render(item);
      if (n.className !== r.cls) n.className = r.cls;
      UI.html(n, r.html);
      if (box.children[idx] !== n) box.insertBefore(n, box.children[idx] || null);
    });
    for (i in old) box.removeChild(old[i]);
  };
  /** Zeitangaben laufen lassen, ohne sonst etwas neu zu zeichnen: <time data-at="…"> */
  UI.tick = function (now) { var t = document.querySelectorAll('time[data-at]'); for (var i = 0; i < t.length; i++) { var s = UI.dur(now - Number(t[i].dataset.at)); if (t[i].textContent !== s) t[i].textContent = s; } };

  /* ---------- Hinweis unten, wahlweise mit „Rückgängig“ ---------- */
  var toastTimer;
  UI.toast = function (msg, action, fn) {
    var box = UI.$('toast');
    box.innerHTML = '<span>' + UI.esc(msg) + '</span>' + (action ? '<button type="button">' + UI.esc(action) + '</button>' : '');
    box.hidden = false; clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.hidden = true; }, action ? 7000 : 3500);
    if (action) box.querySelector('button').onclick = function () { box.hidden = true; fn(); };
  };

  /* ---------- Fenster ---------- */
  UI.sheet = function (title, html, cls) {
    UI.closeSheet();
    var d = document.createElement('div'); d.className = 'overlay'; d.id = 'overlay';
    d.innerHTML = '<div class="sheet ' + (cls || '') + '" role="dialog" aria-modal="true" aria-label="' + UI.esc(title) + '"><header><h2>' + UI.esc(title) + '</h2><button type="button" class="x" aria-label="Schließen">Schließen</button></header><div class="sheet__body">' + html + '</div></div>';
    d.addEventListener('click', function (e) { if (e.target === d || e.target.closest('.x')) UI.closeSheet(); });
    document.body.appendChild(d);
    return d.querySelector('.sheet__body');
  };
  UI.closeSheet = function () { var o = UI.$('overlay'); if (o) { o.parentNode.removeChild(o); if (UI.onClose) { var f = UI.onClose; UI.onClose = null; f(); } } };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') UI.closeSheet(); });
  /** Heikle Taste: Der erste Tipp fragt nach, der zweite führt aus. */
  UI.confirmTap = function (btn, question, fn) {
    var back = function () { if (!btn.dataset.sure) return; btn.textContent = btn.dataset.sure; delete btn.dataset.sure; btn.classList.remove('is-sure'); };
    if (btn.dataset.sure) { if (performance.now() - btn._asked < 600) return; back(); fn(); return; }   // ein Doppeltipp ist keine Bestätigung
    btn._asked = performance.now(); btn.dataset.sure = btn.textContent; btn.textContent = question; btn.classList.add('is-sure');
    setTimeout(back, 3500);
  };

  /* ---------- Töne (im Gerät erzeugt, keine Dateien) ---------- */
  var ac = null;
  function unlock() {
    try {
      // Auch bei eingeschaltetem Stummmodus hörbar (neuere iPads)
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state !== 'running') ac.resume();
    } catch (e) { /* ohne Ton weiter */ }
    keepAwake();
  }
  ['pointerdown', 'touchend', 'click'].forEach(function (t) { document.addEventListener(t, unlock, true); });
  UI.unlock = unlock;
  UI.soundOn = function () { return !!ac && ac.state === 'running'; };
  UI.muted = false;
  /** Sperre gegen Doppeltipps und Fehltipps, wenn Tasten gerade verrutscht sind. performance.now() läuft auch bei verstellter Uhr weiter. */
  UI.guard = function () { var until = 0; return { block: function (ms) { until = Math.max(until, performance.now() + ms); }, free: function () { return performance.now() >= until; } }; };
  function tone(f, at, dur, vol, type) {
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.03);
  }
  UI.played = [];                               // für die Tests: welche Töne wurden ausgelöst?
  UI.play = function (kind) {
    UI.played.push(kind); if (UI.played.length > 50) UI.played.shift();
    if (UI.muted || window.STAND.mute || !UI.soundOn()) return;   // mute: Testbetrieb am Mac
    if (kind === 'neu') [0, 0.62].forEach(function (d) { tone(784, d, 0.2, 0.8, 'triangle'); tone(1047, d + 0.15, 0.2, 0.8, 'triangle'); tone(1568, d + 0.3, 0.34, 0.8, 'triangle'); });
    else if (kind === 'fertig') [0, 0.45, 0.9].forEach(function (d) { tone(1319, d, 0.3, 0.7, 'triangle'); tone(1976, d + 0.09, 0.4, 0.45, 'sine'); });
    else if (kind === 'storno') { tone(440, 0, 0.3, 0.7, 'square'); tone(311, 0.3, 0.5, 0.7, 'square'); }
    else tone(1400, 0, 0.05, 0.12, 'sine');
  };

  /* ---------- Bildschirm wach halten ---------- */
  var lock = null, asking = false;
  function keepAwake() {
    if (!('wakeLock' in navigator) || lock || asking || document.hidden) return;
    asking = true;
    navigator.wakeLock.request('screen').then(function (l) { lock = l; l.addEventListener('release', function () { lock = null; }); }).catch(function () { /* nicht erlaubt: automatische Sperre von Hand ausschalten */ }).then(function () { asking = false; });
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { keepAwake(); if (ac && ac.state !== 'running') ac.resume(); } });

  /* ---------- Einrichtung: Gerät ohne gültigen Schlüssel ---------- */
  UI.setup = function (role, wrong) {
    if (UI.isSetup) return; UI.isSetup = true;    // nur einmal aufbauen, sonst verschwindet das Getippte
    document.body.innerHTML = '<main class="setup"><h1>' + (role === 'kasse' ? 'Kasse' : 'Küche') + '</h1><p>' + (wrong ? 'Dieser Code gilt nicht. Bitte noch einmal prüfen.' : 'Dieses Gerät ist noch nicht verbunden. Öffne den Link, den du bekommen hast, oder gib den Code ein.') + '</p>' +
      '<form><label for="code">Code</label><input id="code" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX"><button type="submit">Verbinden</button><p class="err" role="alert"></p></form></main>';
    document.querySelector('form').onsubmit = function (e) {
      e.preventDefault();
      var k = StandSync.cleanKey(UI.$('code').value);
      if (!k) { document.querySelector('.err').textContent = 'Der Code hat 20 Zeichen, vier Gruppen zu fünf.'; return; }
      location.hash = k; location.reload();
    };
  };
  /** Dieselbe Seite wurde in einem zweiten Tab geöffnet. */
  UI.replaced = function () {
    var d = document.createElement('div'); d.className = 'overlay overlay--solid';
    d.innerHTML = '<div class="setup"><h1>Hier pausiert</h1><p>Diese Seite ist in einem anderen Tab offen. Bitte dort weiterarbeiten.</p><button type="button">Hier weitermachen</button></div>';
    d.querySelector('button').onclick = function () { location.reload(); };
    document.body.appendChild(d);
  };
  UI.registerSW = function () { if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function () { /* ohne Offline-Start */ }); };
  window.UI = UI;
})();
