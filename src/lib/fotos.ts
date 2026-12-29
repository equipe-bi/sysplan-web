import { chamar, supabase } from '@/lib/supabase';
import { comprimirImagem } from '@/lib/imagem';

/**
 * Fotos de produto, na ordem em que a tela tenta:
 * 1. a foto enviada por alguém aqui no Sysplan (fotos_produto.atualizado_por preenchido): a troca foi de propósito;
 * 2. a da extranet, pelo material pai e pelas cores do cadastro de material;
 * 3. a do depósito privado do Napalma (sysplan-fotos, em foto/ e mini/). A tabela fotos_produto liga a referência do
 *    fornecedor, ou o material pai, ao nome do arquivo; o Napalma assina os links com a permissão da pessoa.
 */
type Tamanho = 'foto' | 'mini';

const VALE = 50 * 60_000; // o link vale 1 hora
const LADO_MINI = 240;

/** Nome do arquivo: o que não é letra, número, ponto, hífen ou _ vira =XX (o mesmo da carga carregar_fotos_sysplan.py) */
export const nomeArquivoFoto = (ref: string) =>
  Array.from(new TextEncoder().encode(ref), (b) => {
    const c = String.fromCharCode(b);
    return /[A-Za-z0-9._-]/.test(c) ? c : `=${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }).join('') + '.jpg';

const links = new Map<string, { link: Promise<string | null>; ate: number }>();
let fila: { caminho: string; pronto: (link: string | null) => void }[] = [];

/** Pede os links em blocos: a tabela mostra dezenas de miniaturas e cada pedido confere o acesso */
async function buscarFila() {
  const vez = fila.splice(0, 200);
  if (fila.length) setTimeout(buscarFila, 0);
  let achados: Record<string, string> | null = null;
  try {
    const r = await chamar('/api/sysplan/fotos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ caminhos: vez.map((v) => v.caminho) }),
    });
    if (r.ok) achados = ((await r.json()) as { links: Record<string, string> }).links;
  } catch {
    // sem link: a tela mostra o espaço vazio e tenta de novo na próxima vez
  }
  for (const v of vez) {
    if (!achados) links.delete(v.caminho);
    v.pronto(achados?.[v.caminho] ?? null);
  }
}

/** Link de leitura de uma foto; null se não houver */
export function linkFoto(arquivo: string, tamanho: Tamanho): Promise<string | null> {
  const caminho = `${tamanho}/${arquivo}`;
  const guardado = links.get(caminho);
  if (guardado && guardado.ate > Date.now()) return guardado.link;
  const link = new Promise<string | null>((pronto) => {
    if (!fila.length) setTimeout(buscarFila, 30);
    fila.push({ caminho, pronto });
  });
  links.set(caminho, { link, ate: Date.now() + VALE });
  return link;
}

/**
 * Envia a foto do produto e a miniatura e liga as duas à referência do fornecedor. Devolve o nome do arquivo.
 * `enviadaPor` só quando a pessoa escolheu a foto: aí ela vale mais que a da extranet (a que vem dentro da PI não).
 */
export async function salvarFotoProduto(refFornecedor: string, arquivo: Blob | File, enviadaPor?: string): Promise<string> {
  const nome = nomeArquivoFoto(refFornecedor);
  const [foto, mini] = await Promise.all([
    arquivo.type === 'image/jpeg' && arquivo.size <= 300 * 1024 ? arquivo : comprimirImagem(arquivo),
    comprimirImagem(arquivo, undefined, LADO_MINI),
  ]);
  const r = await chamar('/api/sysplan/fotos/enviar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome }),
  });
  const destino = (await r.json().catch(() => null)) as { foto?: string; mini?: string; message?: string } | null;
  if (!r.ok || !destino?.foto || !destino.mini) throw new Error(destino?.message ?? 'envio da foto recusado');
  const envios = await Promise.all(
    ([[destino.foto, foto], [destino.mini, mini]] as const).map(([url, corpo]) =>
      fetch(url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: corpo }),
    ),
  );
  const falha = envios.find((e) => !e.ok);
  if (falha) throw new Error(`falha no envio da foto (${falha.status})`);
  links.delete(`foto/${nome}`);
  links.delete(`mini/${nome}`);
  const { error } = await supabase
    .from('fotos_produto')
    .upsert({ cd_ref_fornecedor: refFornecedor, url: nome, atualizado_em: new Date().toISOString(), atualizado_por: enviadaPor ?? null });
  if (error) throw error;
  return nome;
}

export interface FotoGuardada {
  url: string;
  /** enviada por alguém no Sysplan, e não pela carga */
  enviada: boolean;
}

/** Foto de um produto no depósito: a da referência do fornecedor e, sem ela, a do material pai. `propria` = é a da referência */
export async function buscarFotoProduto(refFornecedor: string | null, materialPai: string | null) {
  const chaves = [refFornecedor, materialPai].filter((c): c is string => !!c);
  const { data } = await supabase.from('fotos_produto').select('cd_ref_fornecedor, url, atualizado_por').in('cd_ref_fornecedor', chaves);
  const achada = chaves.map((c) => data?.find((f) => f.cd_ref_fornecedor === c)).find(Boolean);
  if (!achada) return null;
  return { url: achada.url as string, enviada: !!achada.atualizado_por, propria: achada.cd_ref_fornecedor === refFornecedor };
}

const EXTRANET = 'https://nova.extranetchillibeans.com.br/img/imagens-dinamicas/produtos/';
/** quantas cores do modelo tentar antes de ir para o depósito */
const CORES = 3;

/** Endereço que já falhou nesta visita: não pede de novo a cada linha que reaparece */
const semFoto = new Set<string>();

const cores = new Map<string, Promise<string[]>>();
let filaCores: { pai: string; pronto: (links: string[]) => void }[] = [];

async function buscarCores() {
  const vez = filaCores.splice(0, 60); // até 15 cores por modelo sem passar das 1.000 linhas da API
  if (filaCores.length) setTimeout(buscarCores, 0);
  const { data, error } = await supabase
    .from('cadastro_material')
    .select('cd_material, cd_material_pai')
    .in('cd_material_pai', vez.map((v) => v.pai))
    .order('cd_material');
  for (const { pai, pronto } of vez) {
    if (error) cores.delete(pai);
    const finais = [...new Set((data ?? []).filter((m) => m.cd_material_pai === pai).map((m) => String(m.cd_material).trim().slice(-4)))];
    pronto(finais.slice(0, CORES).map((cor) => `${EXTRANET}${pai.slice(0, 2)}.${pai.slice(2, 4)}.${pai.slice(4)}-${cor}.jpg`));
  }
}

/** Endereços da extranet para um material pai (OCCL6335 vira OC.CL.6335-<cor>.jpg), sem os que já falharam */
async function linksExtranet(materialPai: string | null | undefined): Promise<string[]> {
  const pai = (materialPai ?? '').trim().toUpperCase();
  if (!/^[A-Z]{4}\d{4}$/.test(pai)) return [];
  let links = cores.get(pai);
  if (!links) {
    links = new Promise((pronto) => {
      if (!filaCores.length) setTimeout(buscarCores, 30);
      filaCores.push({ pai, pronto });
    });
    cores.set(pai, links);
  }
  return (await links).filter((l) => !semFoto.has(l));
}

export const daExtranet = (link: string) => link.startsWith(EXTRANET);

/** A melhor foto que ainda não falhou; null quando acabaram as opções. Se a imagem não abrir, chame fotoFalhou e peça de novo. */
export async function melhorFoto(materialPai: string | null | undefined, guardada: FotoGuardada | null | undefined, tamanho: Tamanho): Promise<string | null> {
  const deposito = async () => {
    const link = guardada ? await linkFoto(guardada.url, tamanho) : null;
    return link && !semFoto.has(link) ? link : null;
  };
  const enviada = guardada?.enviada ? await deposito() : null;
  if (enviada) return enviada;
  const [extranet] = await linksExtranet(materialPai);
  return extranet ?? deposito();
}

export const fotoFalhou = (link: string) => void semFoto.add(link);
