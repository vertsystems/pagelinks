"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import estilos from "./gestao.module.css";

/**
 * Menu do topo no celular e no tablet (28/11/2026): Saúde, Redirecionamentos e Sair, com o
 * nome escrito, atrás de um botão de 44 px. Com os cinco botões no topo, a logo era espremida
 * até sumir no celular. No computador o menu some e os três ficam no topo, como antes
 * (.soTopoLargo e .menuTopo em gestao.module.css). Os itens vêm prontos do layout (children).
 *
 * Fecha ao navegar, ao tocar num item, ao tocar fora e com Esc.
 */
export default function MenuTopo({ children }: { children: React.ReactNode }) {
  const caminho = usePathname();
  // guarda em que página foi aberto: ao navegar o caminho muda e o menu fecha sozinho, sem efeito
  const [abertoEm, setAbertoEm] = useState<string | null>(null);
  const aberto = abertoEm === caminho;
  const caixa = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!aberto) return;
    function tecla(evento: KeyboardEvent) {
      if (evento.key !== "Escape") return;
      setAbertoEm(null);
      botao.current?.focus();
    }
    function toque(evento: PointerEvent) {
      if (!caixa.current?.contains(evento.target as Node)) setAbertoEm(null);
    }
    document.addEventListener("keydown", tecla);
    document.addEventListener("pointerdown", toque);
    return () => {
      document.removeEventListener("keydown", tecla);
      document.removeEventListener("pointerdown", toque);
    };
  }, [aberto]);

  return (
    <div ref={caixa} className={estilos.menuTopo}>
      <button
        ref={botao}
        type="button"
        className={`${estilos.btn} ${estilos.btnFantasma} ${estilos.btnIcone}`}
        aria-expanded={aberto}
        aria-controls={id}
        aria-label="Mais opções"
        title="Mais opções"
        onClick={() => setAbertoEm(aberto ? null : caminho)}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          {aberto ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {/* tocar num link fecha também quando ele leva para a página em que já se está */}
      <nav
        id={id}
        className={estilos.menuItens}
        aria-label="Mais opções do painel"
        hidden={!aberto}
        onClick={(evento) => {
          if ((evento.target as HTMLElement).closest("a")) setAbertoEm(null);
        }}
      >
        {children}
      </nav>
    </div>
  );
}
