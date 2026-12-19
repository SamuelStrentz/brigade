import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

// base relative : fonctionne sur GitHub Pages quel que soit le nom du dépôt
export default defineConfig({
  plugins: [react()],
  base: './',
  define: { __VERSION__: JSON.stringify(pkg.version) },
});
