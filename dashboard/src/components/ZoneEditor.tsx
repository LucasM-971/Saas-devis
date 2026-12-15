import { useEffect, useState, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { ZoneMap, type Granularity } from '@/components/ZoneMap';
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

// Zone d'intervention : villes, départements, régions, pays ou codes postaux, choisis en
// cliquant sur la carte ou saisis à la main (filtre d'éligibilité du chat). Partagé par Réglages > Secteur d’action ou lieux et l'onboarding.
export type ZoneActions = {
  save: () => Promise<boolean>;
  saving: boolean;
  dirty: boolean;
  empty: boolean;
};

export function ZoneEditor({ actions }: { actions?: (a: ZoneActions) => ReactNode }) {
  const { data: apiZones, loading, error } = useApi<Zone[]>('/api/v1/zones');
  const [places, setPlaces] = useState<Place[]>([]);
  const [level, setLevel] = useState<Granularity>('departement');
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
  }, [apiZones]);

  const touch = () => {
    setDirty(true);
    setSaved(false);
  };

  const save = async (): Promise<boolean> => {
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

  // Clic sur la carte : retrouve la commune sous le curseur, puis ajoute ou retire le lieu
  // au niveau choisi (ville, département ou région).
  const pickAt = async (lat: number, lng: number) => {
    type Hit = {
      nom: string;
      code: string;
      departement?: { code: string; nom: string };
      region?: { code: string; nom: string };
    };
    const hits = await fetch(
      `https://geo.api.gouv.fr/communes?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&fields=nom,code,departement,region`,
    )
      .then((r) => (r.ok ? (r.json() as Promise<Hit[]>) : []))
      .catch(() => [] as Hit[]);
    const c = hits[0];
    if (!c) return;
    const place: Place | null =
      level === 'commune'
        ? { type: 'commune', code: c.code, label: `${c.nom} (${c.departement?.code ?? ''})` }
        : level === 'departement' && c.departement
          ? { type: 'departement', code: c.departement.code, label: `${c.departement.nom} (${c.departement.code})` }
          : level === 'region' && c.region
            ? { type: 'region', code: c.region.code, label: c.region.nom }
            : null;
    if (!place) return;
    setPlaces((cur) =>
      cur.some((x) => x.type === place.type && x.code === place.code)
        ? cur.filter((x) => !(x.type === place.type && x.code === place.code))
        : [...cur, place],
    );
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

  const empty = places.length === 0;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Cliquez sur la carte pour sélectionner un lieu, cliquez à nouveau pour le retirer.
        </p>
        <div
          role="radiogroup"
          aria-label="Ce que sélectionne un clic"
          className="inline-flex rounded-lg bg-slate-100 p-1 text-sm"
        >
          {(
            [
              ['commune', 'Ville'],
              ['departement', 'Département'],
              ['region', 'Région'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={level === value}
              onClick={() => setLevel(value)}
              className={`rounded-md px-3 py-1.5 font-medium focus-visible:outline-2 focus-visible:outline-brand-500 ${
                level === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ZoneMap places={places} onPick={(lat, lng) => void pickAt(lat, lng)} />

      <div className="mt-5 border-t border-slate-200 pt-4">
        <p className="mb-2 text-sm font-medium text-slate-700">
          Ou ajouter une ville, un département, une région, un pays ou un code postal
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
