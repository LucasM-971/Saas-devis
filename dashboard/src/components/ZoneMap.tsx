import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Place } from '@/components/PlacePicker';

// Niveau sélectionné par un clic sur la carte.
export type Granularity = 'commune' | 'departement' | 'region';

type Props = {
  places: Place[];
  onPick: (lat: number, lng: number) => void;
};

const FRANCE: L.LatLngBoundsExpression = [
  [41.3, -5.2],
  [51.1, 9.6],
];

const RED = '#dc2626';
const REPO = 'https://raw.githubusercontent.com/gregoiredavid/france-geojson/master';

type FC = GeoJSON.FeatureCollection;
const json = <T,>(url: string): Promise<T | null> =>
  fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

let depts: Promise<FC | null> | null = null;
let regions: Promise<FC | null> | null = null;
const loadDepts = () => (depts ??= json<FC>(`${REPO}/departements-version-simplifiee.geojson`));
const loadRegions = () => (regions ??= json<FC>(`${REPO}/regions-version-simplifiee.geojson`));

// Contours GeoJSON des lieux sélectionnés, mis en cache entre deux rendus.
const shapes = new Map<string, Promise<GeoJSON.GeoJsonObject | null>>();
function shapeOf(p: Place): Promise<GeoJSON.GeoJsonObject | null> {
  const key = `${p.type}-${p.code}`;
  let s = shapes.get(key);
  if (s) return s;
  const geo = 'https://geo.api.gouv.fr/communes';
  const byCode = (fc: Promise<FC | null>) =>
    fc.then((c) => c?.features.find((f) => f.properties?.code === p.code) ?? null);
  if (p.type === 'commune')
    s = json(`${geo}/${encodeURIComponent(p.code)}?geometry=contour&format=geojson&fields=code`);
  else if (p.type === 'postal')
    s = json(`${geo}?codePostal=${encodeURIComponent(p.code)}&geometry=contour&format=geojson&fields=code`);
  else if (p.type === 'departement') s = byCode(loadDepts());
  else if (p.type === 'region') s = byCode(loadRegions());
  else s = Promise.resolve(null);
  shapes.set(key, s);
  return s;
}

// Carte custom de la France (contours vectoriels, sans tuiles ni clé API) :
// un clic sélectionne ou retire le lieu cliqué, les lieux sélectionnés sont en rouge.
export function ZoneMap({ places, onPick }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const placeLayer = useRef<L.LayerGroup | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, {
      maxBounds: [
        [38, -12],
        [54, 15],
      ],
      minZoom: 5,
      zoomSnap: 0.25,
    });
    m.fitBounds(FRANCE);
    m.attributionControl.addAttribution('Contours © IGN / geo.api.gouv.fr');
    m.on('click', (e: L.LeafletMouseEvent) => pick.current(e.latlng.lat, e.latlng.lng));
    placeLayer.current = L.layerGroup().addTo(m);
    map.current = m;

    loadDepts().then((fc) => {
      if (!fc || map.current !== m) return;
      L.geoJSON(fc, {
        interactive: false,
        style: { color: '#ffffff', weight: 1, fillColor: '#e2e8f0', fillOpacity: 1 },
      })
        .addTo(m)
        .bringToBack();
      // Frontières régionales par-dessus, plus marquées.
      loadRegions().then((r) => {
        if (!r || map.current !== m) return;
        L.geoJSON(r, {
          interactive: false,
          style: { color: '#94a3b8', weight: 1.5, fill: false },
        }).addTo(m);
      });
    });

    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  const placesKey = places.map((p) => `${p.type}-${p.code}`).join('|');
  useEffect(() => {
    const g = placeLayer.current;
    if (!g) return;
    let cancelled = false;
    g.clearLayers();
    places.forEach((p) =>
      shapeOf(p).then((shape) => {
        if (cancelled || !shape) return;
        L.geoJSON(shape, {
          interactive: false,
          style: { color: RED, weight: 2, fillColor: RED, fillOpacity: 0.3 },
        }).addTo(g);
      }),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placesKey]);

  return (
    <div
      ref={el}
      className="h-[420px] w-full cursor-pointer overflow-hidden rounded-lg border border-slate-200 !bg-sky-50"
      role="application"
      aria-label="Carte de la zone d’intervention : cliquez sur un lieu pour le sélectionner ou le retirer"
    />
  );
}
