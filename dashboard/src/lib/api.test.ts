import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  api,
  ApiError,
  CLIENT_ERROR_CODE,
  extractCode,
  SESSION_EXPIRED_EVENT,
  userMessage,
} from './api';

// L'utilisateur ne voit qu'un code, jamais le message technique.
describe('extractCode', () => {
  it('lit le code renvoyé par l’API', () => {
    expect(extractCode({ code: 21005 }, 409)).toBe(21005);
  });

  it('se replie sur 90000 + statut pour une forme inconnue', () => {
    expect(extractCode(undefined, 502)).toBe(90502);
    expect(extractCode({ detail: 'texte' }, 404)).toBe(90404);
    expect(extractCode({ code: 'x' }, 500)).toBe(90500);
  });
});

describe('userMessage', () => {
  it('traduit un code connu en message actionnable', () => {
    expect(userMessage(new ApiError(10004, 401))).toBe('E-mail ou mot de passe incorrect, ou adresse pas encore confirmée (lien reçu par e-mail).');
    expect(userMessage(new ApiError(12001, 403))).toContain('offre supérieure');
    const seats = userMessage(new ApiError(12008, 403));
    expect(seats).toContain('code 12008');
    expect(seats).toContain('invitations en attente');
  });

  it('garde le message générique avec code pour une erreur serveur', () => {
    expect(userMessage(new ApiError(90500, 500))).toBe('Une erreur est survenue (code 90500).');
  });

  it('masque le message d’une erreur JS quelconque', () => {
    const msg = userMessage(new TypeError('Cannot read properties of undefined'));
    expect(msg).toBe(`Une erreur est survenue (code ${CLIENT_ERROR_CODE}).`);
    expect(msg).not.toContain('undefined');
  });
});

describe('session expirée', () => {
  afterEach(() => vi.unstubAllGlobals());

  const respond = (status: number, code: number) =>
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ code }), { status })),
    );

  it('émet l’événement de déconnexion sur un token expiré', async () => {
    const listener = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, listener);
    respond(401, 10002);
    await expect(api.get('/api/v1/quotes')).rejects.toBeInstanceOf(ApiError);
    window.removeEventListener(SESSION_EXPIRED_EVENT, listener);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('ne déconnecte pas sur un mauvais mot de passe', async () => {
    const listener = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, listener);
    respond(401, 10004);
    await expect(api.post('/api/v1/auth/login', {})).rejects.toBeInstanceOf(ApiError);
    window.removeEventListener(SESSION_EXPIRED_EVENT, listener);
    expect(listener).not.toHaveBeenCalled();
  });
});
