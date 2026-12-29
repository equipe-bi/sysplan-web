import type { LinhaImportacao, Relatorio } from '@/lib/controle-importacao';
import { formatMes } from '@/lib/utils';

/** Contas do Início. A compra é a mesma da Lista de Compras (vw_controle_compras_lista), sem as excluídas. */
export interface CompraInicio {
  cd_compra: number;
  dc_status: string;
  dc_canal: string | null;
  dc_grupo: string | null;
  dc_griffe: string | null;
  dc_fornecedor: string | null;
  nr_quantidade: number | null;
  /** FOB do pedido SAP e, sem ele, o negociado: em dólar, como na Lista de Compras */
  fob_calc: number | null;
  nr_preco_varejo: number | null;
  dt_recebimento: string;
  dt_delivery: string | null;
  dt_revised_delivery: string | null;
  cd_pedido_sap: string | null;
  dc_fup_produto: string | null;
}

export interface FollowAberto {
  cd_compra: number;
  dc_status_fornecedor: string | null;
  dt_inicio_followup: string | null;
}

export const DIMENSOES = [
  ['dc_grupo', 'Grupo'],
  ['dc_canal', 'Canal'],
  ['dc_griffe', 'Griffe'],
  ['dc_fornecedor', 'Fornecedor'],
] as const;
export type Dimensao = (typeof DIMENSOES)[number][0];

export type Tipo = 'produtos' | 'consumiveis' | 'tudo';
export const consumivel = (l: { dc_grupo: string | null }) => l.dc_grupo === 'MATERIAIS CONSUMIVEIS';
export const doTipo = (l: { dc_grupo: string | null }, tipo: Tipo) => tipo === 'tudo' || consumivel(l) === (tipo === 'consumiveis');

/** dias sem resposta do fornecedor para o follow-up entrar em "Precisa de ação" */
export const DIAS_SEM_RESPOSTA = 30;
/** delivery de compra em aberto a menos disto já precisa de pedido */
export const DIAS_PARA_FECHAR = 120;

const DIA = 86_400_000;
const somarDias = (dia: string, n: number) => new Date(Date.parse(dia) + n * DIA).toISOString().slice(0, 10);
const pecas = (l: { nr_quantidade: number | null }) => l.nr_quantidade ?? 0;
const semValor = (v: string | null) => !v || ['0', 'N/I', 'NI', '-'].includes(v.trim().toUpperCase()) || !v.trim();
/** nome para mostrar e agrupar: vazio, 0 e N/I são a mesma coisa */
export const nomeDe = (l: CompraInicio, campo: Dimensao) => (semValor(l[campo]) ? 'Não informado' : l[campo]!.trim());

export interface Totais {
  compras: number;
  pecas: number;
  fob: number;
  fobMedio: number | null;
  /** só o que tem preço de varejo */
  pvMedio: number | null;
}

export function totais(linhas: CompraInicio[]): Totais {
  let qtde = 0, fob = 0, comPreco = 0, varejo = 0;
  for (const l of linhas) {
    const n = pecas(l);
    qtde += n;
    fob += n * (l.fob_calc ?? 0);
    if (l.nr_preco_varejo) {
      comPreco += n;
      varejo += n * l.nr_preco_varejo;
    }
  }
  return { compras: linhas.length, pecas: qtde, fob, fobMedio: qtde ? fob / qtde : null, pvMedio: comPreco ? varejo / comPreco : null };
}

export const variacao = (atual: number | null, anterior: number | null) => (atual != null && anterior ? atual / anterior - 1 : null);

export interface MesRecebimento {
  mes: number;
  /** recebido ou com pedido feito */
  confirmado: number;
  aberto: number;
  anterior: number;
}

export function porMes(linhas: CompraInicio[], ano: number): MesRecebimento[] {
  const meses = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, confirmado: 0, aberto: 0, anterior: 0 }));
  for (const l of linhas) {
    const a = Number(l.dt_recebimento.slice(0, 4));
    const m = meses[Number(l.dt_recebimento.slice(5, 7)) - 1];
    if (a === ano) m[l.dc_status === 'ABERTO' ? 'aberto' : 'confirmado'] += pecas(l);
    else if (a === ano - 1) m.anterior += pecas(l);
  }
  return meses;
}

export interface LinhaAbertura extends Totais {
  nome: string;
  anterior: number;
  share: number;
}

/** Compras do ano por grupo, canal, griffe ou fornecedor, da maior para a menor */
export function abrirPor(linhas: CompraInicio[], campo: Dimensao, ano: number): LinhaAbertura[] {
  const grupos = new Map<string, { doAno: CompraInicio[]; anterior: number }>();
  let total = 0;
  for (const l of linhas) {
    const a = Number(l.dt_recebimento.slice(0, 4));
    if (a !== ano && a !== ano - 1) continue;
    const nome = nomeDe(l, campo);
    const g = grupos.get(nome) ?? { doAno: [], anterior: 0 };
    if (a === ano) {
      g.doAno.push(l);
      total += pecas(l);
    } else g.anterior += pecas(l);
    grupos.set(nome, g);
  }
  return [...grupos.entries()]
    .map(([nome, g]) => ({ nome, anterior: g.anterior, share: 0, ...totais(g.doAno) }))
    .map((g) => ({ ...g, share: total ? g.pecas / total : 0 }))
    .filter((g) => g.pecas > 0)
    .sort((a, b) => b.pecas - a.pecas || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Caminho da carteira. Do embarque em diante vale a etapa do Controle de Importação; antes, ou sem ela, o FUP produto da compra. */
const CAMINHO = ['Cor e desenvolvimento', 'Em produção', 'Pronto na origem', 'Aguardando embarque', 'Em trânsito', 'Na aduana', 'Desembaraço encerrado', 'Sem etapa'] as const;

export function ondeEsta(carteira: CompraInicio[], importacao: Map<number, LinhaImportacao>) {
  const etapas = CAMINHO.map((nome) => ({ nome, pecas: 0, compras: 0 }));
  for (const l of carteira) {
    const imp = importacao.get(l.cd_compra)?.etapa;
    const fup = Number(l.dc_fup_produto?.match(/^\d+/)?.[0] ?? 0);
    const i =
      imp?.fase === 'Encerrado' ? 6
      : imp?.fase === 'Aduana' ? 5
      : imp?.fase === 'Embarque' ? (/^Embarcado/.test(imp.nome) ? 4 : 3)
      : !imp && fup >= 10 ? 5
      : !imp && fup === 9 ? 4
      : !imp && fup === 8 ? 3
      : fup >= 7 ? 2
      : fup >= 5 ? 1
      : fup >= 1 ? 0
      : 7;
    etapas[i].pecas += pecas(l);
    etapas[i].compras++;
  }
  return etapas.filter((e, i) => e.compras > 0 || i < 6);
}

export interface Acao {
  nome: string;
  nota: string;
  compras: number;
  pecas: number;
  tela: string;
  rota: string;
}

/** O que está parado esperando alguém, do mais urgente ao menos */
export function precisaDeAcao(linhas: CompraInicio[], follows: FollowAberto[], rel: Relatorio, hoje: string): Acao[] {
  const carteira = linhas.filter((l) => l.dc_status === 'CARTEIRA');

  // compra com mais de um follow-up aberto conta uma vez; se algum já tem resposta, não está sem resposta
  const abertos = new Map<number, { desde: string; respondido: boolean }>();
  for (const f of follows) {
    const a = abertos.get(f.cd_compra) ?? { desde: '9999-12-31', respondido: false };
    if (f.dt_inicio_followup && f.dt_inicio_followup < a.desde) a.desde = f.dt_inicio_followup;
    if (f.dc_status_fornecedor && f.dc_status_fornecedor !== 'PENDENTE') a.respondido = true;
    abertos.set(f.cd_compra, a);
  }
  const limite = somarDias(hoje, -DIAS_SEM_RESPOSTA);
  const semResposta = carteira.filter((l) => {
    const f = abertos.get(l.cd_compra);
    return f && !f.respondido && f.desde <= limite;
  });

  const semPedido = carteira.filter((l) => semValor(l.cd_pedido_sap));
  const primeira = semPedido.reduce((m, l) => (l.dt_recebimento < m ? l.dt_recebimento : m), '9999-12-31');
  const fechar = linhas.filter((l) => {
    const delivery = l.dt_revised_delivery ?? l.dt_delivery;
    return l.dc_status === 'ABERTO' && !!delivery && delivery <= somarDias(hoje, DIAS_PARA_FECHAR);
  });

  // Internacional aparece na aba Vermelha e na Ótica: aqui cada compra conta uma vez
  const produto = [...new Map(rel.produto.flatMap((a) => a.linhas).map((p) => [p.cd_compra, p])).values()];

  const acao = (nome: string, nota: string, l: { nr_quantidade: number | null }[], tela: string, rota: string): Acao => ({
    nome, nota, compras: l.length, pecas: l.reduce((t, x) => t + pecas(x), 0), tela, rota,
  });
  return [
    acao('Recebimento vencido', 'na carteira, com a data já passada', carteira.filter((l) => l.dt_recebimento < hoje), 'lista_compras', '/compras'),
    acao('Pendência de produto', 'sem follow-up, entrega vencida ou prazo curto', produto, 'controle_importacao', '/controle-importacao'),
    acao('Embarque pendente', 'aguardando embarque ou confirmação do Comex', rel.comex.linhas, 'controle_importacao', '/controle-importacao'),
    acao('Fornecedor sem responder', `follow-up aberto há mais de ${DIAS_SEM_RESPOSTA} dias`, semResposta, 'followup_fornecedor', '/followup'),
    acao('Em aberto para fechar', `delivery em até ${DIAS_PARA_FECHAR} dias e compra ainda não fechada`, fechar, 'lista_compras', '/compras'),
    acao('Carteira sem pedido SAP', semPedido.length ? `a primeira chega em ${formatMes(primeira.slice(0, 7).replace('-', ''))}` : '', semPedido, 'lista_compras', '/compras'),
  ].filter((a) => a.compras > 0);
}
