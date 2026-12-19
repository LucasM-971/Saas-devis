// Consentement cookies/traceurs (CNIL) : stocké 6 mois dans le navigateur.
export type Consent = { errors: boolean; date: number };

const KEY = 'cookie-consent';
const MAX_AGE = 1000 * 60 * 60 * 24 * 182;
const listeners = new Set<(c: Consent | null) => void>();

export function getConsent(): Consent | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Consent | null;
    return c && Date.now() - c.date < MAX_AGE ? c : null;
  } catch {
    return null;
  }
}

export function setConsent(errors: boolean) {
  const c: Consent = { errors, date: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(c));
  listeners.forEach((l) => l(c));
}

// Rouvre la bannière (lien « Gérer les cookies »).
export function resetConsent() {
  localStorage.removeItem(KEY);
  listeners.forEach((l) => l(null));
}

export function onConsentChange(l: (c: Consent | null) => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
