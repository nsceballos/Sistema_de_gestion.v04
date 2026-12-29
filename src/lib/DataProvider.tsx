import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { calendarsApi, commissionsApi, expensesApi, guestsApi, receiptsApi, type ChannelCalendar, type Commission, type Expense, type Guest, type Receipt } from './api';
import { DataContext, type AppData, type Resource } from './dataContext';
import { errorMessage } from './format';

/** Al volver a la app se actualizan los datos si pasó más de este tiempo */
const STALE_MS = 60_000;

function useResource<T extends { id: string }>(
  fetchAll: () => Promise<T[]>,
  compare: (a: T, b: T) => number,
  fallbackError: string,
): Resource<T> & { loadedAt: { current: number } } {
  const [items, setItems] = useState<T[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inflight = useRef<Promise<boolean> | null>(null);
  /** Cambia con cada alta, edición o baja: una lista pedida antes de ese cambio ya no sirve */
  const version = useRef(0);
  const loadedAt = useRef(0);

  const load = useCallback((): Promise<boolean> => {
    if (inflight.current) return inflight.current;
    setLoading(true);
    const run = (async () => {
      try {
        let list: T[];
        let requested: number;
        do {
          requested = version.current;
          list = await fetchAll();
        } while (requested !== version.current);
        setItems([...list].sort(compare));
        setLoaded(true);
        setError(null);
        loadedAt.current = Date.now();
        return true;
      } catch (err) {
        setError(errorMessage(err, fallbackError));
        return false;
      } finally {
        inflight.current = null;
        setLoading(false);
      }
    })();
    inflight.current = run;
    return run;
  }, [fetchAll, compare, fallbackError]);

  const upsert = useCallback(
    (item: T) => {
      version.current += 1;
      setItems((prev) => [...prev.filter((other) => other.id !== item.id), item].sort(compare));
    },
    [compare],
  );

  const remove = useCallback((id: string) => {
    version.current += 1;
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  return useMemo(
    () => ({ items, loaded, loading, error, load, upsert, remove, loadedAt }),
    [items, loaded, loading, error, load, upsert, remove],
  );
}

const byCheckIn = (a: Guest, b: Guest) => b.check_in_date.localeCompare(a.check_in_date);
const byExpenseDate = (a: Expense, b: Expense) => b.expense_date.localeCompare(a.expense_date);
const bySource = (a: Commission, b: Commission) => a.id.localeCompare(b.id);
const byCalendar = (a: ChannelCalendar, b: ChannelCalendar) => b.source.localeCompare(a.source) || a.cabin_number - b.cabin_number;
const byNumber = (a: Receipt, b: Receipt) => b.number - a.number;

interface Props {
  /** Token de la sesión: al volver a iniciar sesión se piden los datos de nuevo */
  token: string | null;
  /** La pantalla de recibos ya se abrió alguna vez */
  withReceipts: boolean;
  children: ReactNode;
}

/** Datos de la planilla, compartidos por todas las pantallas: se piden una vez y no en cada cambio de pestaña */
export function DataProvider({ token, withReceipts, children }: Props) {
  const guests = useResource(guestsApi.getAll, byCheckIn, 'Error al cargar las reservas');
  const expenses = useResource(expensesApi.getAll, byExpenseDate, 'Error al cargar los gastos');
  const commissions = useResource(commissionsApi.getAll, bySource, 'Error al cargar las comisiones');
  const calendars = useResource(calendarsApi.getAll, byCalendar, 'Error al cargar los calendarios de Booking y Airbnb');
  const receipts = useResource(receiptsApi.getAll, byNumber, 'Error al cargar los recibos');

  const loadGuests = guests.load;
  const loadExpenses = expenses.load;
  const loadCommissions = commissions.load;
  const loadCalendars = calendars.load;
  const loadReceipts = receipts.load;

  const refresh = useCallback(async () => {
    const results = await Promise.all([loadGuests(), loadExpenses(), loadCommissions(), loadCalendars(), ...(withReceipts ? [loadReceipts()] : [])]);
    return results.every(Boolean);
  }, [loadGuests, loadExpenses, loadCommissions, loadCalendars, loadReceipts, withReceipts]);

  useEffect(() => {
    if (!token) return;
    void loadGuests();
    void loadExpenses();
    void loadCommissions();
    void loadCalendars();
  }, [token, loadGuests, loadExpenses, loadCommissions, loadCalendars]);

  useEffect(() => {
    if (token && withReceipts) void loadReceipts();
  }, [token, withReceipts, loadReceipts]);

  const guestsLoadedAt = guests.loadedAt;
  useEffect(() => {
    if (!token) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - guestsLoadedAt.current > STALE_MS) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [token, refresh, guestsLoadedAt]);

  const refreshing = guests.loading || expenses.loading || commissions.loading || calendars.loading || receipts.loading;
  const value = useMemo<AppData>(
    () => ({ guests, expenses, commissions, calendars, receipts, refreshing, refresh }),
    [guests, expenses, commissions, calendars, receipts, refreshing, refresh],
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}
