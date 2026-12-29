import type { Compra } from '@/types';

/** Datas do acompanhamento que vêm de vw_resumo_fup_geral: a real e a prevista de cada etapa */
export interface DatasFup {
  embarque_calc?: string | null;
  prev_embarque_calc?: string | null;
  atraque_calc?: string | null;
  prev_atraque_calc?: string | null;
}

export interface Etapa {
  nome: string;
  data: string | null;
  feita: boolean;
  /** a próxima a acontecer */
  proxima: boolean;
  /** dias desde a etapa anterior, quando as duas têm data */
  dias: number | null;
  nota: string;
  /** a data passou e não há confirmação */
  vencida: boolean;
}

const DIA = 86_400_000;
export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate.slice(0, 10)) - Date.parse(de.slice(0, 10))) / DIA);
const emDias = (n: number) => `${Math.abs(n).toLocaleString('pt-BR')} ${Math.abs(n) === 1 ? 'dia' : 'dias'}`;

/**
 * Caminho da compra: Delivery, Embarque, Atraque e Recebimento. O Delivery conta como feito quando a data (a revisada)
 * passa; embarque e atraque, com a data real do acompanhamento; o recebimento, com o status ESTOQUE. Etapa feita
 * confirma as anteriores.
 */
export function etapasCompra(c: Partial<Compra>, fup: DatasFup | null | undefined, hoje: string): Etapa[] {
  const delivery = c.dt_revised_delivery ?? c.dt_delivery ?? null;
  const base = [
    { nome: 'Delivery', data: delivery, feita: !!delivery && delivery <= hoje, prevista: false },
    { nome: 'Embarque', data: fup?.embarque_calc ?? fup?.prev_embarque_calc ?? null, feita: !!fup?.embarque_calc, prevista: !fup?.embarque_calc },
    { nome: 'Atraque', data: fup?.atraque_calc ?? fup?.prev_atraque_calc ?? null, feita: !!fup?.atraque_calc, prevista: !fup?.atraque_calc },
    { nome: 'Recebimento', data: c.dt_recebimento ?? null, feita: c.dc_status === 'ESTOQUE', prevista: false },
  ];
  const ultimaFeita = base.reduce((u, e, i) => (e.feita ? i : u), -1);
  const excluida = c.dc_status === 'EXCLUIDO';
  const proxima = excluida ? -1 : base.findIndex((e, i) => i > ultimaFeita && !!e.data);

  return base.map((e, i) => {
    const anterior = base[i - 1]?.data;
    const intervalo = anterior && e.data ? diasEntre(anterior, e.data) : null;
    const falta = i === proxima ? diasEntre(hoje, e.data!) : null;
    const original = i === 0 && c.dt_delivery && c.dt_revised_delivery && c.dt_delivery !== c.dt_revised_delivery ? c.dt_delivery : null;
    const nota =
      falta !== null
        ? falta === 0 ? 'hoje' : falta > 0 ? `em ${emDias(falta)}` : `há ${emDias(falta)}`
        : original
          ? `original ${original.slice(0, 10).split('-').reverse().join('/')}`
          : e.data && e.prevista ? 'previsto' : '';
    return {
      nome: e.nome,
      data: e.data,
      feita: !excluida && i <= ultimaFeita,
      proxima: i === proxima,
      dias: intervalo !== null && intervalo >= 0 ? intervalo : null,
      nota,
      vencida: falta !== null && falta < 0,
    };
  });
}
