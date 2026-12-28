export default function Spinner() {
  return (
    <div role="status" aria-label="Cargando" className="flex min-h-[300px] items-center justify-center">
      <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-indigo-600" />
    </div>
  );
}
