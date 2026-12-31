import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'tasks' }
  | { name: 'new' }
  | { name: 'task'; id: string }
  | { name: 'rules'; id?: string }
  | { name: 'guide' }
  | { name: 'settings' };

export function parseRoute(hash: string): Route {
  const clean = (hash || '').replace(/^#\/?/, '').split('?')[0];
  const parts = clean.split('/').filter(Boolean);
  if (parts.length === 0) return { name: 'home' };
  if (parts[0] === 'tasks' && parts.length === 1) return { name: 'tasks' };
  if (parts[0] === 'tasks' && parts[1]) return { name: 'task', id: decodeURIComponent(parts[1]) };
  if (parts[0] === 'new') return { name: 'new' };
  if (parts[0] === 'guide') return { name: 'guide' };
  if (parts[0] === 'rules') return { name: 'rules', id: parts[1] ? decodeURIComponent(parts[1]) : undefined };
  if (parts[0] === 'settings') return { name: 'settings' };
  return { name: 'home' };
}

export function navigate(path: string): void {
  const target = `#${path.startsWith('/') ? path : `/${path}`}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
