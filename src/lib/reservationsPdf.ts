import { format, isValid, parseISO } from 'date-fns';
import type { jsPDF } from 'jspdf';
import type { Guest } from './api';
import { drawLogo, loadLogo, toPdfText } from './receiptPdf.ts';
import { RECEIPT_GREEN } from './receipts.ts';
import { todayISO } from './reservations.ts';

// ── Medidas en mm (A4 vertical: entran más reservas por hoja) ───────────────────
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 10;
const HEADER_H = 22;
const TABLE_TOP = HEADER_H + 5;
const BOTTOM = PAGE_H - 12;
const PAD_X = 2;
const PAD_Y = 1.3;
const MM_PER_PT = 25.4 / 72;
const LINE_FACTOR = 1.2;
/** Se usa la letra más grande con la que alcanza la menor cantidad de hojas (en lo posible, una) */
const SIZES_PT = [10, 9.5, 9, 8.5, 8];
/** Un comentario más largo que esto sigue en otra fila, para que nunca supere una hoja */
const MAX_LINES = 40;

export const PDF_COLUMNS = [
  { title: 'Cabaña', width: 18, center: true },
  { title: 'Huésped', width: 42, center: false },
  { title: 'Entrada', width: 23, center: true },
  { title: 'Salida', width: 23, center: true },
  { title: 'Noches', width: 17, center: true },
  { title: 'Personas', width: 19, center: true },
  { title: 'Comentarios', width: 48, center: false },
] as const;

const day = (iso: string): string => {
  const date = parseISO(iso.slice(0, 10));
  return isValid(date) ? format(date, 'dd/MM/yyyy') : iso;
};

/** Los valores de una reserva, en el orden de PDF_COLUMNS */
export const reservationCells = (guest: Guest): string[] =>
  [
    String(guest.cabin_number),
    guest.guest_name?.trim() || '—',
    day(guest.check_in_date),
    day(guest.check_out_date),
    String(guest.num_nights),
    String(guest.num_guests),
    guest.comments ?? '',
  ].map(toPdfText);

interface Row {
  cells: string[][];
  height: number;
}

const lineHeight = (pt: number) => pt * MM_PER_PT * LINE_FACTOR;
const rowHeight = (lines: number, pt: number) => 2 * PAD_Y + lines * lineHeight(pt);

function buildRows(doc: jsPDF, guests: Guest[], pt: number): Row[] {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(pt);
  return guests.flatMap((guest) => {
    const cells = reservationCells(guest).map(
      (text, i): string[] => (text ? doc.splitTextToSize(text, PDF_COLUMNS[i].width - 2 * PAD_X) : []),
    );
    const total = Math.max(...cells.map((lines) => lines.length));
    return Array.from({ length: Math.ceil(total / MAX_LINES) }, (_, part) => {
      const slice = cells.map((lines) => lines.slice(part * MAX_LINES, (part + 1) * MAX_LINES));
      return { cells: slice, height: rowHeight(Math.max(...slice.map((lines) => lines.length)), pt) };
    });
  });
}

/** Reparte las filas en hojas */
function paginate(rows: Row[], available: number): Row[][] {
  const pages: Row[][] = [[]];
  let used = 0;
  for (const row of rows) {
    if (used > 0 && used + row.height > available) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(row);
    used += row.height;
  }
  return pages;
}

function drawCells(doc: jsPDF, cells: string[][], top: number, pt: number): void {
  let x = MARGIN;
  cells.forEach((lines, i) => {
    const { width, center } = PDF_COLUMNS[i];
    lines.forEach((line, n) => {
      const y = top + PAD_Y + n * lineHeight(pt) + lineHeight(pt) / 2;
      if (center) doc.text(line, x + width / 2, y, { align: 'center', baseline: 'middle' });
      else doc.text(line, x + PAD_X, y, { baseline: 'middle' });
    });
    x += width;
  });
}

function drawPage(doc: jsPDF, rows: Row[], pt: number, header: { title: string; subtitle: string; logo: string | null }): void {
  const width = PAGE_W - 2 * MARGIN;
  doc.setFillColor(RECEIPT_GREEN);
  doc.rect(0, 0, PAGE_W, HEADER_H, 'F');
  doc.setTextColor('#ffffff');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(header.title, MARGIN, 11);
  doc.setFontSize(10);
  doc.text(header.subtitle, MARGIN, 17);
  if (header.logo) drawLogo(doc, header.logo, PAGE_W - MARGIN, 2, HEADER_H - 4);

  let y = TABLE_TOP;
  doc.setFillColor('#e3e9e0');
  doc.rect(MARGIN, y, width, rowHeight(1, pt), 'F');
  doc.setTextColor('#000000');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(pt);
  drawCells(doc, PDF_COLUMNS.map(({ title }) => [title]), y, pt);
  y += rowHeight(1, pt);

  doc.setDrawColor('#c9cfc6');
  doc.setLineWidth(0.2);
  doc.setFont('helvetica', 'normal');
  for (const row of rows) {
    drawCells(doc, row.cells, y, pt);
    y += row.height;
    doc.line(MARGIN, y, MARGIN + width, y);
  }
}

export interface ReservationsPdf {
  blob: Blob;
  pages: number;
}

/** Listado de reservas para compartir, en el orden recibido (ver sortForList) y sin teléfonos ni montos */
export async function generateReservationsPdf(guests: Guest[], title: string, today = todayISO()): Promise<ReservationsPdf> {
  const [{ jsPDF }, logo] = await Promise.all([import('jspdf'), loadLogo().catch(() => null)]);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.setDocumentProperties({ title, author: 'Encantos del Valle', creator: 'Encantos del Valle' });

  const layout = (pt: number) => ({
    pt,
    pages: paginate(buildRows(doc, guests, pt), BOTTOM - TABLE_TOP - rowHeight(1, pt)),
  });
  let chosen = layout(SIZES_PT[0]);
  for (const pt of SIZES_PT.slice(1)) {
    if (chosen.pages.length === 1) break;
    const smaller = layout(pt);
    if (smaller.pages.length < chosen.pages.length) chosen = smaller;
  }

  const { pages, pt } = chosen;
  const subtitle = `${guests.length} ${guests.length === 1 ? 'reserva' : 'reservas'} · Actualizado el ${day(today)}`;
  pages.forEach((rows, i) => {
    if (i > 0) doc.addPage();
    drawPage(doc, rows, pt, { title, subtitle, logo });
    if (pages.length === 1) return;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`Hoja ${i + 1} de ${pages.length}`, PAGE_W - MARGIN, PAGE_H - 6, { align: 'right' });
  });
  return { blob: doc.output('blob'), pages: pages.length };
}
