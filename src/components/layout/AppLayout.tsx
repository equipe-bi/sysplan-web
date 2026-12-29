import { Outlet } from 'react-router-dom';
import { ConfirmHost } from '@/components/ui/confirm';

/** Só a área da tela: o menu é do Napalma. No computador o topo é o Cabecalho da própria tela, encostado no alto. `tela-larga` na tela usa a janela inteira. */
export function AppLayout() {
  return (
    <>
      <div className="overflow-x-clip">
        <main className="mx-auto w-full max-w-[1440px] has-[.tela-larga]:max-w-[1840px] px-4 pb-6 pt-4 md:px-6 md:pt-6 lg:px-8 [.topo-unico_&]:px-8 [.topo-unico_&]:pt-0">
          <Outlet />
        </main>
      </div>
      <ConfirmHost />
    </>
  );
}
