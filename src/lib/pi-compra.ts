import type { Compra } from '@/types';
import { formatDate, formatNumber } from './utils';

/** Campos da tela Cadastro de PI, na ordem em que aparecem */
export const CAMPOS_PI = {
  dc_canal: 'Canal',
  dc_grupo: 'Grupo',
  dc_subgrupo: 'SubGrupo',
  dc_status: 'Status',
  cd_pedido_fornecedor: 'PI',
  cd_material_fornecedor: 'Ref Fornecedor',
  dc_fornecedor: 'Fornecedor',
  dc_modal: 'Modal',
  nr_quantidade: 'Quantidade',
  nr_total_fob: 'Total FOB',
  nr_fob_negociado: 'FOB Médio',
  nr_preco_varejo: 'Preço Varejo',
  dt_delivery: 'Delivery (PI)',
  dt_recebimento: 'Recebimento',
  cd_material_pai: 'Material Pai',
  cd_pedido_sap: 'Pedido SAP',
  dc_material1: 'Material 1',
  dc_material2: 'Material 2',
  dc_atributo1: 'Atributo 1',
  dc_atributo2: 'Atributo 2',
  dc_info1: 'Info 1',
  dc_info2: 'Info 2',
  dc_info3: 'Info 3',
  dc_info4: 'Info 4',
  dc_medidas: 'Medidas',
  dc_linha: 'Linha',
  dc_griffe: 'Griffe',
  cd_essential: 'Essential',
  dc_observacao: 'Observação',
} satisfies Partial<Record<keyof Compra, string>>;
export type CampoPI = keyof typeof CAMPOS_PI;
export const NOMES_CAMPOS = Object.keys(CAMPOS_PI) as CampoPI[];
/** Campos de lista: tipo do combo e se as opções são as do grupo da compra (senão, as gerais) */
export const LISTAS_PI: Partial<Record<CampoPI, [tipo: string, doGrupo: boolean]>> = {
  dc_canal: ['CANAL', false],
  dc_subgrupo: ['SUB GRUPO', true],
  dc_status: ['STATUS', false],
  dc_fornecedor: ['FORNECEDOR', false],
  dc_modal: ['MODAL', true],
  dc_material1: ['MATERIAL 1', true],
  dc_material2: ['MATERIAL 2', true],
  dc_atributo1: ['ATRIBUTO 1', true],
  dc_atributo2: ['ATRIBUTO 2', true],
  dc_info1: ['INFO 1', true],
  dc_info2: ['INFO 2', true],
  dc_info3: ['INFO 3', true],
  dc_info4: ['INFO 4', true],
  dc_linha: ['LINHA', false],
  dc_griffe: ['GRIFFE', false],
};

const arred2 = (v: number) => Math.round(v * 100) / 100;
const numerico = (campo: CampoPI) => campo.startsWith('nr_');
const iguais = (campo: CampoPI, a: unknown, b: unknown) =>
  numerico(campo) ? Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.005 : String(a || '').trim() === String(b || '').trim();

/** Diferente do que está gravado hoje. O Delivery conta também a data revisada, que é gravada junto. */
export const mudou = (campo: CampoPI, compra: Partial<Compra>, hoje: Compra) =>
  !iguais(campo, compra[campo], hoje[campo]) ||
  (campo === 'dt_delivery' && !iguais(campo, compra.dt_revised_delivery, hoje.dt_revised_delivery));

/** Valor como aparece na linha "Hoje" */
export function textoCampo(campo: CampoPI, c: Partial<Compra>): string {
  const v = c[campo];
  if (numerico(campo)) return formatNumber(Number(v) || 0, campo === 'nr_quantidade' ? 0 : 2);
  if (campo === 'dt_delivery') {
    const revisada = c.dt_revised_delivery && c.dt_revised_delivery !== v ? `revisado ${formatDate(c.dt_revised_delivery)}` : '';
    return [formatDate(v as string), revisada].filter(Boolean).join(', ') || '—';
  }
  if (campo.startsWith('dt_')) return formatDate(v as string) || '—';
  return String(v || '').trim() || '—';
}

/**
 * Muda um campo e o que anda com ele: total = quantidade × FOB médio. Mudar a quantidade mantém o FOB médio; mudar o
 * total refaz o médio. Quantidade e médio iguais aos de hoje devolvem o total de hoje, sem diferença de arredondamento.
 */
export function mudarCampo(f: Partial<Compra>, campo: CampoPI, valor: unknown, hoje: Compra | null): Partial<Compra> {
  const n: Partial<Compra> = { ...f, [campo]: valor };
  if (campo === 'dt_delivery') n.dt_revised_delivery = valor as string | null;
  const qtde = n.nr_quantidade ?? 0;
  if (campo === 'nr_total_fob' && qtde > 0 && (n.nr_total_fob ?? 0) > 0) n.nr_fob_negociado = n.nr_total_fob! / qtde;
  if ((campo === 'nr_quantidade' || campo === 'nr_fob_negociado') && (n.nr_fob_negociado ?? 0) > 0) n.nr_total_fob = arred2(qtde * n.nr_fob_negociado!);
  if (hoje && iguais('nr_quantidade', qtde, hoje.nr_quantidade)) {
    if (iguais('nr_fob_negociado', n.nr_fob_negociado, hoje.nr_fob_negociado) || iguais('nr_total_fob', n.nr_total_fob, hoje.nr_total_fob)) {
      n.nr_fob_negociado = hoje.nr_fob_negociado;
      n.nr_total_fob = hoje.nr_total_fob;
    }
  }
  return n;
}

/** Volta o campo ao que está gravado hoje */
export function voltarCampo(f: Partial<Compra>, campo: CampoPI, hoje: Compra): Partial<Compra> {
  const n = mudarCampo(f, campo, hoje[campo], hoje);
  return campo === 'dt_delivery' ? { ...n, dt_revised_delivery: hoje.dt_revised_delivery } : n;
}

/**
 * Compra com os dados da PI por cima. Total sem quantidade não entra sozinho: é PI incompleta (já veio a quantidade
 * digitada no lugar do total); fica à mão para a pessoa usar se quiser.
 */
export function aplicarPI(hoje: Compra, daPI: Partial<Compra>): Partial<Compra> {
  let f: Partial<Compra> = { ...hoje };
  for (const campo of NOMES_CAMPOS) {
    if (daPI[campo] === undefined || (campo === 'nr_total_fob' && !daPI.nr_quantidade)) continue;
    f = mudarCampo(f, campo, daPI[campo], hoje);
  }
  return f;
}
