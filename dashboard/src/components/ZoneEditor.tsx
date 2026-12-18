import { useEffect, useState, type ReactNode } from 'react';
import { Check, X, MapPin } from '@/lib/icons';
import { ZoneMap, type Granularity } from '@/components/ZoneMap';
import { PlacePicker, type Place } from '@/components/PlacePicker';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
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

// Zone d'intervention : villes, départements, régions, pays ou codes postaux, choisis en
// cliquant sur la carte ou saisis à la main (filtre d'éligibilité du chat). Partagé par Réglages > Secteur d’action ou lieux et l'onboarding.
export type ZoneActions = {
  save: () => Promise<boolean>;
  saving: boolean;
  dirty: boolean;
  empty: boolean;
};

export function ZoneEditor({
  actions,
  dryRun = false,
}: {
  actions?: (a: ZoneActions) => ReactNode;
  // Vrai en mode test : la zone n'est pas envoyée au serveur.
  dryRun?: boolean;
}) {
  const { data: apiZones, loading, error, refetch } = useApi<Zone[]>('/api/v1/zones');
  const [places, setPlaces] = useState<Place[]>([]);
  const [level, setLevel] = useState<Granularity>('departement');
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const setSaveError = (msg: string) => {
    toast.error(msg);
  };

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
  }, [apiZones]);

  const touch = () => {
    setDirty(true);
    setSaved(false);
  };

  const save = async (): Promise<boolean> => {
    if (dryRun) {
      setDirty(false);
      setSaved(true);
      return true;
    }
    setSaving(true);
    try {
      await api.put(
        '/api/v1/zones',
        places.map((p) =>
          p.type === 'postal' ? { postalCode: p.code } : { areaType: p.type, areaCode: p.code },
        ),
      );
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

  const togglePlace = (place: Place) => {
    setPlaces((cur) =>
      cur.some((x) => x.type === place.type && x.code === place.code)
        ? cur.filter((x) => !(x.type === place.type && x.code === place.code))
        : [...cur, place],
    );
    touch();
  };

  // Pour les villes, la recherche par coordonnées reste nécessaire : leurs contours
  // ne sont pas chargés sur la carte. Les départements et régions viennent du polygone cliqué.
  const pickAt = async (lat: number, lng: number) => {
    type Hit = {
      nom: string;
      code: string;
      departement?: { code: string; nom: string };
    };
    const hits = await fetch(
      `https://geo.api.gouv.fr/communes?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&fields=nom,code,departement`,
    )
      .then((r) => (r.ok ? (r.json() as Promise<Hit[]>) : []))
      .catch(() => [] as Hit[]);
    const c = hits[0];
    if (!c) return;
    togglePlace({
      type: 'commune',
      code: c.code,
      label: `${c.nom} (${c.departement?.code ?? ''})`,
    });
  };

  const removePlace = (p: Place) => {
    setPlaces(places.filter((x) => !(x.type === p.type && x.code === p.code)));
    touch();
  };

  if (loading || error) {
    return (
      <>
        {loading ? (
          <LoadingState label="Chargement des zones…" />
        ) : (
          <ErrorState message={error} onRetry={refetch} />
        )}
        {actions?.({ save: async () => false, saving: false, dirty: false, empty: true })}
      </>
    );
  }

  const empty = places.length === 0;
  return (
    <>
      <div className="mb-4">
        <div className="mb-2 flex items-center justify-between gap-2 text-sm">
          <p className="font-medium text-slate-900">Ajouter un lieu</p>
          <span role="status" className="text-xs text-slate-600 tabular-nums">
            {empty
              ? 'Aucun lieu sélectionné'
              : places.length === 1
                ? '1 lieu sélectionné'
                : places.length + ' lieux sélectionnés'}
          </span>
        </div>
        <PlacePicker onPick={addPlace} />
        {empty ? (
          <p className="mt-2 text-xs leading-5 text-amber-800">
            Sans zone, le chat ne peut pas chiffrer les demandes.
          </p>
        ) : (
          <ul
            className="mt-3 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto"
            aria-label="Lieux couverts"
          >
            {places.map((p) => (
              <li
                key={p.type + '-' + p.code}
                className="bg-brand-50 text-slate-900 inline-flex max-w-full items-center gap-1.5 rounded-lg pl-2.5 text-sm font-medium"
              >
                <MapPin aria-hidden className="size-3.5 shrink-0" />
                <span className="[overflow-wrap:anywhere]">{p.label}</span>
                <button
                  type="button"
                  aria-label={`Retirer ${p.label}`}
                  onClick={() => removePlace(p)}
                  className="text-slate-900 hover:bg-brand-100 hover:text-danger grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg focus-visible:-outline-offset-2"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div data-tour="zone-map" className="mb-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <p className="text-sm font-medium text-slate-900">Sélection sur la carte</p>
        <div
          role="group"
          aria-label="Type de lieu sur la carte"
          className="grid w-full grid-cols-[1fr_auto_1fr] rounded-lg bg-slate-100 p-1 text-xs min-[500px]:w-auto min-[500px]:text-sm"
        >
          {(
            [
              ['commune', 'Ville'],
              ['departement', 'Département'],
              ['region', 'Région'],
            ] as const
          ).map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={level === value}
              onClick={() => setLevel(value)}
              className={`min-h-9 cursor-pointer rounded-md px-2 font-medium transition-colors sm:px-3 ${level === value ? 'text-slate-900 bg-white shadow-sm' : 'hover:text-slate-900 text-slate-600'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-2 text-xs leading-5 text-slate-600">
        Touchez un lieu pour l’ajouter ou le retirer.
      </p>
      <div
        className={
          actions ? 'isolate [&>div]:h-[clamp(210px,32dvh,320px)]' : 'isolate max-sm:[&>div]:h-72'
        }
      >
        <ZoneMap
          places={places}
          level={level}
          onPick={(lat, lng) => void pickAt(lat, lng)}
          onPickPlace={togglePlace}
        />
      </div>

      {actions ? (
        <>{actions({ save, saving, dirty, empty })}</>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
          <Button onClick={() => void save()} loading={saving} disabled={!dirty && !saving}>
            Enregistrer
          </Button>
          {saved && (
            <span
              className="inline-flex items-center gap-1.5 text-sm text-emerald-700"
              role="status"
            >
              <Check className="size-4" aria-hidden="true" />
              Enregistré
            </span>
          )}
        </div>
      )}
    </>
  );
}
