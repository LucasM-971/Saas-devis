import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';
import { ReplyNotifications } from './ReplyNotifications';

const thread = {
  quoteId: '7',
  clientName: 'Camille',
  clientEmail: 'camille@example.org',
  reference: 'DEV-7',
  preview: 'Mon devis',
  receivedAt: '2026-03-03T08:30:00Z',
  unreadCount: 2,
  lastReplyId: '9',
};
const feed = { unreadCount: 2, items: [thread] };
afterEach(() => {
  vi.restoreAllMocks();
});

it('ouvre les échanges sans marquer les réponses lues avant affichage', async () => {
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValueOnce(feed)
    .mockResolvedValueOnce([
      {
        id: '9',
        kind: 'client',
        sender: 'Camille',
        subject: 'Mon devis',
        body: 'Merci',
        receivedAt: thread.receivedAt,
      },
    ])
    .mockResolvedValueOnce({ unreadCount: 0, items: [{ ...thread, unreadCount: 0 }] });
  const post = vi.spyOn(api, 'post').mockResolvedValue(undefined);
  const info = vi.spyOn(toast, 'info').mockReturnValue(0);
  render(<ReplyNotifications canWrite />);
  const bell = await screen.findByRole('button', { name: /2 réponses non lues/ });
  fireEvent.click(bell);
  expect(post).not.toHaveBeenCalled();
  fireEvent.keyDown(bell, { key: 'Escape' });
  expect(screen.queryByText('Camille')).toBeNull();
  fireEvent.click(bell);
  fireEvent.click(screen.getByText('Camille'));
  expect(await screen.findByText('Merci')).toBeTruthy();
  expect(get).toHaveBeenNthCalledWith(2, '/api/v1/quotes/7/replies');
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/api/v1/quotes/7/replies/read', { lastReplyId: '9' }),
  );
  expect(await screen.findByRole('button', { name: /0 réponses non lues/ })).toBeTruthy();
  expect(info).not.toHaveBeenCalled();
});

it('signale seulement les nouveaux messages après le premier chargement', async () => {
  vi.spyOn(api, 'get')
    .mockResolvedValueOnce(feed)
    .mockResolvedValue({
      unreadCount: 3,
      items: [{ ...thread, unreadCount: 3, lastReplyId: '10' }],
    });
  const info = vi.spyOn(toast, 'info').mockReturnValue(0);
  render(<ReplyNotifications canWrite={false} />);
  await screen.findByRole('button', { name: /2 réponses non lues/ });
  expect(info).not.toHaveBeenCalled();
  fireEvent.focus(window);
  await waitFor(() => expect(info).toHaveBeenCalledTimes(1));
});
