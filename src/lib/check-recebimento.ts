import { formatDate, formatMes, formatNumber } from '@/lib/utils';

/**
 * Conferência do recebimento: entradas do SAP (MB51) contra a Lista de Compras, por pedido + material e mês contra mês.
 * A classificação é a do notebook CheckRecebimento e vem pronta do banco (sysplan.fn_check_recebimento). Pedido dividido com
 * letra (4300014095A) vem uma linha por parcial, com as peças que couberam a ela.
 */
export type Situacao = 'antecipar' | 'empurrar' | 'material' | 'so_mb51' | 'aguardando' | 'ok';

export interface CompraCheck {
  cd_compra: number;
  dc_status: string | null;
  dt_recebimento: string;
  nr_quantidade: number | null;
  dc_fornecedor?: string;
  cd_material_fornecedor?: string;
  cd_pedido_sap?: string;
  cd_pedido_fornecedor?: string;
}

/** Um pedido + material. O que não existe não vem na resposta. */
export interface LinhaCheck {
  status: Situacao;
  pedido: string;
  material: string;
  grupo: string;
  gp?: string;
  griffe?: string;
  canal?: string;
  descricao?: string;
  /** primeira e última entrada, já no mês em que contam */
  dt_sap?: string;
  dt_sap_ultima?: string;
  qtde_sap?: number;
  meses_sap?: number;
  dt_compra?: string;
  qtde_compra?: number;
  /** meses entre o previsto e a chegada; negativo = chegou antes */
  meses?: number;
  compras: CompraCheck[];
  /** só no MB51: compras do mesmo material que ainda não têm entrada */
  soltas?: number;
  /** material diferente: os materiais do outro lado do mesmo pedido */
  outros?: string[];
  /** pedido dividido: o que entrou além de todas as parciais, na última que chegou */
  sobra?: number;
}

export interface Conferencia {
  ate: string | null;
  resumo: { consumivel: boolean; status: Situacao; pedidos: number; qtde: number }[];
  fora: { pedido: string; motivo: string | null; em: string }[];
  linhas: LinhaCheck[];
}

export type Ajuste = { cd_compra: number } & Partial<{ dt_recebimento: string | null; cd_material_pai: string | null; cd_pedido_sap: string | null; nr_quantidade: number | null }>;

export const SITUACOES: Record<Situacao, { nome: string; apoio: string; barra: string; selo: string }> = {
  antecipar: { nome: 'Antecipar', apoio: 'chegou antes', barra: 'bg-info', selo: 'bg-info-soft text-info' },
  empurrar: { nome: 'Empurrar', apoio: 'atrasou ou não chegou', barra: 'bg-warn', selo: 'bg-warn-soft text-warn' },
  material: { nome: 'Material diferente', apoio: 'chegou outro código', barra: 'bg-neg', selo: 'bg-neg-soft text-neg' },
  so_mb51: { nome: 'Só no SAP', apoio: 'chegou sem compra', barra: 'bg-foreground', selo: 'bg-accent text-foreground' },
  aguardando: { nome: 'Aguardando', apoio: 'este mês ou depois', barra: 'bg-border-forte', selo: 'bg-accent text-muted-foreground' },
  ok: { nome: 'OK', apoio: 'mesmo mês', barra: 'bg-pos', selo: 'bg-pos-soft text-pos' },
};
export const A_RESOLVER: Situacao[] = ['antecipar', 'empurrar', 'material', 'so_mb51'];

export const CONSUMIVEIS = 'MATERIAIS CONSUMIVEIS';
/** A mesma letra digitada em duas compras daria duas linhas iguais: a compra entra na chave */
export const chaveDe = (l: Pick<LinhaCheck, 'pedido' | 'material'> & Partial<LinhaCheck>) => `${l.pedido}|${l.material}|${l.compras?.[0]?.cd_compra ?? ''}`;
export const mesDe = (iso: string | null | undefined) => (iso ? formatMes(iso.slice(0, 7).replace('-', '')) : '');

/** Parcial de um pedido dividido: a compra leva letra no fim, e o SAP só conhece o pedido inteiro */
export const ehParcial = (l: Pick<LinhaCheck, 'pedido'>) => /^\d{10}[A-Z]+$/.test(l.pedido);

/** O que aconteceu, em poucas palavras */
export function explicar(l: LinhaCheck): string {
  const meses = Math.abs(l.meses ?? 0);
  const quantos = `${meses} ${meses === 1 ? 'mês' : 'meses'}`;
  if (l.status === 'antecipar') return `Chegou ${quantos} antes`;
  if (l.status === 'empurrar') {
    if (l.dt_sap) return `Chegou ${quantos} depois`;
    return l.qtde_sap ? `Faltam ${formatNumber((l.qtde_compra ?? 0) - l.qtde_sap, 0)} de ${formatNumber(l.qtde_compra, 0)}` : 'Não chegou até hoje';
  }
  if (l.status === 'material') return `${l.compras.length ? 'Chegou' : 'Previsto'} ${l.outros?.join(', ') ?? 'outro'}`;
  if (l.status === 'so_mb51') return l.soltas ? `${l.soltas} ${l.soltas === 1 ? 'compra' : 'compras'} do material sem entrada` : 'Sem compra na lista';
  if (l.status === 'aguardando') return l.qtde_sap ? `Já chegaram ${formatNumber(l.qtde_sap, 0)} de ${formatNumber(l.qtde_compra, 0)}` : 'No prazo';
  // diferença pequena de contagem não é notícia
  return l.sobra && l.sobra >= (l.qtde_compra ?? 0) * 0.1 ? `No mês; entraram ${formatNumber(l.sobra, 0)} a mais` : 'Chegou no mês previsto';
}

/** Correção de um clique, quando não há dúvida: uma compra só e o SAP diz o mês ou o material certo */
export function correcaoDireta(l: LinhaCheck): { rotulo: string; ajuste: Ajuste } | null {
  if (l.compras.length !== 1) return null;
  const { cd_compra } = l.compras[0];
  if ((l.status === 'antecipar' || l.status === 'empurrar') && l.dt_sap) return { rotulo: `Passar para ${mesDe(l.dt_sap)}`, ajuste: { cd_compra, dt_recebimento: l.dt_sap } };
  if (l.status === 'material' && l.outros?.length === 1) return { rotulo: `Trocar para ${l.outros[0]}`, ajuste: { cd_compra, cd_material_pai: l.outros[0] } };
  return null;
}

/** 30/06 a 26/08/2026; de anos diferentes, as duas datas inteiras */
export function periodo(de: string | undefined, ate: string | undefined) {
  if (!de || !ate || de === ate) return formatDate(de);
  return `${de.slice(0, 4) === ate.slice(0, 4) ? formatDate(de).slice(0, 5) : formatDate(de)} a ${formatDate(ate)}`;
}
