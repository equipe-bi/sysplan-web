import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * O Sysplan abre no miolo da página /sysplan do Napalma (components/sysplan/quadro.tsx de lá). O menu, o sininho e o
 * endereço são do Napalma: ele pede a tela por mensagem e o Sysplan avisa em qual está. O roteador daqui fica só na
 * memória, para o botão Voltar do navegador valer uma vez só. Parâmetros, Importações e Logs (/admin/*) abrem na
 * Administração do Napalma, em outro quadro igual.
 */
export const BASE = '/sysplan/app';
export const rotaInicial = (window.location.pathname.slice(BASE.length) || '/') + window.location.search;

/** Este quadro é o da Administração do Napalma, onde o título e as abas são de lá */
export const NA_ADMINISTRACAO = rotaInicial.startsWith('/admin');

/** Endereço da tela aberta, como aparece no navegador */
export const enderecoAtual = () => window.parent.location.pathname + window.parent.location.search;

/** Troca a página inteira (login, início do Napalma), não só o miolo */
export const abrirForaDoQuadro = (endereco: string) => (window.top ?? window).location.assign(endereco);

const avisar = (mensagem: { sysplan: 'rota'; rota: string } | { sysplan: 'janela'; aberta: boolean }) => {
  if (window.parent !== window) window.parent.postMessage(mensagem, window.location.origin);
};

let janelas = 0;
const contarJanela = (n: 1 | -1) => {
  janelas += n;
  avisar({ sysplan: 'janela', aberta: janelas > 0 });
};
/** Dentro de uma janela aberta (Dialog): o Napalma esconde o sininho e a foto, que ficariam por cima dela */
export function AvisoJanela() {
  useEffect(() => {
    contarJanela(1);
    return () => contarJanela(-1);
  }, []);
  return null;
}

export function SincroniaNapalma() {
  const { pathname, search } = useLocation();
  const navegar = useNavigate();
  const rota = pathname + search;

  useEffect(() => {
    window.scrollTo(0, 0);
    avisar({ sysplan: 'rota', rota });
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
