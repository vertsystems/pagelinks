import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { COOKIE_TEMA, lerTema } from "@/lib/tema-painel";
import { sair } from "../entrar/acoes";
import BotaoTema from "./BotaoTema";
import MenuTopo from "./MenuTopo";
import estilos from "./gestao.module.css";
import "./gestao.css";

export const metadata: Metadata = {
  title: "Gestão — PageLinks",
  robots: { index: false, follow: false },
};

const ICONE_SAUDE = (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 12h4l2-5 4 10 2-5h6" />
  </svg>
);
const ICONE_REDIRECIONAMENTOS = (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 19v-6a4 4 0 0 1 4-4h12" />
    <path d="m15 4 5 5-5 5" />
  </svg>
);
const ICONE_SAIR = (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
  </svg>
);

export default async function LayoutGestao({ children }: { children: React.ReactNode }) {
  const tema = lerTema((await cookies()).get(COOKIE_TEMA)?.value);

  return (
    <div className={estilos.tela} data-tema={tema}>
      <header className={estilos.topo}>
        <Link className={estilos.marca} href="/gestao">
          {/* a logo do PageLinks (20/11/2026), feita para fundo escuro como o do menu */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-pagelinks.png" alt="PageLinks" width={108} height={24} />
          <span>· gestão</span>
        </Link>
        <div className={estilos.topoAcoes}>
          <BotaoTema inicial={tema} />
          {/* Saúde, Redirecionamentos e Sair: no topo só acima de 860 px; abaixo, no MenuTopo
              (28/11/2026). Os dois grupos estão no HTML, e o CSS mostra um só: a ordem do
              teclado continua a da tela nos dois casos */}
          <Link className={`${estilos.btn} ${estilos.btnFantasma} ${estilos.soTopoLargo}`} href="/gestao/saude" title="Saúde do sistema">
            {ICONE_SAUDE}
            <span>Saúde</span>
          </Link>
          <Link
            className={`${estilos.btn} ${estilos.btnFantasma} ${estilos.soTopoLargo}`}
            href="/gestao/redirecionamentos"
            title="Redirecionamentos de endereços antigos"
          >
            {ICONE_REDIRECIONAMENTOS}
            <span>Redirecionamentos</span>
          </Link>
          {/* no celular, só "Novo" */}
          <Link className={`${estilos.btn} ${estilos.btnFantasma}`} href="/gestao/novo" aria-label="Novo cliente">
            <span>
              Novo<span className={estilos.esconderNoCelular}> cliente</span>
            </span>
          </Link>
          <form action={sair} className={estilos.soTopoLargo}>
            <button className={`${estilos.btn} ${estilos.btnFantasma}`} type="submit">
              Sair
            </button>
          </form>
          <MenuTopo>
            <Link href="/gestao/saude">
              {ICONE_SAUDE}
              Saúde do sistema
            </Link>
            <Link href="/gestao/redirecionamentos">
              {ICONE_REDIRECIONAMENTOS}
              Redirecionamentos
            </Link>
            <form action={sair}>
              <button type="submit">
                {ICONE_SAIR}
                Sair
              </button>
            </form>
          </MenuTopo>
        </div>
      </header>
      {children}
    </div>
  );
}
