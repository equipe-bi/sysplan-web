/** Pedidos SAP que chegaram em mais de um embarque: cada embarque ganha um pedido ajustado (o original e uma letra). */
export type Situacao = 'falta' | 'abrir' | 'aberta' | 'antigo';

export interface EmbarqueFup {
  pecas: number;
  status: string | null;
  embarque: string | null;
  embarcou: boolean;
  atraque: string | null;
  atracou: boolean;
}

export interface CompraDoPedido {
  cd_compra: number;
  cd_pedido_sap: string;
  cd_material_pai: string;
  nr_quantidade: number | null;
  dt_recebimento: string | null;
  dc_fornecedor: string | null;
  dc_griffe: string | null;
}

export interface LinhaMultiplo {
  codigo: number;
  cd_pedido_sap: string;
  cd_material_pai: string;
  cd_embarque: string;
  cd_pedido_sap_ajuste: string | null;
  fup: EmbarqueFup | null;
  compra: CompraDoPedido | null;
  situacao: Situacao;
  /** só nas que faltam: o pedido sugerido e a compra que já existe com ele */
  sugestao: string;
  compraSugerida: CompraDoPedido | null;
}

export interface GrupoPedido {
  chave: string;
  pedido: string;
  material: string;
  fornecedor: string;
  griffe: string;
  pecas: number;
  linhas: LinhaMultiplo[];
}

const par = (pedido: unknown, material: unknown) => `${pedido ?? ''}|${material ?? ''}`;

/** IMP-1745/24 vem antes de IMP-0196/25; os códigos antigos, sem ano, ficam no começo */
const ordemEmbarque = (e: string) => {
  const [, numero, ano] = /(\d+)\/(\d{2})$/.exec(e) ?? [];
  return numero ? Number(ano) * 1e6 + Number(numero) : 0;
};

/** Primeira letra livre do pedido; o pedido sem letra ocupa o lugar do A */
function proximaLetra(pedido: string, usados: Set<string>) {
  for (let l = usados.has(pedido) ? 66 : 65; l <= 90; l++) {
    const ajuste = pedido + String.fromCharCode(l);
    if (!usados.has(ajuste)) return ajuste;
  }
  return '';
}

/**
 * Junta o de-para com o FUP Comex e com a Lista de Compras, um grupo por pedido e material pai. A sugestão de quem falta
 * segue, nesta ordem: o que o mesmo embarque recebeu em outro material do pedido, a compra já aberta com a mesma
 * quantidade, a primeira letra livre.
 */
export function montarGrupos(depara: any[], fup: any[], compras: CompraDoPedido[]): GrupoPedido[] {
  const porEmbarque = new Map<string, EmbarqueFup>();
  for (const f of fup) {
    const chave = `${par(f.cd_pedido_sap, f.cd_material_pai)}|${f.cd_embarque}`;
    const e = porEmbarque.get(chave) ?? { pecas: 0, status: f.dc_status_comex, embarque: null, embarcou: false, atraque: null, atracou: false };
    e.pecas += Number(f.nr_quantidade ?? 0);
    e.embarque ??= f.dt_embarque_real ?? f.dt_previsao_embarque ?? null;
    e.embarcou ||= !!f.dt_embarque_real;
    e.atraque ??= f.dt_atraque_real ?? f.dt_previsao_atraque ?? null;
    e.atracou ||= !!f.dt_atraque_real;
    porEmbarque.set(chave, e);
  }
  const divididoEm = new Map<string, number>();
  for (const k of porEmbarque.keys()) {
    const chave = k.slice(0, k.lastIndexOf('|'));
    divididoEm.set(chave, (divididoEm.get(chave) ?? 0) + 1);
  }
  const ajustados = new Set(depara.filter((d) => String(d.cd_pedido_sap_ajuste ?? '').trim()).map((d) => `${par(d.cd_pedido_sap, d.cd_material_pai)}|${d.cd_embarque}`));
  const vistos = new Set<string>();
  const porPedido = new Map(compras.map((c) => [par(c.cd_pedido_sap, c.cd_material_pai), c]));

  const grupos = new Map<string, GrupoPedido>();
  for (const d of depara) {
    const chave = par(d.cd_pedido_sap, d.cd_material_pai);
    const g: GrupoPedido = grupos.get(chave) ?? { chave, pedido: d.cd_pedido_sap ?? '', material: d.cd_material_pai ?? '', fornecedor: '', griffe: '', pecas: 0, linhas: [] };
    const ajuste = String(d.cd_pedido_sap_ajuste ?? '').trim();
    const embarque = `${chave}|${d.cd_embarque}`;
    const e = porEmbarque.get(embarque) ?? null;
    // pendente que saiu do FUP, que deixou de estar dividido ou que entrou repetido não pede ajuste
    if (!ajuste) {
      if (!e || divididoEm.get(chave)! < 2 || ajustados.has(embarque) || vistos.has(embarque)) continue;
      vistos.add(embarque);
    }
    const compra = (ajuste && porPedido.get(par(ajuste, d.cd_material_pai))) || null;
    g.linhas.push({ ...d, cd_embarque: d.cd_embarque ?? '', cd_pedido_sap_ajuste: ajuste || null, fup: e, compra, sugestao: '', compraSugerida: null, situacao: !ajuste ? 'falta' : compra ? 'aberta' : e ? 'abrir' : 'antigo' });
    g.pecas += e?.pecas ?? 0;
    g.fornecedor ||= compra?.dc_fornecedor ?? '';
    g.griffe ||= compra?.dc_griffe ?? '';
    grupos.set(chave, g);
  }

  const doPedido = new Map<string, Map<string, string>>();
  for (const g of grupos.values()) {
    const mapa = doPedido.get(g.pedido) ?? new Map<string, string>();
    for (const l of g.linhas) if (l.cd_pedido_sap_ajuste) mapa.set(l.cd_embarque, l.cd_pedido_sap_ajuste);
    doPedido.set(g.pedido, mapa);
  }
  for (const g of grupos.values()) {
    g.linhas.sort((a, b) => ordemEmbarque(a.cd_embarque) - ordemEmbarque(b.cd_embarque) || a.cd_embarque.localeCompare(b.cd_embarque));
    const usados = new Set<string>(g.linhas.map((l) => l.cd_pedido_sap_ajuste ?? '').filter(Boolean));
    const daLista = compras.filter((c) => c.cd_material_pai === g.material && c.cd_pedido_sap?.startsWith(g.pedido) && c.cd_pedido_sap !== g.pedido);
    for (const l of g.linhas) {
      if (l.situacao !== 'falta') continue;
      const irmao = doPedido.get(g.pedido)?.get(l.cd_embarque);
      const mesmaQtde = daLista.find((c) => !usados.has(c.cd_pedido_sap) && !!l.fup?.pecas && Number(c.nr_quantidade) === l.fup.pecas);
      l.sugestao = (irmao && !usados.has(irmao) ? irmao : mesmaQtde?.cd_pedido_sap) ?? proximaLetra(g.pedido, usados);
      l.compraSugerida = porPedido.get(par(l.sugestao, g.material)) ?? null;
      if (l.sugestao) usados.add(l.sugestao);
    }
    const base = compras.find((c) => c.cd_material_pai === g.material && c.cd_pedido_sap?.startsWith(g.pedido));
    g.fornecedor ||= base?.dc_fornecedor ?? '';
    g.griffe ||= base?.dc_griffe ?? '';
  }

  const peso = (g: GrupoPedido) => (g.linhas.some((l) => l.situacao === 'falta') ? 0 : g.linhas.some((l) => l.situacao === 'abrir') ? 1 : 2);
  return [...grupos.values()].sort((a, b) => peso(a) - peso(b) || b.pedido.localeCompare(a.pedido) || a.material.localeCompare(b.material));
}
