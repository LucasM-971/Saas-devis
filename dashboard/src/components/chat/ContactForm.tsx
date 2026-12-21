import { useState, type FormEvent } from 'react';
import type { ContactInfo } from '@/lib/chat-engine';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+\d][\d .()-]{7,}$/;

// Formulaire de coordonnées affiché dans le chat quand l'IA les demande
// (ou après « Être contacté ») : prénom, nom, et un email ou un téléphone.
export function ContactForm({
  busy,
  submitLabel,
  onSubmit,
}: {
  busy: boolean;
  submitLabel: string;
  onSubmit: (c: ContactInfo) => void;
}) {
  const [c, setC] = useState<ContactInfo>({ firstName: '', lastName: '', email: '', phone: '' });
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof ContactInfo) => (e: { target: { value: string } }) =>
    setC((p) => ({ ...p, [k]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!c.firstName.trim() || !c.lastName.trim())
      return setError('Indiquez votre prénom et votre nom.');
    if (!c.email.trim() && !c.phone.trim())
      return setError('Indiquez un email ou un numéro de téléphone.');
    if (c.email.trim() && !EMAIL_RE.test(c.email.trim()))
      return setError("L'adresse email n'est pas valide.");
    if (c.phone.trim() && !PHONE_RE.test(c.phone.trim()))
      return setError("Le numéro de téléphone n'est pas valide.");
    setError(null);
    onSubmit(c);
  };

  const field =
    'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[var(--chat-accent)]';

  return (
    <form
      onSubmit={submit}
      className="mx-3 mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
    >
      <p className="text-xs font-semibold text-slate-700">Vos coordonnées</p>
      <div className="grid grid-cols-2 gap-2">
        <input
          className={field}
          placeholder="Prénom"
          autoComplete="given-name"
          maxLength={100}
          value={c.firstName}
          onChange={set('firstName')}
          aria-label="Prénom"
        />
        <input
          className={field}
          placeholder="Nom"
          autoComplete="family-name"
          maxLength={100}
          value={c.lastName}
          onChange={set('lastName')}
          aria-label="Nom"
        />
      </div>
      <input
        className={field}
        type="email"
        placeholder="Email"
        autoComplete="email"
        maxLength={255}
        value={c.email}
        onChange={set('email')}
        aria-label="Email"
      />
      <input
        className={field}
        type="tel"
        placeholder="Téléphone (facultatif si email)"
        autoComplete="tel"
        maxLength={30}
        value={c.phone}
        onChange={set('phone')}
        aria-label="Téléphone"
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 w-full rounded-full bg-[var(--chat-accent)] px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {submitLabel}
      </button>
    </form>
  );
}
