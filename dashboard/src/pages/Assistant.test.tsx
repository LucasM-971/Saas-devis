import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import Assistant from './Assistant';

const access = vi.hoisted(() => ({ internal_assistant: true }));
const usage = vi.hoisted(() => ({
  session: { remaining: 50, limit: 50, nextAt: null as string | null },
  period: { remaining: 1000, limit: 1000, nextAt: null },
}));
vi.mock('@/hooks/useApi', () => ({
  useApi: (url: string) => ({
    data: url.endsWith('/usage') ? usage : { features: access },
    refetch: vi.fn(),
  }),
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ activeMembership: { role: 'owner', company: { id: '1', name: 'Atelier' } } }),
}));
vi.mock('@/components/QuoteByIdModal', () => ({
  QuoteByIdModal: ({ quoteId }: { quoteId: string | null }) => quoteId && <p>Ouvert {quoteId}</p>,
}));

afterEach(() => vi.restoreAllMocks());

const thread = { id: '123', title: 'Mes recherches', updatedAt: '2026-04-04T00:00:00Z' };
const result = { thread, answer: 'Résultats de recherche', count: 0, total: 0, rows: [] };

it('affiche la question avant la réponse et permet de repartir à zéro', async () => {
  let complete!: (value: typeof result) => void;
  const post = vi.spyOn(api, 'post').mockReturnValueOnce(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  render(<Assistant />);
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Mes devis en attente' } });
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(post).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(post).toHaveBeenCalledWith('/api/v1/assistant', { message: 'Mes devis en attente' });
  expect(screen.getByText('Mes devis en attente')).toBeVisible();
  expect(screen.getByText(/Recherche en cours/)).toBeInTheDocument();
  complete(result);
  expect(await screen.findByText(result.answer)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Nouveau chat/i }));
  expect(screen.queryByText(result.answer)).toBeNull();
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('relance la question en échec et ouvre le devis depuis la réponse', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({
      ...result,
      count: 1,
      total: 120,
      rows: [
        { id: '42', reference: 'DEV-42', status: 'Accepté', total: 120, draft: null, email: null },
      ],
    });
  render(<Assistant />);
  fireEvent.click(screen.getByRole('button', { name: /Devis acceptés/i }));
  fireEvent.click(await screen.findByRole('button', { name: /Réessayer/i }));
  expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
  fireEvent.click(await screen.findByText('DEV-42'));
  expect(screen.getByText('Ouvert 42')).toBeVisible();
});

it('recherche, reprend et complète une conversation privée', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValue([thread]);
  const post = vi.spyOn(api, 'post').mockResolvedValue(result);
  render(<Assistant />);
  fireEvent.click(screen.getByRole('button', { name: 'Historique' }));
  await screen.findByText(thread.title);
  const filter = screen.getByRole('searchbox');
  fireEvent.change(filter, { target: { value: 'xyz' } });
  expect(screen.queryByText(thread.title)).toBeNull();
  fireEvent.change(filter, { target: { value: 'MES' } });
  get.mockResolvedValueOnce({
    ...thread,
    turns: [{ id: 1, message: 'Question initiale', result }],
  });
  fireEvent.click(screen.getByRole('button', { name: thread.title }));
  const input = screen.getByRole('textbox', { name: 'Question sur votre entreprise' });
  expect(input).toBeDisabled();
  expect(await screen.findByText('Question initiale')).toBeVisible();
  expect(input).toBeEnabled();
  fireEvent.change(input, { target: { value: 'Et les refusés ?' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(post).toHaveBeenCalledWith('/api/v1/assistant', {
    message: 'Et les refusés ?',
    threadId: '123',
  });
  await waitFor(() => expect(screen.getAllByText(result.answer)).toHaveLength(2));
});

it('renomme et exige une confirmation avant suppression', async () => {
  vi.spyOn(api, 'get').mockResolvedValue([thread]);
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({ ...thread, title: 'Chantiers' });
  const remove = vi.spyOn(api, 'delete').mockResolvedValue(undefined);
  render(<Assistant />);
  fireEvent.click(screen.getByRole('button', { name: 'Historique' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Renommer Mes recherches' }));
  fireEvent.change(screen.getByLabelText('Titre de la conversation'), {
    target: { value: 'Chantiers' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(patch).toHaveBeenCalledWith('/api/v1/assistant/threads/123', { title: 'Chantiers' });
  fireEvent.click(await screen.findByRole('button', { name: 'Supprimer Chantiers' }));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
  expect(remove).toHaveBeenCalledWith('/api/v1/assistant/threads/123');
  expect(await screen.findByText(/Vos conversations apparaîtront/)).toBeVisible();
});

it('ne charge aucun historique sans accès Pro', () => {
  access.internal_assistant = false;
  const get = vi.spyOn(api, 'get');
  try {
    render(<Assistant />);
    expect(screen.getByText('Disponible avec l’abonnement Pro')).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  } finally {
    access.internal_assistant = true;
  }
});

it('bloque les envois et indique la reprise quand la fenêtre est pleine', () => {
  usage.session.remaining = 0;
  usage.session.nextAt = new Date(Date.now() + 60000).toISOString();
  try {
    const post = vi.spyOn(api, 'post');
    render(<Assistant />);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Bonjour' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText(/Reprise le/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  } finally {
    usage.session.remaining = 50;
    usage.session.nextAt = null;
  }
});

it('attend une confirmation avant de remplacer les zones', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce({
      thread,
      answer: 'Limiter à Paris ?',
      rows: [],
      zoneChange: { id: 'xyz', label: 'Paris (75)', previous: [{ id: '4', label: 'Lyon' }] },
    })
    .mockResolvedValueOnce({ answer: 'Zone mise à jour', rows: [] });
  render(<Assistant />);
  const input = screen.getByRole('textbox');
  fireEvent.change(input, {
    target: { value: "change mon secteur d'action et met uniquement paris" },
  });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(await screen.findByText(/désactivées : Lyon/)).toBeVisible();
  expect(post).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer le remplacement' }));
  expect(await screen.findByText('Zone mise à jour')).toBeVisible();
  expect(post).toHaveBeenLastCalledWith('/api/v1/assistant/threads/123/zone/xyz');
  expect(screen.queryByText('Confirmer le remplacement')).toBeNull();
});
