import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export type Circle = { lat: number; lng: number; radiusKm: number };

type Props = {
  circles: Circle[];
  selected: number | null;
  onAdd: (c: Circle) => void;
  onMove: (index: number, lat: number, lng: number) => void;
  onSelect: (index: number) => void;
};

const FRANCE: L.LatLngBoundsExpression = [
  [41.3, -5.2],
  [51.1, 9.6],
];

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
export function ZoneMap({ circles, selected, onAdd, onMove, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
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
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 13,
      attribution: '&copy; OpenStreetMap',
    }).addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) =>
      handlers.current.onAdd({ lat: e.latlng.lat, lng: e.latlng.lng, radiusKm: 20 }),
    );
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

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
      className="h-[420px] w-full overflow-hidden rounded-lg border border-slate-200"
      role="application"
      aria-label="Carte de la zone d’intervention : cliquez pour ajouter un point"
    />
  );
}
