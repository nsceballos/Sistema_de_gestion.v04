import { StickyNote } from 'lucide-react';

/** Comentarios de la reserva; no muestra nada si no hay */
export default function Comments({ text, className = 'mt-2' }: { text: string; className?: string }) {
  const comments = text?.trim();
  if (!comments) return null;
  return (
    <p className={`flex items-start gap-1.5 text-xs text-gray-700 ${className}`}>
      <StickyNote className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600" aria-label="Comentario" />
      <span className="min-w-0 whitespace-pre-line break-words">{comments}</span>
    </p>
  );
}
