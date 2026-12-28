export type WhatsAppPhone =
  | { status: 'ok'; /** Dígitos para wa.me, con código de país */ number: string }
  | { status: 'empty' }
  /** Falta el código de área (o no parece un teléfono): no se puede armar el enlace */
  | { status: 'incomplete' };

const ok = (number: string): WhatsAppPhone => ({ status: 'ok', number });

/** Celular argentino sin el 54: saca el 0 y el 15, y agrega el 9 que exige WhatsApp. null si no tiene código de área */
function argentineMobile(national: string): string | null {
  let digits = national.replace(/^0+/, '');
  if (digits.length === 11 && digits.startsWith('9')) digits = digits.slice(1);
  if (digits.length === 12) {
    // Código de área (2 a 4 dígitos) + 15 + número: el área y el número suman siempre 10 dígitos
    const area = [digits.startsWith('11') ? 2 : 0, 3, 4].find((length) => length && digits.slice(length, length + 2) === '15');
    if (area) digits = digits.slice(0, area) + digits.slice(area + 2);
  }
  // "15 5555-1234": sólo en Buenos Aires los números tienen 8 dígitos
  if (digits.length === 10 && digits.startsWith('15')) digits = `11${digits.slice(2)}`;
  return digits.length === 10 ? `549${digits}` : null;
}

/**
 * Número para WhatsApp a partir de lo que se cargó en la reserva. Los números sin código de país se toman
 * como celulares argentinos: "0351 15 555-1234" → 5493515551234.
 */
export function toWhatsAppPhone(raw: string): WhatsAppPhone {
  const text = (raw || '').trim();
  let digits = text.replace(/\D/g, '');
  if (!digits) return { status: 'empty' };

  const international = text.startsWith('+') || digits.startsWith('00');
  digits = digits.replace(/^00/, '');

  if (digits.startsWith('54') && (international || digits.length >= 12)) {
    const mobile = argentineMobile(digits.slice(2));
    return mobile ? ok(mobile) : { status: 'incomplete' };
  }
  if (international) return digits.length >= 8 && digits.length <= 15 ? ok(digits) : { status: 'incomplete' };

  const mobile = argentineMobile(digits);
  if (mobile) return ok(mobile);
  // 11 a 15 dígitos que no son un número argentino: otro país escrito sin el "+"
  if (!digits.startsWith('0') && digits.length >= 11 && digits.length <= 15) return ok(digits);
  return { status: 'incomplete' };
}
