import { Search, X } from 'lucide-react';
import { FILTER_OPTIONS, LEGEND_ITEMS, STATUS_STYLES, type ReservationFilter } from './statusStyles';

interface Props {
  filter: ReservationFilter;
  onFilterChange: (filter: ReservationFilter) => void;
  /** Cantidades por estado, entre las reservas que coinciden con la búsqueda */
  counts: Record<ReservationFilter, number>;
  search: string;
  onSearchChange: (search: string) => void;
}

/** Buscador, filtros por estado (con cantidades) y leyenda de colores del listado */
export default function ListToolbar({ filter, onFilterChange, counts, search, onSearchChange }: Props) {
  return (
    <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
      <div className="relative lg:w-72">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
        <input
          type="text"
          inputMode="search"
          autoComplete="off"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Buscar por nombre o teléfono"
          aria-label="Buscar reservas"
          className="block w-full rounded-md border-gray-300 pl-9 pr-10 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label="Borrar la búsqueda"
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-gray-500 hover:text-gray-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        role="group"
        aria-label="Filtrar reservas por estado"
        className="grid grid-cols-2 gap-1 self-stretch rounded-lg bg-gray-100 p-1 min-[480px]:inline-flex min-[480px]:self-start"
      >
        {FILTER_OPTIONS.filter(({ value }) => value !== 'cancelled' || counts.cancelled > 0 || filter === value).map(({ value, label }) => {
          const active = filter === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={() => onFilterChange(value)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                active ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-600 hover:bg-white/60 hover:text-gray-900'
              }`}
            >
              {label}
              <span
                className={`rounded-full px-1.5 text-xs tabular-nums ${
                  active ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-200 text-gray-600'
                }`}
              >
                {counts[value]}
              </span>
            </button>
          );
        })}
      </div>

      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600 lg:ml-auto" aria-label="Leyenda de colores">
        {LEGEND_ITEMS.map(({ status, label }) => (
          <li key={status} className="inline-flex items-center gap-1.5">
            <span className={`h-3 w-3 rounded-sm border ${STATUS_STYLES[status].swatch}`} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
