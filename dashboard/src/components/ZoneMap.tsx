import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Place } from '@/components/PlacePicker';

export type Circle = { lat: number; lng: number; radiusKm: number };

type Props = {
  circles: Circle[];
  places?: Place[];
  selected: number | null;
  onAdd: (c: Circle) => void;
  onMove: (index: number, lat: number, lng: number) => void;
  onSelect: (index: number) => void;
};

const FRANCE: L.LatLngBoundsExpression = [
  [41.3, -5.2],
  [51.1, 9.6],
];

const RED = '#dc2626';
const DEPTS_URL =
  'https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/departements-version-simplifiee.geojson';

// Contours GeoJSON des lieux saisis à la main, mis en cache entre deux rendus.
const shapes = new Map<string, Promise<GeoJSON.GeoJsonObject | null>>();
let depts: Promise<GeoJSON.FeatureCollection | null> | null = null;

function shapeOf(p: Place): Promise<GeoJSON.GeoJsonObject | null> {
  const key = `${p.type}-${p.code}`;
  let s = shapes.get(key);
  if (s) return s;
  const json = (url: string) =>
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  const geo = 'https://geo.api.gouv.fr/communes';
  if (p.type === 'commune')
    s = json(`${geo}/${encodeURIComponent(p.code)}?geometry=contour&format=geojson&fields=code`);
  else if (p.type === 'postal')
    s = json(`${geo}?codePostal=${encodeURIComponent(p.code)}&geometry=contour&format=geojson&fields=code`);
  else if (p.type === 'departement') {
    depts ??= json(DEPTS_URL);
    s = depts.then((fc) => {
      const f = fc?.features.find((x) => x.properties?.code === p.code);
      return f ?? null;
    });
  } else s = Promise.resolve(null);
  shapes.set(key, s);
  return s;
}

const dot = (active: boolean) =>
  L.divIcon({
    className: '',
    html: `<span style="display:block;width:16px;height:16px;border-radius:50%;background:${
      active ? '#ea580c' : '#fff'
    };border:3px solid #ea580c;box-shadow:0 1px 3px rgba(0,0,0,.35)"></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });

// Carte de France : un clic ajoute un point, chaque point porte un cercle de rayon réglable.
export function ZoneMap({ circles, places = [], selected, onAdd, onMove, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const placeLayer = useRef<L.LayerGroup | null>(null);
  const handlers = useRef({ onAdd, onMove, onSelect });
  handlers.current = { onAdd, onMove, onSelect };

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
    // Carte custom : les départements dessinés en vectoriel, sans tuiles ni clé API.
    m.attributionControl.addAttribution('Contours © IGN / geo.api.gouv.fr');
    depts ??= fetch(DEPTS_URL)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    depts.then((fc) => {
      if (!fc || map.current !== m) return;
      L.geoJSON(fc, {
        interactive: false,
        style: { color: '#ffffff', weight: 1, fillColor: '#e2e8f0', fillOpacity: 1 },
      })
        .addTo(m)
        .bringToBack();
    });
    m.on('click', (e: L.LeafletMouseEvent) =>
      handlers.current.onAdd({ lat: e.latlng.lat, lng: e.latlng.lng, radiusKm: 20 }),
    );
    placeLayer.current = L.layerGroup().addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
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
          style: { color: RED, weight: 2, fillColor: RED, fillOpacity: 0.25 },
        }).addTo(g);
      }),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placesKey]);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    circles.forEach((c, i) => {
      const active = i === selected;
      const circle = L.circle([c.lat, c.lng], {
        radius: c.radiusKm * 1000,
        color: '#ea580c',
        weight: active ? 2 : 1,
        fillOpacity: active ? 0.22 : 0.12,
      }).addTo(g);
      circle.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        handlers.current.onSelect(i);
      });
      const marker = L.marker([c.lat, c.lng], { icon: dot(active), draggable: true }).addTo(g);
      marker.on('click', () => handlers.current.onSelect(i));
      marker.on('drag', (e) => circle.setLatLng((e.target as L.Marker).getLatLng()));
      marker.on('dragend', (e) => {
        const p = (e.target as L.Marker).getLatLng();
        handlers.current.onMove(i, p.lat, p.lng);
      });
    });
  }, [circles, selected]);

  return (
    <div
      ref={el}
      className="h-[420px] w-full overflow-hidden rounded-lg border border-slate-200 !bg-sky-50"
      role="application"
      aria-label="Carte de la zone d’intervention : cliquez pour ajouter un point"
    />
  );
}
