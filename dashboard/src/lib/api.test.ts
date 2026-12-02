import { describe, expect, it } from 'vitest';
import { ApiError, CLIENT_ERROR_CODE, extractCode, userMessage } from './api';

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
    expect(userMessage(new ApiError(10004, 401))).toBe('E-mail ou mot de passe incorrect.');
    expect(userMessage(new ApiError(12001, 403))).toContain('Premium');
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
