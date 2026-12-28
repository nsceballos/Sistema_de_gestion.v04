interface Props {
  message: string;
  onRetry: () => void;
}

/** No se pudieron traer los datos de la planilla: qué pasó y un botón para volver a intentar */
export default function LoadError({ message, onRetry }: Props) {
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-4">
      <p className="text-sm text-red-700">{message}</p>
      <button type="button" onClick={onRetry} className="rounded-md bg-red-600 px-4 py-1.5 text-sm text-white hover:bg-red-700">
        Reintentar
      </button>
    </div>
  );
}
