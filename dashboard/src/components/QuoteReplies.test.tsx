import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { QuoteReplies } from './QuoteReplies';

it('affiche le contenu reçu en texte brut et ne change pas le devis', async () => {
  const read = vi.spyOn(api, 'post').mockResolvedValue(undefined);
  const request = vi.spyOn(api, 'get').mockResolvedValueOnce([
    {
      id: '1',
      kind: 'client',
      sender: 'a@example.org',
      subject: 'Mon projet',
      body: '<b>Question</b>',
      receivedAt: '2026-03-03T08:30:00Z',
    },
  ]);
  render(<QuoteReplies reference="DEV-42" id="42" />);
  expect(await screen.findByText('<b>Question</b>')).toBeTruthy();
  expect(screen.getByText(/Relances automatiques arrêtées/)).toBeTruthy();
  expect(request).toHaveBeenCalledWith('/api/v1/quotes/42/replies');
  // Envoyé par un useEffect après l'affichage : on attend au lieu de supposer l'ordre.
  await waitFor(() =>
    expect(read).toHaveBeenCalledWith('/api/v1/quotes/42/replies/read', { lastReplyId: '1' }),
  );
  read.mockRestore();
  request.mockRestore();
});

it('explique les droits nécessaires si les réponses sont privées', async () => {
  const request = vi.spyOn(api, 'get').mockRejectedValueOnce(new ApiError(90403, 403));
  render(<QuoteReplies reference="DEV-42" id="43" />);
  expect(await screen.findByText(/réservées au propriétaire/)).toBeTruthy();
  request.mockRestore();
});

it('réutilise la même clé en cas d’échec et affiche le message envoyé sans doublon', async () => {
  const base = { receivedAt: '2026-03-03T08:30:00Z', sender: 'Atelier', subject: 'Devis DEV-42' };
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValueOnce([{ ...base, id: 'a', kind: 'quote', body: 'Votre devis' }]);
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...base, id: 'b', kind: 'reply', body: 'Bonjour' });
  render(<QuoteReplies id="42" reference="DEV-42" recipient="client@example.org" />);
  fireEvent.click(await screen.findByText('Écrire au client'));
  expect(screen.getByText('client@example.org')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Bonjour' } });
  fireEvent.click(screen.getByText('Envoyer l’e-mail'));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByText('Envoyer l’e-mail'));
  expect(await screen.findByText('Réponse envoyée')).toBeTruthy();
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[0]).toEqual([
    '/api/v1/quotes/42/replies',
    { subject: 'Re: Devis DEV-42', body: 'Bonjour', requestId: expect.any(String) },
  ]);
  expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
  get.mockRestore();
  post.mockRestore();
});

it('reprend la dernière question du client avec un seul préfixe de réponse', async () => {
  const read = vi.spyOn(api, 'post').mockResolvedValue(undefined);
  const base = { sender: 'a@example.org', body: 'Bonjour', receivedAt: '2026-03-03T08:30:00Z' };
  const get = vi.spyOn(api, 'get').mockResolvedValueOnce([
    { ...base, id: '3', kind: 'reply', subject: 'Notre réponse' },
    { ...base, id: '2', kind: 'client', subject: 'Re : RE: re : Quel délai ?' },
    { ...base, id: '1', kind: 'client', subject: 'Quel tarif ?' },
  ]);
  render(<QuoteReplies id="42" reference="DEV-42" recipient="a@example.org" />);
  fireEvent.click(await screen.findByText('Répondre'));
  expect(read).toHaveBeenCalledWith('/api/v1/quotes/42/replies/read', { lastReplyId: '2' });
  read.mockRestore();
  expect(screen.getByDisplayValue('Re: Quel délai ?')).toBeTruthy();
  get.mockRestore();
});
