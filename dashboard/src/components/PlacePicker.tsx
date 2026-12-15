import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { api } from '@/lib/api';

export type Place = {
  type: 'postal' | 'commune' | 'departement' | 'region' | 'pays';
  code: string;
  label: string;
};

const KIND: Record<Place['type'], string> = {
  postal: 'Code postal',
  commune: 'Ville',
  departement: 'Département',
  region: 'Région',
  pays: 'Pays',
};

// Champ de saisie avec suggestions : ville, département, région, « France » ou code postal.
export function PlacePicker({ onPick }: { onPick: (p: Place) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let cancelled = false;
    const t = setTimeout(() => {
      api
        .get<Place[]>(`/api/v1/zones/search?q=${encodeURIComponent(term)}`)
        .then((r) => {
          if (cancelled) return;
          setResults(r);
          setActive(0);
          setOpen(true);
        })
        .catch(() => !cancelled && setResults([]));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const pick = (p: Place) => {
    onPick(p);
    setQ('');
    setResults([]);
    setOpen(false);
  };

  const shown = q.trim().length >= 2 && open ? results : [];

  return (
    <div
      ref={box}
      className="relative max-w-md"
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!shown.length) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(shown[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        placeholder="Ville, département, région, code postal ou « France »"
        aria-label="Ajouter une ville, un département, une région, un pays ou un code postal"
        role="combobox"
        aria-expanded={shown.length > 0}
        aria-controls="place-results"
        autoComplete="off"
      />
      {shown.length > 0 && (
        <ul
          id="place-results"
          role="listbox"
          className="absolute z-[1000] mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {shown.map((p, i) => (
            <li key={`${p.type}-${p.code}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${
                  i === active ? 'bg-slate-100' : ''
                }`}
              >
                <span className="text-slate-800">{p.label}</span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  {KIND[p.type]} <Plus className="size-3.5" aria-hidden="true" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
