import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * O Sysplan abre no miolo da página /sysplan do Napalma (components/sysplan/quadro.tsx de lá). O menu, o topo e o
 * endereço são do Napalma: ele pede a tela por mensagem e o Sysplan avisa em qual está. O roteador daqui fica só na
 * memória, para o botão Voltar do navegador valer uma vez só.
 */
export const BASE = '/sysplan/app';
export const rotaInicial = (window.location.pathname.slice(BASE.length) || '/') + window.location.search;

let rotaAtual = rotaInicial;

/** Endereço da tela aberta, como aparece no navegador */
export const enderecoAtual = () => `/sysplan${rotaAtual === '/' ? '' : rotaAtual}`;

/** Troca a página inteira (login, início do Napalma), não só o miolo */
export const abrirForaDoQuadro = (endereco: string) => (window.top ?? window).location.assign(endereco);

export function SincroniaNapalma() {
  const { pathname, search } = useLocation();
  const navegar = useNavigate();
  const rota = pathname + search;

  useEffect(() => {
    rotaAtual = rota;
    window.scrollTo(0, 0);
    if (window.parent !== window) window.parent.postMessage({ sysplan: 'rota', rota }, window.location.origin);
  }, [rota]);

  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if (e.data?.sysplan === 'rota' && typeof e.data.rota === 'string' && /^\/(?!\/)/.test(e.data.rota)) navegar(e.data.rota);
    };
    window.addEventListener('message', ouvir);
    return () => window.removeEventListener('message', ouvir);
  }, [navegar]);

  return null;
}
