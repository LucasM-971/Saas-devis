import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { DEFAULT_CANVAS_LAYOUT } from '@/lib/canvas-layout';
import { QuoteTemplateEditor } from './QuoteTemplateEditor';

const company = { name: 'Atelier Martin', plan: 'pro' };
const template = { canvasLayout: null, conditionsText: 'Solde à la livraison.' };
const plan = { features: { quote_customization: true } };

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ activeMembership: { company, role: 'owner' } }),
}));
vi.mock('@/hooks/useApi', () => ({
  useApi: (path: string) => ({
    data: path.endsWith('/plan') ? plan : template,
    loading: false,
  }),
}));
vi.mock('@/lib/api', () => ({ api: { patch: vi.fn() }, userMessage: () => 'Erreur' }));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:example');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  render(
    <MemoryRouter>
      <QuoteTemplateEditor />
    </MemoryRouter>,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const saveButton = () => screen.getByRole('button', { name: /^Enregistrer$/ });
const shortcut = (key: string) => fireEvent.keyDown(document.body, { key, ctrlKey: true });
function moveSelection() {
  shortcut('a');
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
}

it('retrouve le modèle initial sans modifications après annulation, même sans mise en page enregistrée', () => {
  expect(saveButton()).toBeDisabled();
  moveSelection();
  expect(saveButton()).toBeEnabled();
  shortcut('z');
  expect(saveButton()).toBeDisabled();
  shortcut('y');
  expect(saveButton()).toBeEnabled();
});

it('conserve les modifications faites pendant une sauvegarde et revient à la version enregistrée', async () => {
  let finish!: () => void;
  const request = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.mocked(api.patch).mockReturnValueOnce(request);
  moveSelection();
  fireEvent.click(saveButton());
  expect(api.patch).toHaveBeenCalledWith(
    '/api/v1/quote-templates',
    expect.objectContaining({
      canvasLayout: DEFAULT_CANVAS_LAYOUT.map((el) => ({ ...el, x: el.x + 1 })),
    }),
  );
  shortcut('l');
  await act(async () => finish());
  await waitFor(() => expect(saveButton()).toBeEnabled());
  shortcut('z');
  expect(saveButton()).toBeDisabled();
});

it('suspend les raccourcis dans les réglages et conserve l’historique au retour', () => {
  moveSelection();
  fireEvent.click(screen.getByText('Logo et réglages'));
  shortcut('z');
  expect(saveButton()).toBeEnabled();
  fireEvent.click(screen.getByText('Éditeur libre'));
  shortcut('z');
  expect(saveButton()).toBeDisabled();
});

it('efface aussi l’historique lorsqu’on confirme l’abandon des modifications', () => {
  moveSelection();
  fireEvent.click(screen.getByRole('button', { name: 'Abandonner les modifications' }));
  expect(saveButton()).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Abandonner' }));
  shortcut('y');
  expect(saveButton()).toBeDisabled();
});

it('masque un bloc dynamique sans supprimer son contenu et permet de le réafficher', () => {
  const conditions = template.conditionsText;
  expect(screen.getByText(conditions)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Masquer Conditions' }));
  expect(screen.queryByText(conditions)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Afficher Conditions' }));
  expect(screen.getByText(conditions)).toBeVisible();
  expect(saveButton()).toBeDisabled();
});
