import { useEffect } from 'react';

/** Formularios abiertos con cambios sin guardar */
const dirtyForms = new Set<string>();

export const hasDraft = (form?: string): boolean => (form ? dirtyForms.has(form) : dirtyForms.size > 0);

/** true si se puede cerrar el formulario: no tiene cambios o el usuario acepta perderlos */
export const confirmDiscard = (form: string): boolean =>
  !hasDraft(form) || window.confirm('Hay datos sin guardar en el formulario. ¿Descartarlos?');

/** Registra que un formulario tiene cambios sin guardar mientras está montado */
export function useDraft(form: string, dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    dirtyForms.add(form);
    return () => {
      dirtyForms.delete(form);
    };
  }, [form, dirty]);
}

/** El navegador pregunta antes de cerrar o recargar la página si hay algo sin guardar */
export function useWarnBeforeUnload(): void {
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasDraft()) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);
}
