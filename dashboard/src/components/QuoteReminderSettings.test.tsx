import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { QuoteReminderSettings } from './QuoteReminderSettings';

vi.mock('@/lib/api', () => ({ api: { patch: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({
    data: {
      name: 'Atelier',
      quoteReminders: false,
      quoteReminderSteps: [{ days: 3, subject: 'Devis {reference}', message: 'Bonjour {client}' }],
    },
  }),
}));

it('prévisualise, valide et enregistre la séquence de relances sur demande', async () => {
  render(<QuoteReminderSettings />);
  fireEvent.click(screen.getByRole('switch'));
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Merci, {entreprise}' } });
  expect(screen.getByText('Merci, Atelier')).toBeTruthy();
  fireEvent.click(screen.getByText('Ajouter une relance'));
  const delay = screen.getAllByRole('spinbutton')[1];
  fireEvent.change(delay, { target: { value: '3' } });
  expect(screen.getByRole('alert').textContent).toContain('supérieur');
  fireEvent.change(delay, { target: { value: '8' } });
  fireEvent.change(screen.getAllByLabelText('Objet')[1], { target: { value: '{inconnu}' } });
  expect(screen.getByRole('alert').textContent).toContain('variables');
  fireEvent.change(screen.getAllByLabelText('Objet')[1], { target: { value: 'Votre projet' } });
  expect(api.patch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Enregistrer'));
  await waitFor(() =>
    expect(api.patch).toHaveBeenCalledWith('/api/v1/companies/current', {
      quoteReminders: true,
      quoteReminderSteps: [
        { days: 3, subject: 'Devis {reference}', message: 'Merci, {entreprise}' },
        expect.objectContaining({ days: 8, subject: 'Votre projet' }),
      ],
    }),
  );
});
