import type { Workbook } from 'exceljs';
import { A_RESOLVER, SITUACOES, explicar, mesDe, type Conferencia, type LinhaCheck, type Situacao } from '@/lib/check-recebimento';
import type { ColunaRelatorio } from '@/lib/controle-importacao';
import { acertarXml, cabecalho, cor, faixa, fio, fonte, pagina, rotulo, tabela } from '@/lib/controle-importacao-excel';
import { abrirExcelJS } from '@/lib/excel';
import { formatNumber, formatPercent } from '@/lib/utils';

/** Planilha da conferência: Resumo e uma aba por situação, como as do notebook CheckRecebimento */

const TOM: Record<Situacao, string> = { antecipar: 'FF2C55C9', empurrar: 'FF9A5A06', material: 'FFC4321F', so_mb51: 'FF141414', aguardando: 'FF8B8B86', ok: 'FF11734F' };
const AZUL = 'FF1E3A8A';
const TOTAL = 'FFF2F2F0';

const col = (key: string, titulo: string, largura: number, tipo?: ColunaRelatorio['tipo'], valor?: ColunaRelatorio['valor']): ColunaRelatorio => ({ key, titulo, largura, tipo, valor });
const COLUNAS: ColunaRelatorio[] = [
  col('pedido', 'Pedido SAP', 15, 'codigo'),
  col('material', 'Material', 14, 'codigo'),
  col('explica', 'O que houve', 34, undefined, (l: LinhaCheck) => explicar(l)),
  col('dt_compra', 'Previsto', 13, 'data'),
  col('dt_sap', 'Chegou', 13, 'data'),
  col('dt_sap_ultima', 'Última entrada', 15, 'data'),
  col('qtde_compra', 'Qtde compra', 14, 'quantidade'),
  col('qtde_sap', 'Qtde SAP', 14, 'quantidade'),
  col('grupo', 'Grupo', 25),
  col('gp', 'GP', 30, undefined, (l: LinhaCheck) => l.gp ?? l.descricao),
  col('griffe', 'Griffe', 24),
  col('canal', 'Canal', 17),
  col('compras', 'Compra', 14, 'codigo', (l: LinhaCheck) => l.compras.map((c) => c.cd_compra).join(', ')),
  col('fornecedor', 'Fornecedor', 24, undefined, (l: LinhaCheck) => l.compras[0]?.dc_fornecedor),
];

const pedidos = (n: number) => `${formatNumber(n, 0)} ${n === 1 ? 'pedido' : 'pedidos'}`;
const soma = (linhas: LinhaCheck[], campo: 'qtde_compra' | 'qtde_sap') => linhas.reduce((t, l) => t + (l[campo] ?? 0), 0);

function abaResumo(wb: Workbook, titulo: string, contexto: string, porSituacao: [Situacao, LinhaCheck[]][], total: number) {
  const ws = wb.addWorksheet('Resumo', { properties: { tabColor: { argb: AZUL } }, views: [{ showGridLines: false }], pageSetup: pagina() });
  [1.4, 30, 14, 14, 18, 18].forEach((largura, i) => { ws.getColumn(i + 1).width = largura; });
  const de = (s: Situacao) => porSituacao.find(([x]) => x === s)?.[1].length ?? 0;
  faixa(ws, titulo, contexto, 6, [
    { rotulo: 'a resolver', valor: A_RESOLVER.reduce((t, s) => t + de(s), 0), de: 5, ate: 5 },
    { rotulo: 'conferidos', valor: total ? formatPercent(de('ok') / total) : '—', de: 6, ate: 6 },
  ]);
  rotulo(ws, 6, 2, 'Situação');
  ws.getRow(7).height = 22;
  ['Situação', 'Pedidos', 'Share', 'Qtde compra', 'Qtde SAP'].forEach((t, i) => cabecalho(ws.getCell(7, 2 + i), t, i > 0));
  const escrever = (linha: number, valores: (string | number)[], tom?: string) => {
    ws.getRow(linha).height = 20;
    valores.forEach((v, i) => {
      const c = ws.getCell(linha, 2 + i);
      c.value = v;
      c.numFmt = i === 2 ? '0%' : '#,##0;-#,##0;"—"';
      c.font = fonte({ bold: !tom || i < 2 });
      c.alignment = { horizontal: i ? 'right' : 'left', vertical: 'middle', indent: 1 };
      c.border = tom ? { bottom: fio() } : { top: fio('FF8B8B86') };
      if (!tom) c.fill = cor(TOTAL);
    });
    if (tom) ws.getCell(linha, 1).fill = cor(tom);
  };
  porSituacao.forEach(([s, l], i) => escrever(8 + i, [SITUACOES[s].nome, l.length, total ? l.length / total : 0, soma(l, 'qtde_compra'), soma(l, 'qtde_sap')], TOM[s]));
  const todas = porSituacao.flatMap(([, l]) => l);
  escrever(8 + porSituacao.length, ['Total', total, total ? 1 : 0, soma(todas, 'qtde_compra'), soma(todas, 'qtde_sap')]);
}

export async function gerarCheckRecebimento(conf: Conferencia, linhas: LinhaCheck[], titulo: string, contexto: string): Promise<Blob> {
  const ExcelJS = await abrirExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sysplan';
  const porSituacao = ([...A_RESOLVER, 'aguardando', 'ok'] as Situacao[]).map((s): [Situacao, LinhaCheck[]] => [s, linhas.filter((l) => l.status === s)]);
  abaResumo(wb, titulo, contexto, porSituacao, linhas.length);

  const aba = (nome: string, dados: LinhaCheck[], tom: string) => {
    if (!dados.length) return;
    const ws = wb.addWorksheet(nome, { properties: { tabColor: { argb: tom } }, views: [{ state: 'frozen', ySplit: 6, xSplit: 3, showGridLines: false }], pageSetup: pagina('6:6') });
    ws.getColumn(1).width = 1.4;
    tabela(ws, COLUNAS, dados, 6, 2, {
      total: true,
      estilo: (c, l: LinhaCheck, coluna) => {
        if (coluna.key === 'pedido') c.font = fonte({ size: 9.5, bold: true });
        // o mês que não fecha com o previsto
        if (coluna.key === 'dt_sap' && l.dt_compra && mesDe(l.dt_sap) !== mesDe(l.dt_compra)) c.font = fonte({ size: 9.5, bold: true, color: { argb: TOM.material } });
      },
    });
    faixa(ws, nome, contexto, COLUNAS.length + 1, [{ rotulo: pedidos(dados.length).replace(/^[\d.]+ /, ''), valor: dados.length, de: 8, ate: 9 }]);
  };
  for (const [s, l] of porSituacao.filter(([s]) => s !== 'ok')) aba(SITUACOES[s].nome, l, TOM[s]);
  aba('Repetidas', linhas.filter((l) => l.compras.length > 1), AZUL);
  aba('Em mais de um mês', linhas.filter((l) => (l.meses_sap ?? 0) > 1), AZUL);
  aba('OK', porSituacao.find(([s]) => s === 'ok')![1], TOM.ok);

  const fora = conf.fora;
  if (fora.length) {
    const ws = wb.addWorksheet('Fora da conferência', { properties: { tabColor: { argb: TOM.aguardando } }, views: [{ showGridLines: false }], pageSetup: pagina('1:1') });
    tabela(ws, [col('pedido', 'Pedido SAP', 18, 'codigo'), col('motivo', 'Motivo', 48), col('em', 'Desde', 14, 'data')], fora, 1, 1);
  }
  const buffer = await acertarXml((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer);
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
