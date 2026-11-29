import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { usuarioLogado } from "@/lib/acesso";
import { chaveDoAparelho, mensagemDaTrava, travadoAte } from "@/lib/bloqueio";
import { COOKIE_TEMA, lerTema } from "@/lib/tema-painel";
import BotaoTema from "../gestao/BotaoTema";
import FormEntrar from "./FormEntrar";
import estilos from "../gestao/gestao.module.css";
import "../gestao/gestao.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Entrar — PageLinks",
  robots: { index: false, follow: false },
};

export default async function Entrar({ searchParams }: { searchParams: Promise<{ de?: string | string[] }> }) {
  const { de } = await searchParams;
  // Só volta para dentro do painel: o "de" vem da URL e não pode virar redirecionamento para fora.
  // Com o "de" repetido no endereço ele chega como lista, e a página dava erro 500 (28/11/2026)
  const destino = typeof de === "string" && de.startsWith("/gestao") ? de : "/gestao";

  const usuario = await usuarioLogado();
  if (usuario?.papel === "admin") redirect(destino);

  const tema = lerTema((await cookies()).get(COOKIE_TEMA)?.value);
  // aparelho travado por erros de senha (lib/bloqueio.ts): a tela já abre com os campos travados
  const ate = await travadoAte([await chaveDoAparelho()]);
  const inicial = ate ? { erro: mensagemDaTrava(ate), travadoAte: ate.toISOString() } : undefined;

  return (
    <div className={estilos.tela} data-tema={tema}>
      <header className={estilos.topo}>
        {/* a mesma logo do topo do painel (28/11/2026): o texto antigo aparecia como "Page  Links" */}
        <span className={estilos.marca}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-pagelinks.png" alt="PageLinks" width={108} height={24} />
          <span>· gestão</span>
        </span>
        <BotaoTema inicial={tema} />
      </header>
      <main className={estilos.env} style={{ maxWidth: 440, paddingTop: 56 }}>
        <div className={estilos.cabecalho}>
          <div>
            <h1>Entrar</h1>
            <p>Acesso ao painel de gestão das páginas.</p>
          </div>
        </div>
        <FormEntrar destino={destino} inicial={inicial} />
      </main>
    </div>
  );
}
