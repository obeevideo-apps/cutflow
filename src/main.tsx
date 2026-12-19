import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import { CloudErrorBoundary } from './components/CloudErrorBoundary';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW() {
      // Service worker active for desktop, tablet, and mobile installation
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <CloudErrorBoundary>
    <App />
  </CloudErrorBoundary>
);
