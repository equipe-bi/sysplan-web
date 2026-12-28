import { useSyncExternalStore } from 'react';

const tela = window.matchMedia('(max-width: 639px)');
const ouvir = (avisar: () => void) => {
  tela.addEventListener('change', avisar);
  return () => tela.removeEventListener('change', avisar);
};

/** Tela de celular (mesmo corte do sm: do Tailwind) */
export const useCelular = () => useSyncExternalStore(ouvir, () => tela.matches);
