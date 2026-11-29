"use client";

import { useActionState, useEffect, useState } from "react";
import { entrar, type EstadoEntrar } from "./acoes";
import estilos from "../gestao/gestao.module.css";

/**
 * `inicial` vem travado quando o aparelho já estava travado ao abrir a tela (lib/bloqueio.ts).
 * Travado, os campos e o botão ficam desligados e voltam sozinhos na hora marcada.
 */
export default function FormEntrar({ destino, inicial = {} }: { destino: string; inicial?: EstadoEntrar }) {
  const [estado, acao, enviando] = useActionState<EstadoEntrar, FormData>(entrar, inicial);
  const ate = estado?.travadoAte ?? null;
  const [liberadoEm, setLiberadoEm] = useState<string | null>(null);
  const travado = !!ate && ate !== liberadoEm;

  useEffect(() => {
    if (!ate) return;
    const espera = setTimeout(() => setLiberadoEm(ate), Math.max(0, Math.min(Date.parse(ate) - Date.now(), 2 ** 31 - 1)));
    return () => clearTimeout(espera);
  }, [ate]);

  // passou a hora da trava: o aviso dela some junto
  const erro = ate && !travado ? null : estado?.erro;

  return (
    <form action={acao} className={`${estilos.bloco} ${estilos.formTela}`}>
      {erro && <p className={estilos.erro} role="alert">{erro}</p>}
      <input type="hidden" name="destino" value={destino} />
      <fieldset className={estilos.campos} disabled={travado}>
        <div className={estilos.campo}>
          <label htmlFor="email">E-mail</label>
          <input
            id="email"
            type="email"
            name="email"
            required
            autoFocus
            autoComplete="username"
            defaultValue={estado?.email}
          />
        </div>
        <div className={estilos.campo}>
          <label htmlFor="senha">Senha</label>
          <input id="senha" type="password" name="senha" required autoComplete="current-password" />
        </div>
      </fieldset>
      <div className={estilos.salvarBarra}>
        <button className={estilos.btn} type="submit" disabled={enviando || travado}>
          {enviando ? "Entrando…" : travado ? "Acesso travado" : "Entrar"}
        </button>
      </div>
    </form>
  );
}
