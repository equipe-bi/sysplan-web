import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, LockOpen, Save } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { DataTable, type Coluna } from '@/components/DataTable';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/misc';
import { formatDateTime } from '@/lib/utils';
import type { Usuario } from '@/types';

export default function AdminUsuarios() {
  const { registraLog } = useAuth();
  const qc = useQueryClient();
  const [edicao, setEdicao] = useState<Usuario | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['usuarios'],
    queryFn: async () => {
      const { data, error } = await supabase.from('usuarios').select('*').order('nome');
      if (error) throw error;
      return data as Usuario[];
    },
  });

  const { data: compradores } = useQuery({
    queryKey: ['compradores_filtro'],
    queryFn: async () => {
      const { data } = await supabase.from('prm_cluster_comprador').select('dc_comprador');
      return ['GERAL', ...new Set((data ?? []).map((c: any) => c.dc_comprador).filter(Boolean))] as string[];
    },
  });

  const salvarEdicao = useMutation({
    mutationFn: async () => {
      if (!edicao) return;
      const { error } = await supabase
        .from('usuarios')
        .update({
          perfil: edicao.perfil,
          filtro_comprador: edicao.filtro_comprador,
          login_rede: edicao.login_rede,
        })
        .eq('id', edicao.id);
      if (error) throw error;
      registraLog('Admin - Alteracao Usuario', 0, '', edicao.email);
    },
    onSuccess: () => {
      toast.success('Usuário atualizado.');
      setEdicao(null);
      qc.invalidateQueries({ queryKey: ['usuarios'] });
    },
    onError: (e: any) => toast.error(e.message ?? String(e)),
  });

  const bloquear = useMutation({
    mutationFn: async (u: Usuario) => {
      const { error } = await supabase.from('usuarios').update({ bloqueado: !u.bloqueado }).eq('id', u.id);
      if (error) throw error;
      registraLog(u.bloqueado ? 'Admin - Desbloqueio Usuario' : 'Admin - Bloqueio Usuario', 0, '', u.email);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['usuarios'] }),
    onError: (e: any) => toast.error(e.message ?? String(e)),
  });

  const colunas: Coluna<Usuario>[] = [
    { key: 'nome', titulo: 'Nome' },
    { key: 'email', titulo: 'E-mail' },
    { key: 'perfil', titulo: 'Perfil', render: (u) => (u.perfil === 'admin' ? <Badge>Administrador</Badge> : <Badge variant="secondary">Usuário</Badge>) },
    { key: 'filtro_comprador', titulo: 'Filtro Comprador' },
    { key: 'login_rede', titulo: 'Login Rede (legado)' },
    { key: 'bloqueado', titulo: 'Situação', render: (u) => (u.bloqueado ? <Badge variant="destructive">Bloqueado</Badge> : <Badge variant="success">Ativo</Badge>) },
    { key: 'criado_em', titulo: 'Criado em', render: (u) => formatDateTime(u.criado_em) },
    {
      key: '__acoes',
      titulo: 'Ações',
      ordenavel: false,
      render: (u) => (
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7" title={u.bloqueado ? 'Desbloquear' : 'Bloquear'} onClick={(e) => { e.stopPropagation(); bloquear.mutate(u); }}>
            {u.bloqueado ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Usuários</h1>
          <p className="text-sm text-muted-foreground">Quem tem o módulo Sysplan no Napalma. Para incluir alguém, marque o módulo na Administração do Napalma.</p>
        </div>
      </div>

      <DataTable
        colunas={colunas}
        dados={data ?? []}
        carregando={isLoading}
        rowKey={(u) => u.id}
        onRowDoubleClick={(u) => setEdicao({ ...u })}
        paginacao={25}
      />

      {edicao && (
        <Dialog open onOpenChange={(o) => !o && setEdicao(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Editar usuário</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div><Label>Nome</Label><Input value={edicao.nome} disabled /></div>
              <div><Label>E-mail</Label><Input value={edicao.email} disabled /></div>
              <div>
                <Label>Perfil</Label>
                <Select value={edicao.perfil} onChange={(e) => setEdicao({ ...edicao, perfil: e.target.value as any })}>
                  <option value="usuario">Usuário</option>
                  <option value="admin">Administrador</option>
                </Select>
              </div>
              <div>
                <Label>Filtro Comprador padrão</Label>
                <Select value={edicao.filtro_comprador ?? 'GERAL'} onChange={(e) => setEdicao({ ...edicao, filtro_comprador: e.target.value })} options={compradores ?? ['GERAL']} />
              </div>
              <div><Label>Login de rede (legado)</Label><Input value={edicao.login_rede ?? ''} onChange={(e) => setEdicao({ ...edicao, login_rede: e.target.value })} /></div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEdicao(null)}>Cancelar</Button>
              <Button loading={salvarEdicao.isPending} onClick={() => salvarEdicao.mutate()}><Save /> Salvar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
