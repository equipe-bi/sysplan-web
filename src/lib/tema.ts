/** Claro ou escuro é escolhido no Napalma (localStorage 'tema': claro, escuro ou sistema); aqui só acompanha */
const doSistema = window.matchMedia('(prefers-color-scheme: dark)');

function aplicar() {
  const tema = localStorage.getItem('tema') ?? 'sistema';
  document.documentElement.classList.toggle('dark', tema === 'escuro' || (tema === 'sistema' && doSistema.matches));
}

aplicar();
doSistema.addEventListener('change', aplicar);
// a troca feita no menu do Napalma chega como mudança do localStorage
window.addEventListener('storage', (e) => {
  if (e.key === null || e.key === 'tema') aplicar();
});
