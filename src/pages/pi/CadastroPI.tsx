import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileUp, Save, SearchCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { enviarArquivoPI } from '@/lib/pi-arquivo';
import { useAuth } from '@/context/AuthContext';
import { GRUPO_GERAL, useCombos, useEssentials, useGrupos } from '@/services/combos';
import { parsePI, extrairFotoPI, traduzCoresPI, type DadosPI } from '@/lib/pi-parser';
import { salvarFotoProduto } from '@/lib/fotos';
import { celulasPI, lerComIA, valorSugerido, type AbaPI } from '@/lib/pi-leitura';
import { aplicarPI, CAMPOS_PI, LISTAS_PI, mudarCampo, mudou, NOMES_CAMPOS, voltarCampo, type CampoPI } from '@/lib/pi-compra';
import { labelsInfo, validaCompra } from '@/lib/regras';
import { Acao, Cabecalho } from '@/components/layout/Cabecalho';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/ui/confirm';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/misc';
import { cn, formatNumber, hojeISO } from '@/lib/utils';
import type { Compra } from '@/types';
import { BuscaCompraAberta } from './BuscaCompraAberta';
import { LeituraIA, type EstadoLeitura } from './LeituraIA';
import { LinhaHoje } from './LinhaHoje';
import { PlanilhaPI, type MarcaPlanilha } from './PlanilhaPI';

interface CorLinha {
  numero: string;
  pt: { lente: string; armacao: string; acabArmacao: string; haste: string; acabHaste: string };
  ing: { lente: string; armacao: string; acabArmacao: string; haste: string; acabHaste: string };
  qtde: number;
  fob: number;
}

export default function CadastroPI() {
  const { usuario, podeEditar, registraLog } = useAuth();
  const editavel = podeEditar('cadastro_pi');
  const { data: grupos } = useGrupos();
  const { opcoes, isSuccess: listasProntas } = useCombos();
  const { data: essentials } = useEssentials();

  const [arquivo, setArquivo] = useState<File | null>(null);
  const [pi, setPi] = useState<DadosPI | null>(null);
  const [foto, setFoto] = useState<Blob | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [cores, setCores] = useState<CorLinha[]>([]);
  const [compra, setCompra] = useState<Partial<Compra> | null>(null);
  /** a compra como está gravada, para comparar, e só o que veio preenchido na PI */
  const [hoje, setHoje] = useState<Compra | null>(null);
  const [daPI, setDaPI] = useState<Partial<Compra>>({});
  const [cdBusca, setCdBusca] = useState('');
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [piExistente, setPiExistente] = useState<number | null>(null);
  const [salvando, setSalvando] = useState(false);
  /** o que vai para a IA; só entra quando a PI e a compra dela já estão na tela */
  const [planilha, setPlanilha] = useState<AbaPI[] | null>(null);
  const [leitura, setLeitura] = useState<EstadoLeitura>({ situacao: 'parada' });
  /** pontos da IA já usados ou tirados da lista */
  const [vistos, setVistos] = useState<Set<number>>(new Set());
  const [marca, setMarca] = useState<MarcaPlanilha | null>(null);
  const pedidoIA = useRef<AbortController | null>(null);

  const { data: dicionarioCores } = useQuery({
    queryKey: ['prm_cor_pi'],
    queryFn: async () => {
      const { data, error } = await supabase.from('prm_cor_pi').select('*').order('ordem_pesquisa');
      if (error) throw error;
      return data as any[];
    },
  });

  const { data: deparaCampos } = useQuery({
    queryKey: ['prm_depara_campos_pi'],
    queryFn: async () => {
      const { data, error } = await supabase.from('prm_depara_campos_pi').select('*');
      if (error) throw error;
      return data as any[];
    },
  });

  const cdGrupo = useMemo(
    () => grupos?.find((g) => g.dc_grupo === compra?.dc_grupo)?.cd_grupo ?? GRUPO_GERAL,
    [grupos, compra?.dc_grupo],
  );

  const dePara = (tipo: string, valor: string, grupo: number = cdGrupo): string =>
    (deparaCampos ?? []).find(
      (d) => d.dc_tipo_combo === tipo && d.cd_grupo === grupo && (d.info_de ?? '').toUpperCase() === (valor ?? '').toUpperCase(),
    )?.info_para ?? '';

  const processarArquivo = async (file: File) => {
    setArquivo(file);
    setPlanilha(null);
    setMarca(null);
    const buffer = await file.arrayBuffer();
    let dados: DadosPI;
    try {
      dados = parsePI(buffer);
    } catch (e) {
      toast.error(`Erro ao ler a PI: ${e}`);
      return;
    }
    setPi(dados);

    const blob = await extrairFotoPI(buffer);
    setFoto(blob);
    setFotoUrl(blob ? URL.createObjectURL(blob) : null);

    // Traduz cores EN -> PT
    setCores(
      dados.cores.map((c) => {
        const t = traduzCoresPI(c, dicionarioCores ?? []);
        return {
          numero: c.numero,
          pt: { lente: t.lensPT, armacao: t.framePT, acabArmacao: t.acabFramePT, haste: t.templePT, acabHaste: t.acabTemplePT },
          ing: { lente: c.lensColor, armacao: c.frameColor, acabArmacao: c.frameDescription, haste: c.templeColor, acabHaste: c.templeDescription },
          qtde: c.qtde,
          fob: c.fob,
        };
      }),
    );

    // PI já cadastrada?
    if (dados.cdPI) {
      const { data: dup } = await supabase
        .from('controle_compras')
        .select('cd_compra')
        .eq('cd_pedido_fornecedor', dados.cdPI)
        .neq('dc_status', 'EXCLUIDO')
        .order('cd_compra', { ascending: false })
        .limit(1)
        .maybeSingle();
      setPiExistente(dup?.cd_compra ?? null);
    } else {
      setPiExistente(null);
    }

    if (dados.cdSysplan > 0) {
      await buscarCompra(dados.cdSysplan, dados);
    } else {
      setCompra(null);
      setHoje(null);
      toast.info('PI sem "Sysplan number": clique em Buscar para escolher a compra em aberto.');
    }
    setPlanilha(celulasPI(buffer));
  };

  /** Traz a compra para a tela, com os dados da PI por cima; falso se não achou */
  const buscarCompra = async (cd: number, dados?: DadosPI): Promise<boolean> => {
    const { data: c, error } = await supabase
      .from('controle_compras')
      .select('*')
      .eq('cd_compra', cd)
      .maybeSingle();
    if (error || !c) {
      toast.error('CD Sysplan inválido!');
      return false;
    }
    const d = dados ?? pi;
    const grupoNum = grupos?.find((g) => g.dc_grupo === c.dc_grupo)?.cd_grupo ?? GRUPO_GERAL;
    const lido: Partial<Compra> = {};
    if (d) {
      const por = (campo: CampoPI, valor: unknown) => {
        if (valor) Object.assign(lido, { [campo]: valor });
      };
      por('cd_pedido_fornecedor', d.cdPI);
      por('cd_material_fornecedor', d.refFornecedor);
      por('nr_quantidade', d.qtdTotal);
      por('nr_total_fob', d.fobTotal);
      por('dt_delivery', d.deliveryDate);
      if (d.deliveryDate) lido.dt_revised_delivery = d.deliveryDate;
      por('dc_medidas', d.size);
      por('dc_fornecedor', dePara('FORNECEDOR', d.fornecedor, GRUPO_GERAL));
      por('dc_material1', dePara('MATERIAL 1', d.frame1, grupoNum));
      por('dc_material2', dePara('MATERIAL 2', grupoNum === 3 || grupoNum === 5 ? d.lens : d.temple1, grupoNum));
      por('dc_atributo1', dePara('ATRIBUTO 1', d.atributo1, grupoNum));
      por('dc_atributo2', dePara('ATRIBUTO 2', d.atributo2, grupoNum));
      por('dc_info1', dePara('INFO 1', d.hinge, grupoNum));
      por('dc_info2', dePara('INFO 2', d.nosePad, grupoNum));
      por('dc_info4', dePara('INFO 4', d.cliponType, grupoNum));
    }
    setHoje(c as Compra);
    setDaPI(lido);
    setCompra(aplicarPI(c as Compra, lido));
    return true;
  };

  /** Com o CD digitado vai direto; sem ele, abre a lista das compras em aberto */
  const buscar = () => (cdBusca ? buscarCompra(Number(cdBusca)) : setBuscaAberta(true));

  const set = (campo: CampoPI, valor: unknown) => setCompra((f) => f && mudarCampo(f, campo, valor, hoje));

  const mudancas = compra && hoje ? NOMES_CAMPOS.filter((campo) => mudou(campo, compra, hoje)) : [];
  const nomeCampo = (campo: CampoPI) => (/^dc_info/.test(campo) ? labelsInfo(compra?.dc_grupo ?? '')[Number(campo.slice(-1)) - 1] : CAMPOS_PI[campo]);
  /** Campo com o valor de hoje embaixo */
  const linha = (campo: CampoPI, conteudo: ReactNode, className?: string) =>
    compra && hoje && (
      <LinhaHoje
        key={campo} campo={campo} rotulo={nomeCampo(campo)} compra={compra} hoje={hoje} daPI={daPI} className={className}
        aoManter={(c) => setCompra((f) => f && voltarCampo(f, c, hoje))}
        aoUsar={(c) => set(c, daPI[c])}
      >
        {conteudo}
      </LinhaHoje>
    );
  const lista = (campo: CampoPI, tipo: string, grupo?: number) =>
    linha(campo, <Select value={(compra?.[campo] as string) ?? ''} onChange={(e) => set(campo, e.target.value)} placeholder="" options={opcoes(tipo, grupo)} />);
  const texto = (campo: CampoPI) =>
    linha(campo, <Input value={(compra?.[campo] as string) ?? ''} onChange={(e) => set(campo, e.target.value)} />);
  const numero = (campo: CampoPI, passo = '0.01') =>
    linha(campo, <Input type="number" step={passo} value={(compra?.[campo] as number) ?? 0} onChange={(e) => set(campo, Number(e.target.value))} />);
  const data = (campo: CampoPI) =>
    linha(campo, <Input type="date" value={(compra?.[campo] as string) ?? ''} onChange={(e) => set(campo, e.target.value || null)} />);

  /** Opções de cada campo de lista para o grupo da compra */
  const opcoesPI = useMemo(
    () => Object.fromEntries(Object.entries(LISTAS_PI).map(([campo, [tipo, doGrupo]]) => [campo, opcoes(tipo, doGrupo ? cdGrupo : undefined)])) as Partial<Record<CampoPI, string[]>>,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listasProntas, cdGrupo],
  );

  const lerPI = async () => {
    if (!compra?.cd_compra) return;
    pedidoIA.current?.abort();
    const pedido = new AbortController();
    pedidoIA.current = pedido;
    setLeitura({ situacao: 'lendo' });
    setVistos(new Set());
    setMarca(null);
    try {
      const r = await lerComIA({ compra, daPI, arquivo: arquivo?.name ?? null, aba: pi?.aba ?? null, planilha: planilha ?? [], cores, foto, opcoes: opcoesPI }, pedido.signal);
      if (pedido.signal.aborted) return;
      setLeitura({ situacao: 'pronta', leitura: r });
      registraLog('LeituraIA - PI', compra.cd_compra, '', `${r.pontos.length} pontos`);
    } catch (e) {
      if (!pedido.signal.aborted) setLeitura({ situacao: 'erro', mensagem: e instanceof Error ? e.message : String(e) });
    }
  };

  // PI na tela e ligada a uma compra: lê sozinha uma vez; trocar de arquivo ou de compra lê de novo
  const cdCompra = compra?.cd_compra;
  useEffect(() => {
    setLeitura({ situacao: 'parada' });
    if (editavel && planilha && cdCompra && listasProntas) lerPI();
    return () => pedidoIA.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editavel, planilha, cdCompra, listasProntas]);

  const tirarPonto = (id: number) => setVistos((v) => new Set(v).add(id));
  const errosIA = leitura.situacao === 'pronta' ? leitura.leitura.pontos.filter((p) => p.gravidade === 'erro' && !vistos.has(p.id)) : [];

  const salvar = async () => {
    if (!compra?.cd_compra) {
      toast.error('CD Sysplan não preenchido');
      return;
    }
    const leadTime =
      compra.dt_recebimento && compra.dt_revised_delivery
        ? (new Date(compra.dt_recebimento).getTime() - new Date(compra.dt_revised_delivery).getTime()) / 86_400_000
        : 0;
    const erros = validaCompra({ ...compra, nr_lead_time: leadTime || 1 });
    if (!compra.dt_delivery) erros.push('Delivery date não preenchido');
    if (!compra.dt_recebimento) erros.push('Data de recebimento não preenchida');
    if (!compra.cd_pedido_fornecedor) erros.push('Pedido Fornecedor (PI) não preenchido');
    if (!compra.cd_material_fornecedor) erros.push('Referência Fornecedor não preenchida');
    if (erros.length > 0) {
      toast.error(erros[0]);
      return;
    }
    if (!(await confirmar({
      titulo: `Salvar na compra ${compra.cd_compra}`,
      mensagem: [
        mudancas.length ? `Muda ${mudancas.length === 1 ? '1 campo' : `${mudancas.length} campos`}: ${mudancas.map(nomeCampo).join(', ')}.` : 'Nenhum campo da compra muda.',
        errosIA.length > 0 && `A IA apontou ${errosIA.length === 1 ? 'um erro' : `${errosIA.length} erros`} que ainda ${errosIA.length === 1 ? 'está' : 'estão'} na lista: ${errosIA.map((p) => p.titulo).join('; ')}.`,
      ].filter(Boolean).join(' '),
      textoConfirmar: 'Salvar',
    }))) return;
    setSalvando(true);
    try {
      const payload: Record<string, any> = { ...compra };
      delete payload.cd_compra;
      delete payload.criado_em;
      delete payload.atualizado_em;
      const { error } = await supabase
        .from('controle_compras')
        .update(payload)
        .eq('cd_compra', compra.cd_compra);
      if (error) throw error;

      // Arquivo da PI fica no storage do Napalma (depósito sysplan-pi); a foto do produto vai
      // para o depósito sysplan-fotos, ligada pela Ref. Fornecedor.
      const nomeBase = `${usuario?.nome ?? 'user'} - ${hojeISO().replace(/-/g, '')} - ${arquivo?.name ?? 'pi.xlsx'}`;
      let pathArquivo: string | null = null;
      let pathFoto: string | null = null;
      if (arquivo) {
        // a compra já foi salva: se o arquivo não subir, avisa e segue sem ele
        pathArquivo = await enviarArquivoPI(compra.cd_pedido_fornecedor, nomeBase, arquivo).catch((e: Error) => {
          toast.warning(`Compra salva, mas o arquivo da PI não foi guardado: ${e.message}`);
          return null;
        });
      }
      if (foto && compra.cd_material_fornecedor) {
        pathFoto = await salvarFotoProduto(compra.cd_material_fornecedor, foto).catch((e: Error) => {
          toast.warning(`Compra salva, mas a foto não foi guardada: ${e.message}`);
          return null;
        });
      }

      // Histórico em pasta_pi + cores
      const registroPI: Record<string, any> = {
        dc_nome_arquivo: nomeBase,
        dc_status_movimentacao: 'Carregada Sysplan',
        cd_sysplan: compra.cd_compra,
        cd_pi: compra.cd_pedido_fornecedor,
        dt_delivery_date: compra.dt_delivery,
        cd_ref_fornecedor: compra.cd_material_fornecedor,
        dc_fornecedor: compra.dc_fornecedor,
        nr_qtd_total: compra.nr_quantidade,
        nr_fob_total: compra.nr_total_fob,
        dc_size: pi?.size,
        dc_possui_foto: foto ? 'Sim' : 'Nao',
        storage_path_arquivo: pathArquivo,
        storage_path_foto: pathFoto,
        importado_por: usuario?.id,
      };
      const { error: erroPI } = await supabase.from('pasta_pi').upsert(registroPI, { onConflict: 'dc_nome_arquivo' });
      if (erroPI) toast.warning(`Compra salva, mas o histórico da PI não foi gravado: ${erroPI.message}`);
      if (cores.length > 0) {
        const linhasCores = cores.flatMap((c) => [
          {
            dc_nome_arquivo: nomeBase, dc_numero_cor: c.numero, dc_idioma: 'PORTUGUES',
            dc_cor_lente: c.pt.lente, dc_cor_armacao: c.pt.armacao, dc_acabamento_armacao: c.pt.acabArmacao,
            dc_cor_haste: c.pt.haste, dc_acabamento_haste: c.pt.acabHaste, nr_qtde: c.qtde, nr_fob: c.fob,
          },
          {
            dc_nome_arquivo: nomeBase, dc_numero_cor: c.numero, dc_idioma: 'INGLES',
            dc_cor_lente: c.ing.lente, dc_cor_armacao: c.ing.armacao, dc_acabamento_armacao: c.ing.acabArmacao,
            dc_cor_haste: c.ing.haste, dc_acabamento_haste: c.ing.acabHaste, nr_qtde: c.qtde, nr_fob: c.fob,
          },
        ]);
        const { error: erroCores } = await supabase.from('pi_cores').insert(linhasCores);
        if (erroCores) toast.warning(`Compra salva, mas as cores da PI não foram gravadas: ${erroCores.message}`);
      }
      registraLog('EdicaoCompra - IMPORT PI', compra.cd_compra, '', arquivo?.name ?? '');
      toast.success('Alterações salvas com sucesso!');
      limpar();
    } catch (e: any) {
      toast.error(e.message ?? String(e));
    } finally {
      setSalvando(false);
    }
  };

  const limpar = () => {
    setArquivo(null);
    setPi(null);
    setFoto(null);
    setFotoUrl(null);
    setCores([]);
    setCompra(null);
    setHoje(null);
    setDaPI({});
    setCdBusca('');
    setPiExistente(null);
    setPlanilha(null);
    setMarca(null);
  };

  const atualizaCor = (idx: number, idioma: 'pt' | 'ing', campo: string, valor: string) => {
    setCores((cs) => {
      const n = [...cs];
      (n[idx][idioma] as any)[campo] = valor;
      return n;
    });
  };

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Cadastro de PI">
          {editavel && (
            <>
              <Acao variant="default" icone={FileUp} rotulo="Importar PI (Excel)" onClick={() => document.getElementById('arq-pi')?.click()} />
              <input
                id="arq-pi" type="file" accept=".xlsx,.xlsm,.xls" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) processarArquivo(f); e.target.value = ''; }}
              />
            </>
          )}
          <Acao icone={X} rotulo="Limpar tela" onClick={limpar} />
      </Cabecalho>

      {arquivo && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          Arquivo: <Badge variant="secondary" className="min-w-0 shrink" title={arquivo.name}><span className="truncate">{arquivo.name}</span></Badge>
          {piExistente && (
            <Badge variant="destructive">PI já vinculada ao CD {piExistente}</Badge>
          )}
        </div>
      )}

      <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-4 lg:items-start', arquivo ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]' : 'lg:grid-cols-[minmax(0,1fr)_300px]')}>
        <div className="min-w-0 space-y-4">
        {editavel && compra && (
          <LeituraIA
            estado={leitura}
            vistos={vistos}
            comPlanilha={!!planilha?.length}
            nomeCampo={nomeCampo}
            sugestaoDe={(p) => valorSugerido(p, compra, opcoesPI)}
            aoLer={lerPI}
            aoMostrar={(onde) => setMarca((m) => ({ onde, vez: (m?.vez ?? 0) + 1 }))}
            aoUsar={(p, valor) => { if (p.campo !== 'geral') set(p.campo, valor); tirarPonto(p.id); }}
            aoTirar={(p) => tirarPonto(p.id)}
          />
        )}
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-3">
              Vincular à compra
              <div className="flex items-center gap-1">
                <Input
                  className="h-8 w-32"
                  placeholder="CD Sysplan"
                  value={compra?.cd_compra ?? cdBusca}
                  onChange={(e) => setCdBusca(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={(e) => e.key === 'Enter' && buscar()}
                  disabled={!!compra}
                />
                {compra ? (
                  <Button size="sm" variant="outline" onClick={() => setBuscaAberta(true)}>
                    <SearchCheck /> Trocar
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={buscar}>
                    <SearchCheck /> Buscar
                  </Button>
                )}
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!compra ? (
              <p className="py-10 text-center text-[13.5px] text-muted-foreground">
                Clique em Buscar para escolher uma compra em aberto ou digite o CD Sysplan.
              </p>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[13px]">
                  <p className={cn(mudancas.length ? 'font-medium text-warn' : 'text-muted-foreground')}>
                    {mudancas.length === 0 ? 'Tudo como está hoje' : mudancas.length === 1 ? '1 campo diferente de hoje' : `${mudancas.length} campos diferentes de hoje`}
                  </p>
                  <div className="flex gap-4 font-medium text-muted-foreground">
                    {mudancas.length > 0 && <button type="button" className="hover:text-foreground" onClick={() => setCompra(hoje)}>Manter tudo de hoje</button>}
                    {Object.keys(daPI).length > 0 && <button type="button" className="hover:text-foreground" onClick={() => hoje && setCompra(aplicarPI(hoje, daPI))}>Usar a PI</button>}
                  </div>
                </div>
                <div className={cn('grid grid-cols-2 gap-x-3 gap-y-3.5', arquivo ? 'xl:grid-cols-3' : 'md:grid-cols-4')}>
                  {lista('dc_canal', 'CANAL')}
                  {linha('dc_grupo', <Input value={compra.dc_grupo ?? ''} disabled />)}
                  {lista('dc_subgrupo', 'SUB GRUPO', cdGrupo)}
                  {lista('dc_status', 'STATUS')}
                  {texto('cd_pedido_fornecedor')}
                  {texto('cd_material_fornecedor')}
                  {lista('dc_fornecedor', 'FORNECEDOR')}
                  {lista('dc_modal', 'MODAL', cdGrupo)}
                  {numero('nr_quantidade', '1')}
                  {numero('nr_total_fob')}
                  {linha('nr_fob_negociado', <Input value={formatNumber(compra.nr_fob_negociado ?? 0)} disabled />)}
                  {numero('nr_preco_varejo')}
                  {data('dt_delivery')}
                  {data('dt_recebimento')}
                  {texto('cd_material_pai')}
                  {texto('cd_pedido_sap')}
                  {lista('dc_material1', 'MATERIAL 1', cdGrupo)}
                  {lista('dc_material2', 'MATERIAL 2', cdGrupo)}
                  {lista('dc_atributo1', 'ATRIBUTO 1', cdGrupo)}
                  {lista('dc_atributo2', 'ATRIBUTO 2', cdGrupo)}
                  {!/^RELOGIO/.test(compra.dc_grupo ?? '') && ([1, 2, 3, 4] as const).map((n) => lista(`dc_info${n}`, `INFO ${n}`, cdGrupo))}
                  {texto('dc_medidas')}
                  {lista('dc_linha', 'LINHA')}
                  {lista('dc_griffe', 'GRIFFE')}
                  {linha(
                    'cd_essential',
                    <Select
                      value={String(compra.cd_essential ?? '')}
                      onChange={(e) => set('cd_essential', Number(e.target.value) || 0)}
                      disabled={compra.dc_linha !== 'ESSENTIAL'}
                      placeholder=""
                    >
                      {(essentials ?? []).map((es: any) => (
                        <option key={es.cd_essential} value={es.cd_essential}>{es.cd_essential} - {es.dc_essential}</option>
                      ))}
                    </Select>,
                  )}
                  {linha('dc_observacao', <Textarea value={compra.dc_observacao ?? ''} onChange={(e) => set('dc_observacao', e.target.value)} />, 'col-span-full')}
                </div>
              </>
            )}
          </CardContent>
        </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-3">
          {arquivo && (
            <Card>
              <CardContent className="pt-4 sm:pt-4"><PlanilhaPI arquivo={arquivo} aba={pi?.aba} marca={marca} /></CardContent>
            </Card>
          )}
          <Card>
            <CardHeader><CardTitle>Foto do produto</CardTitle></CardHeader>
            <CardContent>
              {fotoUrl ? (
                <img src={fotoUrl} alt="Foto do produto" className="w-full rounded-xl border bg-white object-contain" style={{ maxHeight: 160 }} />
              ) : (
                <div className="flex h-24 items-center justify-center rounded-xl border text-[13.5px] text-subtle">Sem foto</div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {cores.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Cores da PI, com tradução automática</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[13px] tabular">
              <thead>
                <tr className="border-b text-left">
                  <th className="rotulo p-1.5">Cor</th><th className="rotulo p-1.5">Lente (PT)</th><th className="rotulo p-1.5">Armação (PT)</th>
                  <th className="rotulo p-1.5">Acab. Armação (PT)</th><th className="rotulo p-1.5">Haste (PT)</th><th className="rotulo p-1.5">Acab. Haste (PT)</th>
                  <th className="rotulo p-1.5">Qtde</th><th className="rotulo p-1.5">FOB</th>
                </tr>
              </thead>
              <tbody>
                {cores.map((c, i) => (
                  <tr key={c.numero} className="border-b">
                    <td className="p-1.5 font-medium">{c.numero}</td>
                    {(['lente', 'armacao', 'acabArmacao', 'haste', 'acabHaste'] as const).map((campo) => (
                      <td key={campo} className="p-1.5">
                        <Input
                          className="h-8 rounded-lg px-2 text-[13px]"
                          value={(c.pt as any)[campo]}
                          onChange={(e) => atualizaCor(i, 'pt', campo, e.target.value)}
                          title={`Inglês: ${(c.ing as any)[campo] || '—'}`}
                        />
                      </td>
                    ))}
                    <td className="w-16 p-1.5 text-right">{formatNumber(c.qtde, 0)}</td>
                    <td className="w-16 p-1.5 text-right">{formatNumber(c.fob)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[12.5px] text-muted-foreground">
              Total cores: {formatNumber(cores.reduce((s, c) => s + c.qtde, 0), 0)} un ·{' '}
              {formatNumber(cores.reduce((s, c) => s + c.qtde * c.fob, 0))} FOB
            </p>
          </CardContent>
        </Card>
      )}

      {buscaAberta && (
        <BuscaCompraAberta
          resumoPI={pi ? [pi.cdPI && `PI ${pi.cdPI}`, pi.fornecedor, pi.refFornecedor && `Ref ${pi.refFornecedor}`].filter(Boolean).join(' · ') : ''}
          aoEscolher={buscarCompra}
          aoFechar={() => setBuscaAberta(false)}
        />
      )}

      {editavel && compra && (
        <div className="flex justify-end">
          <Button size="lg" onClick={salvar} loading={salvando}>
            <Save /> Salvar PI na compra {compra.cd_compra}
          </Button>
        </div>
      )}
    </div>
  );
}
