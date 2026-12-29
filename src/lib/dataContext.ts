import { createContext, useContext } from 'react';
import type { ChannelCalendar, Commission, Expense, Guest, Receipt } from './api';

export interface Resource<T> {
  items: T[];
  /** Ya se cargó al menos una vez */
  loaded: boolean;
  loading: boolean;
  error: string | null;
  load: () => Promise<boolean>;
  /** Agrega o reemplaza un registro (después de guardar, sin volver a pedir toda la lista) */
  upsert: (item: T) => void;
  remove: (id: string) => void;
}

export interface AppData {
  guests: Resource<Guest>;
  expenses: Resource<Expense>;
  /** Los canales que cobran comisión */
  commissions: Resource<Commission>;
  /** Calendarios de Booking y Airbnb, uno por canal y cabaña */
  calendars: Resource<ChannelCalendar>;
  /** Se piden recién al abrir la pantalla de recibos */
  receipts: Resource<Receipt>;
  refreshing: boolean;
  /** Vuelve a pedir todo; false si algo falló */
  refresh: () => Promise<boolean>;
}

export const DataContext = createContext<AppData | null>(null);

export function useData(): AppData {
  const data = useContext(DataContext);
  if (!data) throw new Error('useData se usa dentro de DataProvider');
  return data;
}
