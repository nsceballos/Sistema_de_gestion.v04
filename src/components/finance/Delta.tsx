import { ArrowDown, ArrowUp } from 'lucide-react';

interface Props {
  /** Diferencia con el período de comparación: define el signo y el color */
  diff: number;
  /** Texto sin signo: "12%", "USD 300", "8 pts" */
  text: string;
  /** false cuando subir es malo (gastos) */
  upIsGood?: boolean;
}

/** Variación con flecha y signo, para que no dependa sólo del color */
export default function Delta({ diff, text, upIsGood = true }: Props) {
  if (diff === 0) return <span className="whitespace-nowrap text-gray-500">Sin cambios</span>;
  const up = diff > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap font-medium ${up === upIsGood ? 'text-green-700' : 'text-red-700'}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {up ? '+' : '-'}{text}
    </span>
  );
}
