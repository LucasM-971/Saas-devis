import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuth } from '@/hooks/useAuth';
import { ACTIVE_COMPANY_KEY, api } from '@/lib/api';
import { AuthProvider } from './AuthContext';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(ACTIVE_COMPANY_KEY);
});

it('conserve les préférences de relance de chaque entreprise à l’ouverture de session', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    id: 1,
    email: 'contact@example.org',
    memberships: [
      { role: 'owner', company: { id: 'a', invoiceReminders: true, reminderPenalties: true } },
      { role: 'admin', company: { id: 'b' } },
    ],
  });
  const { result } = renderHook(useAuth, { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.initializing).toBe(false));
  expect(result.current.memberships.map(({ company }) => company)).toMatchObject([
    { invoiceReminders: true, reminderPenalties: true },
    { invoiceReminders: false, reminderPenalties: false },
  ]);
});
