import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { X } from '@/lib/icons';
import { NAV_ITEMS } from '@/lib/nav';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { GuidedTour, type TourStep } from './GuidedTour';

const steps: TourStep[] = [
  { section: 'A', icon: X, title: 'Bienvenue', body: 'Intro' },
  {
    target: 'absent',
    section: 'B',
    icon: X,
    title: 'Devis',
    body: 'Cible introuvable : bulle centrée',
  },
];

describe('GuidedTour', () => {
  it('avance, recule et se termine', async () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <GuidedTour open onClose={onClose} steps={steps} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: "C'est parti" }));
    expect(await screen.findByRole('heading', { name: 'Devis' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Précédent' }));
    expect(screen.getByRole('heading', { name: 'Bienvenue' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Terminer' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('peut être passée', () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <GuidedTour open onClose={onClose} steps={steps} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Passer' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('se ferme avec Échap', () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <GuidedTour open onClose={onClose} steps={steps} />
      </MemoryRouter>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

function CurrentPage() {
  const { pathname, search } = useLocation();
  return (
    <output>
      {pathname}
      {search}
    </output>
  );
}

it('propose la visite et permet de créer un devis à la fin', () => {
  const close = vi.fn();
  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <CurrentPage />
      <GuidedTour open onClose={close} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('button', { name: 'Plus tard' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
  expect(screen.getByText(`2 / ${NAV_ITEMS.length + 1}`)).toBeInTheDocument();
  const visited = new Set<string>();
  for (let i = 0; i < 60 && screen.queryByText('Suivant'); i++) {
    visited.add(screen.getByRole('status').textContent!);
    fireEvent.click(screen.getByText('Suivant'));
  }
  expect(screen.getByText(`${NAV_ITEMS.length + 1} / ${NAV_ITEMS.length + 1}`)).toBeInTheDocument();
  visited.add(screen.getByRole('status').textContent!);
  expect(visited).toEqual(new Set(NAV_ITEMS.map((item) => item.to)));
  expect(screen.getByRole('status').textContent).toBe('/dashboard/contact');
  expect(screen.getByRole('button', { name: 'Terminer' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Créer un devis' }));
  expect(screen.getByRole('status')).toHaveTextContent('/dashboard/quotes?new=1');
  expect(close).toHaveBeenCalledOnce();
});

it('propose la visite complète depuis les réglages', () => {
  const close = vi.fn();
  render(
    <MemoryRouter initialEntries={['/dashboard/settings']}>
      <CurrentPage />
      <GuidedTour open onClose={close} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
  expect(screen.getByRole('status').textContent).toBe('/dashboard');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.getByRole('status').textContent).toBe('/dashboard/settings');
  expect(close).toHaveBeenCalledOnce();
});

it('revient à la page précédente puis restaure l’accueil à la fermeture', () => {
  const close = vi.fn();
  render(
    <MemoryRouter initialEntries={['/dashboard?source=test']}>
      <CurrentPage />
      <GuidedTour open onClose={close} />
    </MemoryRouter>,
  );
  const option = screen.getByRole('option', { name: 'Devis' }) as HTMLOptionElement;
  fireEvent.change(screen.getByRole('combobox'), { target: { value: option.value } });
  fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
  expect(screen.getByRole('status')).toHaveTextContent('/dashboard/quotes');
  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  expect(screen.getByRole('status')).toHaveTextContent('/dashboard/leads');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.getByRole('status')).toHaveTextContent('/dashboard?source=test');
  expect(close).toHaveBeenCalledOnce();
});
