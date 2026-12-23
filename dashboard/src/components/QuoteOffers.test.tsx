import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import QuoteResponse from '@/pages/QuoteResponse';
import { api } from '@/lib/api';
import { QuoteFormModal } from './QuoteFormModal';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({}) }));
vi.mock('@/hooks/useApi', () => ({ useApi: () => ({}) }));
afterEach(() => vi.restoreAllMocks());

const line = { id: '1', label: 'Mur', quantity: 1, unitPrice: 100, unit: 'm2' };

it('calcule la marge après remise et enregistre chaque offre séparément', async () => {
  const patch = vi.spyOn(api, 'patch').mockResolvedValue(undefined);
  render(
    <QuoteFormModal
      open
      onClose={vi.fn()}
      onSaved={vi.fn()}
      quote={{
        id: '1',
        reference: 'DEV-1',
        clientName: 'Test',
        createdAt: '2026-01-01',
        status: 'brouillon',
        vatRate: 0.2,
        discountType: 'percent',
        discountValue: 10,
        lines: [line],
        materialsCost: 15,
        laborCost: 30,
      }}
    />,
  );
  expect(screen.getByText(/Marge · 45.*50 %/)).toBeTruthy();
  fireEvent.click(screen.getByText('Proposer trois formules'));
  fireEvent.click(screen.getByText('Premium'));
  fireEvent.change(screen.getByDisplayValue('Mur'), { target: { value: 'Finition satinée' } });
  fireEvent.click(screen.getByText('Enregistrer'));
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith(
      '/api/v1/quotes/1',
      expect.objectContaining({
        materialsCost: 15,
        laborCost: 30,
        lines: [expect.objectContaining({ label: 'Mur' })],
        economyLines: [expect.objectContaining({ label: 'Mur' })],
        premiumLines: [expect.objectContaining({ label: 'Finition satinée' })],
      }),
    ),
  );
});

it('réinitialise le consentement au changement de formule et transmet le choix', async () => {
  const standard = { total: 120, lines: [{ ...line, total: 100 }] };
  const details = {
    ...standard,
    state: 'pending',
    reference: 'DEV-1',
    offers: {
      economy: standard,
      premium: { total: 240, lines: [{ ...line, label: 'Laque', total: 200 }] },
    },
  };
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce(details)
    .mockResolvedValueOnce({
      ...details,
      state: 'accepted',
      selectedOffer: 'premium',
      signedPdf: btoa('%PDF'),
    });
  render(
    <MemoryRouter initialEntries={['/#token']}>
      <QuoteResponse />
    </MemoryRouter>,
  );
  const consent = (await screen.findByRole('checkbox')) as HTMLInputElement;
  fireEvent.click(consent);
  expect(consent.checked).toBe(true);
  fireEvent.click(screen.getByText('Premium'));
  expect(consent.checked).toBe(false);
  expect(screen.getByText('Laque')).toBeTruthy();
  fireEvent.click(consent);
  // Sans les informations du client, rien n'est envoyé.
  fireEvent.click(screen.getByText('Valider et accepter'));
  expect(post).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText(/^Prénom/), { target: { value: 'Alice' } });
  fireEvent.change(screen.getByLabelText(/^Nom/), { target: { value: 'Martin' } });
  fireEvent.change(screen.getByLabelText(/^Adresse\*?$/), { target: { value: '1 rue Haute' } });
  fireEvent.click(screen.getByText('Valider et accepter'));
  await screen.findByText(/Formule retenue/);
  expect(post).toHaveBeenLastCalledWith(
    '/api/v1/public/quotes/accept',
    expect.objectContaining({
      selectedOffer: 'premium',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      customer: expect.objectContaining({ firstName: 'Alice', lastName: 'Martin', address: '1 rue Haute' }),
    }),
  );
  expect(screen.getByText('Télécharger le devis signé')).toBeTruthy();
});
