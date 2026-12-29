import { FASES, etapaImportacao, type EtapaImportacao, type Fase } from '@/lib/etapas-importacao';
import { diasEntre } from '@/lib/linha-tempo';
import { formatDate } from '@/lib/utils';

/**
 * Conteúdo do Controle de Importação: o mesmo cálculo alimenta as abas da tela e as do Excel
 * (lib/controle-importacao-excel.ts). Quadros e regras vêm do relatório do Access.
 */

/** Menos dias que isso até o recebimento e a carga marítima não chega a tempo */
export const PRAZO_ENTREGA = 70;
/** O mesmo, contado da previsão de embarque; é também o que se soma a ela para o recebimento previsto */
export const PRAZO_EMBARQUE = 45;
/** Da entrega na origem ao embarque */
export const META_CONSOLIDACAO = 20;

export interface LinhaImportacao {
  cd_compra: number;
  dc_canal: string | null;
  dc_grupo: string | null;
  dc_linha: string | null;
  dc_griffe: string | null;
  cd_material_pai: string | null;
  cd_pedido_sap: string | null;
  nr_quantidade: number | null;
  dt_recebimento: string;
  dt_revised_delivery: string | null;
  dc_modal: string | null;
  processo_calc: string | null;
  status_calc: string | null;
  info_usar: number;
  entrega_calc: string | null;
  prev_embarque_calc: string | null;
  embarque_calc: string | null;
  prev_atraque_calc: string | null;
  atraque_calc: string | null;
  grupo_status: string | null;
  nr_anomes: number;
  etapa: EtapaImportacao;
}

export interface ResumoStatus {
  status: string;
  nome: string;
  fase: Fase;
  pecas: number;
  compras: number;
}

export interface Pendencia extends LinhaImportacao {
  situacao: string;
  entrega: string | null;
  /** dias que faltam para o recebimento, contados do marco de cada situação */
  prazo: number | null;
  curto: boolean;
  /** só no Comex: dias da entrega na origem ao embarque, e quando chega saindo na data prevista */
  consolidacao: number | null;
  recebimentoPrevisto: string | null;
}

export interface AbaPendencia {
  id: string;
  nome: string;
  regra: string;
  linhas: Pendencia[];
  resumo: { nome: string; pecas: number; compras: number }[];
}

export interface LinhaMeses {
  nome: string;
  fase?: Fase;
  porMes: Record<string, number>;
  total: number;
  filhos: LinhaMeses[];
}

export interface Bloco {
  titulo: string;
  itens: { nome: string; pecas: number }[];
  total: number;
}

export interface Relatorio {
  linhas: LinhaImportacao[];
  meses: string[];
  total: number;
  resumo: ResumoStatus[];
  fases: LinhaMeses[];
  griffes: LinhaMeses[];
  blocos: Bloco[];
  produto: AbaPendencia[];
  comex: AbaPendencia;
  consolidacao: { pedidos: number; foraDaMeta: number };
}

const status = (r: LinhaImportacao) => r.grupo_status ?? 'Sem status';
const pecas = (r: LinhaImportacao) => r.nr_quantidade ?? 0;
const somar = (linhas: LinhaImportacao[]) => linhas.reduce((t, r) => t + pecas(r), 0);
const maritimo = (r: LinhaImportacao) => !!r.dc_modal?.startsWith('SEA');
const futuro = (r: LinhaImportacao) => status(r) === 'PRODUTO - Delivery futuro';
const aguardaEmbarque = (r: LinhaImportacao) => /AG\.? EMBARQUE|AGUARDANDO EMBARQUE/i.test(status(r));
const somarDias = (dia: string, n: number) => new Date(Date.parse(dia.slice(0, 10)) + n * 86_400_000).toISOString().slice(0, 10);

/** Chave do pedido no acompanhamento do despachante */
export const chavePedido = (r: { cd_pedido_sap: string | null; cd_material_pai: string | null }) => `${r.cd_pedido_sap}|${r.cd_material_pai}`;

function agrupar<T>(linhas: T[], chave: (r: T) => string): [string, T[]][] {
  const mapa = new Map<string, T[]>();
  for (const r of linhas) {
    const k = chave(r);
    const lista = mapa.get(k);
    if (lista) lista.push(r);
    else mapa.set(k, [r]);
  }
  return [...mapa.entries()];
}

function porMeses(nome: string, linhas: LinhaImportacao[], filhos: LinhaMeses[] = [], fase?: Fase): LinhaMeses {
  const porMes: Record<string, number> = {};
  for (const r of linhas) porMes[r.nr_anomes] = (porMes[r.nr_anomes] ?? 0) + pecas(r);
  return { nome, fase, porMes, total: somar(linhas), filhos };
}

const porStatus = (linhas: LinhaImportacao[]) =>
  agrupar(linhas, status)
    .sort((a, b) => a[1][0].etapa.ordem - b[1][0].etapa.ordem)
    .map(([, l]) => porMeses(l[0].etapa.nome, l, [], l[0].etapa.fase));

function bloco(titulo: string, linhas: LinhaImportacao[], nome: (r: LinhaImportacao) => string): Bloco {
  const itens = agrupar(linhas, nome).map(([n, l]) => ({ nome: n, pecas: somar(l) }));
  return { titulo, itens: itens.sort((a, b) => b.pecas - a.pecas), total: somar(linhas) };
}

function abaPendencia(id: string, nome: string, regra: string, situacoes: string[], linhas: Pendencia[]): AbaPendencia {
  const ordem = (p: Pendencia) => situacoes.indexOf(p.situacao);
  return {
    id,
    nome,
    regra,
    linhas: linhas.sort((a, b) => ordem(a) - ordem(b) || a.dt_recebimento.localeCompare(b.dt_recebimento) || (a.prazo ?? 0) - (b.prazo ?? 0) || a.cd_compra - b.cd_compra),
    resumo: situacoes.map((s) => {
      const l = linhas.filter((p) => p.situacao === s);
      return { nome: s, pecas: somar(l), compras: l.length };
    }),
  };
}

const OCULOS = ['MULTI', 'OCULOS', 'VISTA'];
const otica = (r: LinhaImportacao) => !!r.dc_canal?.startsWith('OTICA');
const oculos = (r: LinhaImportacao) => OCULOS.includes(r.dc_grupo ?? '');

/** Internacional aparece em Vermelha e em Ótica, como no Access; as outras compras, em uma aba só */
const ABAS_PRODUTO: [id: string, nome: string, inclui: (r: LinhaImportacao) => boolean][] = [
  ['vermelha', 'Vermelha', (r) => oculos(r) && !otica(r)],
  ['otica', 'Ótica', (r) => oculos(r) && (otica(r) || r.dc_canal === 'INTERNACIONAL')],
  ['acessorios', 'Acessórios', (r) => !oculos(r) && r.dc_grupo !== 'RELOGIOS'],
  ['relogios', 'Relógios', (r) => r.dc_grupo === 'RELOGIOS'],
];

/** `entregas`: entrega na origem lançada pelo despachante, que o FUP Comex não traz */
export function montarRelatorio(linhas: LinhaImportacao[], entregas: Map<string, string>, hoje: string): Relatorio {
  const pendencia = (r: LinhaImportacao, situacao: string, desde: string | null, limite: number): Pendencia => {
    const entrega = r.entrega_calc ?? entregas.get(chavePedido(r)) ?? null;
    const prazo = desde ? diasEntre(desde, r.dt_recebimento) : null;
    const previsto = r.prev_embarque_calc;
    return {
      ...r,
      situacao,
      entrega,
      prazo,
      curto: maritimo(r) && prazo != null && prazo < limite,
      consolidacao: entrega && previsto ? diasEntre(entrega, previsto) : null,
      recebimentoPrevisto: previsto ? somarDias(previsto, PRAZO_EMBARQUE) : null,
    };
  };

  const produto = linhas
    .filter((r) => r.etapa.fase === 'Produto')
    .map((r) => (futuro(r) ? pendencia(r, 'Futuro', r.entrega_calc, PRAZO_ENTREGA) : pendencia(r, 'Passado', hoje, PRAZO_ENTREGA)))
    .filter((p) => p.situacao === 'Passado' || p.curto);

  const comex = linhas
    .filter((r) => r.etapa.fase === 'Embarque' && !/EMBARCADO/i.test(status(r)))
    .map((r) => (aguardaEmbarque(r) ? pendencia(r, 'Aguardando embarque', r.prev_embarque_calc, PRAZO_EMBARQUE) : pendencia(r, r.etapa.nome, hoje, PRAZO_ENTREGA)));
  const situacoesComex = [...new Set(['Confirmar entrega na origem', 'Pendente de SO', ...comex.map((p) => p.situacao).filter((s) => s !== 'Aguardando embarque'), 'Aguardando embarque'])];

  const medidos = agrupar(comex.filter((p) => p.consolidacao != null), (p) => p.cd_pedido_sap ?? String(p.cd_compra));
  const embarques = bloco('Embarque previsto', comex.filter((p) => p.situacao === 'Aguardando embarque'), (r) => r.prev_embarque_calc?.slice(0, 10) ?? 'Sem previsão');

  return {
    linhas,
    meses: [...new Set(linhas.map((r) => String(r.nr_anomes)))].sort(),
    total: somar(linhas),
    resumo: agrupar(linhas, status)
      .sort((a, b) => a[1][0].etapa.ordem - b[1][0].etapa.ordem)
      .map(([s, l]) => ({ status: s, nome: l[0].etapa.nome, fase: l[0].etapa.fase, pecas: somar(l), compras: l.length })),
    fases: FASES.map((fase) => {
      const daFase = linhas.filter((r) => r.etapa.fase === fase);
      return porMeses(fase, daFase, porStatus(daFase), fase);
    }).filter((f) => f.filhos.length),
    griffes: agrupar(linhas, (r) => r.dc_griffe || 'Sem griffe')
      .map(([griffe, l]) => porMeses(griffe, l, porStatus(l)))
      .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR')),
    blocos: [
      { ...embarques, itens: embarques.itens.sort((a, b) => a.nome.localeCompare(b.nome)).map((i) => ({ ...i, nome: formatDate(i.nome) || i.nome })) },
      bloco('Pendência Produto', produto.filter((p) => p.situacao === 'Passado'), (r) => (r.info_usar === 0 ? r.etapa.nome : r.status_calc) || 'Sem status'),
      bloco('Confirmar entrega na origem', comex.filter((p) => p.situacao === 'Confirmar entrega na origem'), (r) => r.processo_calc || 'Sem processo'),
      bloco('Pendente de SO', comex.filter((p) => p.situacao === 'Pendente de SO'), (r) => r.cd_pedido_sap || 'Sem pedido'),
    ],
    produto: ABAS_PRODUTO.map(([id, nome, inclui]) =>
      abaPendencia(
        id,
        nome,
        `Passado: sem follow-up ou com a entrega vencida, prazo contado de hoje. Futuro: marítimo com menos de ${PRAZO_ENTREGA} dias entre a entrega na origem e o recebimento.`,
        ['Passado', 'Futuro'],
        produto.filter(inclui),
      ),
    ),
    comex: abaPendencia(
      'comex',
      'Comex',
      `Prazo contado de hoje ou, no que aguarda embarque, da previsão de embarque. Em vermelho: menos de ${PRAZO_ENTREGA} dias, ou de ${PRAZO_EMBARQUE} depois do embarque, e consolidação acima de ${META_CONSOLIDACAO} dias. Recebimento previsto: embarque mais ${PRAZO_EMBARQUE} dias.`,
      situacoesComex,
      comex,
    ),
    consolidacao: { pedidos: medidos.length, foraDaMeta: medidos.filter(([, l]) => l.some((p) => p.consolidacao! > META_CONSOLIDACAO)).length },
  };
}

/** Colunas das listas, iguais na tela e no Excel */
export interface ColunaRelatorio {
  key: string;
  titulo: string;
  tipo?: 'quantidade' | 'data' | 'dias' | 'mes' | 'codigo';
  /** no Excel, em caracteres */
  largura: number;
  valor?: (r: any) => unknown;
}

const col = (key: string, titulo: string, largura: number, tipo?: ColunaRelatorio['tipo'], valor?: ColunaRelatorio['valor']): ColunaRelatorio => ({ key, titulo, largura, tipo, valor });
const MATERIAL = col('cd_material_pai', 'Material', 15);
const QUANTIDADE = col('nr_quantidade', 'Quantidade', 15, 'quantidade');
const GRIFFE = col('dc_griffe', 'Griffe', 25);
const PEDIDO = col('cd_pedido_sap', 'Pedido SAP', 15, 'codigo');
const PROCESSO = col('processo_calc', 'Processo', 20);
const CANAL = col('dc_canal', 'Canal', 16);
const GRUPO = col('dc_grupo', 'Grupo', 27);
const MODAL = col('dc_modal', 'Modal', 15);
const COMPRA = col('cd_compra', 'Compra', 12);
const RECEBIMENTO = col('dt_recebimento', 'Recebimento', 16, 'data');
const ENTREGA = col('entrega', 'Entrega na origem', 21, 'data');
const PRAZO = col('prazo', 'Prazo (dias)', 15, 'dias');
const ETAPA = col('etapa', 'Etapa', 31, undefined, (r) => r.etapa.nome);
const FORNECEDOR = col('status_fornecedor', 'Status fornecedor', 34, undefined, (r) => (r.info_usar === 1 ? r.status_calc : ''));

export const COLUNAS_PRODUTO: ColunaRelatorio[] = [
  col('situacao', 'Situação', 12), ETAPA, MATERIAL, QUANTIDADE, GRIFFE, ENTREGA, RECEBIMENTO, PRAZO, PEDIDO, CANAL, GRUPO, MODAL, FORNECEDOR, COMPRA,
];

export const COLUNAS_COMEX: ColunaRelatorio[] = [
  col('situacao', 'Situação', 29), PROCESSO, MATERIAL, QUANTIDADE, GRIFFE, ENTREGA, col('prev_embarque_calc', 'Embarque previsto', 21, 'data'),
  RECEBIMENTO, PRAZO, col('consolidacao', 'Consolidação (dias)', 22, 'dias'), col('recebimentoPrevisto', 'Recebimento previsto', 23, 'data'),
  PEDIDO, CANAL, GRUPO, MODAL, COMPRA,
];

export const COLUNAS_BASE: ColunaRelatorio[] = [
  ETAPA, COMPRA, CANAL, GRUPO, col('dc_linha', 'Linha', 18), GRIFFE, MATERIAL, PEDIDO, QUANTIDADE,
  col('dt_revised_delivery', 'Delivery', 16, 'data'), RECEBIMENTO, MODAL, PROCESSO, FORNECEDOR,
];

/** Só no Excel: o que a tela não mostra e quem monta tabela dinâmica usa */
export const COLUNAS_BASE_EXCEL: ColunaRelatorio[] = [
  ...COLUNAS_BASE,
  col('nr_anomes', 'Mês', 12, 'mes'), col('fase', 'Fase', 12, undefined, (r) => r.etapa.fase),
  col('entrega_calc', 'Entrega na origem', 21, 'data'), col('prev_embarque_calc', 'Embarque previsto', 21, 'data'), col('embarque_calc', 'Embarque', 16, 'data'),
  col('prev_atraque_calc', 'Atraque previsto', 20, 'data'), col('atraque_calc', 'Atraque', 16, 'data'),
  col('grupo_status', 'Status de origem', 36), col('status_calc', 'Status do follow-up', 34),
];

export const COLUNAS_DESPACHANTE: ColunaRelatorio[] = [
  col('dc_status_calculado', 'Status', 36), col('cd_embarque', 'Processo', 20), PEDIDO, MATERIAL, QUANTIDADE, GRUPO, col('dc_linha', 'Linha', 18), GRIFFE, CANAL,
  col('dc_fornecedor', 'Fornecedor', 26), col('cd_pedido_fornecedor', 'PI', 18, 'codigo'), MODAL, col('dt_delivery', 'Delivery', 16, 'data'), RECEBIMENTO,
  col('id_origem', 'ID origem', 16, 'codigo'), col('dt_entrega_origem_real', 'Entrega na origem', 21, 'data'), col('dt_etd', 'ETD', 16, 'data'), col('dt_atd', 'ATD', 16, 'data'),
  col('dt_eta', 'ETA', 16, 'data'), col('dt_ata', 'ATA', 16, 'data'), col('hbl', 'HBL', 22, 'codigo'), col('vessel', 'Navio', 26), col('ctnr', 'Contêiner', 18), col('dc_observacoes', 'Observações', 44),
];
