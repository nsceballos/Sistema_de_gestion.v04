import { useCallback, useEffect, useState } from 'react';
import { Calendar, DollarSign, Home, LayoutDashboard, LogOut, Receipt, RefreshCw } from 'lucide-react';
import ExpenseTracking from './components/ExpenseTracking';
import Dashboard from './components/Dashboard';
import ErrorBoundary from './components/ErrorBoundary';
import ReservationManagement, { type ReservationRequest } from './components/ReservationManagement';
import type { ReservationPrefill } from './components/reservations/ReservationForm';
import ReservationDialog from './components/reservations/ReservationDialog';
import ReceiptManagement, { type ReceiptRequest } from './components/ReceiptManagement';
import { ToastProvider } from './components/ToastProvider';
import Auth from './components/Auth';
import { authApi, AUTH_EXPIRED_EVENT, type Guest, type Payment } from './lib/api';
import { useData } from './lib/dataContext';
import { DataProvider } from './lib/DataProvider';
import { hasDraft, useWarnBeforeUnload } from './lib/drafts';
import { useTab, type Tab } from './lib/navigation';
import { useToast } from './lib/toastContext';

type Session = { token: string; user: { id: string; email: string } };

const NAVIGATION: { name: string; icon: typeof Home; tab: Tab }[] = [
  { name: 'Panel', icon: LayoutDashboard, tab: 'dashboard' },
  { name: 'Reservas', icon: Calendar, tab: 'reservations' },
  { name: 'Gastos', icon: DollarSign, tab: 'expenses' },
  { name: 'Recibos', icon: Receipt, tab: 'receipts' },
];

function App() {
  const [session, setSession] = useState<Session | null>(() => authApi.getSession());
  /** La sesión venció con la app abierta: las pantallas quedan ocultas para no perder lo que se estaba cargando */
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    // El cliente de la API avisa cuando el servidor rechaza el token (vencido o inválido)
    const onExpired = () => {
      setSession(null);
      setExpired(true);
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  const handleAuthSuccess = (newSession: Session) => {
    setExpired(false);
    setSession(newSession);
  };

  const handleSignOut = () => {
    if (hasDraft() && !window.confirm('Hay datos sin guardar. ¿Cerrar la sesión y descartarlos?')) return;
    authApi.signOut();
    setSession(null);
  };

  return (
    <ToastProvider>
      {!session && <Auth onAuthSuccess={handleAuthSuccess} sessionExpired={expired} />}
      {(session || expired) && (
        <div hidden={!session}>
          <Workspace session={session} onSignOut={handleSignOut} />
        </div>
      )}
    </ToastProvider>
  );
}

interface WorkspaceProps {
  session: Session | null;
  onSignOut: () => void;
}

function Workspace({ session, onSignOut }: WorkspaceProps) {
  const [tab, go] = useTab();
  /** Pestañas ya abiertas: quedan montadas (ocultas) para conservar borradores, filtros y períodos elegidos */
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set([tab]));
  if (!visited.has(tab)) setVisited(new Set([...visited, tab]));

  return (
    <DataProvider token={session?.token ?? null} withReceipts={visited.has('receipts')}>
      <Screens tab={tab} go={go} visited={visited} email={session?.user.email ?? ''} onSignOut={onSignOut} />
    </DataProvider>
  );
}

interface ScreensProps {
  tab: Tab;
  go: (tab: Tab) => void;
  visited: Set<Tab>;
  email: string;
  onSignOut: () => void;
}

function Screens({ tab, go, visited, email, onSignOut }: ScreensProps) {
  const { guests, refreshing, refresh } = useData();
  const toast = useToast();
  /** Reserva o cobro desde el que se pidió "Generar recibo"; la pantalla de recibos la usa una sola vez */
  const [receiptRequest, setReceiptRequest] = useState<ReceiptRequest | null>(null);
  const [formRequest, setFormRequest] = useState<ReservationRequest | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  useWarnBeforeUnload();

  const createReceipt = useCallback(
    (guest: Guest, payment?: Payment) => {
      setReceiptRequest({ guest, payment: payment ?? null });
      go('receipts');
    },
    [go],
  );
  const editReservation = useCallback(
    (guest: Guest) => {
      setFormRequest({ guest, prefill: null });
      go('reservations');
    },
    [go],
  );
  const addReservation = useCallback(
    (prefill: ReservationPrefill) => {
      setFormRequest({ guest: null, prefill });
      go('reservations');
    },
    [go],
  );
  const openDetail = useCallback((guest: Guest) => setDetailId(guest.id), []);
  const closeDetail = useCallback(() => setDetailId(null), []);
  const clearReceiptRequest = useCallback(() => setReceiptRequest(null), []);
  const clearFormRequest = useCallback(() => setFormRequest(null), []);

  const detail = detailId === null ? null : guests.items.find((guest) => guest.id === detailId) ?? null;

  const handleRefresh = async () => {
    if (await refresh()) toast('Datos actualizados');
    else toast('No se pudieron actualizar los datos', { kind: 'error' });
  };

  const screens: Record<Tab, JSX.Element> = {
    dashboard: <Dashboard onOpenReservation={openDetail} onCreateReceipt={createReceipt} onAddReservation={addReservation} />,
    reservations: (
      <ReservationManagement
        onCreateReceipt={createReceipt}
        onOpenDetail={openDetail}
        formRequest={formRequest}
        onFormRequestConsumed={clearFormRequest}
      />
    ),
    expenses: <ExpenseTracking />,
    receipts: <ReceiptManagement request={receiptRequest} onRequestConsumed={clearReceiptRequest} />,
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <nav className="bg-white shadow-sm sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex justify-between items-center h-14 sm:h-16">
            {/* Logo */}
            <div className="flex items-center">
              <Home className="h-6 w-6 sm:h-8 sm:w-8 text-indigo-600" />
              <span className="ml-2 text-base sm:text-xl font-bold text-gray-900 whitespace-nowrap">Gestión Encantos</span>
            </div>

            {/* Desktop navigation */}
            <div className="hidden md:flex md:space-x-8">
              {NAVIGATION.map((item) => (
                <button
                  key={item.tab}
                  onClick={() => go(item.tab)}
                  aria-current={tab === item.tab ? 'page' : undefined}
                  className={`${
                    tab === item.tab
                      ? 'border-indigo-500 text-gray-900'
                      : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'
                  } inline-flex items-center px-1 border-b-2 text-sm font-medium h-16`}
                >
                  <item.icon className="h-4 w-4 mr-2" />
                  {item.name}
                </button>
              ))}
            </div>

            {/* Right side */}
            <div className="flex items-center gap-3">
              <span className="hidden lg:block text-sm text-gray-500 truncate max-w-[180px]">
                {email}
              </span>
              <button
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                title="Actualizar datos"
                aria-label="Actualizar datos"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100 disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
              <button
                onClick={onSignOut}
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
                className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium whitespace-nowrap rounded-md text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 transition-colors"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Cerrar sesión</span>
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Main content — extra bottom padding on mobile for the tab bar */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 pb-24 md:pb-8">
        {NAVIGATION.filter((item) => visited.has(item.tab)).map((item) => (
          <div key={item.tab} hidden={item.tab !== tab}>
            <ErrorBoundary>{screens[item.tab]}</ErrorBoundary>
          </div>
        ))}
      </main>

      {/* Bottom tab bar — below md (with 4 tabs the top bar no longer fits under 768px) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-gray-200 z-40">
        <div className="grid grid-cols-4 h-16">
          {NAVIGATION.map((item) => (
            <button
              key={item.tab}
              onClick={() => go(item.tab)}
              aria-current={tab === item.tab ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
                tab === item.tab
                  ? 'text-indigo-600'
                  : 'text-gray-500 active:text-gray-700'
              }`}
            >
              <item.icon className={`h-6 w-6 ${tab === item.tab ? 'stroke-[2.5px]' : ''}`} />
              <span className="text-xs font-medium">{item.name}</span>
            </button>
          ))}
        </div>
      </nav>

      {detail && (
        <ReservationDialog
          key={detail.id}
          guest={detail}
          onClose={closeDetail}
          onEdit={editReservation}
          onCreateReceipt={createReceipt}
        />
      )}
    </div>
  );
}

export default App;
