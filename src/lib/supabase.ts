import { createClient } from '@supabase/supabase-js';
import { abrirForaDoQuadro, enderecoAtual } from '@/lib/napalma';

/**
 * Os dados passam pelo Napalma (/api/sysplan): o navegador não recebe chave nem token. O login é o do Napalma, em
 * cookie que só o servidor lê, e o banco confere o módulo e a permissão de cada tela.
 */
const BASE = `${window.location.origin}/api/sysplan`;

let saindo = false;
/** Sessão encerrada: volta para o login do Napalma e, depois de entrar, para esta mesma tela */
export function irParaLogin() {
  if (saindo) return;
  saindo = true;
  abrirForaDoQuadro(`/login?voltar=${encodeURIComponent(enderecoAtual())}`);
}

/** fetch para o Napalma: 401 = a sessão terminou */
export const chamar: typeof fetch = async (entrada, opcoes) => {
  const r = await fetch(entrada, opcoes);
  if (r.status === 401) irParaLogin();
  return r;
};

export const supabase = createClient(BASE, 'napalma', {
  db: { schema: 'sysplan' },
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: chamar },
});

/**
 * Busca todas as linhas paginando de 1000 em 1000 (limite do PostgREST por requisição).
 * `montarQuery` recebe (inicio, fim) e devolve a query com .range(inicio, fim).
 */
export async function fetchAll<T>(
  montarQuery: (inicio: number, fim: number) => PromiseLike<{ data: T[] | null; error: any }>,
  maximo = 100_000,
): Promise<T[]> {
  const todas: T[] = [];
  for (let inicio = 0; inicio < maximo; inicio += 1000) {
    const { data, error } = await montarQuery(inicio, inicio + 999);
    if (error) throw error;
    todas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return todas;
}

/**
 * Igual ao fetchAll, mas dispara as páginas em paralelo (em lotes) a partir de um
 * total já conhecido — muito mais rápido para tabelas grandes. Obtenha o total
 * com uma consulta `count: 'exact', head: true` antes de chamar.
 */
export async function fetchPaginasParalelo<T>(
  montarQuery: (inicio: number, fim: number) => PromiseLike<{ data: T[] | null; error: any }>,
  total: number,
  concorrencia = 6,
): Promise<T[]> {
  const paginas: [number, number][] = [];
  for (let i = 0; i < total; i += 1000) paginas.push([i, i + 999]);
  const todas: T[] = [];
  for (let i = 0; i < paginas.length; i += concorrencia) {
    const lote = paginas.slice(i, i + concorrencia);
    const resultados = await Promise.all(lote.map(([a, b]) => montarQuery(a, b)));
    for (const { data, error } of resultados) {
      if (error) throw error;
      todas.push(...(data ?? []));
    }
  }
  return todas;
}
