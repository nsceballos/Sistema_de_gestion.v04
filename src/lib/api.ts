const API_BASE = '/api';

// ── Token & session helpers ────────────────────────────────────────────────

export function getToken(): string | null {
  return localStorage.getItem('auth_token');
}

export function setToken(token: string): void {
  localStorage.setItem('auth_token', token);
}

export function removeToken(): void {
  localStorage.removeItem('auth_token');
}

export function getCurrentUser(): { id: string; email: string } | null {
  try {
    return JSON.parse(localStorage.getItem('auth_user') ?? 'null');
  } catch {
    return null;
  }
}

export function setCurrentUser(user: { id: string; email: string }): void {
  localStorage.setItem('auth_user', JSON.stringify(user));
}

export function removeCurrentUser(): void {
  localStorage.removeItem('auth_user');
}

// ── Generic fetch wrapper ──────────────────────────────────────────────────

export class ApiError extends Error {
  status: number;
  code?: string;
  body: Record<string, unknown>;

  constructor(message: string, status: number, body: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = typeof body.code === 'string' ? body.code : undefined;
    this.body = body;
  }
}

// Evento global que App escucha para volver al login cuando el token vence
export const AUTH_EXPIRED_EVENT = 'auth:expired';

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
  } catch {
    // fetch sólo falla así cuando no hay red o el servidor no responde ("Failed to fetch")
    throw new ApiError('No se pudo conectar con el servidor. Revisá tu conexión e intentá de nuevo.', 0);
  }

  if (!res.ok) {
    let body: Record<string, unknown> = {};
    try {
      body = await res.json();
    } catch {
      // ignore parse errors
    }
    const msg = typeof body.message === 'string' ? body.message : `Error ${res.status}`;

    if (res.status === 401 && token && !endpoint.startsWith('/auth/')) {
      removeToken();
      removeCurrentUser();
      window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    }
    throw new ApiError(msg, res.status, body);
  }

  return res.json() as Promise<T>;
}

// ── Auth API ───────────────────────────────────────────────────────────────

export const authApi = {
  async login(email: string, password: string) {
    const data = await request<{ token: string; user: { id: string; email: string } }>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) }
    );
    setToken(data.token);
    setCurrentUser(data.user);
    return data;
  },

  async register(email: string, password: string) {
    const data = await request<{ token: string; user: { id: string; email: string } }>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify({ email, password }) }
    );
    setToken(data.token);
    setCurrentUser(data.user);
    return data;
  },

  signOut() {
    removeToken();
    removeCurrentUser();
  },

  getSession(): { token: string; user: { id: string; email: string } } | null {
    const token = getToken();
    const user = getCurrentUser();
    return token && user ? { token, user } : null;
  },
};

/** Fila tal como estaba en la planilla: se manda de vuelta para deshacer la eliminación */
export type DeletedRow = Record<string, string | number | boolean>;

interface DeleteResponse {
  message: string;
  row: DeletedRow;
}

// ── Guests API ─────────────────────────────────────────────────────────────

export type ReservationSource = '' | 'Directo' | 'Booking' | 'Airbnb';

export interface Guest {
  id: string;
  guest_name: string;
  source: ReservationSource;
  /** ARS por USD usado al calcular los montos en USD (0 = desconocido) */
  exchange_rate: number;
  check_in_date: string;
  check_out_date: string;
  num_guests: number;
  num_nights: number;
  phone_number: string;
  total_amount_usd: number;
  total_amount_ars: number;
  deposit_usd: number;
  deposit_ars: number;
  balance_usd: number;
  balance_ars: number;
  cabin_number: number;
  comments: string;
  created_at: string;
  updated_at: string;
}

export type GuestPayload = Omit<Guest, 'id' | 'created_at' | 'updated_at' | 'balance_usd' | 'balance_ars'> & {
  /** Guardar aunque se superponga con otra reserva de la misma cabaña */
  allow_overlap?: boolean;
};

/** Cuerpo de la respuesta 409 con code === 'OVERLAP' */
export interface OverlapConflict {
  id: string;
  guest_name: string;
  check_in_date: string;
  check_out_date: string;
  cabin_number: number;
}

export const guestsApi = {
  getAll: () => request<Guest[]>('/guests'),
  create: (data: GuestPayload) =>
    request<Guest>('/guests', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: GuestPayload) =>
    request<Guest>(`/guests/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<DeleteResponse>(`/guests/${id}`, { method: 'DELETE' }),
  restore: (row: DeletedRow) =>
    request<Guest>('/guests/restore', { method: 'POST', body: JSON.stringify({ row }) }),
};

// ── Expenses API ───────────────────────────────────────────────────────────

export interface Expense {
  id: string;
  expense_date: string;
  category: string;
  amount_usd: number;
  amount_ars: number;
  /** ARS por USD usado al calcular amount_usd (0 = desconocido) */
  exchange_rate: number;
  description: string;
  created_at: string;
}

export type ExpensePayload = Omit<Expense, 'id' | 'created_at'>;

export const expensesApi = {
  getAll: () => request<Expense[]>('/expenses'),
  create: (data: ExpensePayload) =>
    request<Expense>('/expenses', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: ExpensePayload) =>
    request<Expense>(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<DeleteResponse>(`/expenses/${id}`, { method: 'DELETE' }),
  restore: (row: DeletedRow) =>
    request<Expense>('/expenses/restore', { method: 'POST', body: JSON.stringify({ row }) }),
};

// ── Receipts API ───────────────────────────────────────────────────────────

/** Datos del hospedaje que figuran en el recibo */
export interface ReceiptHolder {
  holder_name: string;
  holder_phone: string;
  holder_address: string;
}

export interface Receipt extends ReceiptHolder {
  id: string;
  /** Número correlativo; se muestra como "N° 0053" */
  number: number;
  /** YYYY-MM-DD */
  receipt_date: string;
  guest_name: string;
  amount_ars: number;
  concept: string;
  detail: string;
  /** Reserva de la que se completó el recibo ('' si se cargó a mano) */
  guest_id: string;
  created_at: string;
  updated_at: string;
}

export type ReceiptPayload = Omit<Receipt, 'id' | 'number' | 'created_at' | 'updated_at'> & {
  /** Si se omite, el servidor asigna el próximo número libre */
  number?: number;
};

export interface NextReceiptInfo {
  /** Próximo número a emitir */
  number: number;
  /** Datos del hospedaje del último recibo emitido, para precargar el formulario ('' si no hay) */
  holder: ReceiptHolder;
}

export const receiptsApi = {
  getAll: () => request<Receipt[]>('/receipts'),
  getNext: () => request<NextReceiptInfo>('/receipts/next'),
  create: (data: ReceiptPayload) =>
    request<Receipt>('/receipts', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: ReceiptPayload) =>
    request<Receipt>(`/receipts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<DeleteResponse>(`/receipts/${id}`, { method: 'DELETE' }),
  restore: (row: DeletedRow) =>
    request<Receipt>('/receipts/restore', { method: 'POST', body: JSON.stringify({ row }) }),
};
