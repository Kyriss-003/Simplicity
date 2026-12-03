import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

declare global {
  interface Window {
    __SIMPLICITY_OAUTH_POPUP_CALLBACK__?: boolean;
  }
}

if (!window.__SIMPLICITY_OAUTH_POPUP_CALLBACK__) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
