import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  ApiError,
  receiptsApi,
  type Guest,
  type NextReceiptInfo,
  type Payment,
  type Receipt,
  type ReceiptPayload,
} from '../lib/api';
import { useData } from '../lib/dataContext';
import { confirmDiscard } from '../lib/drafts';
import { errorMessage } from '../lib/format';
import { useToast } from '../lib/toastContext';
import LoadError from './LoadError';
import { generateReceiptPdf, pdfMissingLogo } from '../lib/receiptPdf';
import { receiptFileName } from '../lib/receipts';
import { downloadBlob, sharePdf, type ShareResult } from '../lib/share';
import ReceiptForm, { type ReceiptSubmitFailure } from './receipts/ReceiptForm';
import ReceiptList from './receipts/ReceiptList';
import ReceiptResult, { type ReceiptResultState } from './receipts/ReceiptResult';
import { pdfKey, receiptLabel } from './receipts/utils';

/** Pedido de "Generar recibo" desde una reserva, o desde uno de sus cobros */
export interface ReceiptRequest {
  guest: Guest;
  payment: Payment | null;
}

interface Props {
  /** Abre el formulario con esa reserva elegida */
  request: ReceiptRequest | null;
  /** Se llama una vez que el pedido ya se usó, para que App lo olvide */
  onRequestConsumed: () => void;
}

export default function ReceiptManagement({ request, onRequestConsumed }: Props) {
  const { guests: guestsData, receipts: receiptsData } = useData();
  const { items: receipts, loaded, error: loadError, load: fetchReceipts, upsert, remove } = receiptsData;
  const toast = useToast();

  const [showForm, setShowForm] = useState(false);
  const [opening, setOpening] = useState(false);
  const [editing, setEditing] = useState<Receipt | null>(null);
  const [formRequest, setFormRequest] = useState<ReceiptRequest | null>(null);
  const [next, setNext] = useState<NextReceiptInfo | null>(null);
  /** Cambia cada vez que se abre el formulario: lo remonta con valores limpios y dispara el scroll */
  const [formKey, setFormKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [result, setResult] = useState<ReceiptResultState | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [retry, setRetry] = useState<{ receipt: Receipt; blob: Blob } | null>(null);
  const [deleteInProgress, setDeleteInProgress] = useState(false);


  const topRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  /** Evita que un doble toque en "Generar recibo" emita dos números antes de que React deshabilite el botón */
  const savingRef = useRef(false);
  const consumed = useRef<ReceiptRequest | null>(null);
  /** PDFs ya generados (por contenido del recibo): al tocar Compartir de nuevo no hay que esperar */
  const pdfCache = useRef(new Map<string, Blob>());

  // Al abrir el formulario (nuevo / editar) se lleva la vista hasta él; scroll-mt deja lugar al header fijo
  useEffect(() => {
    if (showForm) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [showForm, formKey]);

  /** Abre el formulario de un recibo nuevo con el próximo número y los datos del hospedaje recordados */
  const openNew = useCallback(async (from: ReceiptRequest | null = null) => {
    if (!confirmDiscard('receipt')) return;
    setOpening(true);
    setFormError(null);
    setResult(null);
    let info: NextReceiptInfo | null = null;
    try {
      info = await receiptsApi.getNext();
    } catch (err) {
      toast(
        errorMessage(err, 'No se pudo consultar el próximo número') +
          ' Podés dejar el número vacío y se asigna solo.',
        { kind: 'error' },
      );
    }
    setNext(info);
    setEditing(null);
    setFormRequest(from);
    setShowForm(true);
    setFormKey((key) => key + 1);
    setOpening(false);
  }, [toast]);

  // Llegada desde una reserva: se consume una sola vez (StrictMode ejecuta los efectos dos veces)
  useEffect(() => {
    if (!request || consumed.current === request) return;
    consumed.current = request;
    void openNew(request);
    onRequestConsumed();
  }, [request, onRequestConsumed, openNew]);

  const openEdit = (receipt: Receipt) => {
    if (!confirmDiscard('receipt')) return;
    setFormError(null);
    setResult(null);
    setEditing(receipt);
    setFormRequest(null);
    setShowForm(true);
    setFormKey((key) => key + 1);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditing(null);
    setFormRequest(null);
    setFormError(null);
  };

  const refreshNext = async () => {
    try {
      setNext(await receiptsApi.getNext());
    } catch {
      // Sin el sugerido, el usuario igual puede corregir el número a mano
    }
  };

  // ── PDF ────────────────────────────────────────────────────────────────────

  const cachedPdf = (receipt: Receipt): Blob | undefined => pdfCache.current.get(pdfKey(receipt));

  const buildPdf = async (receipt: Receipt): Promise<Blob> => {
    const cached = cachedPdf(receipt);
    if (cached) return cached;
    const blob = await generateReceiptPdf(receipt);
    // Si falló la descarga del logo no se guarda: el próximo intento lo vuelve a generar con logo
    if (!pdfMissingLogo(blob)) pdfCache.current.set(pdfKey(receipt), blob);
    return blob;
  };

  /** Abre el menú de compartir. Se llama con el PDF ya generado para no perder el toque del usuario */
  const shareBlob = async (receipt: Receipt, blob: Blob): Promise<ShareResult> => {
    const outcome = await sharePdf(blob, receiptFileName(receipt), `Recibo ${receiptLabel(receipt.number)}`);
    if (outcome === 'downloaded') toast('PDF descargado: adjuntalo en WhatsApp', { kind: 'info' });
    return outcome;
  };

  /** Genera el PDF del recibo recién guardado y lo deja en el panel de resultado */
  const prepareResult = async (receipt: Receipt) => {
    setResult({ receipt, status: 'generating', error: null, blocked: false });
    const isCurrent = (prev: ReceiptResultState | null) => prev !== null && prev.receipt.id === receipt.id;
    try {
      await buildPdf(receipt);
      setResult((prev) => (isCurrent(prev) ? { ...prev!, status: 'ready' } : prev));
    } catch (err) {
      const message = errorMessage(err, 'error desconocido');
      setResult((prev) => (isCurrent(prev) ? { ...prev!, status: 'error', error: message } : prev));
    }
  };

  const handleResultShare = async () => {
    if (!result) return;
    const blob = cachedPdf(result.receipt);
    if (!blob) return;
    const outcome = await shareBlob(result.receipt, blob);
    setResult((prev) => (prev ? { ...prev, blocked: outcome === 'blocked' } : prev));
  };

  const handleResultDownload = () => {
    if (!result) return;
    const blob = cachedPdf(result.receipt);
    if (blob) downloadBlob(blob, receiptFileName(result.receipt));
  };

  const handleListShare = async (receipt: Receipt) => {
    if (busyId) return;
    setRetry(null);
    let blob = cachedPdf(receipt);
    if (!blob) {
      setBusyId(receipt.id);
      try {
        blob = await buildPdf(receipt);
      } catch (err) {
        toast(errorMessage(err, 'No se pudo generar el PDF del recibo.'), { kind: 'error' });
        return;
      } finally {
        setBusyId(null);
      }
    }
    const outcome = await shareBlob(receipt, blob);
    // Safari pide un toque nuevo si generar el PDF tardó: se ofrece un botón Compartir con el PDF ya listo
    if (outcome === 'blocked') setRetry({ receipt, blob });
  };

  const handleRetryShare = async () => {
    if (!retry) return;
    const outcome = await shareBlob(retry.receipt, retry.blob);
    if (outcome !== 'blocked') setRetry(null);
  };

  const handleListDownload = async (receipt: Receipt) => {
    if (busyId) return;
    let blob = cachedPdf(receipt);
    if (!blob) {
      setBusyId(receipt.id);
      try {
        blob = await buildPdf(receipt);
      } catch (err) {
        toast(errorMessage(err, 'No se pudo generar el PDF del recibo.'), { kind: 'error' });
        return;
      } finally {
        setBusyId(null);
      }
    }
    downloadBlob(blob, receiptFileName(receipt));
  };

  // ── Guardar / eliminar ─────────────────────────────────────────────────────

  const handleSave = async (payload: ReceiptPayload): Promise<ReceiptSubmitFailure | void> => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    const wasEditing = editing !== null;
    try {
      const saved = editing ? await receiptsApi.update(editing.id, payload) : await receiptsApi.create(payload);
      upsert(saved);
      toast(`Recibo ${receiptLabel(saved.number)} ${wasEditing ? 'actualizado' : 'generado'}`);
      setRetry(null);
      closeForm();
      topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      void prepareResult(saved);
    } catch (err) {
      // El recibo pudo haberse guardado aunque la respuesta no llegó: la lista muestra el estado real
      void fetchReceipts();
      if (err instanceof ApiError && err.code === 'DUPLICATE_NUMBER') {
        void refreshNext();
        return { field: 'number', message: err.message };
      }
      setFormError(errorMessage(err, 'Error al guardar el recibo. Por favor intente nuevamente.'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async (receipt: Receipt) => {
    if (deleteInProgress) return;
    const label = receiptLabel(receipt.number);
    if (!window.confirm(`¿Eliminar el recibo ${label}? El número no se reutiliza salvo que sea el último.`)) return;

    setDeleteInProgress(true);
    try {
      const { row } = await receiptsApi.delete(receipt.id);
      remove(receipt.id);
      if (editing?.id === receipt.id) closeForm();
      if (result?.receipt.id === receipt.id) setResult(null);
      if (retry?.receipt.id === receipt.id) setRetry(null);
      const undo = async () => {
        try {
          upsert(await receiptsApi.restore(row));
          toast(`Recibo ${label} recuperado`);
        } catch (err) {
          toast(errorMessage(err, 'No se pudo recuperar el recibo'), {
            kind: 'error',
            action: { label: 'Reintentar', onClick: () => void undo() },
          });
        }
      };
      toast(`Recibo ${label} eliminado`, { action: { label: 'Deshacer', onClick: () => void undo() } });
    } catch (err) {
      toast(errorMessage(err, 'Error al eliminar el recibo'), { kind: 'error' });
      await fetchReceipts();
    } finally {
      setDeleteInProgress(false);
    }
  };

  return (
    <div ref={topRef} className="scroll-mt-20 rounded-lg bg-white p-4 shadow sm:p-6">
      {loadError && <LoadError message={loadError} onRetry={() => void fetchReceipts()} />}

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-2xl font-bold">Recibos</h2>
        <button
          type="button"
          onClick={() => void openNew()}
          disabled={opening}
          className="flex items-center justify-center rounded-md bg-indigo-600 px-4 py-2 text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <Plus className="mr-2 h-5 w-5" />
          Nuevo recibo
        </button>
      </div>

      {result && (
        <ReceiptResult
          result={result}
          onShare={() => void handleResultShare()}
          onDownload={handleResultDownload}
          onRetry={() => void prepareResult(result.receipt)}
          onClose={() => setResult(null)}
        />
      )}

      {showForm && (
        <div ref={formRef} className="scroll-mt-20">
          <ReceiptForm
            key={formKey}
            editing={editing}
            next={next}
            guests={guestsData.items}
            guestsLoading={!guestsData.loaded && guestsData.loading}
            guestsError={guestsData.error}
            initialGuest={formRequest?.guest ?? null}
            initialPayment={formRequest?.payment ?? null}
            saving={saving}
            error={formError}
            onSubmit={handleSave}
            onCancel={() => confirmDiscard('receipt') && closeForm()}
          />
        </div>
      )}

      <h3 className="mb-3 text-lg font-semibold">Recibos emitidos</h3>
      {receipts.length === 0 ? (
        <p className="py-8 text-center text-gray-500">
          {!loaded && !loadError ? 'Cargando recibos...' : 'Todavía no generaste recibos'}
        </p>
      ) : (
        <ReceiptList
          receipts={receipts}
          busyId={busyId}
          retryId={retry?.receipt.id ?? null}
          deleting={deleteInProgress}
          onShare={(receipt) => void handleListShare(receipt)}
          onRetryShare={() => void handleRetryShare()}
          onDownload={(receipt) => void handleListDownload(receipt)}
          onEdit={openEdit}
          onDelete={(receipt) => void handleDelete(receipt)}
        />
      )}
    </div>
  );
}
