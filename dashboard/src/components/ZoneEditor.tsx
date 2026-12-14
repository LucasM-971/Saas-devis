import { useEffect, useState, type ReactNode } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import { ZoneMap, type Circle } from '@/components/ZoneMap';
import { PlacePicker, type Place } from '@/components/PlacePicker';
import { Button } from '@/components/ui/Button';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

type Zone = {
  id: string;
  postalCode: string;
  label: string;
  lat: number | null;
  lng: number | null;
  radiusKm: number | null;
  areaType: string | null;
  areaCode: string | null;
};

type Coverage = {
  communes: number;
  departements: { code: string; name: string; communes: number }[];
  mainCities: string[];
};

// Ce que couvrent réellement les cercles : c'est ce que le chat utilise pour accepter un client.
function ZoneCoverage({ circles }: { circles: Circle[] }) {
  const [cov, setCov] = useState<Coverage | null>(null);
  const key = JSON.stringify(circles);

  useEffect(() => {
    if (circles.length === 0) return;
    let cancelled = false;
    const t = setTimeout(() => {
      api
        .get<Coverage>(
          `/api/v1/zones/coverage?circles=${circles
            .map((c) => [c.lat.toFixed(4), c.lng.toFixed(4), c.radiusKm].join(','))
            .join(';')}`,
        )
        .then((res) => !cancelled && setCov(res))
        .catch(() => !cancelled && setCov(null));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (circles.length === 0 || !cov) return null;
  return (
    <div className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700" aria-live="polite">
      <p>
        <span className="font-semibold tabular-nums">{cov.communes.toLocaleString('fr-FR')}</span>{' '}
        commune{cov.communes > 1 ? 's' : ''} couverte{cov.communes > 1 ? 's' : ''}
        {cov.mainCities.length > 0 && <>, dont {cov.mainCities.join(', ')}</>}.
      </p>
      {cov.departements.length > 0 && (
        <p className="mt-1 text-slate-500">
          Départements : {cov.departements.map((d) => `${d.name} (${d.code})`).join(', ')}
        </p>
      )}
      <p className="mt-1 text-slate-500">
        Un client du chat est accepté si sa ville est dans l’un de ces cercles.
      </p>
    </div>
  );
}

// Zone d'intervention : des points sur la carte avec un rayon, plus des villes, départements,
// pays ou codes postaux saisis à la main
// (filtre d'éligibilité du chat). Partagé par Réglages > Secteur d’action ou lieux et l'onboarding.
export type ZoneActions = {
  save: () => Promise<boolean>;
  saving: boolean;
  dirty: boolean;
  empty: boolean;
};

export function ZoneEditor({ actions }: { actions?: (a: ZoneActions) => ReactNode }) {
  const { data: apiZones, loading, error } = useApi<Zone[]>('/api/v1/zones');
  const [places, setPlaces] = useState<Place[]>([]);
  const [circles, setCircles] = useState<Circle[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const setSaveError = (msg: string) => { toast.error(msg); };

  useEffect(() => {
    if (!apiZones) return;
    setPlaces(
      apiZones.flatMap((z): Place[] => {
        if (z.postalCode) return [{ type: 'postal', code: z.postalCode, label: z.postalCode }];
        if (z.areaType && z.areaCode)
          return [{ type: z.areaType as Place['type'], code: z.areaCode, label: z.label }];
        return [];
      }),
    );
    setCircles(
      apiZones
        .filter((z) => z.lat != null && z.lng != null && z.radiusKm)
        .map((z) => ({ lat: z.lat!, lng: z.lng!, radiusKm: z.radiusKm! })),
    );
  }, [apiZones]);

  const touch = () => {
    setDirty(true);
    setSaved(false);
  };

  const updateCircles = (next: Circle[]) => {
    setCircles(next);
    touch();
  };

  const save = async (): Promise<boolean> => {
    setSaving(true);
    try {
      await api.put('/api/v1/zones', [
        ...circles.map((c) => ({
          lat: Number(c.lat.toFixed(5)),
          lng: Number(c.lng.toFixed(5)),
          radiusKm: c.radiusKm,
        })),
        ...places.map((p) =>
          p.type === 'postal' ? { postalCode: p.code } : { areaType: p.type, areaCode: p.code },
        ),
      ]);
      setDirty(false);
      setSaved(true);
      return true;
    } catch (e) {
      setSaveError(userMessage(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addPlace = (p: Place) => {
    const place = p.type === 'postal' ? { ...p, label: p.code } : p;
    if (places.some((x) => x.type === place.type && x.code === place.code)) return;
    setPlaces([...places, place]);
    touch();
  };

  const removePlace = (p: Place) => {
    setPlaces(places.filter((x) => !(x.type === p.type && x.code === p.code)));
    touch();
  };

  // Réglages : la grille au-dessus affiche déjà l'état d'erreur. Onboarding : on garde les
  // boutons pour que « Plus tard » reste possible.
  if (loading || error) {
    if (!actions) return null;
    return (
      <>
        {error && (
          <p role="alert" className="text-sm text-danger">
            Impossible de charger votre zone. Vous pourrez la définir plus tard dans les réglages.
          </p>
        )}
        {actions({ save: async () => false, saving: false, dirty: false, empty: true })}
      </>
    );
  }

  const empty = circles.length === 0 && places.length === 0;

  return (
    <>
      <p className="mb-3 text-sm text-slate-600">
        Cliquez sur la carte pour placer un point, puis réglez son rayon. Glissez un point pour le
        déplacer.
      </p>

      <ZoneMap
        circles={circles}
        places={places}
        selected={selected}
        onAdd={(c) => {
          updateCircles([...circles, c]);
          setSelected(circles.length);
        }}
        onMove={(i, lat, lng) =>
          updateCircles(circles.map((c, j) => (j === i ? { ...c, lat, lng } : c)))
        }
        onSelect={setSelected}
      />

      {circles.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100" aria-label="Points de la zone">
          {circles.map((c, i) => (
            <li
              key={i}
              className={`flex items-center gap-3 rounded-md px-2 py-2 ${
                i === selected ? 'bg-orange-50' : ''
              }`}
              onClick={() => setSelected(i)}
            >
              <span className="w-16 shrink-0 text-sm font-medium text-slate-700">Point {i + 1}</span>
              <input
                type="range"
                min={1}
                max={150}
                step={1}
                value={c.radiusKm}
                aria-label={`Rayon du point ${i + 1}`}
                onChange={(e) =>
                  updateCircles(
                    circles.map((x, j) => (j === i ? { ...x, radiusKm: Number(e.target.value) } : x)),
                  )
                }
                onFocus={() => setSelected(i)}
                className="flex-1 accent-orange-600"
              />
              <span className="w-16 shrink-0 text-right text-sm tabular-nums text-slate-700">
                {c.radiusKm} km
              </span>
              <button
                type="button"
                aria-label={`Supprimer le point ${i + 1}`}
                onClick={(e) => {
                  e.stopPropagation();
                  updateCircles(circles.filter((_, j) => j !== i));
                  setSelected(null);
                }}
                className="grid size-7 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-danger focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <ZoneCoverage circles={circles} />

      <div className="mt-5 border-t border-slate-200 pt-4">
        <p className="mb-2 text-sm font-medium text-slate-700">
          Ajouter une ville, un département, un pays ou un code postal
        </p>
        <PlacePicker onPick={addPlace} />

        {places.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Lieux couverts">
            {places.map((p) => (
              <li
                key={`${p.type}-${p.code}`}
                className="inline-flex items-center gap-0.5 rounded-md bg-slate-100 py-0.5 pl-2 pr-0.5 text-sm tabular-nums text-slate-700"
              >
                {p.label}
                <button
                  type="button"
                  aria-label={`Retirer ${p.label}`}
                  onClick={() => removePlace(p)}
                  className="grid size-6 place-items-center rounded text-slate-400 hover:bg-slate-200 hover:text-danger focus-visible:outline-2 focus-visible:outline-brand-500"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {empty && (
        <p className="mt-4 text-sm text-amber-700">
          Aucune zone : le chat ne pourra chiffrer aucune demande.
        </p>
      )}

      {actions ? (
        <>
          {actions({ save, saving, dirty, empty })}
        </>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
          <Button onClick={() => void save()} loading={saving} disabled={!dirty && !saving}>
            Enregistrer
          </Button>
          {saved && (
            <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700" role="status">
              <Check className="size-4" aria-hidden="true" />
              Enregistré
            </span>
          )}
        </div>
      )}
    </>
  );
}
