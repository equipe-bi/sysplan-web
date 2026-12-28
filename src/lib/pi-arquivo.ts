import { chamar } from '@/lib/supabase';

/** O storage só aceita letras sem acento, números, ponto, hífen e sublinhado */
const limpo = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+/, '');

/**
 * Guarda o arquivo da PI e devolve o caminho dele. O Napalma assina o envio com a permissão da pessoa e o arquivo vai
 * direto ao storage.
 */
export async function enviarArquivoPI(pi: string | null | undefined, nome: string, arquivo: File): Promise<string> {
  const caminho = `pi/${limpo(pi ?? '') || 'sem-pi'}/${limpo(nome) || 'pi.xlsx'}`;
  const r = await chamar('/api/sysplan/pi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ caminho }),
  });
  const corpo = (await r.json().catch(() => null)) as { url?: string; message?: string } | null;
  if (!r.ok || !corpo?.url) throw new Error(corpo?.message ?? 'envio recusado');
  const envio = await fetch(corpo.url, {
    method: 'PUT',
    headers: { 'Content-Type': arquivo.type || 'application/octet-stream', 'x-upsert': 'true' },
    body: arquivo,
  });
  if (!envio.ok) throw new Error(envio.status === 413 ? 'arquivo acima de 25 MB' : `falha no envio (${envio.status})`);
  return caminho;
}
