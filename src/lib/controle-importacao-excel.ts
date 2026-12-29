import type { Cell, Workbook, Worksheet } from 'exceljs';
import {
  COLUNAS_BASE_EXCEL, COLUNAS_COMEX, COLUNAS_DESPACHANTE, COLUNAS_PRODUTO, META_CONSOLIDACAO,
  type AbaPendencia, type Bloco, type ColunaRelatorio, type LinhaMeses, type Relatorio,
} from '@/lib/controle-importacao';
import type { Fase } from '@/lib/etapas-importacao';
import { abrirExcelJS } from '@/lib/excel';
import { formatMes, formatNumber, formatPercent } from '@/lib/utils';

/** Relatório do Controle de Importação: Resumo, uma aba por pendência e as duas bases */

const AZUL = 'FF1E3A8A';
const AZUL_CLARO = 'FFC9D4F0';
const TINTA = 'FF141414';
const TEXTO = 'FF121212';
const APAGADO = 'FF5B5B57';
const ROTULO = 'FF8B8B86';
const LINHA = 'FFE5E5E1';
const TOTAL = 'FFF2F2F0';
const VERMELHO = 'FFC4321F';
const BRANCO = 'FFFFFFFF';
const COR_FASE: Record<Fase, string> = { Produto: 'FF9A5A06', Embarque: 'FF2C55C9', Aduana: AZUL, Encerrado: 'FF11734F' };

const NUMERO = '#,##0;-#,##0;"—"';
const DATA = 'dd/mm/yyyy';

export const fonte = (extra: object = {}) => ({ name: 'Segoe UI', size: 10, color: { argb: TEXTO }, ...extra });
export const cor = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });
export const fio = (argb = LINHA, style: 'thin' | 'medium' = 'thin') => ({ style, color: { argb } });

/** O Excel guarda a data sem fuso; em UTC o dia não muda */
const data = (iso: unknown) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00Z`) : null);

function valorDe(r: any, c: ColunaRelatorio) {
  const v = c.valor ? c.valor(r) : r[c.key];
  if (v == null || v === '') return null;
  if (c.tipo === 'data') return data(v);
  if (c.tipo === 'mes') return formatMes(v as string);
  return c.tipo === 'codigo' ? String(v) : v;
}

const FORMATO: Partial<Record<NonNullable<ColunaRelatorio['tipo']>, string>> = { quantidade: '#,##0', data: DATA, dias: '0' };
const letra = (n: number): string => (n > 26 ? letra(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

/** Faixa azul do alto: título e filtros à esquerda, números na mesma altura à direita */
export function faixa(ws: Worksheet, titulo: string, contexto: string, ate: number, numeros: { rotulo: string; valor: number | string; de: number; ate: number }[]) {
  [8, 26, 18, 8].forEach((altura, i) => {
    const linha = ws.getRow(i + 1);
    linha.height = altura;
    for (let c = 1; c <= ate; c++) linha.getCell(c).fill = cor(AZUL);
  });
  const t = ws.getCell(2, 2);
  t.value = titulo;
  t.font = fonte({ size: 16, bold: true, color: { argb: BRANCO } });
  t.alignment = { vertical: 'middle' };
  const s = ws.getCell(3, 2);
  s.value = contexto;
  s.font = fonte({ size: 9, color: { argb: AZUL_CLARO } });
  s.alignment = { vertical: 'middle' };
  for (const n of numeros) {
    if (n.ate > n.de) for (const l of [2, 3]) ws.mergeCells(l, n.de, l, n.ate);
    const v = ws.getCell(2, n.de);
    v.value = n.valor;
    v.numFmt = '#,##0';
    v.font = fonte({ size: 16, bold: true, color: { argb: BRANCO } });
    v.alignment = { horizontal: 'right', vertical: 'middle' };
    const r = ws.getCell(3, n.de);
    r.value = n.rotulo;
    r.font = fonte({ size: 9, color: { argb: AZUL_CLARO } });
    r.alignment = { horizontal: 'right', vertical: 'middle' };
  }
}

export function cabecalho(c: Cell, texto: string, direita = false) {
  c.value = texto;
  c.font = fonte({ size: 9, bold: true, color: { argb: BRANCO } });
  c.fill = cor(TINTA);
  c.alignment = { horizontal: direita ? 'right' : 'left', vertical: 'middle', indent: 1 };
}

export const pagina = (linhas?: string) => ({
  orientation: 'landscape' as const,
  paperSize: 9,
  fitToPage: true,
  fitToWidth: 1,
  fitToHeight: 0,
  printTitlesRow: linhas,
  margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
});

/** Tabela de linhas soltas, a partir de (linha, coluna): cabeçalho escuro, fio fino e, com `total`, a soma do que o filtro deixar */
export function tabela(ws: Worksheet, colunas: ColunaRelatorio[], dados: any[], linha: number, coluna: number, opcoes: { total?: boolean; estilo?: (c: Cell, r: any, col: ColunaRelatorio) => void; separa?: (r: any, anterior: any) => boolean } = {}) {
  const direita = (c: ColunaRelatorio) => c.tipo === 'quantidade' || c.tipo === 'dias';
  ws.getRow(linha).height = 22;
  colunas.forEach((c, i) => {
    ws.getColumn(coluna + i).width = c.largura;
    cabecalho(ws.getCell(linha, coluna + i), c.titulo, direita(c));
  });
  const estilos = colunas.map((c) => ({
    font: fonte({ size: 9.5, bold: c.tipo === 'quantidade' }),
    alignment: { horizontal: direita(c) ? ('right' as const) : ('left' as const), vertical: 'middle' as const, indent: 1 },
    border: { bottom: fio() },
    ...(c.tipo && FORMATO[c.tipo] ? { numFmt: FORMATO[c.tipo] } : {}),
  }));
  dados.forEach((r, i) => {
    const l = ws.getRow(linha + 1 + i);
    l.height = 17;
    const nova = i > 0 && opcoes.separa?.(r, dados[i - 1]);
    colunas.forEach((c, j) => {
      const celula = l.getCell(coluna + j);
      celula.value = valorDe(r, c) as any;
      // cópia: o estilo de uma célula em alerta não pode vazar para as seguintes
      celula.style = { ...estilos[j], ...(nova ? { border: { ...estilos[j].border, top: fio(ROTULO, 'medium') } } : {}) };
      opcoes.estilo?.(celula, r, c);
    });
  });
  const ultima = linha + dados.length;
  ws.autoFilter = { from: { row: linha, column: coluna }, to: { row: Math.max(ultima, linha), column: coluna + colunas.length - 1 } };
  if (!opcoes.total) return;
  const l = ws.getRow(ultima + 1);
  l.height = 20;
  colunas.forEach((c, j) => {
    const celula = l.getCell(coluna + j);
    celula.fill = cor(TOTAL);
    celula.font = fonte({ bold: true });
    celula.border = { top: fio(ROTULO) };
    celula.alignment = { horizontal: direita(c) ? 'right' : 'left', vertical: 'middle', indent: 1 };
    if (j === 0) celula.value = dados.length ? 'Total' : 'Nenhuma no período';
    if (c.tipo === 'quantidade' && dados.length) {
      const f = `${letra(coluna + j)}${linha + 1}:${letra(coluna + j)}${ultima}`;
      celula.value = { formula: `SUBTOTAL(109,${f})`, result: dados.reduce((t, r) => t + (r[c.key] ?? 0), 0) };
      celula.numFmt = '#,##0';
    }
  });
}

export function rotulo(ws: Worksheet, linha: number, coluna: number, texto: string) {
  const c = ws.getCell(linha, coluna);
  c.value = texto.toUpperCase();
  c.font = fonte({ size: 9, bold: true, color: { argb: ROTULO } });
  c.alignment = { vertical: 'middle' };
  ws.getRow(linha).height = 20;
}

/** Grupo em negrito com os itens recuados embaixo, um mês por coluna. Devolve a última linha usada. */
function quadroMeses(ws: Worksheet, linha: number, titulo: string, grupos: LinhaMeses[], rel: Relatorio, recolhe: boolean) {
  const { meses } = rel;
  const total = 3 + meses.length;
  rotulo(ws, linha, 2, titulo);
  const cab = linha + 1;
  ws.getRow(cab).height = 22;
  cabecalho(ws.getCell(cab, 2), titulo === 'Temas' ? 'Griffe' : 'Status');
  meses.forEach((m, i) => cabecalho(ws.getCell(cab, 3 + i), formatMes(m), true));
  cabecalho(ws.getCell(cab, total), 'Total', true);
  cabecalho(ws.getCell(cab, total + 1), 'Share', true);

  let l = cab;
  const escrever = (g: LinhaMeses, filho: boolean) => {
    l += 1;
    const r = ws.getRow(l);
    r.height = filho ? 16.5 : 19;
    if (filho && recolhe) r.outlineLevel = 1;
    const nome = r.getCell(2);
    nome.value = g.nome;
    nome.alignment = { vertical: 'middle', indent: filho ? 3 : 1 };
    meses.forEach((m, i) => { r.getCell(3 + i).value = g.porMes[m] ?? 0; });
    r.getCell(total).value = g.total;
    r.getCell(total + 1).value = rel.total ? g.total / rel.total : 0;
    for (let c = 2; c <= total + 1; c++) {
      const celula = r.getCell(c);
      celula.font = fonte({ size: filho ? 9.5 : 10, bold: !filho, color: { argb: filho ? APAGADO : TEXTO } });
      celula.border = { bottom: fio(), ...(filho ? {} : { top: fio() }) };
      if (c > 2) {
        celula.numFmt = c === total + 1 ? '0%' : NUMERO;
        celula.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };
      }
    }
    if (g.fase && !filho) nome.font = fonte({ bold: true, color: { argb: COR_FASE[g.fase] } });
  };
  for (const g of grupos) {
    const primeira = l + 1;
    escrever(g, false);
    // um status só, com o nome da própria fase, não se repete
    if (!(g.filhos.length === 1 && g.filhos[0].nome === g.nome)) g.filhos.forEach((f) => escrever(f, true));
    if (g.fase) for (let i = primeira; i <= l; i++) ws.getCell(i, 1).fill = cor(COR_FASE[g.fase]);
  }
  ws.addConditionalFormatting({
    ref: `${letra(total + 1)}${cab + 1}:${letra(total + 1)}${Math.max(l, cab + 1)}`,
    rules: [{ type: 'dataBar', priority: 1, cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }], color: { argb: 'FFC9C9C4' }, gradient: false } as any],
  });
  l += 1;
  ws.getRow(l).height = 20;
  for (let c = 2; c <= total + 1; c++) {
    const celula = ws.getCell(l, c);
    celula.fill = cor(TOTAL);
    celula.font = fonte({ bold: true });
    celula.border = { top: fio(ROTULO) };
    celula.alignment = { horizontal: c === 2 ? 'left' : 'right', vertical: 'middle', indent: 1 };
    if (c === 2) celula.value = 'Total';
    else if (c === total + 1) { celula.value = rel.total ? 1 : 0; celula.numFmt = '0%'; }
    else {
      celula.value = c === total ? rel.total : grupos.reduce((t, g) => t + (g.porMes[meses[c - 3]] ?? 0), 0);
      celula.numFmt = NUMERO;
    }
  }
  return l;
}

function quadroBloco(ws: Worksheet, linha: number, coluna: number, b: Bloco) {
  rotulo(ws, linha, coluna, b.titulo);
  let l = linha;
  const escrever = (nome: string, valor: number | null, total: boolean) => {
    l += 1;
    [nome, valor].forEach((v, i) => {
      const c = ws.getCell(l, coluna + i);
      c.value = v;
      c.font = fonte({ size: 9.5, bold: total || i === 1, color: { argb: valor == null ? ROTULO : TEXTO } });
      c.border = { [total ? 'top' : 'bottom']: fio(total ? ROTULO : LINHA) };
      c.numFmt = NUMERO;
      c.alignment = { horizontal: i ? 'right' : 'left', vertical: 'middle', indent: 1 };
      if (total) c.fill = cor(TOTAL);
    });
  };
  if (!b.itens.length) escrever('Nenhuma no período', null, false);
  b.itens.forEach((i) => escrever(i.nome, i.pecas, false));
  if (b.itens.length > 1) escrever('Total', b.total, true);
  return l;
}

function abaResumo(wb: Workbook, rel: Relatorio, contexto: string) {
  const ws = wb.addWorksheet('Resumo', { properties: { tabColor: { argb: AZUL }, outlineLevelRow: 1, outlineProperties: { summaryBelow: false, summaryRight: false } }, views: [{ showGridLines: false }], pageSetup: pagina() });
  // status, um mês por coluna, total, share, um vão e os quadros do lado
  const total = 3 + rel.meses.length;
  const lado = total + 3;
  ws.getColumn(1).width = 1.4;
  ws.getColumn(2).width = 36;
  for (let c = 3; c <= total + 1; c++) ws.getColumn(c).width = 12;
  ws.getColumn(lado - 1).width = 4;
  ws.getColumn(lado).width = 36;
  ws.getColumn(lado + 1).width = 18;
  faixa(ws, 'Controle de Importação', contexto, lado + 1, [
    { rotulo: 'peças no período', valor: rel.total, de: total, ate: total + 1 },
    { rotulo: 'pendência Produto', valor: rel.blocos[1].total, de: lado, ate: lado },
    { rotulo: 'pendência Comex', valor: rel.comex.resumo.reduce((t, s) => t + s.pecas, 0), de: lado + 1, ate: lado + 1 },
  ]);
  const esquerda = quadroMeses(ws, 6, 'Status por mês de recebimento', rel.fases, rel, false);
  let direita = 5;
  for (const b of rel.blocos) direita = quadroBloco(ws, direita + 1, lado, b) + 1;
  quadroMeses(ws, Math.max(esquerda, direita) + 2, 'Temas', rel.griffes, rel, true);
}

function abaLista(wb: Workbook, nome: string, titulo: string, aba: AbaPendencia, colunas: ColunaRelatorio[], contexto: string, numeros: { rotulo: string; valor: number | string }[], tom: string) {
  const ws = wb.addWorksheet(nome, { properties: { tabColor: { argb: tom } }, views: [{ state: 'frozen', ySplit: 6, showGridLines: false }], pageSetup: pagina('6:6') });
  ws.getColumn(1).width = 1.4;
  tabela(ws, colunas, aba.linhas, 6, 2, {
    total: true,
    separa: (r, anterior) => r.situacao !== anterior.situacao,
    estilo: (c, r, col) => {
      if (col.key === 'situacao') c.font = fonte({ size: 9.5, bold: true });
      const alerta = ((col.key === 'prazo' || col.key === 'recebimentoPrevisto') && r.curto) || (col.key === 'consolidacao' && r.consolidacao > META_CONSOLIDACAO);
      if (alerta) c.font = fonte({ size: 9.5, bold: true, color: { argb: VERMELHO } });
    },
  });
  // duas colunas por número, encostadas na direita do que cabe na tela
  const primeira = 7;
  faixa(ws, titulo, contexto, colunas.length + 1, numeros.map((n, i) => ({ ...n, de: primeira + i * 2, ate: primeira + 1 + i * 2 })));
  const nota = ws.getCell(5, 2);
  nota.value = aba.regra;
  nota.font = fonte({ size: 9, color: { argb: APAGADO } });
  nota.alignment = { vertical: 'middle' };
  ws.getRow(5).height = 22;
}

function abaBase(wb: Workbook, nome: string, colunas: ColunaRelatorio[], dados: any[]) {
  const ws = wb.addWorksheet(nome, { properties: { tabColor: { argb: ROTULO } }, views: [{ state: 'frozen', ySplit: 1, xSplit: 1, showGridLines: false }], pageSetup: pagina('1:1') });
  tabela(ws, colunas, dados, 1, 1, {
    estilo: (c, r, col) => {
      if (col.key === 'etapa') c.font = fonte({ size: 9.5, bold: true, color: { argb: COR_FASE[r.etapa.fase as Fase] } });
    },
  });
}

/**
 * Dois acertos que o exceljs não faz: a ordem de outlinePr, sem a qual o Excel recusa o arquivo, e o aviso verde de
 * número como texto (pedido e código ficam como texto, para cruzar com o SAP).
 */
export async function acertarXml(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  for (const nome of Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
    const xml = await zip.file(nome)!.async('string');
    const aviso = '<ignoredErrors><ignoredError sqref="A1:AZ20000" numberStoredAsText="1"/></ignoredErrors>';
    zip.file(nome, xml.replace(/(<pageSetUpPr[^>]*\/>)(<outlinePr[^>]*\/>)/, '$2$1').replace(/<pageSetup [^>]*\/>/, `$&${aviso}`));
  }
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}

export async function gerarControleImportacao(rel: Relatorio, despachante: any[], contexto: string): Promise<Blob> {
  const ExcelJS = await abrirExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sysplan';

  abaResumo(wb, rel, contexto);
  for (const aba of rel.produto) {
    abaLista(wb, `Pendências ${aba.nome}`, `Pendências ${aba.nome}`, aba, COLUNAS_PRODUTO, contexto, aba.resumo.map((s) => ({ rotulo: `${s.nome.toLowerCase()}, ${formatNumber(s.compras, 0)} ${s.compras === 1 ? 'compra' : 'compras'}`, valor: s.pecas })), COR_FASE.Produto);
  }
  const { pedidos, foraDaMeta } = rel.consolidacao;
  abaLista(wb, 'Pendências Comex', 'Pendências Comex', rel.comex, COLUNAS_COMEX, contexto, [
    ...rel.comex.resumo.map((s) => ({ rotulo: s.nome.charAt(0).toLowerCase() + s.nome.slice(1), valor: s.pecas })),
    { rotulo: 'consolidação fora da meta', valor: pedidos ? `${formatPercent(foraDaMeta / pedidos)} (${foraDaMeta} de ${pedidos})` : '—' },
  ], COR_FASE.Embarque);
  abaBase(wb, 'Base', COLUNAS_BASE_EXCEL, rel.linhas);
  abaBase(wb, 'Despachante', COLUNAS_DESPACHANTE, despachante);

  const buffer = await acertarXml((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer);
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
