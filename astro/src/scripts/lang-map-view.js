// Language-page map, view: the lazy chunk ./lang-map.js imports on the first open.
// Leaflet over OpenStreetMap tiles; markers are canvas circles, so a family of several
// hundred languages stays light. Layers (see src/pages/map-data/[kind]/[key].json.ts):
//   self — this language (orange, labelled, one ripple on open)
//   f    — same Glottolog family (blue)        /map-data/f/<familyId>.json
//   c    — same country (light blue)            /map-data/c/<CC>.json, one per country
// A layer's data is fetched the first time its key is pressed.
import L from 'leaflet';
// ?url, not a CSS import: Astro hoists CSS imported anywhere in a page's script graph
// into that page's <head>, lazy chunks included, so every language page would download it.
import leafletCss from 'leaflet/dist/leaflet.css?url';
import { BASEMAPS, createBasemaps } from './lang-map-basemaps.js';

let cssReady = null;
function loadCss() {
  cssReady ??= new Promise((resolve, reject) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: leafletCss });
    link.onload = resolve;
    link.onerror = () => {
      link.remove();
      cssReady = null;
      reject(new Error('leaflet.css'));
    };
    document.head.appendChild(link);
  });
  return cssReady;
}

// The build writes /map-data/…/x.json as a file, but `astro dev` applies
// trailingSlash: 'always' to endpoints too and answers only at …/x.json/.
const DEV_SLASH = import.meta.env.DEV ? '/' : '';

const files = new Map();
function getJson(url) {
  if (!files.has(url)) {
    const p = fetch(url + DEV_SLASH).then((r) => {
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      return r.json();
    });
    p.catch(() => files.delete(url)); // let "Try again" refetch
    files.set(url, p);
  }
  return files.get(url);
}

let instance = null;
export async function mount(card) {
  await loadCss(); // Leaflet measures the container, so its CSS must be in first
  instance ??= create(card);
  return instance;
}

function create(card) {
  const el = card.querySelector('#lm-map');
  const css = getComputedStyle(card);
  const color = (v) => css.getPropertyValue(v).trim();
  const lat = Number(card.dataset.lat);
  const lng = Number(card.dataset.lng);
  const idx = Number(card.dataset.idx);
  const selfKey = `${lat},${lng}`;
  const name = card.querySelector('.lm-k-self [data-i18n-name]').textContent;
  // Touch: one finger scrolls the page, two fingers zoom; full screen lets one finger pan.
  const coarse = matchMedia('(pointer: coarse)').matches;

  const map = L.map(el, {
    center: [lat, lng],
    zoom: 6,
    minZoom: 2,
    maxZoom: 16,
    zoomSnap: 0.5,
    scrollWheelZoom: false,
    dragging: !coarse,
    worldCopyJump: true,
  });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  map.attributionControl.addAttribution('Locations: <a href="https://glottolog.org">Glottolog</a>');

  // PROTOTYPE basemap picker (see ./lang-map-basemaps.js): shown to everyone while we
  // compare; ?basemap=<id> picks one in a shared link; the last pick is remembered.
  const useBasemap = createBasemaps(map);
  const params = new URLSearchParams(location.search);
  const picker = card.querySelector('#lm-basemap');
  let basemap = params.get('basemap') || localStorage.getItem('se-lm-basemap') || 'osm';
  if (picker) {
    const sel = picker.querySelector('select');
    for (const b of BASEMAPS) sel.add(new Option(b.label, b.id));
    sel.value = BASEMAPS.some((b) => b.id === basemap) ? basemap : 'osm';
    sel.addEventListener('change', () => {
      localStorage.setItem('se-lm-basemap', sel.value);
      useBasemap(sel.value).catch(() => {
        sel.value = basemap;
      }).then((id) => id && (basemap = id));
    });
    picker.hidden = false;
  } else {
    basemap = 'osm';
  }
  useBasemap(basemap).catch(() => useBasemap('osm'));

  // The wheel zooms only once the visitor has clicked into the map (or in full screen),
  // so scrolling the page past it never gets captured.
  let isFull = false;
  map.on('focus', () => map.scrollWheelZoom.enable());
  map.on('blur', () => isFull || map.scrollWheelZoom.disable());
  new ResizeObserver(() => map.invalidateSize()).observe(el);

  // Both point layers share ONE canvas: a canvas takes every pointer event over its
  // whole area, so a second canvas stacked above would make the lower layer's dots
  // unclickable. Within it, sync() keeps family dots drawn over country dots.
  // padding: 1 paints a viewport's width beyond each edge, so dots are already there
  // while dragging (Leaflet only repaints on moveend). The self marker sits above.
  map.createPane('lm-self').style.zIndex = 640;
  const dots = L.canvas({ padding: 1 });
  const style = {
    c: { renderer: dots, radius: 4.5, color: color('--lm-country-edge'), weight: 1, fillColor: color('--lm-country'), fillOpacity: 0.9 },
    f: { renderer: dots, radius: 5.5, color: '#fff', weight: 1.5, fillColor: color('--lm-family'), fillOpacity: 1 },
  };

  // Entries at this language's own point (other editions with the same ISO code), from
  // whichever layer files have loaded; shown in the self marker's popup.
  const atSelf = new Map([[idx, [idx, '', name]]]);

  const selfRenderer = L.svg({ pane: 'lm-self', padding: 1 });
  L.circleMarker([lat, lng], { renderer: selfRenderer, radius: 9, stroke: false, fillColor: color('--lm-self'), fillOpacity: 0.6, interactive: false, className: 'lm-ripple' }).addTo(map);
  L.circleMarker([lat, lng], { renderer: selfRenderer, radius: 8, color: '#fff', weight: 3, fillColor: color('--lm-self'), fillOpacity: 1 })
    .bindTooltip(name, { permanent: true, direction: 'top', offset: [0, -10], className: 'lm-self-tip' })
    .bindPopup(() => popup([...atSelf.values()]), { maxWidth: 280 })
    .addTo(map);

  function popup(entries) {
    const ul = document.createElement('ul');
    ul.className = 'lm-pop';
    for (const [i, slug, nm] of [...entries].sort((a, b) => a[2].localeCompare(b[2]))) {
      const li = ul.appendChild(document.createElement('li'));
      const n = li.appendChild(document.createElement(i === idx ? 'strong' : 'a'));
      if (i !== idx) n.href = `/language/${slug}/`;
      n.dataset.i18nName = String(i);
      n.textContent = nm;
    }
    window.__seApplyI18n?.(ul);
    return ul;
  }

  const layers = {};
  for (const btn of card.querySelectorAll('button.lm-key[data-layer]')) {
    const k = btn.dataset.layer;
    const urls = k === 'f'
      ? [`/map-data/f/${card.dataset.family}.json`]
      : card.dataset.countries.split(' ').filter(Boolean).map((c) => `/map-data/c/${c}.json`);
    layers[k] = { btn, urls, group: null };
  }

  async function build(k) {
    const L_ = layers[k];
    const sets = await Promise.all(L_.urls.map(getJson));
    const points = new Map();
    for (const [la, ln, entries] of sets.flat()) {
      const key = `${la},${ln}`;
      if (key === selfKey) {
        for (const e of entries) if (e[0] !== idx) atSelf.set(e[0], e);
        continue;
      }
      const p = points.get(key) ?? points.set(key, { ll: [la, ln], entries: new Map() }).get(key);
      for (const e of entries) p.entries.set(e[0], e);
    }
    const group = L.featureGroup();
    let n = 0;
    for (const { ll, entries } of points.values()) {
      n += entries.size;
      L.circleMarker(ll, style[k]).bindPopup(() => popup(entries.values()), { maxWidth: 280 }).addTo(group);
    }
    L_.btn.querySelector('.lm-n').textContent = String(n);
    return group;
  }

  return {
    // Show the layers whose keys are pressed, building any not built yet.
    async sync() {
      await Promise.all(
        Object.entries(layers).map(async ([k, L_]) => {
          const on = L_.btn.getAttribute('aria-pressed') === 'true';
          if (on && !L_.group) L_.group = await build(k);
          if (L_.group) on ? L_.group.addTo(map) : L_.group.remove();
        }),
      );
      // Toggling the country layer on re-adds its dots last; keep family dots on top.
      if (layers.f?.group && map.hasLayer(layers.f.group)) layers.f.group.bringToFront();
    },
    focus() {
      el.focus({ preventScroll: true });
    },
    fullscreen(on) {
      isFull = on;
      if (on) {
        map.dragging.enable();
        map.scrollWheelZoom.enable();
      } else {
        if (coarse) map.dragging.disable();
        if (document.activeElement !== el) map.scrollWheelZoom.disable();
      }
    },
  };
}
