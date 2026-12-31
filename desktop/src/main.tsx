import { getCurrentWindow } from '@tauri-apps/api/window';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './styles.css';

// Each window reads only its own part.
const mini = getCurrentWindow().label === 'mini';
const Window = lazy(() => (mini ? import('./Mini').then((m) => ({ default: m.Mini })) : import('./App').then((m) => ({ default: m.App }))));
if (mini) document.documentElement.dataset.mini = '';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense><Window /></Suspense>
  </StrictMode>,
);

// With less motion one window doesn't turn into the other, so it fades in instead.
document.addEventListener('visibilitychange', () => {
  const root = document.getElementById('root')!;
  const still = root.querySelector('[data-still]') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.hidden && still) root.animate([{ opacity: 0 }, { opacity: 1 }], 120);
});
