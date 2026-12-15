import { Check, Circle } from 'lucide-react';

// Mêmes règles que passwordSchema (lib/validation/auth.ts) et le backend.
const RULES = [
  { label: 'Au moins 15 caractères', test: (p: string) => Array.from(p).length >= 15 },
  {
    label: 'Au moins un caractère spécial (!, ?, @, #…)',
    test: (p: string) => /[^\p{L}\p{N}\s]/u.test(p),
  },
];

export function PasswordChecklist({ password, confirm }: { password: string; confirm?: string }) {
  const rules = [...RULES.map((r) => ({ label: r.label, ok: r.test(password) }))];
  if (confirm !== undefined) {
    rules.push({
      label: 'Les deux mots de passe correspondent',
      ok: password.length > 0 && password === confirm,
    });
  }
  return (
    <ul className="-mt-2 flex flex-col gap-1 text-xs" aria-live="polite">
      {rules.map((r) => (
        <li
          key={r.label}
          className={`flex items-center gap-1.5 ${r.ok ? 'text-emerald-600' : 'text-slate-500'}`}
        >
          {r.ok ? (
            <Check className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <Circle className="h-3.5 w-3.5" aria-hidden />
          )}
          <span>
            {r.label}
            <span className="sr-only">{r.ok ? ' : respecté' : ' : non respecté'}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
