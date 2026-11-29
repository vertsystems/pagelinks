"use client";

import { useId, useRef, useState, useTransition } from "react";
import { FORMATOS_ACEITOS, USO_DO_CAMPO, type UsoImagem } from "@/lib/imagens-limites";
import type { ChaveAjuste, ValoresTela } from "@/lib/ajustes";
import { enviarImagem, removerImagem, type AlvoImagem } from "../acoes";
import ControleAjuste from "./ControleAjuste";
import { prepararArquivo } from "./prepararImagem";
import estilos from "../gestao.module.css";

/**
 * Campo de imagem do editor: recebe WebP, PNG ou a foto do celular (prepararImagem.ts) e já grava, sem esperar o
 * Salvar do formulário em volta. O input de arquivo não tem name, então não
 * entra no envio desse formulário.
 *
 * Com `ajuste` (foto, cabeçalho, bloco), mostra a barra de tamanho da tela que
 * está sendo editada (ver ControleAjuste).
 */
export default function CampoImagem({
  alvo,
  url: inicial,
  rotulo,
  dica,
  redonda = false,
  fundo,
  ajuste,
  aoMudar,
}: {
  alvo: AlvoImagem;
  url: string | null;
  rotulo: string;
  dica?: string;
  redonda?: boolean;
  /** cor de fundo da página do cliente, atrás da miniatura: logo branco some no xadrez claro */
  fundo?: string;
  /** barra de tamanho, por tela (foto, cabeçalho, bloco); sem a prop, não há barra */
  ajuste?: { chave: ChaveAjuste; valores: ValoresTela };
  aoMudar?: (url: string | null) => void;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();

  // foto de unidade tem o mesmo tamanho de imagem de bloco
  const uso: UsoImagem = alvo.tipo === "pagina" ? USO_DO_CAMPO[alvo.campo] : "card";

  function concluir(resposta: { url?: string | null; erro?: string }) {
    if (resposta.erro) {
      setErro(resposta.erro);
      return;
    }
    setUrl(resposta.url ?? null);
    aoMudar?.(resposta.url ?? null);
  }

  function enviar(original: File) {
    setErro(null);
    iniciar(async () => {
      if (entrada.current) entrada.current.value = "";
      const pronto = await prepararArquivo(original, uso);
      if ("erro" in pronto) {
        setErro(pronto.erro);
        return;
      }

      const dados = new FormData();
      dados.append("arquivo", pronto.arquivo);
      concluir(await enviarImagem(alvo, dados));
    });
  }

  function remover() {
    setErro(null);
    iniciar(async () => concluir(await removerImagem(alvo)));
  }

  return (
    <div className={estilos.campo}>
      <label htmlFor={id}>{rotulo}</label>
      <div className={estilos.imagemCampo}>
        <div
          className={`${estilos.imagemMiniatura} ${redonda ? estilos.imagemRedonda : ""}`}
          style={url && fundo ? { background: fundo } : undefined}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url ? <img src={url} alt="" /> : <span>sem imagem</span>}
        </div>
        <div className={estilos.imagemAcoes}>
          <label htmlFor={id} className={`${estilos.btn} ${estilos.btnFantasma} ${estilos.btnMini} ${estilos.botaoArquivo}`} aria-disabled={ocupado}>
            {ocupado ? "Aguarde…" : url ? "Trocar imagem" : "Enviar imagem"}
          </label>
          <input
            ref={entrada}
            id={id}
            type="file"
            accept={FORMATOS_ACEITOS.join(",")}
            className={estilos.arquivoOculto}
            disabled={ocupado}
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              if (arquivo) enviar(arquivo);
            }}
          />
          {url && (
            <button
              type="button"
              className={`${estilos.btn} ${estilos.btnPerigo} ${estilos.btnMini}`}
              onClick={remover}
              disabled={ocupado}
            >
              Remover
            </button>
          )}
        </div>
      </div>
      {url && ajuste && (
        <ControleAjuste
          alvo={{ tipo: alvo.tipo === "pagina" ? "pagina" : "card", id: alvo.id }}
          chave={ajuste.chave}
          valores={ajuste.valores}
          rotulo="Tamanho"
          nomeAcessivel={`Tamanho de: ${rotulo}`}
        />
      )}
      {erro && <span className={estilos.erroCampo} role="alert">{erro}</span>}
      {dica && <span className={estilos.dica}>{dica}</span>}
    </div>
  );
}
