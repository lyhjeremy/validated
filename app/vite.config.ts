import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
export default defineConfig({ base: '/validated/', plugins: [react()], server: { proxy: { '/api': 'http://localhost:8787' } }, preview: { proxy: { '/api': 'http://localhost:8787' } } });
