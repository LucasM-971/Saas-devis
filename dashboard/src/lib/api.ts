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

export function errorMessage(code: number): string {
  return `Une erreur est survenue (code ${code}).`;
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
