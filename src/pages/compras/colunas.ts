import { formatDate, formatNumber, formatPercent } from '@/lib/utils';
import type { Coluna } from '@/components/DataTable';
import type { ConfigColuna } from '@/types';

/** Mapeia o nome de campo legado (PRM_Lista_Compras) para a coluna da view */
const MAPA_LEGADO: Record<string, string> = {
  DC_SubGrupo: 'dc_subgrupo',
  NR_AnoMes: 'nr_anomes',
  NR_TotalFOB: 'nr_total_fob',
  Margem_Calc: 'margem_calc',
  Fob_Calc: 'fob_calc',
  Tamanho_Calc: 'tamanho_calc',
  Essential_Calc: 'essential_calc',
  DC_Comprador: 'dc_comprador',
  DC_CompradorGrupo: 'dc_comprador_grupo',
  CD_Embarque: 'cd_embarque',
  DT_EntregaOrigem_FUP: 'dt_entrega_origem_fup',
  DT_Embarque_FUP: 'dt_embarque_fup',
  DT_Atraque_FUP: 'dt_atraque_fup',
  DC_StatusComex: 'dc_status_comex',
  NR_LeadTime: 'nr_lead_time',
};

export function campoParaColuna(campo: string): string {
  if (MAPA_LEGADO[campo]) return MAPA_LEGADO[campo];
  return campo
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

/** Campos numéricos exibidos como inteiro (sem casas decimais) */
const CAMPOS_INTEIROS = new Set(['NR_Quantidade', 'NR_LeadTime']);
/** Campos exibidos como número puro, sem separador de milhar (códigos) */
const CAMPOS_CODIGO = new Set(['NR_AnoMes', 'CD_Compra', 'CD_Essential']);

export function renderizador(config: ConfigColuna): ((row: any) => string) | undefined {
  const col = campoParaColuna(config.campo);
  if (config.tipo_dado === 'Data') return (row) => formatDate(row[col]);
  if (config.campo === 'Margem_Calc' || config.campo === 'NR_Margem')
    return (row) => formatPercent(row[col]);
  if (CAMPOS_CODIGO.has(config.campo))
    return (row) => (row[col] == null ? '' : String(Math.trunc(Number(row[col]))));
  if (CAMPOS_INTEIROS.has(config.campo)) return (row) => formatNumber(row[col], 0);
  if (config.tipo_dado === 'Numero') return (row) => formatNumber(row[col], 2);
  return undefined;
}

/** Campos que dividem a mesma coluna na tela: o primeiro em cima, os outros embaixo dele */
const JUNTOS = [
  ['cd_compra', 'dc_status'],
  ['dc_canal', 'dc_comprador', 'dc_comprador_grupo'],
  ['dc_grupo_planejamento', 'dc_grupo', 'dc_subgrupo'],
  ['dc_formato', 'dc_sexo'],
  ['dc_griffe', 'dc_linha'],
  ['dc_material1', 'dc_material2'],
  ['dc_atributo1', 'dc_atributo2'],
  ['dc_medidas', 'tamanho_calc'],
  ['dc_info1', 'dc_info2'],
  ['dc_info3', 'dc_info4'],
  ['dc_fornecedor', 'dc_modal'],
  ['nr_quantidade', 'nr_total_fob'],
  ['nr_fob_negociado', 'nr_preco_varejo'],
  ['fob_calc', 'margem_calc'],
  ['cd_material_pai', 'cd_material_fornecedor'],
  ['cd_pedido_fornecedor', 'cd_pedido_sap'],
  ['dt_recebimento', 'nr_anomes'],
  ['dt_revised_delivery', 'nr_lead_time'],
  ['cd_embarque', 'dc_status_comex'],
  ['dt_embarque_fup', 'dt_entrega_origem_fup'],
  ['ult_alteracao_em', 'ult_alteracao_campo'],
];

const FORMATO: Record<string, string> = {
  cd_compra: 'font-semibold',
  nr_quantidade: 'font-semibold',
  dc_griffe: 'font-medium max-w-[160px]',
  dc_grupo_planejamento: 'max-w-[190px] 2xl:max-w-[232px]',
  cd_material_pai: 'max-w-[150px]',
  cd_pedido_fornecedor: 'max-w-[140px]',
  cd_embarque: 'max-w-[170px]',
  ult_alteracao_em: 'max-w-[230px]',
};

/** Colunas escolhidas -> colunas da tela, com os campos do mesmo assunto juntos, no lugar do primeiro deles */
export function juntarColunas<T>(colunas: Coluna<T>[]): Coluna<T>[] {
  const porCampo = new Map(colunas.map((c) => [c.key, c]));
  const usados = new Set<string>();
  return colunas.flatMap((c) => {
    if (usados.has(c.key)) return [];
    const [principal, ...abaixo] = (JUNTOS.find((g) => g.includes(c.key)) ?? [c.key]).flatMap((k) => porCampo.get(k) ?? []);
    for (const x of [principal, ...abaixo]) usados.add(x.key);
    return [{ ...principal, abaixo, className: principal.className ?? FORMATO[principal.key] }];
  });
}
