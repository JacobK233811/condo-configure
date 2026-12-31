import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import ProApp from './ProApp';
import { PRO } from './lib/edition';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {PRO ? <ProApp /> : <App />}
  </StrictMode>,
);
