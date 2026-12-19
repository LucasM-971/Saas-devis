import { confirmAssistantWrite } from './assistant-confirm';
// Client HTTP de l'API avec cookie de session et entreprise active.

// URL de l'API (https://api.<domaine> en prod, imposée au build par vite.config.ts).
// Vide = même origine (proxy Vite en dev Docker). Sans variable, seul le dev local
// vise http://localhost:8000 : un build de production ne pointe jamais sur localhost.
const CONFIGURED_API_URL = import.meta.env.VITE_API_URL as string | undefined;
export const BASE_URL = CONFIGURED_API_URL ?? (import.meta.env.DEV ? 'http://localhost:8000' : '');
export const ACTIVE_COMPANY_KEY = 'quotra-active-company';

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  try {
    const activeCompanyId = localStorage.getItem(ACTIVE_COMPANY_KEY);
    if (activeCompanyId) headers['X-Company-Id'] = activeCompanyId;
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
  constructor(code: number, status: number, missing?: string[]) {
    super(
      code === 30008 && missing?.length
        ? `Mentions obligatoires manquantes : ${missing.join(', ')}. Complétez-les dans Entreprise (ou sur le devis pour l'adresse du client).`
        : errorMessage(code),
    );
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
  90002: 'Action annulée.',
  10001: 'Votre session a expiré. Reconnectez-vous.',
  10002: 'Votre session a expiré. Reconnectez-vous.',
  10004: 'E-mail ou mot de passe incorrect, ou adresse pas encore confirmée (lien reçu par e-mail).',
  10005: 'Un compte existe déjà avec cet e-mail. Connectez-vous.',
  10006: 'Ce lien est invalide ou a expiré. Demandez-en un nouveau.',
  10008: 'Mot de passe incorrect pour ce compte existant.',
  10009: 'Vous devez accepter les conditions générales pour créer un compte.',
  10010: 'Trop de tentatives échouées : compte bloqué 15 minutes.',
  10011:
    "Vous êtes seul propriétaire d'une entreprise : supprimez-la ou transmettez-la avant de supprimer votre compte.",
  10012: 'Confirmation incorrecte.',
  10013: 'Le mot de passe doit contenir au moins 8 caractères, dont un caractère spécial.',
  10014:
    "Confirmez d'abord votre adresse e-mail (lien envoyé à l'inscription) pour envoyer des e-mails.",
  10015: 'Ce code a expiré ou ne peut plus être utilisé. Demandez un nouveau code.',
  10016: 'Code de vérification incorrect.',
  10017: 'Mot de passe incorrect.',
  10018: 'Impossible d’envoyer le code pour le moment. Réessayez dans quelques minutes.',
  10019: 'L’activation est indisponible pour ce compte.',
  10020: 'Confirmez votre mot de passe pour modifier les moyens de paiement.',
  12429: 'Plafond mensuel IA atteint pour cette entreprise. Les appels reprendront le mois prochain ou après modification du plafond.',
  31429: 'Limite de messages atteinte. Consultez le compteur de l’assistant pour la prochaine disponibilité.',
  10429: 'Trop de tentatives. Réessayez dans quelques minutes.',
  11001: 'Aucune entreprise active. Sélectionnez ou créez une entreprise.',
  11002: 'Action réservée aux administrateurs.',
  11003: 'Votre rôle (lecteur) ne permet pas cette action.',
  11004: 'Seul un propriétaire ou un admin peut modifier la configuration.',
  11005: "Seul le propriétaire peut changer d'abonnement.",
  11006: 'Seul un propriétaire peut modifier un propriétaire.',
  11007: 'Seul un propriétaire peut retirer un propriétaire.',
  11008:
    'Compte de démonstration : lecture seule. Créez votre compte (essai de 14 jours) pour essayer cette action.',
  11009: 'Seul le propriétaire de l’entreprise peut effectuer cette opération.',
  12001: 'Quota du mois atteint. Passez à une offre supérieure dans Abonnement pour continuer.',
  12002: 'Fonctionnalité non incluse : passez à l\'offre Essentiel dans Abonnement.',
  12003: 'Gérer plusieurs entreprises nécessite l\'offre Pro.',
  12005: "Limite quotidienne d'envois atteinte. Réessayez demain ou contactez le support.",
  12006:
    'Votre essai gratuit est terminé : votre espace est en lecture seule. Choisissez une offre dans Abonnement pour continuer.',
  12007: "L'assistant de cette entreprise est indisponible pour le moment.",
  12008:
    "Limite d'utilisateurs atteinte (code 12008) : votre offre ne permet pas d'ajouter quelqu'un de plus. Les invitations en attente comptent aussi : annulez celles qui ne servent plus, ou passez à une offre supérieure dans Abonnement.",
  12009:
    'Limite de zones atteinte (code 12009) : votre offre ne permet pas de zone supplémentaire. Supprimez une zone ou passez à une offre supérieure dans Abonnement.',
  12010: 'Résiliez l’abonnement dans le portail Stripe avant de supprimer l’entreprise.',
  12011: 'Le changement d’offre est indisponible pour le moment.',
  12012: 'Une souscription Stripe est en cours. Attendez l’expiration du lien de paiement avant de supprimer l’entreprise.',
  12013:
    'Le paiement par carte n’est pas encore ouvert : Stripe Connect doit d’abord être activé sur la plateforme. Réessayez plus tard.',
  12014: 'Stripe a refusé l’inscription. Réessayez, ou contactez le support si le problème persiste.',
  12015: 'Stripe ne répond pas pour le moment. Réessayez dans quelques minutes.',
  12016: 'Seul le propriétaire de l’entreprise peut gérer le paiement par carte.',
  12017: 'Aucun compte Stripe n’est relié à votre entreprise.',
  12018: 'Le paiement en ligne n’est pas configuré sur ce serveur.',
  12019: 'Le paiement est momentanément indisponible. Réessayez dans quelques minutes.',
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
  30008:
    "Mentions obligatoires manquantes : vérifiez l’identité de l’entreprise, son adresse, son SIREN ou SIRET, les informations d’assurance si applicables et l’adresse du client.",
  30009: 'Le code est incorrect ou expiré. Demandez un nouveau code.',
  30010: 'Renseignez votre nom et votre adresse pour accepter ce devis.',
  30011: 'Cette version du devis n’est pas archivée.',
  30012: 'Le lien peut être créé pour un devis validé ou envoyé encore en cours de validité.',
  32001: 'Le propriétaire doit archiver le PDF original de cette facture.',
  32002: 'Le PDF original est déjà archivé.',
  32003: 'Sélectionnez le PDF original de cette facture.',
  32004: 'Cet envoi est déjà pris en charge. Actualisez la facture avant de réessayer.',
  32005: 'Le paiement par carte n’est pas disponible pour cette facture.',
  32006: 'Le paiement par carte est momentanément indisponible. Réessayez dans quelques minutes.',
  32007: 'Cette facture n’est plus à régler.',
  32008: 'Ce lien de paiement est invalide.',
  32009: 'La date de début doit précéder la date de fin.',
  32010: 'Facture récurrente introuvable.',
  32011: 'La date de fin doit suivre la prochaine émission.',
  32012: 'Renseignez l’e-mail du client pour l’envoi automatique.',
  32013: 'La première émission ne peut pas être dans le passé.',
  32014: 'Cette facture récurrente est en pause : réactivez-la d’abord.',
  40009: 'Cette session a expiré. Démarrez une nouvelle conversation.',
  40010: 'Cette conversation a atteint sa limite. Démarrez une nouvelle conversation.',
  31002: 'Ce prospect a déjà été converti.',
  50002: "L'envoi d'e-mails n'est pas configuré.",
  90413: 'Contenu trop volumineux : réduisez la taille du fichier ou des images, puis réessayez.',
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

// Codes signifiant que le token n'est plus utilisable : la session doit être fermée.
export const SESSION_EXPIRED_CODES: ReadonlySet<number> = new Set([10001, 10002, 10003]);
export const SESSION_EXPIRED_EVENT = 'quotra:session-expired';

async function toApiError(res: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    /* corps non-JSON */
  }
  const missing =
    body && typeof body === 'object' && Array.isArray((body as { missing?: unknown }).missing)
      ? ((body as { missing: unknown[] }).missing.filter((m) => typeof m === 'string') as string[])
      : undefined;
  const error = new ApiError(extractCode(body, res.status), res.status, missing);
  // Prévient l'AuthProvider : il déconnecte et le routeur renvoie vers /login.
  if (SESSION_EXPIRED_CODES.has(error.code) && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  return error;
}

// fetch sans message navigateur exposé (« Failed to fetch »…)
async function send(input: string, init: RequestInit): Promise<Response> {
  if (!confirmAssistantWrite(input, init)) throw new ApiError(90002, 0);
  try {
    return await fetch(input, init);
  } catch {
    throw new ApiError(NETWORK_ERROR_CODE, 0);
  }
}

const cookiePaths = /^\/api\/v1\/(?:auth\/|invitations\/accept$)/;
const publicPaths = /^\/api\/v1\/(?:chat\/|public\/|invitations\/lookup$)/;

async function request<T>(method: string, path: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
  const anonymous = publicPaths.test(path);
  const res = await send(`${BASE_URL}${path}`, {
    method,
    credentials: anonymous ? 'omit' : 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(anonymous ? {} : authHeaders()),
      ...(cookiePaths.test(path) && method !== 'GET' ? { 'X-Session-Mode': 'cookie' } : {}),
      ...extraHeaders,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw await toApiError(res);
  return res.status === 204 ? (null as T) : ((await res.json()) as T);
}

// Content-Type laissé au navigateur (boundary)
async function upload<T>(
  path: string, file: File, fieldName = 'file', fields: Record<string, string> = {},
): Promise<T> {
  const form = new FormData();
  form.append(fieldName, file);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  const res = await send(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: authHeaders(),
    credentials: 'include',
    body: form,
  });
  if (!res.ok) throw await toApiError(res);
  return res.status === 204 ? (null as T) : ((await res.json()) as T);
}

// Envoi d'un formulaire multipart déjà construit (plusieurs fichiers…).
async function postForm<T>(path: string, form: FormData): Promise<T> {
  const res = await send(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: authHeaders(),
    credentials: 'include',
    body: form,
  });
  if (!res.ok) throw await toApiError(res);
  return res.status === 204 ? (null as T) : ((await res.json()) as T);
}

// Téléchargement authentifié d'un fichier renvoyé par l'API (export CSV…).
async function download(path: string, filename: string, body?: unknown): Promise<void> {
  const res = await send(`${BASE_URL}${path}`, body === undefined
    ? { method: 'GET', headers: authHeaders(), credentials: 'include' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw await toApiError(res);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Fichier authentifié affichable (photo…) : URL locale à libérer avec revokeObjectURL.
async function blobUrl(path: string, body?: unknown, signal?: AbortSignal): Promise<string> {
  const res = await send(`${BASE_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? authHeaders() : { ...authHeaders(), 'Content-Type': 'application/json' },
    credentials: 'include',
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await toApiError(res);
  return URL.createObjectURL(await res.blob());
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>('POST', path, body, headers),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  delete: <T = null>(path: string, body?: unknown) => request<T>('DELETE', path, body),
  upload,
  postForm,
  download,
  blobUrl,
};

// Message affichable pour toute erreur attrapée : jamais le texte technique.
export function userMessage(e: unknown): string {
  return errorMessage(e instanceof ApiError ? e.code : CLIENT_ERROR_CODE);
}
