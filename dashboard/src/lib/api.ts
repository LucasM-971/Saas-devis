// Client HTTP de l'API ; ajoute token et entreprise active.

const BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';
const STORAGE_KEY = 'devis-ai-auth';

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const { token, activeCompanyId } = JSON.parse(raw);
      if (token) headers.Authorization = `Bearer ${token}`;
      if (activeCompanyId) headers['X-Company-Id'] = String(activeCompanyId);
    }
  } catch {
    /* storage illisible : requête anonyme */
  }
  return headers;
}

// Erreur API : seul un code numérique est exposé à l'utilisateur
// (la cause réelle est journalisée côté serveur sous ce même code).
export class ApiError extends Error {
  readonly code: number;
  readonly status: number;
  constructor(code: number, status: number) {
    super(errorMessage(code));
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export const NETWORK_ERROR_CODE = 90000;
export const CLIENT_ERROR_CODE = 90001;

// Messages pour les erreurs que l'utilisateur peut corriger lui-même.
// Les autres codes (serveur, inconnus) gardent le message générique + code.
const MESSAGES: Record<number, string> = {
  10001: 'Votre session a expiré. Reconnectez-vous.',
  10002: 'Votre session a expiré. Reconnectez-vous.',
  10004: 'E-mail ou mot de passe incorrect.',
  10005: 'Un compte existe déjà avec cet e-mail. Connectez-vous.',
  10006: 'Ce lien est invalide ou a expiré. Demandez-en un nouveau.',
  10008: 'Mot de passe incorrect pour ce compte existant.',
  10429: 'Trop de tentatives. Réessayez dans quelques minutes.',
  11001: 'Aucune entreprise active. Sélectionnez ou créez une entreprise.',
  11002: 'Action réservée aux administrateurs.',
  11003: 'Votre rôle (lecteur) ne permet pas cette action.',
  11004: 'Seul un propriétaire ou un admin peut modifier la configuration.',
  11005: "Seul le propriétaire peut changer d'abonnement.",
  11006: 'Seul un propriétaire peut modifier un propriétaire.',
  11007: 'Seul un propriétaire peut retirer un propriétaire.',
  12001: 'Quota atteint. Passez au plan Premium dans Paramètres pour continuer.',
  12002: 'Fonctionnalité Premium : passez au plan Premium dans Paramètres.',
  12003: 'Gérer plusieurs entreprises nécessite le plan Premium.',
  20003: 'Code postal invalide.',
  21003: "L'entreprise doit garder au moins un propriétaire.",
  21005: "Cette personne fait déjà partie de l'équipe.",
  21006: 'Une invitation est déjà en attente pour cet e-mail.',
  21008: 'Cette invitation est invalide, expirée ou déjà utilisée.',
  30002: 'Le fichier est vide.',
  30003: 'Le fichier est trop volumineux.',
  30004: 'Ce devis a déjà été envoyé ou clôturé : il ne peut plus être modifié.',
  30005: "Renseignez l'e-mail du client avant d'envoyer le devis.",
  30006: "Validez le devis avant de l'envoyer.",
  30007: 'Seul un brouillon peut être supprimé.',
  31002: 'Ce prospect a déjà été converti.',
  50002: "L'envoi d'e-mails n'est pas configuré.",
  90422: 'Certaines informations saisies sont invalides. Vérifiez le formulaire.',
  [NETWORK_ERROR_CODE]: 'Connexion impossible. Vérifiez votre réseau et réessayez.',
};

export function errorMessage(code: number): string {
  return MESSAGES[code] ?? `Une erreur est survenue (code ${code}).`;
}

// Lit le code renvoyé par l'API ; repli sur 90000 + statut HTTP.
export function extractCode(body: unknown, status: number): number {
  if (body && typeof body === 'object' && 'code' in body) {
    const code = Number((body as { code: unknown }).code);
    if (Number.isInteger(code) && code > 0) return code;
  }
  return 90000 + status;
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    /* corps non-JSON */
  }
  return new ApiError(extractCode(body, res.status), res.status);
}

// fetch sans message navigateur exposé (« Failed to fetch »…)
async function send(input: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new ApiError(NETWORK_ERROR_CODE, 0);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw await toApiError(res);
  return res.status === 204 ? (null as T) : ((await res.json()) as T);
}

// Content-Type laissé au navigateur (boundary)
async function upload<T>(path: string, file: File, fieldName = 'file'): Promise<T> {
  const form = new FormData();
  form.append(fieldName, file);
  const res = await send(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  if (!res.ok) throw await toApiError(res);
  return res.status === 204 ? (null as T) : ((await res.json()) as T);
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  delete: <T = null>(path: string) => request<T>('DELETE', path),
  upload,
};

// Message affichable pour toute erreur attrapée : jamais le texte technique.
export function userMessage(e: unknown): string {
  return errorMessage(e instanceof ApiError ? e.code : CLIENT_ERROR_CODE);
}
