import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    try {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* Service worker requires HTTPS/localhost; HTTP LAN still works via browser shortcut */
      });
    } catch {
      /* ignore insecure-context registration errors */
    }
  });
}
