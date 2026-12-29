import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { dataPI } from './pi-parser';
import { formatDate } from './utils';

/**
 * Lê um .xlsx para mostrar na tela com a cara do Excel: texto formatado, larguras, mesclas, cores, alinhamento e
 * imagens no lugar. Medidas em pixels a 100%.
 */
export interface CelulaFolha {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  texto: string;
  fundo?: string;
  cor?: string;
  negrito: boolean;
  tamanho: number;
  horizontal: 'left' | 'center' | 'right';
  vertical: 'start' | 'center' | 'end';
  quebra: boolean;
  /** o vizinho da direita está vazio: o texto pode passar por cima dele, como no Excel */
  vaza: boolean;
}

export interface ImagemFolha {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** parte cortada de cada lado, de 0 a 1 */
  corte: { l: number; t: number; r: number; b: number };
}

export interface Folha {
  nome: string;
  /** posição do começo de cada coluna e linha; o último valor é o fim da folha */
  colunas: number[];
  linhas: number[];
  celulas: CelulaFolha[];
  imagens: ImagemFolha[];
}

interface Estilo {
  fundo?: string;
  cor?: string;
  negrito: boolean;
  tamanho: number;
  horizontal?: string;
  vertical?: string;
  quebra: boolean;
}

const MAX_LINHAS = 300;
const MAX_COLUNAS = 60;
const EMU = 9525;
const PADRAO: Estilo = { negrito: false, tamanho: 11, quebra: false };

const todos = (no: Document | Element | null | undefined, nome: string) => (no ? [...no.getElementsByTagNameNS('*', nome)] : []);
const filho = (no: Element | null | undefined, nome: string) => (no ? [...no.children].find((f) => f.localName === nome) : undefined);
const num = (v: string | null | undefined) => Number(v) || 0;
/** atributo com prefixo (r:id, r:embed) */
const attr = (no: Element | undefined, nome: string) => [...(no?.attributes ?? [])].find((a) => a.localName === nome)?.value;

/** Pacote do .xlsx: XML por caminho, ligações de cada parte e imagens como endereço local */
async function abrirPacote(buffer: ArrayBuffer) {
  const zip = await JSZip.loadAsync(buffer);
  const xml = async (caminho: string) => {
    const texto = await zip.file(caminho)?.async('string');
    return texto ? new DOMParser().parseFromString(texto, 'application/xml') : null;
  };
  const ligacoes = async (caminho: string) => {
    const corte = caminho.lastIndexOf('/');
    const pasta = caminho.slice(0, corte + 1);
    const doc = await xml(`${pasta}_rels/${caminho.slice(corte + 1)}.rels`);
    return new Map(
      todos(doc, 'Relationship').map((r) => {
        const alvo = r.getAttribute('Target') ?? '';
        const partes = (alvo.startsWith('/') ? alvo.slice(1) : pasta + alvo).split('/');
        const limpo: string[] = [];
        for (const p of partes) p === '..' ? limpo.pop() : p !== '.' && limpo.push(p);
        return [r.getAttribute('Id') ?? '', { caminho: limpo.join('/'), tipo: r.getAttribute('Type') ?? '' }] as const;
      }),
    );
  };
  const urls = new Map<string, string>();
  const imagem = async (caminho: string | undefined) => {
    if (!caminho) return null;
    const tipo = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' }[caminho.split('.').pop()!.toLowerCase()];
    const dados = tipo && (await zip.file(caminho)?.async('arraybuffer'));
    if (!dados) return null;
    if (!urls.has(caminho)) urls.set(caminho, URL.createObjectURL(new Blob([dados], { type: tipo })));
    return urls.get(caminho)!;
  };
  return { xml, ligacoes, imagem };
}
type Pacote = Awaited<ReturnType<typeof abrirPacote>>;

/** Cor do arquivo: direta ou do tema, clareada ou escurecida */
function lerCor(no: Element | undefined, tema: string[]): string | undefined {
  if (!no) return undefined;
  const rgb = no.getAttribute('rgb');
  const base = rgb ? rgb.slice(-6) : no.hasAttribute('theme') ? tema[num(no.getAttribute('theme'))] : undefined;
  if (!base) return undefined;
  const tom = num(no.getAttribute('tint'));
  const partes = [0, 2, 4].map((i) => parseInt(base.slice(i, i + 2), 16));
  return `rgb(${partes.map((c) => Math.round(tom < 0 ? c * (1 + tom) : c + (255 - c) * tom)).join(',')})`;
}

async function lerEstilos(pacote: Pacote): Promise<Estilo[]> {
  const [estilos, docTema] = await Promise.all([pacote.xml('xl/styles.xml'), pacote.xml('xl/theme/theme1.xml')]);
  const cores = [...(todos(docTema, 'clrScheme')[0]?.children ?? [])].map((c) => c.children[0]?.getAttribute('lastClr') ?? c.children[0]?.getAttribute('val') ?? '000000');
  // no tema o escuro vem antes do claro; nas células é o contrário
  const tema = [cores[1], cores[0], cores[3], cores[2], ...cores.slice(4)];
  const fontes = [...(todos(estilos, 'fonts')[0]?.children ?? [])];
  const fundos = [...(todos(estilos, 'fills')[0]?.children ?? [])];
  return [...(todos(estilos, 'cellXfs')[0]?.children ?? [])].map((xf) => {
    const fonte = fontes[num(xf.getAttribute('fontId'))];
    const padrao = filho(fundos[num(xf.getAttribute('fillId'))], 'patternFill');
    const negrito = filho(fonte, 'b');
    const alinhamento = filho(xf, 'alignment');
    return {
      fundo: padrao?.getAttribute('patternType') === 'solid' ? lerCor(filho(padrao, 'fgColor'), tema) : undefined,
      cor: lerCor(filho(fonte, 'color'), tema),
      negrito: !!negrito && negrito.getAttribute('val') !== '0',
      tamanho: num(filho(fonte, 'sz')?.getAttribute('val')) || 11,
      horizontal: alinhamento?.getAttribute('horizontal') ?? undefined,
      vertical: alinhamento?.getAttribute('vertical') ?? undefined,
      quebra: alinhamento?.getAttribute('wrapText') === '1',
    };
  });
}

interface Extra {
  estilo: Map<string, number>;
  /** foto colocada dentro da célula, que em outro programa aparece como #VALUE! */
  fotos: Map<string, string>;
  ancoras: { de: Ponto; ate?: Ponto; tamanho?: { w: number; h: number }; url: string; corte: ImagemFolha['corte'] }[];
}
interface Ponto {
  c: number;
  x: number;
  l: number;
  y: number;
}

async function lerExtra(pacote: Pacote, caminho: string): Promise<Extra> {
  const [doc, ligacoes] = await Promise.all([pacote.xml(caminho), pacote.ligacoes(caminho)]);
  const extra: Extra = { estilo: new Map(), fotos: new Map(), ancoras: [] };

  const comFoto: [string, number][] = [];
  for (const c of todos(doc, 'c')) {
    const ref = c.getAttribute('r');
    if (!ref) continue;
    if (c.hasAttribute('s')) extra.estilo.set(ref, num(c.getAttribute('s')));
    if (c.hasAttribute('vm')) comFoto.push([ref, num(c.getAttribute('vm')) - 1]);
  }
  if (comFoto.length) {
    const [valores, indice, alvos] = await Promise.all([
      pacote.xml('xl/richData/rdrichvalue.xml'),
      pacote.xml('xl/richData/richValueRel.xml'),
      pacote.ligacoes('xl/richData/richValueRel.xml'),
    ]);
    const rv = todos(valores, 'rv');
    const rel = todos(indice, 'rel');
    for (const [ref, i] of comFoto) {
      const url = await pacote.imagem(alvos.get(attr(rel[num(filho(rv[i], 'v')?.textContent)], 'id') ?? '')?.caminho);
      if (url) extra.fotos.set(ref, url);
    }
  }

  const desenho = [...ligacoes.values()].find((l) => l.tipo.endsWith('/drawing'))?.caminho;
  if (!desenho) return extra;
  const [anc, imagens] = await Promise.all([pacote.xml(desenho), pacote.ligacoes(desenho)]);
  const ponto = (no: Element | undefined): Ponto => {
    const v = (nome: string) => num(filho(no, nome)?.textContent);
    return { c: v('col'), x: v('colOff') / EMU, l: v('row'), y: v('rowOff') / EMU };
  };
  for (const a of [...todos(anc, 'twoCellAnchor'), ...todos(anc, 'oneCellAnchor')]) {
    const foto = filho(a, 'pic');
    const url = await pacote.imagem(imagens.get(attr(todos(foto, 'blip')[0], 'embed') ?? '')?.caminho);
    if (!url) continue;
    const corte = todos(foto, 'srcRect')[0];
    const lado = (nome: string) => Math.max(0, num(corte?.getAttribute(nome)) / 100_000);
    const ext = filho(a, 'ext');
    extra.ancoras.push({
      de: ponto(filho(a, 'from')),
      ate: filho(a, 'to') && ponto(filho(a, 'to')),
      tamanho: ext && { w: num(ext.getAttribute('cx')) / EMU, h: num(ext.getAttribute('cy')) / EMU },
      url,
      corte: { l: lado('l'), t: lado('t'), r: lado('r'), b: lado('b') },
    });
  }
  return extra;
}

export async function lerPlanilha(buffer: ArrayBuffer): Promise<Folha[]> {
  const wb = XLSX.read(buffer, { cellDates: true, cellStyles: true });
  // .xls antigo não é pacote: mostra só os valores
  const pacote = await abrirPacote(buffer).catch(() => null);
  let estilos: Estilo[] = [];
  const caminhos = new Map<string, string>();
  if (pacote) {
    const [livro, ligacoes, lidos] = await Promise.all([pacote.xml('xl/workbook.xml'), pacote.ligacoes('xl/workbook.xml'), lerEstilos(pacote)]);
    estilos = lidos;
    for (const s of todos(livro, 'sheet')) caminhos.set(s.getAttribute('name') ?? '', ligacoes.get(attr(s, 'id') ?? '')?.caminho ?? '');
  }

  const folhas: Folha[] = [];
  for (const [i, nome] of wb.SheetNames.entries()) {
    if (wb.Workbook?.Sheets?.[i]?.Hidden) continue;
    const ws = wb.Sheets[nome];
    const extra: Extra = pacote && caminhos.get(nome) ? await lerExtra(pacote, caminhos.get(nome)!) : { estilo: new Map(), fotos: new Map(), ancoras: [] };
    folhas.push(montarFolha(nome, ws, extra, estilos));
  }
  return folhas;
}

function montarFolha(nome: string, ws: XLSX.WorkSheet, extra: Extra, estilos: Estilo[]): Folha {
  const faixa = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
  const mesclas = (ws['!merges'] ?? []) as XLSX.Range[];
  const textoDe = (ref: string): string => {
    const c = ws[ref] as XLSX.CellObject | undefined;
    if (!c || c.v == null || extra.fotos.has(ref)) return '';
    if (c.v instanceof Date) return formatDate(dataPI(c.v));
    return String(c.w ?? c.v);
  };

  // a folha termina na última célula escrita ou imagem, não no fim da área formatada
  let fimC = 0;
  let fimL = 0;
  for (let l = faixa.s.r; l <= Math.min(faixa.e.r, MAX_LINHAS); l++)
    for (let c = faixa.s.c; c <= Math.min(faixa.e.c, MAX_COLUNAS); c++) {
      const ref = XLSX.utils.encode_cell({ r: l, c });
      if (!textoDe(ref) && !extra.fotos.has(ref)) continue;
      const m = mesclas.find((x) => x.s.r === l && x.s.c === c);
      fimL = Math.max(fimL, m?.e.r ?? l);
      fimC = Math.max(fimC, m?.e.c ?? c);
    }
  // imagem de largura zero ou esticada até o fim da folha é sobra de cópia, não aparece no Excel
  const ancoras = extra.ancoras.filter((a) => !a.ate || (a.ate.l <= MAX_LINHAS && (a.ate.c > a.de.c || a.ate.x - a.de.x > 1)));
  for (const a of ancoras) {
    fimL = Math.max(fimL, a.ate?.l ?? a.de.l);
    fimC = Math.max(fimC, a.ate?.c ?? a.de.c);
  }
  fimL = Math.min(fimL, MAX_LINHAS);
  fimC = Math.min(fimC, MAX_COLUNAS);

  const somar = (n: number, medida: (i: number) => number) => {
    const inicio = [0];
    for (let i = 0; i < n; i++) inicio.push(inicio[i] + medida(i));
    return inicio;
  };
  const colunas = somar(fimC + 1, (i) => { const c = ws['!cols']?.[i]; return c?.hidden ? 0 : c?.wpx ?? 64; });
  const linhas = somar(fimL + 1, (i) => { const l = ws['!rows']?.[i]; return l?.hidden ? 0 : l?.hpt ? (l.hpt * 96) / 72 : 20; });

  const cobertas = new Set<string>();
  for (const m of mesclas)
    for (let l = m.s.r; l <= Math.min(m.e.r, fimL); l++)
      for (let c = m.s.c; c <= Math.min(m.e.c, fimC); c++) if (l !== m.s.r || c !== m.s.c) cobertas.add(XLSX.utils.encode_cell({ r: l, c }));

  const celulas: CelulaFolha[] = [];
  const imagens: ImagemFolha[] = [];
  for (let l = 0; l <= fimL; l++)
    for (let c = 0; c <= fimC; c++) {
      const ref = XLSX.utils.encode_cell({ r: l, c });
      if (cobertas.has(ref)) continue;
      const m = mesclas.find((x) => x.s.r === l && x.s.c === c);
      const x = colunas[c];
      const y = linhas[l];
      const w = colunas[Math.min(m?.e.c ?? c, fimC) + 1] - x;
      const h = linhas[Math.min(m?.e.r ?? l, fimL) + 1] - y;
      if (w <= 0 || h <= 0) continue;
      const foto = extra.fotos.get(ref);
      if (foto) imagens.push({ url: foto, x: x + 2, y: y + 2, w: w - 4, h: h - 4, corte: { l: 0, t: 0, r: 0, b: 0 } });
      const e = estilos[extra.estilo.get(ref) ?? 0] ?? PADRAO;
      const texto = textoDe(ref);
      if (!texto && !e.fundo && !m) continue;
      const tipo = (ws[ref] as XLSX.CellObject | undefined)?.t;
      celulas.push({
        id: ref, x, y, w, h, texto,
        fundo: e.fundo,
        cor: e.cor,
        negrito: e.negrito,
        tamanho: (e.tamanho * 96) / 72,
        horizontal: /^center/.test(e.horizontal ?? '') ? 'center' : e.horizontal === 'right' ? 'right' : e.horizontal === 'left' ? 'left' : tipo === 'n' || tipo === 'd' ? 'right' : tipo === 'e' || tipo === 'b' ? 'center' : 'left',
        vertical: e.vertical === 'center' ? 'center' : e.vertical === 'top' ? 'start' : 'end',
        quebra: e.quebra || texto.includes('\n'),
        vaza: !m && !textoDe(XLSX.utils.encode_cell({ r: l, c: c + 1 })),
      });
    }

  const naFolha = (inicio: number[], i: number, d: number) => inicio[Math.min(i, inicio.length - 1)] + d;
  for (const a of ancoras) {
    const x = naFolha(colunas, a.de.c, a.de.x);
    const y = naFolha(linhas, a.de.l, a.de.y);
    const w = a.ate ? naFolha(colunas, a.ate.c, a.ate.x) - x : a.tamanho?.w ?? 0;
    const h = a.ate ? naFolha(linhas, a.ate.l, a.ate.y) - y : a.tamanho?.h ?? 0;
    if (w > 1 && h > 1) imagens.push({ url: a.url, x, y, w, h, corte: a.corte });
  }
  return { nome, colunas, linhas, celulas, imagens };
}

/** Solta as imagens que `lerPlanilha` deixou na memória */
export const soltarPlanilha = (folhas: Folha[]) => new Set(folhas.flatMap((f) => f.imagens.map((i) => i.url))).forEach((u) => URL.revokeObjectURL(u));
