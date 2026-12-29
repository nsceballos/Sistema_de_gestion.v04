import { useState, type FormEvent } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { calendarsApi, type ChannelCalendar, type ChannelSource } from '../../lib/api';
import { useData } from '../../lib/dataContext';
import { errorMessage } from '../../lib/format';
import { useToast } from '../../lib/toastContext';
import LoadError from '../LoadError';
import Spinner from '../Spinner';

const CHANNELS: { source: ChannelSource; where: string }[] = [
  {
    source: 'Booking',
    where: 'En la extranet de Booking: Tarifas y disponibilidad → Sincronizar calendarios. Ahí se exporta el calendario y se importa el de otra página.',
  },
  {
    source: 'Airbnb',
    where: 'En Airbnb: Calendario → elegí el anuncio → Disponibilidad → Conectar con otro sitio web. Ahí aparece el enlace de Airbnb y el lugar para pegar el de otra página.',
  },
];

/** Enlaces de calendario de cada canal y cabaña, en los dos sentidos */
export default function ChannelSettings({ onClose }: { onClose: () => void }) {
  const { items: calendars, loaded, error, load } = useData().calendars;

  return (
    <section aria-label="Conectar Booking y Airbnb" className="mb-6 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-900">Conectar Booking y Airbnb</h3>
          <p className="mt-1">
            Cada cabaña tiene dos enlaces por canal: uno para que la app vea las reservas del canal, y otro para que el canal
            cierre las fechas que ya están ocupadas.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Cerrar"
          aria-label="Cerrar la conexión de calendarios"
          className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-gray-600 hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {error && <div className="mt-4"><LoadError message={error} onRetry={() => void load()} /></div>}
      {!loaded && !error && <Spinner />}
      {loaded &&
        CHANNELS.map(({ source, where }) => (
          <div key={source} className="mt-5">
            <h4 className="font-semibold text-gray-900">{source}</h4>
            <p className="mt-0.5 text-gray-600">{where}</p>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {calendars
                .filter((calendar) => calendar.source === source)
                .map((calendar) => <CalendarCard key={calendar.id} calendar={calendar} />)}
            </div>
          </div>
        ))}

      <p className="mt-5 text-xs text-gray-600">
        Los canales no actualizan al instante: pueden tardar varias horas en leer los cambios. Si entra una reserva para
        fechas cercanas, conviene cerrar las fechas a mano en el otro canal.
      </p>
    </section>
  );
}

function CalendarCard({ calendar }: { calendar: ChannelCalendar }) {
  const { id, source, cabin_number: cabin, connected, export_path: path } = calendar;
  const { upsert } = useData().calendars;
  const toast = useToast();
  const [url, setUrl] = useState('');
  const [changing, setChanging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const exportUrl = window.location.origin + path;
  const showForm = !connected || changing;

  const save = async (action: () => Promise<ChannelCalendar>, done: string) => {
    setSaving(true);
    setError(null);
    try {
      upsert(await action());
      setUrl('');
      setChanging(false);
      toast(done);
    } catch (err) {
      setError(errorMessage(err, 'No se pudo guardar el enlace'));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!url.trim()) setError(`Pegá el enlace de ${source}.`);
    else void save(() => calendarsApi.connect(id, url.trim()), `${source} · Cabaña ${cabin}: conectada`);
  };

  const handleDisconnect = () => {
    if (!window.confirm(`¿Dejar de leer el calendario de ${source} de la Cabaña ${cabin}?`)) return;
    void save(() => calendarsApi.disconnect(id), `${source} · Cabaña ${cabin}: desconectada`);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      toast('No se pudo copiar: mantené apretado el enlace para copiarlo', { kind: 'error' });
    }
  };

  return (
    <div role="group" aria-label={`${source}, Cabaña ${cabin}`} className="min-w-0 rounded-md border border-gray-200 bg-white p-3">
      <h5 className="font-semibold text-gray-900">Cabaña {cabin}</h5>

      <div className="mt-2">
        {showForm ? (
          <form onSubmit={handleSubmit} noValidate>
            <label htmlFor={`calendar-${id}`} className="block font-medium">
              1. Pegá acá el enlace de {source}
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id={`calendar-${id}`}
                type="url"
                inputMode="url"
                autoComplete="off"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://"
                className="block w-full min-w-0 rounded-md border-gray-300 text-base shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
              />
              <button
                type="submit"
                disabled={saving}
                className="shrink-0 rounded-md bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? 'Probando...' : 'Conectar'}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className={`mr-auto font-medium ${calendar.error ? 'text-red-700' : 'text-green-700'}`}>
              1. {calendar.error || 'Conectada: la app ve sus reservas'}
            </p>
            <button type="button" onClick={() => setChanging(true)} className="py-2 text-indigo-700 underline">
              Cambiar
            </button>
            <button type="button" onClick={handleDisconnect} disabled={saving} className="py-2 text-red-700 underline disabled:opacity-50">
              Desconectar
            </button>
          </div>
        )}
        {error && <p role="alert" className="mt-1 text-red-700">{error}</p>}
      </div>

      <div className="mt-3">
        <p className="font-medium">2. Copiá este enlace y pegalo en {source}</p>
        <div className="mt-1 flex items-center gap-2">
          <code className="min-w-0 flex-1 select-all truncate rounded bg-gray-100 px-2 py-2 text-xs">{exportUrl}</code>
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label={`Copiar el enlace para ${source}, Cabaña ${cabin}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 font-medium hover:bg-gray-50"
          >
            {copied ? <Check className="h-4 w-4 text-green-700" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      </div>
    </div>
  );
}
