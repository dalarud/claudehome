import L from 'leaflet';
import type { P, Place } from '../data/resa';

export interface TripView {
  routes: P[][];
  /** Etikett per väg, t.ex. "16 min" eller "+4 min". */
  labels: string[];
  sel: number;
  dest: Place;
  from?: P | null;
  /** Stopp längs vägen (Claudes reseplan), numrerade på kartan. */
  stops?: { lat: number; lon: number; name: string }[];
}

function farthest(c: P[], from: P[]): P {
  const step = Math.max(1, Math.floor(c.length / 60));
  const ref = from.filter((_, i) => i % Math.max(1, Math.floor(from.length / 200)) === 0);
  let best = c[Math.floor(c.length / 2)];
  let bestD = -1;
  for (let i = 0; i < c.length; i += step) {
    let d = Infinity;
    for (const r of ref) d = Math.min(d, (r[0] - c[i][0]) ** 2 + ((r[1] - c[i][1]) * 0.53) ** 2);
    if (d > bestD) (bestD = d), (best = c[i]);
  }
  return best;
}

/** CSS för vägetiketterna (läggs i komponentens shadow root). */
export const routeCss = `
  .rlabel { background: #2a2825; color: #e8e4dc; border: 1px solid #4a4641; border-radius: 10px; padding: 3px 9px; font: 500 14px Inter, system-ui, sans-serif; box-shadow: 0 2px 6px rgba(0,0,0,.4); white-space: nowrap; }
  .rlabel.sel { background: #d97757; color: #1a1714; border-color: #d97757; }
  .rlabel::before { display: none; }
  .rstop { width: 26px; height: 26px; border-radius: 50%; background: #e8e4dc; color: #1a1714; display: grid; place-items: center; font: 600 14px Inter, system-ui, sans-serif; box-shadow: 0 0 0 3px #1c1b19, 0 2px 8px rgba(0,0,0,.5); }
  .rdot { width: 22px; height: 22px; border-radius: 50%; box-shadow: 0 0 0 3px #1c1b19, 0 2px 8px rgba(0,0,0,.5); }
`;

/**
 * Ritar vägarna: alternativen grå (tryck för att välja), den valda i husets färg,
 * med restiden som etikett mitt på varje väg. Returnerar hela vägens gränser.
 */
export function drawTrip(layer: L.LayerGroup, t: TripView, pick: (i: number) => void): L.LatLngBounds | null {
  layer.clearLayers();
  if (!t.routes.length) return null;
  const order = t.routes.map((_, i) => i).filter((i) => i !== t.sel).concat(t.sel);
  for (const i of order) {
    const c = t.routes[i];
    const on = i === t.sel;
    if (on) L.polyline(c, { color: '#1c1b19', weight: 11, opacity: 0.85, interactive: false }).addTo(layer);
    const line = L.polyline(c, { color: on ? '#d97757' : '#9a948a', weight: on ? 6 : 6, opacity: on ? 1 : 0.75 }).addTo(layer);
    // Bredare osynlig linje så att det är lätt att träffa med fingret.
    const hit = L.polyline(c, { color: '#000', weight: 26, opacity: 0.001 }).addTo(layer);
    for (const l of [line, hit]) l.on('click', () => pick(i));
    const label = t.labels[i];
    if (label) {
      // Etiketten där vägen skiljer sig mest från de andra (mitt på för den valda).
      const at = on ? c[Math.floor(c.length / 2)] : farthest(c, t.routes[t.sel]);
      L.tooltip({ permanent: true, direction: 'center', className: `rlabel${on ? ' sel' : ''}`, interactive: true })
        .setLatLng(at)
        .setContent(label)
        .addTo(layer)
        .getElement()
        ?.addEventListener('click', () => pick(i));
    }
  }
  if (t.from) L.marker(t.from, { icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="rdot" style="background:#e8e4dc"></div>' }), interactive: false }).addTo(layer);
  t.stops?.forEach((s, i) =>
    L.marker([s.lat, s.lon], {
      icon: L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: `<div class="rstop">${i + 1}</div>` }),
      title: s.name,
    }).addTo(layer),
  );
  L.marker([t.dest.lat, t.dest.lon], {
    icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="rdot" style="background:#d97757"></div>' }),
    title: t.dest.name,
  }).addTo(layer);
  return L.latLngBounds(t.routes.flat());
}
