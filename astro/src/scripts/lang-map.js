// Language-page map, entry (src/components/LangMap.astro). Small on purpose: it only
// wires the "Show map" button. Leaflet, its CSS, tiles and point data load on the first
// open, from ./lang-map-view.js (a lazy chunk). The side-nav "Map" link and a #map deep
// link open it too.
const card = document.querySelector('section.lang-map');
if (card) init(card);

function init(card) {
  const $ = (s) => card.querySelector(s);
  const open = $('#lm-open');
  const stage = $('#lm-stage');
  const status = $('#lm-status');
  const loading = $('.lm-loading');
  const error = $('.lm-error');
  const fs = $('#lm-fs');
  const keys = card.querySelectorAll('button.lm-key');
  let view = null;
  let pending = null;

  // Without JS the button is a link to openstreetmap.org; with JS it opens the map here.
  open.setAttribute('role', 'button');
  open.setAttribute('aria-expanded', 'false');
  open.removeAttribute('target');

  const busy = () => {
    status.hidden = false;
    loading.hidden = false;
    error.hidden = true;
  };
  const failed = () => {
    status.hidden = false;
    loading.hidden = true;
    error.hidden = false;
  };

  // Load (or reload) everything the pressed layer keys need; one status for all of it.
  function run() {
    if (pending) return pending;
    busy();
    pending = (view ? Promise.resolve(view) : import('./lang-map-view.js').then((m) => m.mount(card)))
      .then((v) => {
        view = v;
        return v.sync();
      })
      .then(() => {
        status.hidden = true;
        if (document.fullscreenEnabled) fs.hidden = false;
      })
      .catch(failed)
      .finally(() => {
        pending = null;
      });
    return pending;
  }

  function show({ focus } = {}) {
    if (!card.classList.contains('is-open')) {
      card.classList.add('is-open');
      stage.hidden = false;
      open.setAttribute('aria-expanded', 'true');
    }
    return run().then(() => {
      if (focus && view) view.focus();
    });
  }

  open.addEventListener('click', (e) => {
    e.preventDefault();
    show({ focus: true });
  });
  $('#lm-retry').addEventListener('click', () => run());
  for (const k of keys) {
    k.addEventListener('click', () => {
      k.setAttribute('aria-pressed', k.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      run();
    });
  }

  fs.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else card.requestFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    const on = document.fullscreenElement === card;
    const label = on ? 'lmap.exitFullscreen' : 'lmap.fullscreen';
    fs.setAttribute('data-i18n-label', label);
    fs.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    fs.firstElementChild.className = `ic ${on ? 'ic-fullscreenExit' : 'ic-fullscreen'}`;
    window.__seApplyI18n?.(fs.parentElement);
    view?.fullscreen(on);
  });

  if (location.hash === '#map') show();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#map') show();
  });
}
