import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError, NETWORK_ERROR_CODE } from '@/lib/api';
import QuoteResponse from './QuoteResponse';

afterEach(() => vi.restoreAllMocks());

const base = '/api/v1/public/quotes';
const quote = {
  reference: 'DEV-7',
  companyName: 'Atelier Durand',
  total: 120,
  subtotal: 100,
  vatRate: 0.2,
  currency: 'EUR',
  validUntil: '2026-04-30',
  state: 'pending',
  decidedAt: null,
  hasPdf: true,
  hasCustomerEmail: true,
  offers: null,
  lines: [{ label: 'Peinture murs', quantity: 1, unit: 'm2', unitPrice: 100, total: 100 }],
};

const open = (path = '/d#jeton') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/d/:token?" element={<QuoteResponse />} />
      </Routes>
    </MemoryRouter>,
  );
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const fillRequired = () => {
  type(/^Prénom/, ' Alice ');
  type(/^Nom/, 'Martin');
  type(/^Adresse\*?$/, '1 rue Haute');
};

it('ouvre le devis dès le lien, sans demander de code', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(quote);
  open();
  expect(await screen.findByRole('heading', { name: 'Devis DEV-7' })).toBeInTheDocument();
  expect(screen.getByText('Atelier Durand')).toBeInTheDocument();
  expect(screen.getByText('Peinture murs')).toBeInTheDocument();
  expect(screen.queryByLabelText(/code/i)).toBeNull();
  expect(post).toHaveBeenCalledExactlyOnceWith(`${base}/view`, { token: 'jeton' });
});

it.each([
  ['/d/ancien', 'ancien'],
  ['/d/ancien#nouveau', 'nouveau'],
])('lit le jeton de %s', async (path, token) => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(quote);
  open(path);
  await screen.findByText('Devis DEV-7');
  expect(post).toHaveBeenCalledWith(`${base}/view`, { token });
});

it('signale un lien sans jeton sans appeler le serveur', () => {
  const post = vi.spyOn(api, 'post');
  open('/d');
  expect(screen.getByText('Lien invalide ou expiré')).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});

it('distingue un lien expiré d’une panne réseau', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new ApiError(10006, 404));
  const { unmount } = open();
  expect(await screen.findByText('Lien invalide ou expiré')).toBeInTheDocument();
  unmount();

  post.mockRejectedValueOnce(new ApiError(NETWORK_ERROR_CODE, 0));
  open();
  expect(await screen.findByText(/Connexion impossible/)).toBeInTheDocument();
  expect(screen.queryByText('Lien invalide ou expiré')).toBeNull();
});

it.each([true, false])('demande l’e-mail seulement s’il manque (connu : %s)', async (known) => {
  vi.spyOn(api, 'post').mockResolvedValue({ ...quote, hasCustomerEmail: known });
  open();
  await screen.findByText('Devis DEV-7');
  expect(screen.queryByLabelText(/^E-mail/) === null).toBe(known);
});

it('exige l’accord puis transmet les coordonnées nettoyées', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce({ ...quote, hasCustomerEmail: false })
    .mockResolvedValueOnce({ ...quote, state: 'accepted', decidedAt: '2026-04-02T10:00:00Z' });
  open();
  await screen.findByText('Devis DEV-7');
  expect(screen.getByRole('button', { name: /accepter/ })).toBeDisabled();
  fillRequired();
  type(/^E-mail/, 'alice@example.fr');
  type(/^Téléphone/, '   ');
  fireEvent.click(screen.getByRole('checkbox'));
  click(/accepter/);

  expect(await screen.findByText(/Devis accepté/)).toBeInTheDocument();
  const [path, body] = post.mock.lastCall as [string, Record<string, unknown>];
  expect(path).toBe(`${base}/accept`);
  expect(body).toMatchObject({
    token: 'jeton',
    agreed: true,
    customer: {
      firstName: 'Alice',
      lastName: 'Martin',
      email: 'alice@example.fr',
      phone: null,
      address: '1 rue Haute',
      siteAddress: null,
    },
  });
  // Un devis sans formules ne doit pas en annoncer une au serveur.
  expect(body).not.toHaveProperty('selectedOffer');
  expect(body).not.toHaveProperty('code');
  expect(screen.queryByRole('button', { name: /accepter|Refuser/ })).toBeNull();
});

it('garde la saisie et permet de réessayer après une erreur', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce(quote)
    .mockRejectedValueOnce(new ApiError(10429, 429))
    .mockResolvedValueOnce({ ...quote, state: 'accepted' });
  open();
  await screen.findByText('Devis DEV-7');
  fillRequired();
  fireEvent.click(screen.getByRole('checkbox'));
  click(/accepter/);
  expect(await screen.findByRole('alert')).toHaveTextContent('Trop de tentatives');
  expect(screen.getByLabelText(/^Nom/)).toHaveValue('Martin');
  expect(screen.getByRole('checkbox')).toBeChecked();

  click(/accepter/);
  expect(await screen.findByText(/Devis accepté/)).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(post).toHaveBeenCalledTimes(3);
});

it('refuse avec un motif, après un retour possible', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce(quote)
    .mockResolvedValueOnce({ ...quote, state: 'rejected' });
  open();
  await screen.findByText('Devis DEV-7');
  click(/^Refuser$/);
  click(/^Retour$/);
  expect(screen.getByRole('checkbox')).toBeInTheDocument();
  expect(post).toHaveBeenCalledTimes(1);

  click(/^Refuser$/);
  type(/Motif du refus/, '  Trop cher  ');
  click(/Confirmer le refus/);
  expect(await screen.findByText(/Vous avez refusé ce devis/)).toBeInTheDocument();
  expect(post).toHaveBeenLastCalledWith(`${base}/reject`, { token: 'jeton', reason: 'Trop cher' });
  expect(screen.queryByRole('button', { name: /Télécharger/ })).toBeNull();
});

it('prévient si le lien est remplacé pendant la réponse', async () => {
  vi.spyOn(api, 'post')
    .mockResolvedValueOnce(quote)
    .mockRejectedValueOnce(new ApiError(10006, 404));
  open();
  await screen.findByText('Devis DEV-7');
  click(/^Refuser$/);
  click(/Confirmer le refus/);
  expect(await screen.findByText('Lien invalide ou expiré')).toBeInTheDocument();
  expect(screen.queryByText('Devis DEV-7')).toBeNull();
});

it('télécharge le PDF avec le seul jeton et affiche un échec éventuel', async () => {
  vi.spyOn(api, 'post').mockResolvedValue(quote);
  const download = vi
    .spyOn(api, 'download')
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new ApiError(NETWORK_ERROR_CODE, 0));
  open();
  await screen.findByText('Devis DEV-7');
  click(/Télécharger le devis/);
  expect(download).toHaveBeenCalledWith(`${base}/pdf`, 'devis-DEV-7.pdf', { token: 'jeton' });
  await waitFor(() => expect(screen.getByRole('button', { name: /Télécharger le devis/ })).toBeEnabled());
  expect(screen.queryByRole('alert')).toBeNull();

  click(/Télécharger le devis/);
  expect(await screen.findByRole('alert')).toHaveTextContent('Connexion impossible');
});

it('ne propose pas de PDF s’il n’est pas archivé', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({ ...quote, hasPdf: false });
  open();
  await screen.findByText('Devis DEV-7');
  expect(screen.queryByRole('button', { name: /Télécharger/ })).toBeNull();
});
