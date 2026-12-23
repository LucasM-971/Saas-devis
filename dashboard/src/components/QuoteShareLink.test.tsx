import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import type { Quote } from '@/types';
import { QuoteFormModal } from './QuoteFormModal';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({}) }));
vi.mock('@/hooks/useApi', () => ({ useApi: () => ({}) }));

const url = 'https://quottra.test/d#secret';
const path = '/api/v1/quotes/1/share-link';
const onSaved = vi.fn();

beforeEach(() => {
  onSaved.mockClear();
  // Cas réel testé explicitement plus bas ; par défaut, l'artisan confirme.
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

const open = (fields: Partial<Quote> = {}) =>
  render(
    <QuoteFormModal
      open
      onClose={vi.fn()}
      onSaved={onSaved}
      quote={{
        id: '1',
        reference: 'DEV-1',
        clientName: 'Test',
        createdAt: '2026-01-01',
        status: 'envoye',
        vatRate: 0.2,
        lines: [{ id: '1', label: 'Mur', quantity: 1, unitPrice: 100, unit: 'm2' }],
        ...fields,
      }}
    />,
  );
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('affiche le lien à transmettre, sans code séparé', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ url });
  open();
  click('Créer un lien client');
  expect(await screen.findByLabelText('Lien à envoyer au client')).toHaveValue(url);
  expect(screen.queryByLabelText(/Code/)).toBeNull();
  expect(post).toHaveBeenCalledExactlyOnceWith(path);
  expect(window.confirm).not.toHaveBeenCalled();
  expect(onSaved).toHaveBeenCalledOnce();
});

it('enregistre un devis prêt avant de créer son lien', async () => {
  const calls: string[] = [];
  vi.spyOn(api, 'patch').mockImplementation(async () => { calls.push('patch'); return undefined as never; });
  vi.spyOn(api, 'post').mockImplementation(async () => { calls.push('post'); return { url } as never; });
  open({ status: 'pret' });
  click('Créer un lien client');
  await screen.findByLabelText('Lien à envoyer au client');
  expect(calls).toEqual(['patch', 'post']);
});

it('ne crée aucun lien si l’enregistrement échoue', async () => {
  vi.spyOn(api, 'patch').mockRejectedValue(new ApiError(90422, 422));
  const post = vi.spyOn(api, 'post');
  const error = vi.spyOn(toast, 'error');
  open({ status: 'pret' });
  click('Créer un lien client');
  await waitFor(() =>
    expect(error).toHaveBeenCalledWith(expect.stringContaining('informations saisies sont invalides')),
  );
  expect(post).not.toHaveBeenCalled();
});

it('demande confirmation avant de remplacer un lien déjà transmis', async () => {
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  const post = vi.spyOn(api, 'post').mockResolvedValue({ url });
  open({ publicLinkActive: true });
  click('Remplacer le lien client');
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('cessera de fonctionner'));
  expect(post).not.toHaveBeenCalled();

  click('Remplacer le lien client');
  await waitFor(() => expect(post).toHaveBeenCalledWith(path));
});

it('masque le lien une fois révoqué', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({ url });
  const revoke = vi.spyOn(api, 'delete').mockResolvedValue(null);
  open();
  click('Créer un lien client');
  await screen.findByLabelText('Lien à envoyer au client');
  click('Révoquer le lien client');
  await waitFor(() => expect(screen.queryByLabelText('Lien à envoyer au client')).toBeNull());
  expect(revoke).toHaveBeenCalledWith(path);
});

it('garde le lien affiché si la révocation échoue', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({ url });
  vi.spyOn(api, 'delete').mockRejectedValue(new ApiError(11003, 403));
  const error = vi.spyOn(toast, 'error');
  open();
  click('Créer un lien client');
  await screen.findByLabelText('Lien à envoyer au client');
  click('Révoquer le lien client');
  await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('Votre rôle (lecteur)')));
  expect(screen.getByLabelText('Lien à envoyer au client')).toHaveValue(url);
});

it.each(['brouillon', 'accepte', 'refuse'] as const)('ne propose pas de lien pour un devis %s', (status) => {
  open({ status });
  expect(screen.queryByRole('button', { name: /lien client/ })).toBeNull();
});
