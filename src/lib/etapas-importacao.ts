/** Fases do caminho da importação, na ordem em que acontecem. Juntam os status de `grupo_status` (vw_analise_fup_comex). */
export const FASES = ['Produto', 'Embarque', 'Aduana', 'Encerrado'] as const;
export type Fase = (typeof FASES)[number];

const STATUS: [status: string, nome: string, fase: Fase][] = [
  ['SEM FOLLOW UP', 'Sem follow-up', 'Produto'],
  ['PRODUTO - Pendencia Follow up', 'Pendência de follow-up', 'Produto'],
  ['PRODUTO - Delivery futuro', 'Delivery futuro', 'Produto'],
  ['PRODUTO - Delivery sem numero BL', 'Entregue sem número do BL', 'Produto'],
  ['PRODUTO - Fora base despachante', 'Fora da base do despachante', 'Produto'],
  ['COMEX - Pendente SO', 'Pendente de SO', 'Embarque'],
  ['COMEX - Confirmar entrega na origem', 'Confirmar entrega na origem', 'Embarque'],
  ['AE - AG ENTREGA NA ORIGEM', 'Aguardando entrega na origem', 'Embarque'],
  ['Aguardando Embarque - Fora FUP', 'Aguardando embarque, fora do FUP', 'Embarque'],
  ['LE - AG. EMBARQUE', 'Aguardando embarque', 'Embarque'],
  ['EM - EMBARCADO', 'Embarcado', 'Embarque'],
  ['Embarcado - Fora FUP', 'Embarcado, fora do FUP', 'Embarque'],
  ['AD - AG REGISTRO', 'Aguardando registro', 'Aduana'],
  ['ET-ENTREPOSTADO', 'Entrepostado', 'Aduana'],
  ['DS - DESEMBARAÇO', 'Desembaraço', 'Aduana'],
  ['MR - RECEBIMENTO', 'Recebimento', 'Encerrado'],
  ['EC - ENCERRAMENTO CONTÁBIL', 'Encerramento contábil', 'Encerrado'],
  ['EN-ENCERRADO', 'Encerrado', 'Encerrado'],
];

/** 'LE - AG. EMBARQUE' -> 'LE'. O SAP muda a grafia do status de tempos em tempos; o código do começo não muda. */
const codigo = (status: string) => status.match(/^([A-Z]{2}) ?-/)?.[1];

const conhecido = (status: string) => {
  const igual = STATUS.findIndex(([s]) => s === status);
  const cod = codigo(status);
  return igual >= 0 || !cod ? igual : STATUS.findIndex(([s]) => codigo(s) === cod);
};

export interface EtapaImportacao {
  nome: string;
  fase: Fase;
  ordem: number;
}

/** Status novo na base entra com o próprio nome: na fase Produto quando vem do fornecedor, em Embarque quando vem do Comex */
export function etapaImportacao(status: string | null | undefined, infoUsar?: number | null): EtapaImportacao {
  const s = status ?? 'Sem status';
  const i = conhecido(s);
  if (i >= 0) return { nome: STATUS[i][1], fase: STATUS[i][2], ordem: i };
  return { nome: s, fase: (infoUsar ?? 0) >= 2 ? 'Embarque' : 'Produto', ordem: STATUS.length };
}
