import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { GuidedTour, type TourStep } from './GuidedTour';

const steps: TourStep[] = [
  { title: 'Bienvenue', body: 'Intro' },
  { target: 'absent', title: 'Devis', body: 'Cible introuvable : bulle centrée' },
];

describe('GuidedTour', () => {
  it('avance, recule et se termine', async () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <GuidedTour open onClose={onClose} steps={steps} />
      </MemoryRouter>,
    );
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: 'Passer la visite' }));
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
