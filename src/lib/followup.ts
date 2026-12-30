import { supabase } from '@/lib/supabase';
import { formatDate, formatNumber, hojeISO } from '@/lib/utils';

/** Uma compra no follow-up, como vem do banco (sysplan.fn_followup_lista). O que não existe não vem na resposta. */
export interface LinhaFollow {
  cd_follow_forn: number;
  cd_compra: number;
  dc_status?: string;
  dt_inicio?: string;
  dt_fim?: string;
  dc_fornecedor?: string;
  cd_pedido_fornecedor?: string;
  cd_material_fornecedor?: string;
  cd_material_pai?: string;
  cd_pedido_sap?: string;
  dc_grupo?: string;
  dc_canal?: string;
  dc_linha?: string;
  dc_griffe?: string;
  nr_quantidade?: number;
  /** Em aberto: a data de hoje da compra. Respondido: a que foi no arquivo */
  dt_delivery?: string;
  dt_recebimento?: string;
  dc_modal?: string;
  /** Em aberto: já está no acompanhamento e sai da lista na próxima exportação. Respondido: foi baixado por isso */
  embarcado?: true;
  dc_status_fornecedor?: string;
  dc_observacao_fornecedor?: string;
  dt_proposta?: string;
  dc_numero_bl?: string;
  dc_avaliacao_fornecedor?: string;
  dc_avaliacao_comprador?: string;
  dc_observacao_avaliacao?: string;
  dt_novo_recebimento?: string;
  dt_novo_delivery?: string;
  dc_novo_modal?: string;
  /** Em aberto: o que o fornecedor respondeu da última vez */
  ult_status?: string;
  ult_observacao?: string;
  ult_em?: string;
}

export type Modo = 'aguardando' | 'respondidos';
export type Prazo = 'vencido' | 'd30' | 'd60' | 'depois' | 'sem_data' | 'embarcou';
export type Resposta = 'pronta' | 'producao' | 'espera' | 'nao_iniciada' | 'outra' | 'embarcada' | 'recebida';
export type SituacaoFollow = Prazo | Resposta;

interface Visual { nome: string; barra: string; selo: string }
const NEUTRO = 'bg-accent text-foreground';

export const PRAZOS: Record<Prazo, Visual> = {
  vencido: { nome: 'Vencido', barra: 'bg-neg', selo: 'bg-neg-soft text-neg' },
  d30: { nome: 'Até 30 dias', barra: 'bg-warn', selo: 'bg-warn-soft text-warn' },
  d60: { nome: '31 a 60', barra: 'bg-info', selo: 'bg-info-soft text-info' },
  depois: { nome: 'Depois', barra: 'bg-pos', selo: 'bg-pos-soft text-pos' },
  sem_data: { nome: 'Sem data', barra: 'bg-foreground', selo: NEUTRO },
  embarcou: { nome: 'Embarcou', barra: 'bg-border-forte', selo: NEUTRO },
};

export const RESPOSTAS: Record<Resposta, Visual> = {
  nao_iniciada: { nome: 'Não iniciou', barra: 'bg-neg', selo: 'bg-neg-soft text-neg' },
  espera: { nome: 'Aguarda', barra: 'bg-warn', selo: 'bg-warn-soft text-warn' },
  producao: { nome: 'Produção', barra: 'bg-info', selo: 'bg-info-soft text-info' },
  pronta: { nome: 'Pronta', barra: 'bg-pos', selo: 'bg-pos-soft text-pos' },
  outra: { nome: 'Outra', barra: 'bg-foreground', selo: NEUTRO },
  embarcada: { nome: 'Embarcou', barra: 'bg-subtle', selo: NEUTRO },
  recebida: { nome: 'Recebida', barra: 'bg-border-forte', selo: NEUTRO },
};

const DIA = 86_400_000;
/** Dias de `de` até `ate`; negativo quando `ate` vem antes */
export const diasEntre = (de?: string, ate?: string) => (de && ate ? Math.round((Date.parse(ate) - Date.parse(de)) / DIA) : null);

/** Sem PI não vai no arquivo do fornecedor (mesma regra do banco) */
export const semPi = (l: LinhaFollow) => !l.cd_pedido_fornecedor || l.cd_pedido_fornecedor === 'N/I';
export const vaiNoArquivo = (l: LinhaFollow) => !l.embarcado && !semPi(l);

export function situacaoDe(l: Partial<LinhaFollow>, modo: Modo, hoje = hojeISO()): SituacaoFollow {
  if (modo === 'aguardando') {
    if (l.embarcado) return 'embarcou';
    const dias = diasEntre(hoje, l.dt_delivery);
    if (dias == null) return 'sem_data';
    return dias < 0 ? 'vencido' : dias <= 30 ? 'd30' : dias <= 60 ? 'd60' : 'depois';
  }
  if (l.dc_status === 'ESTOQUE') return 'recebida';
  if (l.embarcado) return 'embarcada';
  const s = (l.dc_status_fornecedor ?? '').toUpperCase();
  if (/^(READY|DELIVERED)/.test(s)) return 'pronta';
  if (/^NOT STARTED/.test(s)) return 'nao_iniciada';
  if (/^IN PRODUCTION/.test(s)) return 'producao';
  if (/^WAITING/.test(s)) return 'espera';
  return 'outra';
}

export const visualDe = (s: SituacaoFollow): Visual => ({ ...PRAZOS, ...RESPOSTAS })[s];

const dias = (n: number) => `${formatNumber(n, 0)} ${n === 1 ? 'dia' : 'dias'}`;

/** "vencido há 12 dias", "em 40 dias"; na lista (`curto`), só "há 12 dias" */
export function prazoTexto(l: LinhaFollow, curto = false, hoje = hojeISO()) {
  if (l.embarcado) return 'já embarcou';
  const n = diasEntre(hoje, l.dt_delivery);
  if (n == null) return '';
  return n < 0 ? `${curto ? '' : 'vencido '}há ${dias(-n)}` : n === 0 ? 'vence hoje' : `em ${dias(n)}`;
}

/** Quanto a proposta muda o delivery: "+12 dias", "sem mudança" */
export function mudancaTexto(de?: string, para?: string) {
  const n = diasEntre(de, para);
  if (n == null) return '';
  return n === 0 ? 'sem mudança' : `${n > 0 ? '+' : '−'}${dias(Math.abs(n))}`;
}

/** Status que ainda não é resposta */
export const pendente = (s?: string) => !s || s.toUpperCase() === 'PENDENTE';

/** O que o fornecedor disse por último: a resposta deste follow ou, enquanto não vem, a do anterior */
export function ultimaResposta(l: LinhaFollow) {
  if (!pendente(l.dc_status_fornecedor)) return { status: l.dc_status_fornecedor!, observacao: l.dc_observacao_fornecedor, em: l.dt_fim };
  return l.ult_status ? { status: l.ult_status, observacao: l.ult_observacao, em: l.ult_em } : null;
}

const colecaoDe = (l: LinhaFollow) => (['ESSENTIAL', 'CHILLI BEANS', 'PREMIUM'].includes(l.dc_linha ?? '') ? l.dc_linha : l.dc_griffe);
export const produtoDe = (l: LinhaFollow) => [l.dc_grupo, l.dc_canal, colecaoDe(l)].filter(Boolean).join(' · ');
/** Na lista o canal vai com três letras: "MULTI VER | CHILLI BEANS" */
export const produtoCurto = (l: LinhaFollow) => [[l.dc_grupo, l.dc_canal?.slice(0, 3)].filter(Boolean).join(' '), colecaoDe(l)].filter(Boolean).join(' | ');

export const respostaTexto = (l: LinhaFollow) => {
  const u = ultimaResposta(l);
  return u ? [u.em && formatDate(u.em), u.observacao].filter(Boolean).join(' · ') : '';
};

export async function buscarFollowups(modo: Modo): Promise<LinhaFollow[]> {
  const { data, error } = await supabase.rpc('fn_followup_lista', { p_respondidos: modo === 'respondidos' });
  if (error) throw error;
  return data as LinhaFollow[];
}
