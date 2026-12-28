import { NA_ADMINISTRACAO } from '@/lib/napalma';

/**
 * No computador o quadro começa no alto da página e o `Cabecalho` da tela é o próprio topo: o Napalma só sobrepõe o
 * sininho e a foto, à direita. O corte (lg) é o da janela inteira, não o do quadro, porque é nele que o menu lateral
 * aparece; por isso a pergunta vai para a página de fora. Abaixo dele, o topo é o do Napalma e o título fica na página.
 */
const janela = window.parent !== window && !NA_ADMINISTRACAO ? window.parent.matchMedia('(min-width: 1024px)') : null;

const aplicar = () => document.documentElement.classList.toggle('topo-unico', !!janela?.matches);

aplicar();
janela?.addEventListener('change', aplicar);
