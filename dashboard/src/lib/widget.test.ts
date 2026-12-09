import { describe, expect, it } from 'vitest';
import { DEFAULT_WIDGET_URL, widgetScriptUrl } from './widget';

describe('widgetScriptUrl', () => {
  it('déduit cdn.<domaine> de api.<domaine>', () => {
    expect(widgetScriptUrl('https://api.mon-artisan.fr')).toBe(
      'https://cdn.mon-artisan.fr/embed.js',
    );
  });

  it('privilégie la valeur configurée', () => {
    expect(
      widgetScriptUrl('https://api.mon-artisan.fr', 'https://static.exemple.fr/embed.js'),
    ).toBe('https://static.exemple.fr/embed.js');
  });

  it('se replie sur la valeur par défaut sans sous-domaine api', () => {
    expect(widgetScriptUrl('http://localhost:8000')).toBe(DEFAULT_WIDGET_URL);
    expect(widgetScriptUrl('')).toBe(DEFAULT_WIDGET_URL);
  });
});
