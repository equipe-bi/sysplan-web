import { chamar, supabase } from '@/lib/supabase';
import { comprimirImagem } from '@/lib/imagem';

/**
 * Fotos de produto: ficam no depósito privado do Napalma (sysplan-fotos), em foto/ e mini/. A tabela fotos_produto liga a
 * referência do fornecedor ao nome do arquivo; o Napalma assina os links com a permissão da pessoa.
 * Compra sem foto da referência usa a do material pai (relógio, por exemplo), guardada na mesma tabela pelo código dele.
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

/** Envia a foto do produto e a miniatura e liga as duas à referência do fornecedor. Devolve o nome do arquivo. */
export async function salvarFotoProduto(refFornecedor: string, arquivo: Blob | File): Promise<string> {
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
    .upsert({ cd_ref_fornecedor: refFornecedor, url: nome, atualizado_em: new Date().toISOString() });
  if (error) throw error;
  return nome;
}

/** Foto de um produto: a da referência do fornecedor e, sem ela, a do material pai. `propria` = é a da referência */
export async function buscarFotoProduto(refFornecedor: string | null, materialPai: string | null) {
  const chaves = [refFornecedor, materialPai].filter((c): c is string => !!c);
  const { data } = await supabase.from('fotos_produto').select('cd_ref_fornecedor, url').in('cd_ref_fornecedor', chaves);
  const achada = chaves.map((c) => data?.find((f) => f.cd_ref_fornecedor === c)).find(Boolean);
  if (!achada) return null;
  return { link: await linkFoto(achada.url, 'foto'), propria: achada.cd_ref_fornecedor === refFornecedor };
}
