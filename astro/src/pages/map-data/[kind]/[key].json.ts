// Point layers for the language-page map (src/scripts/lang-map.js), fetched only when a
// visitor opens the map:
//   /map-data/c/<CC>.json        languages with Scripture in a country
//   /map-data/f/<familyId>.json  languages with Scripture in a Glottolog family
// Body: [[lat, lng, [[idx, slug, name], …]], …]. Entries sharing an ISO code share a
// Glottolog point, so they are grouped into one marker. Locations come from
// `geo` in content/languages.json (scripts/extract.mjs ← scripts/data/glottolog.json).
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

type Entry = [number, string, string];
type Point = [number, number, Entry[]];

export async function getStaticPaths() {
  const langs = (await getCollection('languages')).map((l) => l.data as any).filter((d) => d.geo);
  const groups = new Map<string, any[]>();
  const add = (k: string, d: any) => (groups.get(k) ?? groups.set(k, []).get(k)!).push(d);
  for (const d of langs) {
    for (const c of d.countries) add(`c/${c.code}`, d);
    if (d.geo.family) add(`f/${d.geo.family}`, d);
  }
  return [...groups].map(([k, list]) => {
    const [kind, key] = k.split('/');
    return { params: { kind, key }, props: { list } };
  });
}

export const GET: APIRoute = ({ props }) => {
  const byPoint = new Map<string, Point>();
  for (const d of props.list as any[]) {
    const k = `${d.geo.lat},${d.geo.lng}`;
    const p = byPoint.get(k) ?? byPoint.set(k, [d.geo.lat, d.geo.lng, []]).get(k)!;
    p[2].push([d.idx, d.identity.slug, d.names.localized.eng]);
  }
  const points = [...byPoint.values()];
  for (const p of points) p[2].sort((a, b) => a[2].localeCompare(b[2]));
  return new Response(JSON.stringify(points), { headers: { 'Content-Type': 'application/json' } });
};
