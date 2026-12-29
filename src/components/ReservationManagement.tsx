import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileDown, Plus, RefreshCcwDot } from 'lucide-react';
import { ApiError, guestsApi, type Guest, type GuestPayload } from '../lib/api';
import { useData } from '../lib/dataContext';
import { confirmDiscard } from '../lib/drafts';
import { errorMessage } from '../lib/format';
import { freeCabins, getReservationStatus, isPastOrCancelled, matchesSearch, sortForList, todayISO } from '../lib/reservations';
import { useToast } from '../lib/toastContext';
import ChannelSettings from './channels/ChannelSettings';
import ErrorBoundary from './ErrorBoundary';
import LoadError from './LoadError';
import Spinner from './Spinner';
import ExportPanel from './reservations/ExportPanel';
import ListToolbar from './reservations/ListToolbar';
import ReservationCards from './reservations/ReservationCards';
import ReservationForm, { type ReservationPrefill } from './reservations/ReservationForm';
import ReservationTable from './reservations/ReservationTable';
import { EXPORT_TITLES, type ReservationFilter } from './reservations/statusStyles';
import { useCancelReservation } from './reservations/useCancelReservation';
import { useDeleteReservation } from './reservations/useDeleteReservation';

const ReservationCalendar = lazy(() => import('./ReservationCalendar'));

/** Finalizadas que se ven de entrada: pocas debajo de las próximas, más si se filtra por ellas */
const PAST_IN_ALL = 5;
const PAST_PAGE = 20;

/** Pedido de abrir el formulario desde otra pantalla: editar una reserva, o una nueva con datos ya elegidos */
export interface ReservationRequest {
  guest: Guest | null;
  prefill: ReservationPrefill | null;
}

interface Props {
  /** Abre la pantalla de recibos con esta reserva elegida */
  onCreateReceipt: (guest: Guest) => void;
  /** Abre la ficha de una reserva */
  onOpenDetail: (guest: Guest) => void;
  formRequest: ReservationRequest | null;
  onFormRequestConsumed: () => void;
}

export default function ReservationManagement({
  onCreateReceipt,
  onOpenDetail,
  formRequest,
  onFormRequestConsumed,
}: Props) {
  const { items: guests, loaded, error, load, upsert } = useData().guests;
  const toast = useToast();
  const handleDelete = useDeleteReservation();
  const { reactivate } = useCancelReservation();

  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingGuest, setEditingGuest] = useState<Guest | null>(null);
  const [prefill, setPrefill] = useState<ReservationPrefill | null>(null);
  /** Cambia cada vez que se abre el formulario (nueva / editar): lo remonta con valores limpios y dispara el scroll */
  const [formKey, setFormKey] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [calendarView, setCalendarView] = useState<'list' | 'calendar'>('list');
  const [filter, setFilter] = useState<ReservationFilter>('all');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const [showChannels, setShowChannels] = useState(false);
  const [morePast, setMorePast] = useState(0);
  const topRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const today = todayISO();

  // Al abrir el formulario (nueva o editar) se lleva la vista hasta él; scroll-mt deja lugar al header fijo
  useEffect(() => {
    if (showForm) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [showForm, formKey]);

  const matching = useMemo(
    () => sortForList(guests, today).filter((guest) => matchesSearch(guest, search)),
    [guests, today, search],
  );

  const counts = useMemo(() => {
    const result: Record<ReservationFilter, number> = { all: matching.length, upcoming: 0, ongoing: 0, past: 0, cancelled: 0 };
    for (const guest of matching) result[getReservationStatus(guest, today)] += 1;
    return result;
  }, [matching, today]);

  // Las finalizadas (y las canceladas, en "Todas") se muestran de a poco, salvo que se esté buscando algo
  const pastLimit = search.trim() ? Infinity : (filter === 'past' ? PAST_PAGE : PAST_IN_ALL) + morePast;
  const pastCount = filter === 'all' ? counts.past + counts.cancelled : filter === 'past' ? counts.past : 0;
  const hiddenPast = Math.max(0, pastCount - pastLimit);
  const visibleGuests = useMemo(() => {
    let past = 0;
    return matching.filter((guest) => {
      const status = getReservationStatus(guest, today);
      if (filter !== 'all' && status !== filter) return false;
      return filter === 'cancelled' || !isPastOrCancelled(status) || past++ < pastLimit;
    });
  }, [matching, filter, today, pastLimit]);

  /** Todas las del filtro, también las que la lista esconde. Las canceladas sólo si se filtra por ellas: el PDF no muestra el estado */
  const exportGuests = useMemo(
    () =>
      matching.filter((guest) => {
        const status = getReservationStatus(guest, today);
        return filter === 'all' ? status !== 'cancelled' : status === filter;
      }),
    [matching, filter, today],
  );

  const openForm = useCallback((guest: Guest | null, initial: ReservationPrefill | null = null) => {
    if (!confirmDiscard('reservation')) return;
    setEditingGuest(guest);
    setPrefill(initial);
    setFormError(null);
    setShowForm(true);
    setFormKey((key) => key + 1);
  }, []);

  const closeForm = useCallback(() => {
    setShowForm(false);
    setEditingGuest(null);
    setPrefill(null);
    setFormError(null);
  }, []);

  useEffect(() => {
    if (!formRequest) return;
    onFormRequestConsumed();
    openForm(formRequest.guest, formRequest.prefill);
  }, [formRequest, onFormRequestConsumed, openForm]);

  // Si se elimina la reserva que se está editando, el formulario ya no tiene sentido
  const editingGone = editingGuest !== null && loaded && !guests.some((guest) => guest.id === editingGuest.id);
  useEffect(() => {
    if (editingGone) closeForm();
  }, [editingGone, closeForm]);

  const handleSave = async (payload: GuestPayload) => {
    setSaving(true);
    setFormError(null);
    const send = (data: GuestPayload) =>
      editingGuest ? guestsApi.update(editingGuest.id, data) : guestsApi.create(data);

    try {
      let saved: Guest;
      try {
        saved = await send(payload);
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== 'OVERLAP') throw err;
        // Superposición con otra reserva de la cabaña: el usuario decide si guarda igual
        if (!window.confirm(`${err.message}\n\n¿Guardar de todos modos?`)) return;
        saved = await send({ ...payload, allow_overlap: true });
      }

      upsert(saved);
      toast(editingGuest ? 'Reserva actualizada' : 'Reserva registrada');
      closeForm();
      topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      setFormError(errorMessage(err, 'Error al procesar la reserva. Por favor intente nuevamente.'));
      // La reserva pudo haberse guardado aunque la respuesta no llegó: la lista muestra el estado real
      void load();
    } finally {
      setSaving(false);
    }
  };

  const handleDayClick = (date: string) => {
    const [cabin] = freeCabins(guests, date);
    if (cabin === undefined) {
      toast('Esa noche las dos cabañas están ocupadas', { kind: 'info' });
      return;
    }
    openForm(null, { checkIn: date, cabin });
  };

  if (!loaded && !error) return <Spinner />;

  const listProps = {
    guests: visibleGuests,
    today,
    onEdit: openForm,
    onDelete: (guest: Guest) => void handleDelete(guest),
    onCreateReceipt,
    onReactivate: (guest: Guest) => void reactivate(guest),
    onCollect: onOpenDetail,
  };

  return (
    <div ref={topRef} className="scroll-mt-20 rounded-lg bg-white p-4 shadow sm:p-6">
      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Reservas</h2>
        <div className="flex w-full gap-2 sm:w-auto sm:gap-4">
          <button
            type="button"
            onClick={() => openForm(null)}
            className="flex flex-1 items-center justify-center whitespace-nowrap rounded-md bg-indigo-600 px-2 py-2 text-sm text-white min-[360px]:px-3 min-[360px]:text-base hover:bg-indigo-700 sm:flex-none sm:px-4"
          >
            <Plus className="mr-1.5 h-5 w-5 sm:mr-2" />
            Nueva reserva
          </button>
          <button
            type="button"
            onClick={() => setCalendarView((view) => (view === 'list' ? 'calendar' : 'list'))}
            className="flex-1 whitespace-nowrap rounded-md bg-gray-100 px-2 py-2 text-sm text-gray-700 min-[360px]:px-3 min-[360px]:text-base hover:bg-gray-200 sm:flex-none sm:px-4"
          >
            {calendarView === 'list' ? 'Ver calendario' : 'Ver lista'}
          </button>
        </div>
      </div>

      {showForm && (
        <div ref={formRef} className="scroll-mt-20">
          <ReservationForm
            key={formKey}
            editing={editingGuest}
            prefill={prefill}
            guests={guests}
            saving={saving}
            error={formError}
            onSubmit={handleSave}
            onCancel={() => confirmDiscard('reservation') && closeForm()}
          />
        </div>
      )}

      {showChannels ? (
        <ChannelSettings onClose={() => setShowChannels(false)} />
      ) : (
        <button
          type="button"
          onClick={() => setShowChannels(true)}
          className="mb-4 inline-flex w-full items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 sm:w-auto"
        >
          <RefreshCcwDot className="h-4 w-4" aria-hidden="true" />
          Conectar Booking y Airbnb
        </button>
      )}

      {calendarView === 'calendar' ? (
        <ErrorBoundary>
          <Suspense fallback={<Spinner />}>
            <ReservationCalendar guests={guests} onSelect={onOpenDetail} onDayClick={handleDayClick} onAdd={(initial) => openForm(null, initial)} />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <>
          <ListToolbar
            filter={filter}
            onFilterChange={(next) => {
              setFilter(next);
              setMorePast(0);
            }}
            counts={counts}
            search={search}
            onSearchChange={setSearch}
          />
          {exporting ? (
            <ExportPanel guests={exportGuests} title={EXPORT_TITLES[filter]} onClose={() => setExporting(false)} />
          ) : (
            exportGuests.length > 0 && (
              <button
                type="button"
                onClick={() => setExporting(true)}
                className="mb-4 inline-flex w-full items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 sm:w-auto"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                Exportar PDF
              </button>
            )
          )}
          {visibleGuests.length === 0 && hiddenPast === 0 ? (
            <p className="py-8 text-center text-gray-500">
              {search.trim()
                ? `Ninguna reserva coincide con “${search.trim()}”`
                : guests.length === 0
                  ? 'No hay reservas registradas'
                  : 'No hay reservas en esta categoría'}
            </p>
          ) : (
            <>
              <ReservationTable {...listProps} />
              <ReservationCards {...listProps} />
              {hiddenPast > 0 && (
                <button
                  type="button"
                  onClick={() => setMorePast((more) => more + PAST_PAGE)}
                  className="mt-4 w-full rounded-md bg-gray-100 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-200"
                >
                  Ver más finalizadas ({hiddenPast})
                </button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
