import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  if (mode !== 'pro') return { base: './', plugins: [react()] };
  const env = loadEnv(mode, '.', 'VITE_');
  const missing = ['VITE_API_URL', 'VITE_COGNITO_CLIENT_ID'].filter((k) => !env[k]);
  // A Pro build without a server would have no sign-in and quietly behave like neither app.
  if (missing.length) throw new Error(`Pro build needs ${missing.join(' and ')}. See server/README.md.`);
  return { base: './', plugins: [react()], define: { 'import.meta.env.VITE_EDITION': JSON.stringify('pro') } };
});
