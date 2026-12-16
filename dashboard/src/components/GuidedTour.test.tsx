import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { X } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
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

it('propose la visite et permet de créer un devis à la fin', () => {
  const close = vi.fn();
  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <GuidedTour open onClose={close} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('button', { name: 'Plus tard' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
  for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole('button', { name: 'Suivant' }));
  expect(screen.getByRole('button', { name: 'Terminer' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Créer un devis' }));
  expect(close).toHaveBeenCalledOnce();
});

it('adapte la visite à la page sans quitter les réglages', () => {
  const close = vi.fn();
  render(
    <MemoryRouter initialEntries={['/dashboard/settings']}>
      <GuidedTour open onClose={close} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Suivant' }));
  expect(screen.getByRole('heading', { name: 'Choisissez vos alertes' })).toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
});
