import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissToast, getToasts, subscribeToasts, toast } from './toast';

describe('toast', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    for (const t of getToasts()) dismissToast(t.id);
    vi.useRealTimers();
  });

  it('ajoute un toast et prévient les abonnés', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToasts(listener);
    toast.success('Devis créé', { description: 'DEV-001' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getToasts()).toMatchObject([
      { tone: 'success', title: 'Devis créé', description: 'DEV-001' },
    ]);
    unsubscribe();
  });

  it('disparaît après sa durée', () => {
    toast.info('Info', { duration: 1000 });
    expect(getToasts()).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(getToasts()).toHaveLength(0);
  });

  it('garde au plus 4 toasts, les plus récents', () => {
    for (let i = 1; i <= 6; i++) toast.error(`Erreur ${i}`);
    expect(getToasts().map((t) => t.title)).toEqual([
      'Erreur 3',
      'Erreur 4',
      'Erreur 5',
      'Erreur 6',
    ]);
  });

  it('se ferme à la demande', () => {
    const id = toast.success('OK');
    dismissToast(id);
    expect(getToasts()).toHaveLength(0);
  });
});
