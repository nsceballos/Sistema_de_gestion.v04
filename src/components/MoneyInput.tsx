import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import {
  caretFromRight,
  countSignificant,
  formatAmountValue,
  readPastedAmount,
  readTypedAmount,
} from '../lib/amountInput';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  /** '' o un número con punto decimal ("150000.5") */
  value: string;
  onChange: (value: string) => void;
}

/**
 * Campo de monto con puntos de miles ("150.000,50"). Es un campo de texto a propósito: en uno numérico,
 * girar la rueda del mouse encima cambia el valor sin que se note.
 */
const MoneyInput = forwardRef<HTMLInputElement, Props>(function MoneyInput(
  { value, onChange, onBlur, onFocus, ...rest },
  ref,
) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!, []);

  const [shown, setShown] = useState(() => ({ value, text: formatAmountValue(value), pendingDot: false }));
  // El formulario cambió el valor por su cuenta (cotización nueva, "Usar 1.487", limpiar)
  if (value !== shown.value) setShown({ value, text: formatAmountValue(value), pendingDot: false });

  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current === null || !input.current) return;
    input.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const update = (next: { text: string; value: string; pendingDot: boolean }, right: number) => {
    caret.current = caretFromRight(next.text, right);
    setShown(next);
    if (next.value !== value) onChange(next.value);
  };

  return (
    <input
      {...rest}
      ref={input}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={shown.text}
      onChange={(event) => {
        const raw = event.target.value;
        const position = event.target.selectionStart ?? raw.length;
        const typedDot = raw.length > shown.text.length && position === raw.length && raw.endsWith('.');
        update(readTypedAmount(raw, shown.pendingDot || typedDot), countSignificant(raw.slice(position)));
      }}
      onPaste={(event) => {
        const field = event.currentTarget;
        const replacesAll = field.selectionStart === 0 && field.selectionEnd === field.value.length;
        const pasted = readPastedAmount(event.clipboardData.getData('text'));
        if (!replacesAll || !pasted) return;
        event.preventDefault();
        update({ value: pasted, text: formatAmountValue(pasted), pendingDot: false }, 0);
      }}
      onFocus={(event) => {
        if (value === '0') event.currentTarget.select();
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setShown({ value, text: formatAmountValue(value), pendingDot: false });
        onBlur?.(event);
      }}
    />
  );
});

export default MoneyInput;
