/* Digitale Speisekarte – Programmlogik (ohne Bibliotheken).
   Inhalte kommen ausschließlich aus data/menu.json. */
(() => {
  'use strict';

  const LANGS = ['de', 'en', 'ru', 'pl', 'ar', 'zh', 'it', 'es', 'fr'];
  const FALLBACK = 'en';
  const RTL = new Set(['ar']);
  const HTML_LANG = { zh: 'zh-Hans' };          // sorgt für vereinfachte Schriftzeichen-Varianten
  const NAMES = { de: 'Deutsch', en: 'English', ru: 'Русский', pl: 'Polski', ar: 'العربية', zh: '简体中文', it: 'Italiano', es: 'Español', fr: 'Français' };
  const STORE = 'silvestermenu.lang';
  const DATA_URL = 'data/menu.json';

  // Sprachcodes, die wie eine unserer Sprachen behandelt werden (Dialekte, Makrosprachen).
  const ALIAS = {
    gsw: 'de', bar: 'de', nds: 'de', lb: 'de',
    yue: 'zh', cmn: 'zh', wuu: 'zh', hak: 'zh', nan: 'zh',
    arz: 'ar', apc: 'ar', ary: 'ar', ajp: 'ar', acm: 'ar', afb: 'ar', ars: 'ar', arq: 'ar', aeb: 'ar',
    scn: 'it', nap: 'it', vec: 'it', co: 'it',
    oc: 'fr',
    szl: 'pl', csb: 'pl'
  };

  // Wenige Texte, die schon vor dem Laden der Kartendaten gebraucht werden.
  const START = {
    de: { prompt: 'Bitte wählen Sie Ihre Sprache', device: 'Gerätesprache', last: 'Zuletzt gewählt', skip: 'Zur Karte springen', change: 'Sprache ändern', search: 'Suche', close: 'Schließen' },
    en: { prompt: 'Please choose your language', device: 'Device language', last: 'Last used', skip: 'Skip to menu', change: 'Change language', search: 'Search', close: 'Close' },
    ru: { prompt: 'Пожалуйста, выберите язык', device: 'Язык устройства', last: 'Последний выбор', skip: 'Перейти к меню', change: 'Сменить язык', search: 'Поиск', close: 'Закрыть' },
    pl: { prompt: 'Proszę wybrać język', device: 'Język urządzenia', last: 'Ostatnio wybrany', skip: 'Przejdź do karty', change: 'Zmień język', search: 'Szukaj', close: 'Zamknij' },
    ar: { prompt: 'يرجى اختيار لغتكم', device: 'لغة الجهاز', last: 'آخر اختيار', skip: 'الانتقال إلى القائمة', change: 'تغيير اللغة', search: 'بحث', close: 'إغلاق' },
    zh: { prompt: '请选择您的语言', device: '设备语言', last: '上次选择', skip: '跳转到菜单', change: '更改语言', search: '搜索', close: '关闭' },
    it: { prompt: 'Scelga la Sua lingua', device: 'Lingua del dispositivo', last: 'Ultima scelta', skip: 'Vai al menu', change: 'Cambia lingua', search: 'Cerca', close: 'Chiudi' },
    es: { prompt: 'Elija su idioma', device: 'Idioma del dispositivo', last: 'Última elección', skip: 'Ir a la carta', change: 'Cambiar idioma', search: 'Buscar', close: 'Cerrar' },
    fr: { prompt: 'Veuillez choisir votre langue', device: 'Langue de l’appareil', last: 'Dernier choix', skip: 'Aller à la carte', change: 'Changer de langue', search: 'Rechercher', close: 'Fermer' }
  };
  // Meldung, wenn die Kartendaten nicht geladen werden können (die Texte aus menu.json fehlen dann ja).
  const LOAD_ERROR = {
    de: ['Die Karte konnte nicht geladen werden. Bitte prüfen Sie Ihre Internetverbindung.', 'Erneut versuchen'],
    en: ['The menu could not be loaded. Please check your internet connection.', 'Try again'],
    ru: ['Не удалось загрузить меню. Пожалуйста, проверьте подключение к интернету.', 'Повторить'],
    pl: ['Nie udało się wczytać karty. Proszę sprawdzić połączenie z internetem.', 'Ponów próbę'],
    ar: ['تعذّر تحميل القائمة. يرجى التحقق من اتصالكم بالإنترنت.', 'إعادة المحاولة'],
    zh: ['菜单加载失败，请检查网络连接。', '重试'],
    it: ['Impossibile caricare il menu. Controlli la connessione a Internet.', 'Riprovi'],
    es: ['No se ha podido cargar la carta. Compruebe su conexión a Internet.', 'Reintentar'],
    fr: ['La carte n’a pas pu être chargée. Veuillez vérifier votre connexion Internet.', 'Réessayer']
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    start: $('start'), menu: $('menu'), prompt: $('prompt'), langList: $('lang-list'), skip: $('skip'),
    event: $('m-event'), title: $('m-title'), demo: $('m-demo'), demoBadge: $('m-demo-badge'), demoText: $('m-demo-text'),
    bar: $('bar'), barNav: $('bar-nav'), tabs: $('tabs'), chips: $('chips'), search: $('search'), q: $('q'), count: $('count'),
    btnSearch: $('btn-search'), btnLang: $('btn-lang'), btnClose: $('btn-close'),
    sections: $('sections'), results: $('results'), content: $('content'), foot: $('foot'),
    dlg: $('dlg'), dlgTitle: $('dlg-title'), dlgList: $('dlg-list'), dlgClose: $('dlg-close'), toast: $('toast')
  };

  const state = { lang: null, data: null, raw: '', loading: null, failed: false, stale: false, anyVerified: false, started: false, group: null, cat: null, searching: false, savedY: 0 };

  /* ---------- Hilfsfunktionen ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get() { try { return localStorage.getItem(STORE); } catch { return null; } },
    set(v) { try { localStorage.setItem(STORE, v); } catch { /* privater Modus: kein Speichern */ } }
  };
  const reducedMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Führt einen Sprung ohne Animation aus, auch wenn die Seite sonst weich scrollt (CSS scroll-behavior). */
  function instantly(fn) {
    const h = document.documentElement, prev = h.style.scrollBehavior;
    h.style.scrollBehavior = 'auto';
    try { fn(); } finally { h.style.scrollBehavior = prev; }
  }

  /** Erste Sprache aus der Sprachliste des Browsers, die wir anbieten – oder null, wenn keine passt. */
  function matchLanguage(list) {
    for (const raw of list || []) {
      if (typeof raw !== 'string' || !raw) continue;
      const base = raw.trim().toLowerCase().replace(/_/g, '-').split('-')[0];
      if (LANGS.includes(base)) return base;
      if (ALIAS[base]) return ALIAS[base];
    }
    return null;
  }
  /** Wie matchLanguage, aber mit Englisch als Rückfall für nicht angebotene Sprachen. */
  const detectLanguage = (list) => matchLanguage(list) || FALLBACK;
  function browserLanguages() {
    const l = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language || navigator.userLanguage];
    return l.filter(Boolean);
  }

  /** Übersetzung holen: Sprache → "*" (gilt für alle) → Englisch → Deutsch. */
  function tr(v, lang = state.lang) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    return v[lang] ?? v['*'] ?? v[FALLBACK] ?? v.de ?? '';
  }
  const baseLang = () => state.data?.meta?.baseLanguage || 'de';
  const baseName = (v) => (v == null ? '' : typeof v === 'string' ? v : (v['*'] ?? v[baseLang()] ?? v.en ?? ''));
  /** Name wie auf der gedruckten Karte – nur wenn er sich von der angezeigten Übersetzung unterscheidet.
      Steht klein unter der Übersetzung: Der Gast kann beim Bestellen das Handy zeigen. */
  const refName = (v) => { const ref = baseName(v); return state.lang !== baseLang() && ref && ref !== tr(v) ? ref : ''; };
  const ui = (key, vars) => {
    let s = tr(state.data?.ui?.[key]);
    if (vars) for (const k in vars) s = s.replace('{' + k + '}', () => vars[k]);
    return s;
  };

  /** Preise sehen in jeder Sprache gleich aus: „€ 12,50“. */
  function money(n) {
    const m = state.data.meta;
    const txt = Number(n).toFixed(2).replace('.', m.decimalSeparator || ',');
    return (m.currencySymbol || '€') + ' ' + txt;
  }

  /** Für die Suche: Kleinbuchstaben, ohne Akzente, arabische Varianten vereinheitlicht. */
  function fold(s) {
    return String(s).toLowerCase().normalize('NFD')
      .replace(/[̀-ًͯ-ٰٟـ]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ł/g, 'l')
      .replace(/[\u00a0\u202f]/g, ' ');
  }

  function setDocLang(lang) {
    const h = document.documentElement;
    h.lang = HTML_LANG[lang] || lang;
    h.dir = RTL.has(lang) ? 'rtl' : 'ltr';
  }

  let toastTimer;
  function toast(msg) {
    if (!msg) return;
    el.toast.innerHTML = '<span>' + esc(msg) + '</span>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.textContent = ''; }, 3600);
  }

  /* ---------- Daten laden ---------- */
  function fetchText(opts) {
    const ctl = 'AbortController' in window ? new AbortController() : null;
    const timer = ctl && setTimeout(() => ctl.abort(), 10000);   // hängende Verbindung: nach 10 s aufgeben
    return fetch(DATA_URL, Object.assign({ credentials: 'same-origin' }, opts, ctl ? { signal: ctl.signal } : null))
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .finally(() => clearTimeout(timer));
  }
  function loadData() {
    if (state.loading) return state.loading;
    state.failed = false;
    const attempt = (n) => fetchText()
      .then((txt) => { state.data = JSON.parse(txt); state.raw = txt; return state.data; })
      .catch((err) => {
        if (n >= 2) throw err;
        return new Promise((res) => setTimeout(res, 700 * (n + 1))).then(() => attempt(n + 1));
      });
    state.loading = attempt(0).catch((err) => { state.loading = null; state.failed = true; throw err; });
    return state.loading;
  }

  /** Nach einem Update im Hintergrund: neue Daten holen und ohne Neuladen anzeigen. */
  function refreshData() {
    if (!state.data) return;                     // noch nichts angezeigt: Das erledigt der erste Ladevorgang
    fetchText({ cache: 'no-cache' })
      .then((txt) => {
        if (txt === state.raw) return;
        const data = JSON.parse(txt);            // erst prüfen, dann übernehmen
        state.raw = txt; state.data = data;
        if (state.lang && !el.menu.hidden) { const keep = keepCat(); renderMenu(); if (keep) jumpTo('cat-' + keep, true); toast(ui('updated')); }
        else state.stale = true;                 // Karte gerade nicht sichtbar: beim nächsten Öffnen neu aufbauen
      })
      .catch(() => { /* offline: die gespeicherte Fassung bleibt sichtbar */ });
  }

  /* ---------- Startseite ---------- */
  function showStart() {
    const stored = store.get();
    const last = LANGS.includes(stored) ? stored : null;
    const device = matchLanguage(browserLanguages());   // null: Gerätesprache wird nicht angeboten
    const first = last || device || FALLBACK;
    setDocLang(first);
    el.prompt.textContent = START[first].prompt;
    el.skip.textContent = START[first].skip;

    // Vorschlag nach oben stellen und kennzeichnen – gewählt wird trotzdem immer von Hand.
    const items = [...el.langList.children];
    for (const li of items) {
      const a = li.firstElementChild, tag = a.querySelector('.lang__tag'), code = a.dataset.lang;
      a.classList.toggle('is-suggested', code === first);
      const label = code === last ? START[code].last : (code === device ? START[code].device : '');
      tag.textContent = label; tag.hidden = !label;
      li.classList.toggle('is-tagged', !!label);
    }
    const top = items.find((li) => li.firstElementChild.dataset.lang === first);
    if (top && top !== el.langList.firstElementChild) el.langList.prepend(top);

    el.menu.hidden = true; el.start.hidden = false;
    document.documentElement.classList.remove('is-menu');
    document.documentElement.dataset.view = 'start';
    document.title = 'Menu · Silvester 2026 · Wien';
    if (el.dlg.open) el.dlg.close();
    instantly(() => window.scrollTo(0, 0));
  }

  /* ---------- Karte ---------- */
  /** Beschriftungen und Sprachliste, die auch ohne Kartendaten funktionieren müssen (Ladefehler). */
  function chrome(lang) {
    const t = START[lang];
    el.btnLang.setAttribute('aria-label', t.change); el.btnSearch.setAttribute('aria-label', t.search);
    el.dlgClose.setAttribute('aria-label', t.close); el.dlgTitle.textContent = t.change;
    el.dlgList.innerHTML = LANGS.map((code) => {
      return '<li><button class="lang" type="button" data-lang="' + code + '" lang="' + (HTML_LANG[code] || code) + '"' + (code === lang ? ' aria-current="true"' : '') + '><span class="lang__name">' + esc(NAMES[code]) + '</span><span class="lang__go" aria-hidden="true"></span></button></li>';
    }).join('');
  }

  function showMenu(lang) {
    const changed = state.lang !== lang;
    const fromStart = state.started && !el.start.hidden;      // Sprache wurde gerade gewählt
    state.lang = lang;
    store.set(lang);
    setDocLang(lang);
    el.start.hidden = true; el.menu.hidden = false;
    document.documentElement.dataset.view = 'menu';
    el.skip.textContent = START[lang].skip;
    chrome(lang);
    // Nach der Sprachwahl den Fokus auf den Titel setzen, damit Screenreader und Tastatur in der Karte weitermachen.
    const focusTitle = () => { if (fromStart) el.title.focus({ preventScroll: true }); };

    if (state.data) {
      if (changed || state.stale || !el.sections.querySelector('.group')) { const keep = keepCat(); renderMenu(); if (keep) jumpTo('cat-' + keep, true); }
      focusTitle();
      return;
    }
    el.menu.classList.add('is-loading'); el.menu.setAttribute('aria-busy', 'true');
    el.sections.textContent = '';
    loadData().then(() => { if (state.lang === lang && !el.menu.hidden) { renderMenu(); focusTitle(); } }).catch(showLoadError);
  }

  function showLoadError() {
    const t = LOAD_ERROR[state.lang || FALLBACK];
    el.menu.classList.remove('is-loading'); el.menu.removeAttribute('aria-busy');
    el.title.textContent = ''; el.event.textContent = ''; el.demo.hidden = true;
    el.tabs.textContent = ''; el.chips.textContent = ''; el.foot.textContent = '';
    el.sections.innerHTML = '<div class="state" role="alert"><p>' + esc(t[0]) + '</p><button type="button" id="retry">' + esc(t[1]) + '</button></div>';
    $('retry').addEventListener('click', () => showMenu(state.lang));
  }

  function itemHTML(it, hl) {
    const name = tr(it.name), ref = refName(it.name), desc = tr(it.description);
    const mark = (s) => (hl ? highlight(s, hl) : esc(s));
    const off = it.available === false;
    let h = '<li class="item' + (off ? ' is-off' : '') + '" data-id="' + esc(it.id) + '"><div class="item__top"><p class="item__name">' + mark(name) + '</p><p class="item__prices">';
    for (const p of it.prices || []) h += '<span class="size">' + esc(p.size || '') + '</span><span class="price">' + esc(money(p.amount)) + '</span>';
    // Ohne Preis auf der gedruckten Karte: Hinweis statt Betrag
    if (!(it.prices || []).length && it.priceOnRequest === true) h += '<span class="size"></span><span class="price price--ask">' + esc(ui('priceAsk')) + '</span>';
    h += '</p></div>';
    if (ref) h += '<p class="item__ref" lang="' + esc(baseLang()) + '">' + mark(ref) + '</p>';
    if (desc) h += '<p class="item__desc">' + mark(desc) + '</p>';
    // Optionales Bild: wird erst geladen, wenn es in Sichtweite kommt; fehlt es (z. B. offline), verschwindet es einfach.
    if (it.image) h += '<img class="item__img" src="' + esc(it.image) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">';
    const meta = [];
    if (off) meta.push('<span class="badge">' + esc(ui('unavailable')) + '</span>');
    if (it.alcoholFree) meta.push('<span class="badge">' + esc(ui('alcoholFree')) + '</span>');
    const al = it.allergens;
    // Geprüft: Codes oder ausdrücklich „keine“. Ungeprüft neben geprüften Produkten: Hinweis, beim Personal zu fragen –
    // sonst wäre „nicht geprüft“ von „enthält keine Allergene“ nicht zu unterscheiden.
    if (al && al.verified === true) meta.push('<span>' + esc(ui('allergens')) + ': ' + (Array.isArray(al.codes) && al.codes.length ? '<span dir="ltr">' + esc(al.codes.join(', ')) + '</span>' : esc(ui('allergenNone'))) + '</span>');
    // „wie-aushang“: Die Codes stehen so da wie auf den gedruckten Karten; ohne Code dort auch hier kein Zusatz.
    else if (state.anyVerified && state.data.meta.allergenPolicy !== 'wie-aushang') meta.push('<span>' + esc(ui('allergenUnknown')) + '</span>');
    if (meta.length) h += '<p class="item__meta">' + meta.join('') + '</p>';
    return h + '</li>';
  }

  function highlight(text, tokens) {
    // Zeichen einzeln falten und merken, aus welchem Zeichen jede Stelle stammt: so stimmen die Positionen
    // auch dann, wenn das Falten die Länge ändert (ß → ss, œ → oe, entfernte Vokalzeichen).
    const chars = Array.from(text), at = [];
    let f = '';
    chars.forEach((ch, i) => { const x = fold(ch); for (let k = 0; k < x.length; k++) at.push(i); f += x; });
    const hits = [];
    for (const t of tokens) { let i = f.indexOf(t); while (i !== -1) { hits.push([at[i], at[i + t.length - 1] + 1]); i = f.indexOf(t, i + t.length); } }
    if (!hits.length) return esc(text);
    hits.sort((a, b) => a[0] - b[0]);
    let out = '', pos = 0;
    for (const hit of hits) {
      const a = hit[0]; let b = hit[1];
      if (a < pos) continue;
      while (b < chars.length && fold(chars[b]) === '') b++;        // angehängte Zeichen (Akzente, Vokalzeichen) mitnehmen
      out += esc(chars.slice(pos, a).join('')) + '<mark>' + esc(chars.slice(a, b).join('')) + '</mark>'; pos = b;
    }
    return out + esc(chars.slice(pos).join(''));
  }

  function renderMenu() {
    const d = state.data;
    const visible = (it) => it.hidden !== true;
    state.stale = false;
    state.anyVerified = d.items.some((it) => visible(it) && it.allergens && it.allergens.verified === true);
    el.menu.classList.remove('is-loading'); el.menu.removeAttribute('aria-busy');
    document.title = tr(d.event.title) + ' · ' + tr(d.event.name);
    el.event.innerHTML = esc(tr(d.event.name)) + ' · <span class="num" dir="ltr">' + esc(d.event.date) + '</span>';
    el.title.textContent = tr(d.event.title);
    el.demo.hidden = !d.meta.demo;
    el.demoBadge.textContent = ui('demoBadge'); el.demoText.textContent = ui('demoNotice');
    el.btnSearch.setAttribute('aria-label', ui('search')); el.btnLang.setAttribute('aria-label', ui('changeLanguage'));
    el.btnClose.setAttribute('aria-label', ui('closeSearch')); el.dlgClose.setAttribute('aria-label', ui('close'));
    el.q.placeholder = ui('searchPlaceholder'); el.q.setAttribute('aria-label', ui('searchPlaceholder'));
    el.tabs.setAttribute('aria-label', ui('sections')); el.chips.setAttribute('aria-label', ui('categories'));
    el.dlgTitle.textContent = ui('language');

    el.tabs.innerHTML = d.groups.map((g) => '<button class="tab" type="button" data-group="' + esc(g.id) + '">' + esc(tr(g.name)) + '</button>').join('');

    let html = '';
    const base = esc(baseLang());
    for (const g of d.groups) {
      const gName = tr(g.name), gRef = refName(g.name), gSub = tr(g.sub), gNote = tr(g.note);
      // Lange Wörter (z. B. „Безалкогольные“) bekommen eine kleinere Titelgröße, damit sie in eine Zeile passen.
      const long = Math.max(...gName.split(/\s+/).map((w) => w.length)) > 9;
      html += '<section class="group" id="group-' + esc(g.id) + '" data-group="' + esc(g.id) + '" aria-labelledby="gt-' + esc(g.id) + '"><div class="group__head"><h2 class="group__title' + (long ? ' is-long' : '') + '" id="gt-' + esc(g.id) + '">' + esc(gName) + '</h2>';
      if (gRef) html += '<p class="group__ref" lang="' + base + '">' + esc(gRef) + '</p>';
      if (gSub) html += '<p class="group__sub">' + esc(gSub) + '</p>';
      html += '</div>';
      for (const c of d.categories.filter((c) => c.group === g.id)) {
        const items = d.items.filter((it) => it.category === c.id && visible(it));
        if (!items.length) continue;
        html += '<section class="cat" id="cat-' + esc(c.id) + '" data-cat="' + esc(c.id) + '" data-group="' + esc(g.id) + '" aria-labelledby="ct-' + esc(c.id) + '"><h3 class="cat__title" id="ct-' + esc(c.id) + '">' + esc(tr(c.name)) + '</h3>';
        const cRef = refName(c.name); if (cRef) html += '<p class="cat__ref" lang="' + base + '">' + esc(cRef) + '</p>';
        // Bild zur Kategorie: lädt erst in Sichtweite; fehlt es (z. B. offline), verschwindet es einfach.
        if (c.image) html += '<img class="cat__img" src="' + esc(c.image) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">';
        html += '<ul class="items">' + items.map((it) => itemHTML(it)).join('') + '</ul>';
        const note = tr(c.note); if (note) html += '<p class="cat__note">' + esc(note) + '</p>';
        html += '</section>';
      }
      if (gNote) html += '<p class="group__note">' + esc(gNote) + '</p>';
      html += '</section>';
    }
    el.sections.innerHTML = html;

    // Fußbereich: Hinweise und – nur wenn geprüfte Angaben vorliegen – die Allergen-Legende.
    const used = new Set();
    for (const it of d.items) if (visible(it) && it.allergens && it.allergens.verified === true) for (const c of it.allergens.codes || []) used.add(c);
    let foot = '<h2>' + esc(ui('allergens')) + '</h2>';
    if (state.anyVerified) {
      if (used.size) foot += '<p class="legend">' + Object.keys(d.allergenLegend).filter((c) => used.has(c)).map((c) => '<span><b>' + esc(c) + '</b>' + esc(tr(d.allergenLegend[c])) + '</span>').join('') + '</p>';
      foot += '<p>' + esc(ui('allergenAsk')) + '</p>';
    } else {
      foot += '<p>' + esc(ui('allergenPlaceholder')) + '</p>';
    }
    foot += '<p>' + esc(ui('priceNotice')) + '</p>';
    if (d.meta.demo) foot += '<p>' + esc(ui('demoNotice')) + '</p>';
    foot += '<button class="foot__top" type="button" id="to-top">↑ ' + esc(ui('backToTop')) + '</button>';
    el.foot.innerHTML = foot;
    $('to-top').addEventListener('click', () => { window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); });

    state.group = null; state.cat = null;
    setActive(d.groups[0].id, firstCat(d.groups[0].id));
    observe();
    if (state.searching) runSearch();
  }

  /* ---------- Navigation zwischen Kategorien ---------- */
  function renderChips(groupId) {
    const d = state.data;
    el.chips.innerHTML = d.categories.filter((c) => c.group === groupId && d.items.some((it) => it.category === c.id && it.hidden !== true))
      .map((c) => '<button class="chip" type="button" data-cat="' + esc(c.id) + '"><span>' + esc(tr(c.name)) + '</span></button>').join('');
    el.chips.scrollLeft = 0;
  }

  // Erste sichtbare Kategorie eines Bereichs: Sie ist markiert, solange der Bereichsanfang zu sehen ist.
  function firstCat(groupId) {
    const d = state.data;
    const c = d.categories.find((x) => x.group === groupId && d.items.some((it) => it.category === x.id && it.hidden !== true));
    return c ? c.id : null;
  }
  // Beim Sprachwechsel oder Nachladen an der Lesestelle bleiben – am Seitenanfang aber nicht springen.
  function keepCat() { return window.scrollY > 160 ? state.cat : null; }

  function setActive(groupId, catId) {
    if (groupId !== state.group) {
      state.group = groupId;
      for (const t of el.tabs.children) t.setAttribute('aria-current', String(t.dataset.group === groupId));
      renderChips(groupId);
      state.cat = null;
    }
    if (catId !== state.cat) {
      state.cat = catId;
      for (const c of el.chips.children) {
        const on = c.dataset.cat === catId;
        c.setAttribute('aria-current', String(on));
        if (on) { // aktiven Chip in die Mitte der Leiste holen, ohne die Seite zu bewegen
          const target = c.offsetLeft - (el.chips.clientWidth - c.offsetWidth) / 2;
          el.chips.scrollTo({ left: target, behavior: reducedMotion() ? 'auto' : 'smooth' });
        }
      }
    }
  }

  // Welche Kategorie liegt gerade in der Lesezone? Während eines Sprungs (Tipp auf Bereich/Kategorie)
  // bleibt die Markierung stehen, bis das Scrollen zur Ruhe gekommen ist.
  let io, jumping = false, jumpTimer, pinned = null;
  const inView = new Set();
  function syncActive() {
    if (jumping || state.searching || el.menu.hidden) return;
    const cats = el.sections.querySelectorAll('.cat');
    if (!cats.length) return;
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
      // Seitenende: Die letzten Kategorien erreichen die Lesezone nicht (hohe Fenster). Es gilt die zuletzt
      // angetippte, solange sie zu sehen ist, sonst die letzte.
      const pin = pinned && $('cat-' + pinned);
      const pick = pin && pin.getBoundingClientRect().top < window.innerHeight ? pin : cats[cats.length - 1];
      setActive(pick.dataset.group, pick.dataset.cat);
      return;
    }
    pinned = null;
    if (!inView.size) {   // nichts in der Lesezone: am Seitenanfang gilt die erste Kategorie
      const first = el.sections.querySelector('.cat');
      if (first && first.getBoundingClientRect().top > 0) setActive(first.dataset.group, first.dataset.cat);
      return;
    }
    const top = [...inView].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    setActive(top.dataset.group, top.dataset.cat);
  }
  function observe() {
    if (io) io.disconnect();
    inView.clear();
    if (!('IntersectionObserver' in window)) return;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) (e.isIntersecting ? inView.add(e.target) : inView.delete(e.target));
      syncActive();
    }, { rootMargin: '-' + (el.bar.offsetHeight + 8) + 'px 0px -55% 0px' });
    for (const s of el.sections.querySelectorAll('.cat')) io.observe(s);
  }
  function endJump() { clearTimeout(jumpTimer); jumping = false; syncActive(); }
  function jumpTo(id, instant) {
    const target = $(id);
    if (!target) return;
    jumping = true;
    clearTimeout(jumpTimer); jumpTimer = setTimeout(endJump, 450);
    if (instant || reducedMotion()) instantly(() => target.scrollIntoView({ block: 'start' }));
    else target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  let atEnd = false;
  window.addEventListener('scroll', () => {
    if (jumping) { clearTimeout(jumpTimer); jumpTimer = setTimeout(endJump, 160); return; }
    // Ankunft am Seitenende und Verlassen des Seitenendes meldet der Beobachter nicht von selbst.
    const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    if (end !== atEnd) { atEnd = end; syncActive(); }
  }, { passive: true });

  /* ---------- Suche ---------- */
  function openSearch() {
    if (!state.data) return;                         // Ladefehler: nichts zu durchsuchen
    state.searching = true; state.savedY = window.scrollY;
    el.barNav.hidden = true; el.search.hidden = false; el.count.hidden = false;
    el.sections.hidden = true; el.results.hidden = false;
    el.q.value = ''; runSearch();
    el.q.focus();
    const barTop = el.bar.getBoundingClientRect().top + window.scrollY;
    if (window.scrollY > barTop) instantly(() => window.scrollTo(0, barTop));
  }
  function closeSearch(keepFocus) {
    state.searching = false;
    el.barNav.hidden = false; el.search.hidden = true; el.count.hidden = true;
    el.sections.hidden = false; el.results.hidden = true; el.results.textContent = '';
    el.count.classList.remove('sr');
    instantly(() => window.scrollTo(0, state.savedY));
    if (keepFocus !== true) el.btnSearch.focus({ preventScroll: true });
  }
  function runSearch() {
    const d = state.data, q = el.q.value.trim();
    const tokens = fold(q).split(/\s+/).filter(Boolean);
    el.count.classList.remove('sr');
    if (!tokens.length) { el.count.textContent = ui('searchHint'); el.results.innerHTML = ''; return; }
    let html = '', n = 0;
    for (const c of d.categories) {
      const catName = tr(c.name);
      const hits = d.items.filter((it) => {
        if (it.category !== c.id || it.hidden === true) return false;
        const hay = fold([tr(it.name), baseName(it.name), tr(it.description), catName].join(' '));
        return tokens.every((t) => hay.includes(t));
      });
      if (!hits.length) continue;
      n += hits.length;
      html += '<section class="cat"><h2 class="cat__title">' + esc(catName) + '</h2><ul class="items">' + hits.map((it) => itemHTML(it, tokens)).join('') + '</ul></section>';
    }
    // Ohne Treffer steht die Meldung groß im Ergebnisbereich; Screenreader erfahren sie über die Statuszeile.
    el.count.textContent = n ? ui(n === 1 ? 'resultOne' : 'resultMany', { n: String(n) }) : ui('noResults', { q });
    el.count.classList.toggle('sr', !n);
    el.results.innerHTML = n ? html : '<p class="empty" aria-hidden="true">' + esc(ui('noResults', { q })) + '</p>';
  }

  /* ---------- Routing: Adresse ohne Zusatz = Sprachauswahl, #de = Karte auf Deutsch ---------- */
  function route() {
    let code = '';
    try { code = decodeURIComponent(location.hash.slice(1)).toLowerCase().split(/[/?&]/)[0]; } catch { /* kaputte Kodierung wie „#%“: wie eine unbekannte Adresse behandeln */ }
    if (LANGS.includes(code)) { showMenu(code); state.started = true; return; }
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (state.searching) closeSearch();
    showStart();
    state.started = true;
  }

  /* ---------- Ereignisse ---------- */
  el.tabs.addEventListener('click', (e) => {
    const b = e.target.closest('.tab'); if (!b) return;
    if (state.searching) closeSearch(true);        // Fokus bleibt auf dem angetippten Bereich
    pinned = firstCat(b.dataset.group);
    setActive(b.dataset.group, pinned); jumpTo('group-' + b.dataset.group);
  });
  el.chips.addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    pinned = b.dataset.cat;
    setActive(state.group, b.dataset.cat); jumpTo('cat-' + b.dataset.cat);
  });
  el.btnSearch.addEventListener('click', openSearch);
  el.btnClose.addEventListener('click', () => closeSearch());
  el.search.addEventListener('submit', (e) => { e.preventDefault(); el.q.blur(); });
  el.q.addEventListener('input', runSearch);
  el.q.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSearch(); });

  el.btnLang.addEventListener('click', () => {
    if (typeof el.dlg.showModal === 'function') el.dlg.showModal();
    else location.hash = '';                      // sehr alte Browser: zurück zur Sprachauswahl
  });
  el.dlgClose.addEventListener('click', () => el.dlg.close());
  el.dlg.addEventListener('click', (e) => { if (e.target === el.dlg) el.dlg.close(); });
  el.dlgList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]'); if (!b) return;
    el.dlg.close();
    if (b.dataset.lang !== state.lang) location.replace('#' + b.dataset.lang);   // kein zusätzlicher Verlaufseintrag
  });
  el.skip.addEventListener('click', (e) => {
    e.preventDefault();
    if (el.menu.hidden) { el.langList.querySelector('a').focus(); return; }
    el.content.focus({ preventScroll: true }); instantly(() => el.content.scrollIntoView());
  });

  window.addEventListener('hashchange', route);

  /* ---------- Aktualität: geänderte Karte ohne Neuladen übernehmen ---------- */
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const swOK = 'serviceWorker' in navigator && (location.protocol === 'https:' || local);
  // Anmelden ist wiederholbar: Besteht die Anmeldung schon, kommt sie unverändert zurück; ist eine frühere
  // Installation gescheitert und die Anmeldung dadurch verfallen, entsteht sie neu.
  const registerSW = () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  let lastCheck = 0;
  function checkForUpdate(force) {
    if (!state.data) {                             // erster Ladeversuch gescheitert: erneut versuchen
      if (!state.failed) return;
      if (state.lang && !el.menu.hidden) showMenu(state.lang); else loadData().catch(() => {});
      return;
    }
    const now = Date.now();
    if (!force && now - lastCheck < 30000) return; // höchstens alle 30 Sekunden
    lastCheck = now;
    // Steuert ein Service Worker die Seite, genügt die Frage nach einer neuen Fassung (sie bringt die Daten mit).
    // Sonst (Hotspot ohne HTTPS, manche In-App-Browser, Installation noch nicht gelungen) werden die Kartendaten
    // direkt mit dem Server verglichen.
    if (swOK) registerSW().then((reg) => reg.update()).catch(() => {});
    if (!swOK || !navigator.serviceWorker.controller) refreshData();
  }
  window.addEventListener('online', () => checkForUpdate(true));
  window.addEventListener('offline', () => { if (state.data) toast(ui('offline')); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
  setInterval(() => { if (!document.hidden && navigator.onLine !== false) checkForUpdate(); }, 300000);   // offene Karte: alle 5 Minuten

  /* ---------- Start ---------- */
  route();
  loadData().catch(() => { if (state.lang && !el.menu.hidden) showLoadError(); });   // schon während der Sprachwahl laden

  /* ---------- Service Worker: Offline-Betrieb nach dem ersten Aufruf ---------- */
  if (swOK) {
    // Übernimmt ein (neuer) Service Worker die Seite, mit seinem geprüften Stand vergleichen. Beim allerersten
    // Besuch ist das derselbe Stand wie angezeigt; dann geschieht nichts.
    navigator.serviceWorker.addEventListener('controllerchange', refreshData);
    window.addEventListener('load', () => { registerSW().catch(() => { /* ohne Service Worker läuft die Karte normal über das Netz */ }); });
  }

  window.__menu = { detectLanguage, matchLanguage, LANGS, state };   // für automatische Tests
})();
