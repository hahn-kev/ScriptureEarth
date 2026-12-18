/*
 * ScriptureEarth: "visit the new site" banner for the legacy PHP site.
 *
 * The legacy site loads it with one tag and no other markup:
 *
 *   <script src="https://<new site>/assets/new-site-banner.js" async></script>
 *
 * The new site serves this file, so it can change without a legacy deploy, and the
 * script takes the new site's origin from its own src. To test against a preview
 * deploy, point the src at that deploy; data-origin="https://…" on the tag overrides it.
 *
 * It shows only on the legacy home, language and country views. Those are all one
 * PHP entry point (/index.php, /00<loc>.php or a localized alias such as
 * /00i-Scripture_Index.php) switched by the query string, as 00-MainScript.inc.php does.
 * Any other page (about, help, contact…) gets nothing.
 *
 * The link goes to the SAME path and query on the new site: its functions/*.php.js
 * routes already resolve legacy deep links (REDIRECTS.md), so this script holds no
 * iso -> slug map and can't disagree with the redirect layer.
 *
 * Dismissing it hides it for DISMISS_DAYS on this browser.
 */
(function () {
  'use strict';

  var DISMISS_KEY = 'se-new-site-banner-dismissed';
  var DISMISS_DAYS = 14;

  // Legacy entry points -> the interface locale each forces (null: negotiated).
  // Keep in step with functions/*.php.js (legacy-redirect.test.mjs checks).
  var ENTRY_POINTS = {
    '/': null,
    '/index.php': null,
    '/00eng.php': 'eng',
    '/00spa.php': 'spa',
    '/00por.php': 'por',
    '/00fra.php': 'fra',
    '/00nld.php': 'nld',
    '/00deu.php': 'deu',
    '/00cmn.php': 'cmn',
    '/00kor.php': 'kor',
    '/00rus.php': 'rus',
    '/00arb.php': 'arb',
    '/00i-Scripture_Index.php': 'eng',
    '/00e-Escrituras_Indice.php': 'spa',
    '/00p-Escrituras_Indice.php': 'por',
    '/00f-Ecritures_Indice.php': 'fra',
    '/00d-Bijbel_Indice.php': 'nld',
    '/00de-Sprachindex.php': 'deu',
  };

  // Query keys that pick the view in 00-MainScript.inc.php. Others (utm_*, fbclid…)
  // are dropped from the link.
  var VIEW_KEYS = ['sortby', 'name', 'iso', 'rod', 'ROD_Code', 'var', 'Variant_Code', 'idx', 'ISO_ROD_index'];

  // -> { view: 'home'|'language'|'country', path, locale } or null for no banner.
  // `path` is the new-site path + query to link to.
  function classify(pathname, search) {
    // Paths are matched case-insensitively, as on the Apache host.
    var entry = null;
    for (var p in ENTRY_POINTS) {
      if (p.toLowerCase() === pathname.toLowerCase()) entry = p;
    }
    if (entry === null) return null;
    var locale = ENTRY_POINTS[entry];

    var q = new URLSearchParams(search);
    if (q.get('asset') === '1') return null; // the stand-alone asset build, not the public site

    var has = function (k) { return q.get(k) !== null && q.get(k) !== ''; };
    var sortby = q.get('sortby');
    var view;
    // Mirrors 00-MainScript.inc.php: (sortby and name) or iso or idx picks a language or
    // country; sortby=lang or iso/idx means a language, otherwise a country.
    if ((sortby && has('name')) || has('iso') || has('idx') || has('ISO_ROD_index')) {
      view = sortby === 'lang' || has('iso') || has('idx') || has('ISO_ROD_index') ? 'language' : 'country';
      if (view === 'country' && sortby !== 'country') return null;
    } else {
      view = 'home';
    }

    if (view === 'home') return { view: view, path: entry === '/' || entry === '/index.php' ? '/' : entry, locale: locale };

    // ?sortby=country&name=all is the all-countries list, which lands on /browse/.
    if (view === 'country' && q.get('name').toLowerCase() === 'all') view = 'home';

    var kept = new URLSearchParams();
    VIEW_KEYS.forEach(function (k) { if (has(k)) kept.set(k, q.get(k)); });
    // '/' has no route file on the new site; '/index.php' takes the same query.
    return { view: view, path: (entry === '/' ? '/index.php' : entry) + '?' + kept.toString(), locale: locale };
  }

  var TEXT = {
    eng: { msg: 'Scripture Earth has a new website.', home: 'Visit the new site', language: 'See this language on the new site', country: 'See this country on the new site', close: 'Close' },
    spa: { msg: 'Scripture Earth tiene un nuevo sitio web.', home: 'Visitar el nuevo sitio', language: 'Ver este idioma en el nuevo sitio', country: 'Ver este país en el nuevo sitio', close: 'Cerrar' },
    por: { msg: 'Scripture Earth tem um novo site.', home: 'Visitar o novo site', language: 'Ver este idioma no novo site', country: 'Ver este país no novo site', close: 'Fechar' },
    fra: { msg: 'Scripture Earth a un nouveau site web.', home: 'Visiter le nouveau site', language: 'Voir cette langue sur le nouveau site', country: 'Voir ce pays sur le nouveau site', close: 'Fermer' },
    nld: { msg: 'Scripture Earth heeft een nieuwe website.', home: 'Naar de nieuwe site', language: 'Bekijk deze taal op de nieuwe site', country: 'Bekijk dit land op de nieuwe site', close: 'Sluiten' },
    deu: { msg: 'Scripture Earth hat eine neue Website.', home: 'Zur neuen Website', language: 'Diese Sprache auf der neuen Website ansehen', country: 'Dieses Land auf der neuen Website ansehen', close: 'Schließen' },
    cmn: { msg: 'Scripture Earth 推出了新网站。', home: '访问新网站', language: '在新网站上查看此语言', country: '在新网站上查看此国家', close: '关闭' },
    kor: { msg: 'Scripture Earth 새 웹사이트가 열렸습니다.', home: '새 사이트 방문', language: '새 사이트에서 이 언어 보기', country: '새 사이트에서 이 나라 보기', close: '닫기' },
    rus: { msg: 'У Scripture Earth новый сайт.', home: 'Перейти на новый сайт', language: 'Открыть этот язык на новом сайте', country: 'Открыть эту страну на новом сайте', close: 'Закрыть' },
    arb: { msg: 'لدى Scripture Earth موقع جديد.', home: 'زيارة الموقع الجديد', language: 'عرض هذه اللغة على الموقع الجديد', country: 'عرض هذا البلد على الموقع الجديد', close: 'إغلاق' },
  };
  // Primary language subtag -> locale, for /index.php, which negotiated its locale.
  var BCP = { en: 'eng', es: 'spa', pt: 'por', fr: 'fra', nl: 'nld', de: 'deu', zh: 'cmn', ko: 'kor', ru: 'rus', ar: 'arb' };

  function pickLocale(forced) {
    if (forced) return forced;
    var langs = navigator.languages || [navigator.language || ''];
    for (var i = 0; i < langs.length; i++) {
      var loc = BCP[String(langs[i]).split('-')[0].toLowerCase()];
      if (loc) return loc;
    }
    return 'eng';
  }

  function dismissed() {
    try {
      var t = Number(localStorage.getItem(DISMISS_KEY));
      return t > 0 && Date.now() - t < DISMISS_DAYS * 864e5;
    } catch (e) { return false; }
  }

  var CSS =
    ':host{all:initial}' +
    '.bar{position:fixed;inset-inline:0;bottom:0;z-index:2147483647;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.5rem 1rem;' +
    'padding:.75rem 3rem .75rem 1rem;background:#003049;color:#fff;font:15px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif;' +
    'box-shadow:0 -4px 16px rgba(0,48,73,.25);box-sizing:border-box}' +
    '.bar[dir=rtl]{padding:.75rem 1rem .75rem 3rem}' +
    '.go{display:inline-block;padding:.45rem 1rem;border-radius:7px;background:#00a7e1;color:#003049;font-weight:600;text-decoration:none;white-space:nowrap}' +
    '.go:hover{background:#fff}' +
    '.x{position:absolute;inset-inline-end:.5rem;top:50%;transform:translateY(-50%);width:2.25rem;height:2.25rem;border:0;border-radius:50%;' +
    'background:transparent;color:#fff;font-size:1.4rem;line-height:1;cursor:pointer}' +
    '.x:hover{background:rgba(255,255,255,.15)}' +
    'a:focus-visible,button:focus-visible{outline:2px solid #00a7e1;outline-offset:2px}' +
    '@media print{.bar{display:none}}';

  function show(target, origin) {
    var padBefore = document.body.style.paddingBottom;
    var loc = pickLocale(target.locale);
    var t = TEXT[loc];

    var host = document.createElement('div');
    host.id = 'se-new-site-banner';
    var root = host.attachShadow({ mode: 'open' });
    var style = document.createElement('style');
    style.textContent = CSS;

    var bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', t.msg);
    bar.lang = { cmn: 'zh', kor: 'ko', arb: 'ar' }[loc] || loc.slice(0, 2);
    bar.dir = loc === 'arb' ? 'rtl' : 'ltr';

    var msg = document.createElement('span');
    msg.textContent = t.msg;
    var go = document.createElement('a');
    go.className = 'go';
    go.href = origin + target.path;
    go.textContent = t[target.view];
    var x = document.createElement('button');
    x.className = 'x';
    x.type = 'button';
    x.setAttribute('aria-label', t.close);
    x.textContent = '×';
    x.addEventListener('click', function () {
      try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) { /* private mode */ }
      host.remove();
      document.body.style.paddingBottom = padBefore;
    });

    bar.append(msg, go, x);
    root.append(style, bar);
    document.body.appendChild(host);

    // Keep the bar from covering the end of the page.
    var pad = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
    document.body.style.paddingBottom = pad + bar.offsetHeight + 'px';
  }

  if (typeof document === 'undefined') {
    // Node (legacy-redirect.test.mjs): expose the pure part only.
    if (typeof module === 'object') module.exports = { classify: classify, ENTRY_POINTS: ENTRY_POINTS };
    return;
  }

  var script = document.currentScript;
  var origin = (script && script.getAttribute('data-origin')) || (script && new URL(script.src).origin);
  if (!origin || origin === location.origin) return; // never on the new site itself
  var target = classify(location.pathname, location.search);
  if (!target || dismissed()) return;
  if (document.body) show(target, origin);
  else document.addEventListener('DOMContentLoaded', function () { show(target, origin); });
})();
