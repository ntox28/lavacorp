
import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const pathLower = (window.location.pathname || '/').toLowerCase();
  const isPublicTrackingRoute = pathLower === '/cek-order' || pathLower.startsWith('/cek-order/');
  if (!isPublicTrackingRoute) {
    registerSW({ immediate: true });
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
