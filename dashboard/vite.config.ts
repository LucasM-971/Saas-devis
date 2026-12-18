/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import path from 'node:path';

// Config Vite : React + Tailwind v4 + alias @ + Vitest (jsdom)
export default defineConfig(({ command, mode }) => {
  // Build de production : l'URL de l'API doit être explicite (https://api.<domaine>,
  // cf. Caddyfile). Sans elle, le dashboard appellerait une API absente.
  if (
    command === 'build' &&
    mode === 'production' &&
    !loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL
  ) {
    throw new Error(
      'VITE_API_URL manquant pour le build de production. Exemple : VITE_API_URL=https://api.votre-domaine.fr npm run build',
    );
  }
  return {
    build: { sourcemap: process.env.VITE_SENTRY_RELEASE ? 'hidden' : false },
    plugins: [
      react(),
      tailwindcss(),
      // En dernier. Sans SENTRY_AUTH_TOKEN (dev, CI sans secret) : n'envoie rien.
      // Avec : source maps cachées, envoyées à Sentry puis retirées de dist/.
      sentryVitePlugin({
        org: 's-ah',
        project: 'quotra-frontend',
        authToken: process.env.SENTRY_AUTH_TOKEN,
        release: { name: process.env.VITE_SENTRY_RELEASE },
        telemetry: false,
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      // Le calculateur de surfaces est partagé avec le widget embarqué.
      fs: { allow: [__dirname, path.resolve(__dirname, "../widget/src")] },
      // PORT est injecté par les previews (agents) ; 5173 sinon.
      port: Number(process.env.PORT) || 5173,
      // Domaines OrbStack (*.orb.local)
      allowedHosts: ['.orb.local'],
      // Proxy /api vers le backend (même origine)
      proxy: {
        '/api': { target: process.env.API_PROXY_TARGET || 'http://localhost:8000', changeOrigin: false },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      css: true,
    },
  };
});
