import { useCallback, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { ToastContext, type ToastOptions } from '../lib/toastContext';

interface Toast extends ToastOptions {
  id: number;
  message: string;
}

const MAX_VISIBLE = 2;

const STYLES = {
  success: 'bg-gray-900 text-white',
  info: 'bg-gray-900 text-white',
  error: 'bg-red-700 text-white',
} as const;

/** Avisos fijos en la parte de abajo: se ven sin importar en qué lugar de la lista esté el usuario */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((prev) => prev.filter((toast) => toast.id !== id)), []);

  const show = useCallback(
    (message: string, options: ToastOptions = {}) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev, { id, message, ...options }].slice(-MAX_VISIBLE));
      setTimeout(() => dismiss(id), options.action || options.kind === 'error' ? 10_000 : 4_000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6"
      >
        {toasts.map(({ id, message, kind = 'success', action }) => (
          <div
            key={id}
            role={kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-lg px-4 py-3 text-sm shadow-lg ${STYLES[kind]}`}
          >
            <span className="min-w-0 flex-1 break-words">{message}</span>
            {action && (
              <button
                type="button"
                onClick={() => {
                  dismiss(id);
                  action.onClick();
                }}
                className="shrink-0 rounded px-2 py-1 font-semibold text-indigo-200 underline underline-offset-2 hover:text-white"
              >
                {action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismiss(id)}
              aria-label="Cerrar aviso"
              className="-mr-1 shrink-0 rounded p-1 text-white/70 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
