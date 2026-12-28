import { createContext, useContext } from 'react';

export interface ToastOptions {
  kind?: 'success' | 'error' | 'info';
  /** Botón del aviso, por ejemplo "Deshacer" */
  action?: { label: string; onClick: () => void };
}

export type ShowToast = (message: string, options?: ToastOptions) => void;

export const ToastContext = createContext<ShowToast>(() => {});

export const useToast = (): ShowToast => useContext(ToastContext);
