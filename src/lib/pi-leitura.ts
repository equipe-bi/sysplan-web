import * as XLSX from 'xlsx';
import { chamar } from '@/lib/supabase';
import { comprimirImagem } from '@/lib/imagem';
import { ehRotulo } from '@/lib/pi-parser';
import { LISTAS_PI, NOMES_CAMPOS, mudou, type CampoPI } from '@/lib/pi-compra';
import type { Compra } from '@/types';

/**
 * Leitura da PI por IA: a planilha, o que o sistema leu dela e a compra vão ao Napalma, que pergunta à IA o que as
 * regras fixas não pegam. Ela só aponta e sugere; nada muda na compra sem a pessoa usar a sugestão e salvar.
 */
export interface PontoIA {
  id: number;
  gravidade: 'erro' | 'conferir';
  campo: CampoPI | 'geral';
  titulo: string;
  detalhe: string;
  /** célula da planilha: "C14" ou "PI SOLAR!C14" */
  onde: string | null;
  sugestao: string | null;
}
export interface Leitura {
  resumo: string;
  pontos: PontoIA[];
}
export interface AbaPI {
  aba: string;
  celulas: [string, string][];
}

/** Banco, conta, contato, endereço e registro fiscal: não têm a ver com a conferência e não saem daqui */
const SIGILO = /\bbank|swift|iban|benefici|\baccount\b|\btel\b|phone|\bfax\b|e-?mail|@|wechat|whats ?app|add?ress|\bcontact|\battn\b|\ba\/c\b|cnpj|inscri[cç][aã]o|\bcep\b|rodovia|routing|\broom \d|building|\bstreet\b|\broad\b|\brd\b|industrial|zhejiang|\bchina\b|galp[aã]o|responsible/i;
/** Conta ou telefone solto no meio de outro texto */
const NUMERO_LONGO = /\d(?: ?\d){10,}/g;
const LIMITE_TEXTO = 45_000;

/** Células preenchidas das abas visíveis, com o endereço de cada uma e sem os dados bancários e de contato */
export function celulasPI(buffer: ArrayBuffer): AbaPI[] {
  const wb = XLSX.read(buffer, { cellDates: true });
  let livre = LIMITE_TEXTO;
  return wb.SheetNames.filter((_, i) => !wb.Workbook?.Sheets?.[i]?.Hidden).flatMap((aba) => {
    const ws = wb.Sheets[aba];
    if (!ws?.['!ref']) return [];
    const { s, e } = XLSX.utils.decode_range(ws['!ref']);
    const celulas: [string, string][] = [];
    for (let r = s.r; r <= e.r; r++) {
      // depois de um rótulo de banco ou contato, o que vem à direita é o valor dele
      let sigilo = false;
      for (let c = s.c; c <= e.c; c++) {
        const id = XLSX.utils.encode_cell({ r, c });
        const v = ws[id]?.v;
        if (v == null || v === '') continue;
        const texto = (v instanceof Date ? v.toISOString().slice(0, 10) : String(typeof v === 'number' ? v : ws[id].w ?? v)).trim();
        if (!texto) continue;
        if (SIGILO.test(texto)) sigilo = true;
        else if (ehRotulo(texto)) sigilo = false;
        if (sigilo) continue;
        const curto = texto.replace(NUMERO_LONGO, '(número)').slice(0, 300);
        livre -= curto.length + id.length;
        if (livre < 0) return celulas.length ? [{ aba, celulas }] : [];
        celulas.push([id, curto]);
      }
    }
    return celulas.length ? [{ aba, celulas }] : [];
  });
}

const base64 = async (b: Blob) => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};

export interface PedidoLeitura {
  compra: Partial<Compra>;
  daPI: Partial<Compra>;
  arquivo: string | null;
  /** aba que o sistema leu */
  aba: string | null;
  planilha: AbaPI[];
  cores: unknown[];
  foto: Blob | null;
  opcoes: Partial<Record<CampoPI, string[]>>;
}

export async function lerComIA(p: PedidoLeitura, signal: AbortSignal): Promise<Leitura> {
  const campos = (c: Partial<Compra>) => Object.fromEntries(NOMES_CAMPOS.flatMap((k) => (c[k] != null && c[k] !== '' ? [[k, c[k]]] : [])));
  // foto que o navegador não abre (EMF, por exemplo) fica de fora; a leitura segue
  const foto = p.foto ? await comprimirImagem(p.foto, 220 * 1024, 1000).then(base64).catch(() => null) : null;
  const r = await chamar('/api/sysplan/pi/conferir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ compra: p.compra.cd_compra, arquivo: p.arquivo, aba: p.aba, planilha: p.planilha, tela: campos(p.compra), lidos: campos(p.daPI), cores: p.cores, opcoes: p.opcoes, foto }),
    signal,
  });
  const corpo = (await r.json().catch(() => null)) as { resumo?: string; pontos?: Omit<PontoIA, 'id'>[]; message?: string } | null;
  if (!r.ok || !corpo?.pontos) throw new Error(corpo?.message ?? 'A IA não respondeu agora. Tente de novo.');
  return { resumo: corpo.resumo ?? '', pontos: corpo.pontos.map((x, id) => ({ ...x, id })) };
}

/** Valor da sugestão pronto para o campo; null quando não serve para ele, não está na lista ou já é o da tela */
export function valorSugerido(ponto: PontoIA, compra: Partial<Compra>, opcoes: Partial<Record<CampoPI, string[]>>): string | number | null {
  const { campo } = ponto;
  const s = ponto.sugestao?.trim();
  // grupo e FOB médio não se editam nesta tela
  if (!s || campo === 'geral' || campo === 'dc_grupo' || campo === 'nr_fob_negociado' || campo === 'cd_essential') return null;
  let valor: string | number | null = s.slice(0, 200);
  if (campo.startsWith('nr_')) {
    const n = Number(s);
    valor = Number.isFinite(n) && n > 0 ? n : null;
  } else if (campo.startsWith('dt_')) valor = /^20\d{2}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) ? s : null;
  else if (LISTAS_PI[campo]) valor = opcoes[campo]?.find((o) => o.toUpperCase() === s.toUpperCase()) ?? null;
  return valor != null && mudou(campo, { ...compra, [campo]: valor }, compra as Compra) ? valor : null;
}
