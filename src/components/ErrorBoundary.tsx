import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

/** Si una pantalla falla, muestra un aviso con "Recargar" en lugar de dejar toda la app en blanco */
export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error en la pantalla:', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center">
        <p className="font-semibold text-amber-900">No se pudo mostrar esta parte</p>
        <p className="mt-1 text-sm text-amber-800">
          Puede haber una versión nueva de la app. Recargá la página; los datos guardados están a salvo.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-md bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800"
        >
          Recargar
        </button>
      </div>
    );
  }
}
