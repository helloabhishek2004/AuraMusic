import './index.css';
import './components/GlassSurface.css';
import './components/MagicBento.css';
import { initGA } from './lib/analytics';

initGA();

async function mount() {
  const root = document.getElementById('root')!;
  const path = location.pathname.replace(/\.html$/, '');
  if (/^#\/?(privacy|terms)$/.test(location.hash)) {
    location.replace('/' + location.hash.replace(/^#\/?/, ''));
    return;
  }
  if (path === '/privacy' || path === '/terms') {
    const [{ createRoot }, { Legal }] = await Promise.all([import('react-dom/client'), import('./pages/Legal')]);
    createRoot(root).render(<Legal privacy={path === '/privacy'} />);
  } else if (path === '/download') {
    const [{ hydrateRoot, createRoot }, { Downloads }] = await Promise.all([import('react-dom/client'), import('./pages/Downloads')]);
    if (root.querySelector('main')) hydrateRoot(root, <Downloads />);
    else createRoot(root).render(<Downloads />);
  } else if (path === '/' || path === '/index') {
    const [{ hydrateRoot, createRoot }, { App }] = await Promise.all([import('react-dom/client'), import('./App')]);
    if (root.querySelector('main')) hydrateRoot(root, <App />);
    else createRoot(root).render(<App />);
  }
}

void mount();
