import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export type Tab = 'dashboard' | 'reservations' | 'expenses' | 'receipts';

export const TAB_PATHS: Record<Tab, string> = {
  dashboard: '/',
  reservations: '/reservas',
  expenses: '/gastos',
  receipts: '/recibos',
};

const tabFromPath = (path: string): Tab => {
  const clean = path.replace(/\/+$/, '') || '/';
  return (Object.keys(TAB_PATHS) as Tab[]).find((tab) => TAB_PATHS[tab] === clean) ?? 'dashboard';
};

/**
 * Pestaña activa según la dirección del navegador: funcionan "Atrás", recargar y guardar una sección en
 * favoritos. Cada pestaña recuerda hasta dónde estaba desplazada.
 */
export function useTab(): [Tab, (tab: Tab) => void] {
  const [tab, setTab] = useState<Tab>(() => tabFromPath(window.location.pathname));
  const scroll = useRef<Partial<Record<Tab, number>>>({});
  const current = useRef(tab);

  const change = useCallback((next: Tab) => {
    scroll.current[current.current] = window.scrollY;
    current.current = next;
    setTab(next);
  }, []);

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    const onPopState = () => change(tabFromPath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [change]);

  useLayoutEffect(() => {
    window.scrollTo(0, scroll.current[tab] ?? 0);
  }, [tab]);

  const go = useCallback(
    (next: Tab) => {
      if (next === current.current) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      window.history.pushState(null, '', TAB_PATHS[next]);
      change(next);
    },
    [change],
  );

  return [tab, go];
}
