import { useEffect, useId, useRef, useState } from 'react';
import { Loader2, Plus, Search, X } from 'lucide-react';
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
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [searchState, setSearchState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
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
          setSearchState('ready');
        })
        .catch(() => {
          if (!cancelled) setSearchState('error');
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, retry]);

  const pick = (p: Place) => {
    onPick(p);
    setQ('');
    setResults([]);
    input.current?.focus();
    setOpen(false);
  };

  const showMenu = q.trim().length >= 2 && open;
  const shown = showMenu && searchState === 'ready' ? results : [];
  const moveTo = (index: number) => {
    setActive(index);
    document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div
      ref={box}
      className="relative"
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <Search
        aria-hidden
        className="pointer-events-none absolute top-3 left-3 size-4 text-slate-400"
      />
      <Input
        ref={input}
        maxLength={80}
        className="px-9"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setSearchState('loading');
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && showMenu) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            return;
          }
          if (!showMenu && e.key === 'ArrowDown') {
            setOpen(true);
            return;
          }
          if (!shown.length) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            moveTo(Math.min(active + 1, shown.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            moveTo(Math.max(active - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(shown[active]);
          }
        }}
        placeholder="Ville, département, code postal…"
        aria-label="Ajouter une ville, un département, une région, un pays ou un code postal"
        role="combobox"
        aria-expanded={shown.length > 0}
        aria-controls={shown.length ? id : undefined}
        aria-autocomplete="list"
        aria-activedescendant={shown.length ? id + '-' + active : undefined}
        autoComplete="off"
      />
      {q && (
        <button
          type="button"
          className="absolute top-0 right-0 grid size-10 cursor-pointer place-items-center text-slate-500 hover:text-slate-900"
          aria-label="Effacer la recherche"
          onClick={() => {
            setQ('');
            setResults([]);
            input.current?.focus();
          }}
        >
          <X className="size-4" />
        </button>
      )}
      {showMenu && !shown.length && (
        <div
          className="shadow-pop absolute z-10 mt-1 flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600"
          role="status"
        >
          {searchState === 'loading' ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />
              Recherche en cours…
            </span>
          ) : searchState === 'error' ? (
            <>
              Recherche indisponible
              <button
                type="button"
                className="text-brand-700 cursor-pointer font-medium hover:underline"
                onClick={() => {
                  input.current?.focus();
                  setSearchState('loading');
                  setRetry((n) => n + 1);
                }}
              >
                Réessayer
              </button>
            </>
          ) : (
            'Aucun lieu trouvé. Essayez un autre nom ou un code postal.'
          )}
        </div>
      )}
      {shown.length > 0 && (
        <ul
          id={id}
          aria-label="Lieux proposés"
          role="listbox"
          className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {shown.map((p, i) => (
            <li
              key={p.type + '-' + p.code}
              role="option"
              id={id + '-' + i}
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(p)}
              onMouseEnter={() => setActive(i)}
              className={`flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm ${i === active ? 'bg-brand-50 text-brand-800' : 'text-slate-800'}`}
            >
              <span className="[overflow-wrap:anywhere]">{p.label}</span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-600">
                {KIND[p.type]} <Plus className="size-3.5" aria-hidden />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
