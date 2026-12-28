import { Outlet } from 'react-router-dom';
import { ConfirmHost } from '@/components/ui/confirm';

/** Só a área da tela: o menu e o topo são do Napalma */
export function AppLayout() {
  return (
    <>
      <main className="mx-auto w-full max-w-[1440px] px-4 pb-6 pt-4 md:px-6 md:pt-6 lg:px-8">
        <Outlet />
      </main>
      <ConfirmHost />
    </>
  );
}
