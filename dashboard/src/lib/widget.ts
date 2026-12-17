// URL du script du widget à coller sur le site de l'artisan.
// Convention du Caddyfile : API sur api.<domaine>, widget sur cdn.<domaine>/embed.js.
// VITE_WIDGET_URL l'impose (autre hébergement, développement).
export const DEFAULT_WIDGET_URL = 'https://cdn.quottra.fr/embed.js';

export function widgetScriptUrl(apiBase: string, configured?: string): string {
  if (configured) return configured;
  try {
    const url = new URL(apiBase);
    if (url.hostname.startsWith('api.')) {
      return `${url.protocol}//cdn.${url.host.slice('api.'.length)}/embed.js`;
    }
  } catch {
    // URL relative ou invalide : valeur par défaut.
  }
  return DEFAULT_WIDGET_URL;
}
