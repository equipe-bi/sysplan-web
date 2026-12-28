import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { chamar, supabase } from '@/lib/supabase';
import type { Usuario, Permissao } from '@/types';

interface AuthState {
  usuario: Usuario | null;
  permissoes: Permissao[];
  carregando: boolean;
  isAdmin: boolean;
  podeVer: (tela: string) => boolean;
  podeEditar: (tela: string) => boolean;
  /** volta para o Napalma (a sessão é a mesma) */
  sair: () => Promise<void>;
  registraLog: (transacao: string, item?: number, anterior?: string, atual?: string, campo?: string) => void;
}

const AuthContext = createContext<AuthState>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [permissoes, setPermissoes] = useState<Permissao[]>([]);
  const [carregando, setCarregando] = useState(true);

  // quem está logado vem do Napalma; o perfil e as permissões por tela são do Sysplan
  useEffect(() => {
    let ativo = true;
    (async () => {
      const r = await chamar('/api/sysplan/eu').catch(() => null);
      const id = r?.ok ? ((await r.json()) as { id: string }).id : null;
      if (!ativo || r?.status === 401) return;
      if (!id) {
        setCarregando(false);
        return;
      }
      const [{ data: u }, { data: p }] = await Promise.all([
        supabase.from('usuarios').select('*').eq('id', id).maybeSingle(),
        supabase.from('permissoes').select('*').eq('usuario_id', id),
      ]);
      if (!ativo) return;
      setUsuario(u && !u.bloqueado ? (u as Usuario) : null);
      setPermissoes((p as Permissao[]) ?? []);
      setCarregando(false);
      if (u) supabase.rpc('fn_registra_transacao', { p_transacao: 'Entrada' }).then(() => {});
    })();
    return () => {
      ativo = false;
    };
  }, []);

  const isAdmin = usuario?.perfil === 'admin';
  const podeVer = (tela: string) =>
    isAdmin || permissoes.some((p) => p.tela_codigo === tela && p.pode_visualizar);
  const podeEditar = (tela: string) =>
    isAdmin || permissoes.some((p) => p.tela_codigo === tela && p.pode_editar);

  const sair = async () => {
    await supabase.rpc('fn_registra_transacao', { p_transacao: 'Saida' });
    window.location.assign('/');
  };

  const registraLog = (transacao: string, item = 0, anterior = '', atual = '', campo = '') => {
    supabase
      .rpc('fn_registra_transacao', {
        p_transacao: transacao,
        p_item: item,
        p_info_anterior: anterior,
        p_info_atual: atual,
        p_campo: campo,
      })
      .then(() => {});
  };

  return (
    <AuthContext.Provider
      value={{ usuario, permissoes, carregando, isAdmin, podeVer, podeEditar, sair, registraLog }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
