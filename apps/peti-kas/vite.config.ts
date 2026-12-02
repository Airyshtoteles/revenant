import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Fixed port: Peti Kas always serves at http://localhost:5173 (Requirement 10.3).
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // public/manifest.webmanifest stays the manifest; index.html already links it.
      manifest: false,
      workbox: {
        // Everything the app loads: scripts, styles, the page, icons, the manifest, and the woff2 fonts.
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest,woff2}'],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { port: 5173, strictPort: true },
});
