import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Place } from '@/components/PlacePicker';

// Niveau sélectionné par un clic sur la carte.
export type Granularity = 'commune' | 'departement' | 'region';

type Props = {
  places: Place[];
  level: Granularity;
  onPick: (lat: number, lng: number) => void;
  onPickPlace: (place: Place) => void;
};

const FRANCE: L.LatLngBoundsExpression = [
  [41.3, -5.2],
  [51.1, 9.6],
];

const RED = '#dc2626';
const COMMUNE_ZOOM = 7;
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
const communes = new Map<string, Promise<FC | null>>();
const loadCommunes = (code: string) => {
  let request = communes.get(code);
  if (!request) {
    request = json<FC>(`https://geo.api.gouv.fr/departements/${encodeURIComponent(code)}/communes?geometry=contour&format=geojson&fields=nom,code`);
    communes.set(code, request);
  }
  return request;
};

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
export function ZoneMap({ places, level, onPick, onPickPlace }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const placeLayer = useRef<L.LayerGroup | null>(null);
  const pick = useRef(onPick);
  const pickPlace = useRef(onPickPlace);
  const levelRef = useRef(level);
  useEffect(() => {
    pick.current = onPick;
    pickPlace.current = onPickPlace;
    levelRef.current = level;
  }, [onPick, onPickPlace, level]);

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, {
      maxBounds: [
        [38, -12],
        [54, 15],
      ],
      minZoom: 3,
      zoomSnap: 0.25,
    });
    m.fitBounds(FRANCE, { padding: [12, 12] });
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(el.current);
    m.attributionControl.addAttribution('Contours © IGN / geo.api.gouv.fr');
    m.on('click', (e: L.LeafletMouseEvent) => {
      if (levelRef.current === 'commune') pick.current(e.latlng.lat, e.latlng.lng);
    });
    // Plan dédié au-dessus des contours : le survol (bringToFront) ne peut plus masquer la sélection.
    const selectedPane = m.createPane('selected');
    selectedPane.style.zIndex = '450';
    selectedPane.style.pointerEvents = 'none';
    placeLayer.current = L.layerGroup().addTo(m);
    map.current = m;

    return () => {
      observer.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    let cancelled = false;
    let departmentsLayer: L.GeoJSON | undefined;
    let regionsLayer: L.GeoJSON | undefined;
    const addHover = (feature: GeoJSON.Feature, layer: L.Layer) => {
      const path = layer as L.Path;
      const code = feature.properties?.code as string | undefined;
      const name = feature.properties?.nom as string | undefined;
      path.on('mouseover', () => {
        const element = path.getElement() as SVGElement | undefined;
        if (element) {
          element.style.transformBox = 'fill-box';
          element.style.transformOrigin = 'center';
          element.style.transform = 'scale(1.015)';
        }
        path.setStyle({ color: RED, weight: 2 });
        path.bringToFront();
      });
      path.on('mouseout', () => {
        const element = path.getElement() as SVGElement | undefined;
        if (element) element.style.transform = '';
        path.setStyle({ color: level === 'region' ? '#94a3b8' : '#ffffff', weight: level === 'region' ? 1.5 : 1 });
      });
      path.on('click', () => {
          const element = path.getElement() as SVGElement | undefined;
          if (level === 'departement' && element && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            element.style.transformBox = 'fill-box';
            element.style.transformOrigin = 'center';
            element.animate(
              [
                { transform: 'scale(1.015)' },
                { transform: 'scale(1.06)', offset: 0.45 },
                { transform: 'scale(1.015)' },
              ],
              { duration: 360, easing: 'ease-out' },
            );
          }
          if (code && name) pickPlace.current({
            type: level,
            code,
            label: level === 'departement' ? `${name} (${code})` : name,
          });
      });
    };

    loadDepts().then((fc) => {
      if (!fc || cancelled) return;
      departmentsLayer = L.geoJSON(fc, {
        interactive: level === 'departement',
        bubblingMouseEvents: false,
        style: { color: '#ffffff', weight: level === 'departement' ? 1 : 0, fillColor: '#e2e8f0', fillOpacity: 1 },
        onEachFeature: level === 'departement' ? addHover : undefined,
      }).addTo(m);
      departmentsLayer.bringToBack();
      if (level !== 'region') return;
      loadRegions().then((regions) => {
        if (!regions || cancelled) return;
        regionsLayer = L.geoJSON(regions, {
          interactive: true,
          bubblingMouseEvents: false,
          style: {
            color: '#94a3b8', weight: 1.5,
            fill: true, fillOpacity: 0,
          },
          onEachFeature: addHover,
        }).addTo(m);
      });
    });
    return () => {
      cancelled = true;
      departmentsLayer?.remove();
      regionsLayer?.remove();
    };
  }, [level]);

  useEffect(() => {
    const m = map.current;
    if (!m || level !== 'commune') return;
    let cancelled = false;
    let updateId = 0;
    const layers = new Map<string, L.GeoJSON>();
    const update = () => {
      const currentUpdate = ++updateId;
      if (m.getZoom() < COMMUNE_ZOOM) {
        layers.forEach((layer) => layer.remove());
        layers.clear();
        return;
      }
      const bounds = m.getBounds();
      void loadDepts().then((fc) => {
        if (!fc || cancelled || currentUpdate !== updateId || m.getZoom() < COMMUNE_ZOOM) return;
        const visible = new Set(
          fc.features.filter((feature) =>
            L.geoJSON(feature).getBounds().intersects(bounds),
          ).map((feature) => String(feature.properties?.code)),
        );
        layers.forEach((layer, code) => {
          if (!visible.has(code)) {
            layer.remove();
            layers.delete(code);
          }
        });
        visible.forEach((code) => {
          if (layers.has(code)) return;
          void loadCommunes(code).then((communes) => {
            if (!communes || cancelled || currentUpdate !== updateId || m.getZoom() < COMMUNE_ZOOM || !visible.has(code) || layers.has(code)) return;
            const layer = L.geoJSON(communes, {
              bubblingMouseEvents: false,
              style: { color: '#94a3b8', weight: 0.7, fillColor: '#e2e8f0', fillOpacity: 0.15 },
              onEachFeature: (feature, path) => {
                const outline = path as L.Path;
                outline.on('mouseover', () => {
                  const element = outline.getElement() as SVGElement | undefined;
                  if (element) {
                    element.style.transformBox = 'fill-box';
                    element.style.transformOrigin = 'center';
                    element.style.transform = 'scale(1.015)';
                  }
                  outline.setStyle({ color: RED, weight: 2 });
                  outline.bringToFront();
                });
                outline.on('mouseout', () => {
                  const element = outline.getElement() as SVGElement | undefined;
                  if (element) element.style.transform = '';
                  outline.setStyle({ color: '#94a3b8', weight: 0.7 });
                });
                path.on('click', () => {
                  const element = outline.getElement() as SVGElement | undefined;
                  if (element && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    element.animate(
                      [
                        { transform: 'scale(1.015)' },
                        { transform: 'scale(1.06)', offset: 0.45 },
                        { transform: 'scale(1.015)' },
                      ],
                      { duration: 360, easing: 'ease-out' },
                    );
                  }
                  const name = feature.properties?.nom as string | undefined;
                  const code = feature.properties?.code as string | undefined;
                  if (name && code) pickPlace.current({ type: 'commune', code, label: name });
                });
              },
            }).addTo(m);
            layers.set(code, layer);
          });
        });
      });
    };
    m.on('zoomend moveend', update);
    if (m.getZoom() < COMMUNE_ZOOM) m.setZoom(COMMUNE_ZOOM);
    else update();
    return () => {
      cancelled = true;
      m.off('zoomend moveend', update);
      layers.forEach((layer) => layer.remove());
    };
  }, [level]);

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
          pane: 'selected',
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
