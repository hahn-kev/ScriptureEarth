// PROTOTYPE: basemap (tile set) choices for the language-page map, compared via a
// "Map style" dropdown shown to everyone for now (?basemap=<id> preselects one). Pick one,
// then drop the rest and the dropdown.
//
// Raster sets are plain Leaflet tile layers. The OpenFreeMap sets are vector tiles drawn
// by MapLibre GL (its own lazy chunk, ~250 KB gz, loaded only when one is picked); their
// labels follow the site language: name:<lang> → name:latin → local name. OpenFreeMap's
// tiles carry 13 of the 15 site languages; Swahili and Filipino fall back to Latin names.
import L from 'leaflet';

const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const CALM = 'saturate(0.45) contrast(0.92) brightness(1.04)';

const BRIGHT = 'https://tiles.openfreemap.org/styles/bright';

// Bright, recoloured to the site's tokens (src/styles/site.css) and stripped of points of
// interest, road shields and one-way arrows so the pins lead. Same tiles as Bright.
const SITE = {
  land: '#f4f7fa', landuse: 'hsla(210, 22%, 88%, 0.45)', building: '#e3e9ef',
  park: '#e2ebde', wood: '#d3e2cc', sand: '#efece0', ice: '#ffffff',
  water: '#cfe1ef', waterway: '#b3cee4', waterText: '#4a7192',
  road: '#ffffff', roadMajor: '#fbfcfd', roadCase: '#d5dde5', path: '#c3ccd5', rail: '#c7cfd7',
  border: '#8b9cac', stateBorder: '#c1cbd5',
  country: '#003049', city: '#1f2933', town: '#3b4954', state: '#5a6b7a', roadText: '#6b7b89',
};
function siteTheme(style) {
  const C = SITE;
  style.layers = style.layers.filter((l) => !/^(poi_|road_oneway|highway-shield|road_shield|airport)/.test(l.id));
  for (const l of style.layers) {
    const p = (l.paint ??= {});
    const { id, type } = l;
    const src = l['source-layer'];
    if (type === 'background') p['background-color'] = C.land;
    else if (src === 'water') p['fill-color'] = C.water;
    else if (src === 'waterway' && type === 'line') p['line-color'] = C.waterway;
    else if (id === 'ferry') p['line-color'] = C.waterway;
    else if (id === 'park' || /grass/.test(id)) p['fill-color'] = C.park;
    else if (id === 'landcover-wood') p['fill-color'] = C.wood;
    else if (id === 'landcover-sand') p['fill-color'] = C.sand;
    else if (/glacier|ice-shelf/.test(id)) p['fill-color'] = C.ice;
    else if (src === 'landuse') p['fill-color'] = C.landuse;
    else if (src === 'building') p['fill-color'] = C.building;
    else if (src === 'transportation' && type === 'line') {
      p['line-color'] = /casing/.test(id) ? C.roadCase
        : /rail|cablecar/.test(id) ? C.rail
        : /path/.test(id) ? C.path
        : /motorway|trunk|primary/.test(id) ? C.roadMajor
        : C.road;
    } else if (id === 'boundary_2' || id === 'boundary_disputed') p['line-color'] = C.border;
    else if (id === 'boundary_3') p['line-color'] = C.stateBorder;
    else if (type === 'symbol') {
      p['text-color'] = /country/.test(id) ? C.country
        : id === 'label_state' ? C.state
        : /water/.test(id) ? C.waterText
        : /city/.test(id) ? C.city
        : /highway-name/.test(id) ? C.roadText
        : C.town;
      p['text-halo-color'] = 'rgba(255, 255, 255, 0.92)';
    }
  }
  return style;
}

export const BASEMAPS = [
  { id: 'osm', label: 'OpenStreetMap, calmed', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: OSM, filter: CALM },
  { id: 'osm-raw', label: 'OpenStreetMap', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: OSM },
  { id: 'hot', label: 'Humanitarian (OSM France)', url: 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', subdomains: 'abc', maxZoom: 19, attribution: `${OSM}, tiles: <a href="https://www.hotosm.org/">HOT</a> / <a href="https://openstreetmap.fr/">OSM France</a>` },
  { id: 'ofm-site', label: 'Site colours (OpenFreeMap)', style: () => fetch(BRIGHT).then((r) => r.json()).then(siteTheme) },
  { id: 'ofm-bright', label: 'Bright (OpenFreeMap)', style: BRIGHT },
];
// Liberty (adds shaded-relief images: ~3 MB to open vs ~1.4 MB) and Positron (didn't
// suit the site) were tried and dropped. Dark and Fiord are dark themes; the site is light.
const OFM_ATTR = `<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a> ${OSM}`;

// Site locale → OSM name:* key.
const OSM_LANG = { eng: 'en', spa: 'es', por: 'pt', fra: 'fr', nld: 'nl', deu: 'de', cmn: 'zh', kor: 'ko', rus: 'ru', arb: 'ar', ind: 'id', hin: 'hi', swa: 'sw', fil: 'tl', fas: 'fa' };

// CARTO Voyager/Positron were tried and dropped: their tiles now carry an "API KEY
// REQUIRED" watermark without a (free) key from carto.com/basemaps/apikey.

let vectorLib = null;
function loadVector() {
  vectorLib ??= Promise.all([
    import('maplibre-gl/dist/maplibre-gl.css?url').then((m) => addCss(m.default)),
    import('maplibre-gl'),
    // By path: the package's `exports` hides its dist/ worker script (the one MapLibre loads).
    import('../../node_modules/@mapbox/mapbox-gl-rtl-text/dist/mapbox-gl-rtl-text.js?url'),
  ])
    .then(([, ml, rtl]) => {
      // Arabic and Persian labels need this to join and order their letters. Lazy: the
      // worker fetches it only when a label with RTL text shows up.
      const maplibregl = ml.default ?? ml;
      if (maplibregl.getRTLTextPluginStatus() === 'unavailable') maplibregl.setRTLTextPlugin(rtl.default, true);
    })
    .then(() => import('@maplibre/maplibre-gl-leaflet'))
    .then((m) => m.maplibreGL ?? m.default?.maplibreGL ?? L.maplibreGL)
    .catch((e) => {
      vectorLib = null;
      throw e;
    });
  return vectorLib;
}
function addCss(href) {
  return new Promise((resolve, reject) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    link.onload = resolve;
    link.onerror = reject;
    document.head.appendChild(link);
  });
}

// Point every label that shows a place name at the visitor's language.
function localize(gl) {
  const code = OSM_LANG[window.__seLoc || 'eng'] || 'en';
  const field = ['coalesce', ['get', `name:${code}`], ['get', 'name:latin'], ['get', 'name']];
  for (const layer of gl.getStyle().layers) {
    if (layer.type !== 'symbol') continue;
    const tf = gl.getLayoutProperty(layer.id, 'text-field');
    if (tf && /name/.test(JSON.stringify(tf))) gl.setLayoutProperty(layer.id, 'text-field', field);
  }
}

// Swap the map's basemap; resolves once the new one is on the map.
export function createBasemaps(map) {
  let current = null;
  let gl = null;
  const pane = map.getPane('tilePane');

  document.getElementById('locale-picker')?.addEventListener('change', () => {
    if (gl) setTimeout(() => localize(gl)); // after i18n.js has set window.__seLoc
  });

  return async function use(id) {
    const b = BASEMAPS.find((x) => x.id === id) ?? BASEMAPS[0];
    let next;
    if (b.style) {
      const maplibreGL = await loadVector();
      const style = typeof b.style === 'function' ? await b.style() : b.style;
      next = maplibreGL({ style, attribution: OFM_ATTR });
    } else {
      next = L.tileLayer(b.url, { maxZoom: b.maxZoom, subdomains: b.subdomains ?? 'abc', attribution: b.attribution });
    }
    current?.remove();
    gl = null;
    pane.style.filter = b.filter ?? '';
    next.addTo(map);
    current = next;
    if (b.style) {
      gl = next.getMaplibreMap();
      if (gl.isStyleLoaded()) localize(gl);
      else gl.once('style.load', () => localize(gl));
    }
    return b.id;
  };
}
