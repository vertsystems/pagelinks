"use client";

/* eslint-disable @next/next/no-img-element -- artes do cliente, já em WebP do Storage */

import { useEffect, useRef, useState } from "react";
import estilos from "./pagina.module.css";

/** destino: o /ir/ (que conta o clique no PageLinks); link: aonde ele leva, para o DMetric (data-dm-link). */
export type ItemDoCarrossel = { id: string; imagemUrl: string; largura: number | null; altura: number | null; destino: string | null; link: string | null; novaAba: boolean };

/**
 * Com poucas imagens, a volta repete o conjunto até ter pelo menos 3: uma volta precisa
 * passar da largura do carrossel (3 imagens na largura mínima, 40%, já passam), senão
 * abria um buraco antes de a primeira voltar.
 */
const MINIMO_NA_VOLTA = 3;

/**
 * Carrossel em esteira: as imagens deslizam sem parar e voltam à primeira sem emenda
 * (a conta está no pagina.module.css, "Carrossel (esteira)"). Aqui só se monta a esteira,
 * a volta duas vezes, e o botão de pausa. As cópias são só visuais: aria-hidden e fora do
 * Tab, para leitor de tela e teclado verem cada imagem uma vez.
 *
 * As imagens só baixam quando o carrossel chega perto da tela (28/11/2026): antes vinham todas na
 * abertura (0,6 a 1,7 MB) e disputavam a banda com os banners do topo, que contam como carregamento
 * (LCP +2 a 3 s no 4G). O loading="lazy" não resolve: o navegador baixa as que estão dentro do limite
 * dele, e as que entram na janela andando pela animação às vezes nunca carregam. Enquanto não baixa,
 * a imagem guarda o lugar pela proporção do arquivo (o Safari não guarda pelo width/height sem src).
 * naFrente: o carrossel está no alto da página e baixa de cara, como o primeiro banner.
 */
export default function Carrossel({ titulo, itens, tempo, naFrente = false }: { titulo: string; itens: ItemDoCarrossel[]; tempo: number; naFrente?: boolean }) {
  const [parado, setParado] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(naFrente);
  useEffect(() => {
    const el = raiz.current;
    if (perto || !el) return;
    const baixar = () => setPerto(true);
    // navegador sem IntersectionObserver (bem antigo): baixa logo depois de montar
    if (typeof IntersectionObserver === "undefined") {
      const espera = setTimeout(baixar);
      return () => clearTimeout(espera);
    }
    // A 300 px da tela, baixa quando o topo da página terminou de carregar (o load): numa página
    // curta, o carrossel fica perto da primeira tela e ainda disputaria a banda com os banners.
    // Já à vista, baixa na hora.
    let chegou = false;
    let carregou = document.readyState === "complete";
    const conferir = () => chegou && carregou && baixar();
    const aoCarregar = () => {
      carregou = true;
      conferir();
    };
    const olhos = [
      new IntersectionObserver((e) => {
        if (e.some((x) => x.isIntersecting)) {
          chegou = true;
          conferir();
        }
      }, { rootMargin: "300px 0px" }),
      new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && baixar()),
    ];
    olhos.forEach((o) => o.observe(el));
    if (!carregou) addEventListener("load", aoCarregar);
    return () => {
      olhos.forEach((o) => o.disconnect());
      removeEventListener("load", aoCarregar);
    };
  }, [perto]);
  const volta = Array.from({ length: Math.ceil(MINIMO_NA_VOLTA / itens.length) }, () => itens).flat();
  const esteira = [...volta, ...volta];

  return (
    <div
      ref={raiz}
      className={estilos.carrossel}
      role="region"
      aria-roledescription="carrossel"
      aria-label={titulo}
      data-parado={parado || undefined}
      style={{ "--n": volta.length, "--tempo": tempo } as React.CSSProperties}
    >
      <div className={estilos.janela}>
        <div className={estilos.trilho}>
          {esteira.map((item, i) => {
            const copia = i >= itens.length;
            const imagem = (
              <img
                src={perto ? item.imagemUrl : undefined}
                alt={copia ? "" : `${titulo}: imagem ${i + 1} de ${itens.length}`}
                // tamanho do arquivo: a esteira já nasce na altura certa, sem pular quando a imagem chega
                width={item.largura ?? undefined}
                height={item.altura ?? undefined}
                style={!perto && item.largura && item.altura ? { aspectRatio: `${item.largura} / ${item.altura}` } : undefined}
                draggable={false}
              />
            );
            return (
              <div key={i} className={estilos.slide} aria-hidden={copia || undefined} data-copia={copia || undefined}>
                {item.destino ? (
                  <a href={item.destino} data-dm-link={item.link ?? undefined} tabIndex={copia ? -1 : undefined} {...(item.novaAba ? { target: "_blank", rel: "noopener" } : {})}>
                    {imagem}
                  </a>
                ) : (
                  imagem
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className={estilos.controles}>
        <button
          type="button"
          className={estilos.pausar}
          onClick={() => setParado(!parado)}
          aria-label={parado ? "Fazer o carrossel deslizar" : "Parar o carrossel"}
          title={parado ? "Deslizar" : "Parar"}
        >
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" fill="currentColor">
            {parado ? <path d="M3 1.5v9l7.5-4.5z" /> : <path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" />}
          </svg>
        </button>
      </div>
    </div>
  );
}
