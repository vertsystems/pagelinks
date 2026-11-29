"use client";

import { useEffect, useRef, useState } from "react";
import { TELAS } from "@/lib/ajustes";
import { esquecerRetoques, refazerRetoques } from "./BarraAjuste";
import { AvisoTela, nomeDaTela, useTela, useVer } from "./Tela";
import estilos from "../gestao.module.css";

// tablet e computador simulados: a página é desenhada nesse tamanho e reduzida para caber.
// As larguras caem nas faixas do pagina.module.css (tablet de 768 a 1023, computador de 1024).
const SIMULADA = { tablet: { largura: 820, altura: 1000 }, computador: { largura: 1280, altura: 800 } };

/**
 * Prévia ao vivo da página do cliente.
 * Recarrega sozinha sempre que `versao` muda — que é o timestamp de atualização
 * vindo do banco. Assim, salvar qualquer coisa reflete aqui sem apertar nada.
 *
 * Sem piscar: a versão nova carrega num segundo iframe, escondido atrás do que está
 * à vista. Quando ela termina (documento, imagens e fontes), recebe a mesma rolagem e
 * os retoques ao vivo que ainda valem (BarraAjuste.tsx), e só então troca de lugar com
 * a velha. Recarregar o próprio iframe mostrava a página pela metade e no topo antes de
 * voltar à rolagem, a cada gravação, e um arraste em andamento voltava ao valor velho.
 * O data-previa fica só no iframe à vista: é por ele que as barras do editor mexem na
 * página ao vivo.
 *
 * Três telas, cada uma na silhueta do aparelho (20/11/2026, pedido do Bruno): celular (a
 * página na largura de um telefone), tablet (820×1000) e computador (1280×800, num MacBook),
 * as duas últimas reduzidas em escala para caber na coluna, que tem sempre a mesma largura:
 * antes ela alargava no tablet e no computador, e a coluna do editor ficava estreita. A tela
 * escolhida aqui é a que o editor inteiro edita (ver Tela.tsx). Os iframes são os mesmos nas
 * três: trocar não recarrega nem perde a rolagem.
 *
 * Com uma foto ou aparência programada à vista (o "Ver na prévia" dela, Programacoes.tsx), o
 * endereço leva o ?ver= e um aviso em cima diz o que está sendo mostrado.
 *
 * Até 1100 px a prévia é uma folha por cima da tela (28/11/2026, pedido do Bruno: editar a página
 * inteira pelo celular). Na coluna única ela ia para o fim da página, longe do bloco que se edita.
 * O botão "Prévia" abre a folha na metade de baixo, com "Tela cheia" e "Fechar"; o "Ver na prévia"
 * de uma programação também abre. Só o data-folha muda (o CSS faz o resto): a árvore dos iframes
 * é a mesma, nada recarrega. No computador o estado existe, mas o CSS não usa.
 */
type Folha = "fechada" | "meia" | "cheia";

export default function Previa({ slug, versao }: { slug: string; versao: string }) {
  const area = useRef<HTMLDivElement>(null);
  const { tela, setTela } = useTela();
  const { ver, setVer } = useVer();
  const [escala, setEscala] = useState(0.5);
  const simulada = tela === "celular" ? null : SIMULADA[tela];

  const [folha, setFolha] = useState<Folha>("fechada");
  const botaoVer = useRef<HTMLButtonElement>(null);
  const botaoFechar = useRef<HTMLButtonElement>(null);
  // para onde o foco vai depois de abrir (o Fechar) ou fechar (o botão Prévia) pelos botões
  const focoDepois = useRef<"fechar" | "ver" | null>(null);

  // o "Ver na prévia" de uma programação abre a folha, para mostrar o que pediu
  const [verVisto, setVerVisto] = useState(ver?.chave);
  if (verVisto !== ver?.chave) {
    setVerVisto(ver?.chave);
    if (ver && folha === "fechada") setFolha("meia");
  }

  useEffect(() => {
    const alvo = focoDepois.current === "fechar" ? botaoFechar.current : focoDepois.current === "ver" ? botaoVer.current : null;
    focoDepois.current = null;
    alvo?.focus({ preventScroll: true });
  }, [folha]);

  // Esc fecha a folha (só onde ela existe: até 1100 px)
  useEffect(() => {
    if (folha === "fechada") return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !matchMedia("(max-width: 1100px)").matches) return;
      focoDepois.current = "ver";
      setFolha("fechada");
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [folha]);

  function mudarFolha(nova: Folha) {
    focoDepois.current = nova === "fechada" ? "ver" : folha === "fechada" ? "fechar" : null;
    setFolha(nova);
  }

  // o endereço de cada versão é fixo (a versão vai no endereço), e serve de key do iframe:
  // quando a de trás vira a da frente, o React mantém o mesmo nó, sem carregar de novo
  // ?previa em todo endereço da prévia, inclusive o primeiro: a página não põe o script de
  // métricas na prévia (cada recarga contaria como visita)
  const [atual, setAtual] = useState(`/${slug}?previa=inicio`);
  const [proxima, setProxima] = useState<string | null>(null);
  // carrega de novo quando a versão muda ou quando liga/desliga uma programação à vista
  const pedida = `${versao}|${ver?.chave ?? ""}`;
  const [pedidaVista, setPedidaVista] = useState(pedida);
  if (pedidaVista !== pedida) {
    setPedidaVista(pedida);
    const endereco = `/${slug}?previa=${encodeURIComponent(versao)}${ver ? `&ver=${encodeURIComponent(ver.chave)}` : ""}`;
    setProxima(endereco === atual ? null : endereco);
  }
  const esperada = useRef(proxima);
  useEffect(() => {
    esperada.current = proxima;
  });

  useEffect(() => esquecerRetoques, []);

  async function quandoCarregar(evento: React.SyntheticEvent<HTMLIFrameElement>, endereco: string) {
    const nova = evento.currentTarget;
    const documento = nova.contentDocument;
    const visivel = area.current?.querySelector<HTMLIFrameElement>("iframe[data-previa]");
    if (documento) {
      refazerRetoques(documento);
      await documento.fonts?.ready;
      nova.contentWindow?.scrollTo(0, visivel?.contentWindow?.scrollY ?? 0);
    }
    // chegou outra versão enquanto esta carregava: esta já não serve
    if (esperada.current !== endereco) return;
    setAtual(endereco);
    setProxima(null);
  }

  // no tablet e no computador, a escala acompanha a largura disponível
  useEffect(() => {
    if (!simulada || !area.current) return;
    const observar = new ResizeObserver(([medida]) => setEscala(medida.contentRect.width / simulada.largura));
    observar.observe(area.current);
    return () => observar.disconnect();
  }, [simulada]);

  const tamanho: React.CSSProperties | undefined = simulada
    ? { width: simulada.largura, height: simulada.altura, transform: `scale(${escala})`, transformOrigin: "0 0" }
    : undefined;

  return (
    <>
    <div id="previa" className={estilos.previa} data-folha={folha} role="region" aria-label="Prévia da página">
      <div className={estilos.previaBarra}>
        <div className={estilos.alternador} role="group" aria-label="Tela que está sendo vista e editada">
          {TELAS.map((t) => (
            <button key={t.id} type="button" aria-pressed={tela === t.id} onClick={() => setTela(t.id)}>
              {t.nome}
            </button>
          ))}
        </div>
        <a
          className={`${estilos.btn} ${estilos.btnFantasma} ${estilos.btnMini}`}
          href={`/${slug}`}
          target="_blank"
          rel="noreferrer"
        >
          Abrir ↗
        </a>
        {/* só na folha (até 1100 px); div e não span: o .previaBarra span é a letra do endereço */}
        <div className={estilos.folhaBotoes}>
          <button
            type="button"
            className={`${estilos.btn} ${estilos.btnFantasma} ${estilos.btnMini}`}
            onClick={() => mudarFolha(folha === "cheia" ? "meia" : "cheia")}
          >
            {folha === "cheia" ? "Metade da tela" : "Tela cheia"}
          </button>
          <button ref={botaoFechar} type="button" className={estilos.btn} onClick={() => mudarFolha("fechada")}>
            Fechar ✕
          </button>
        </div>
      </div>
      <AvisoTela compacto />
      {ver && (
        <p className={estilos.previaAviso} role="status">
          <strong>{ver.rotulo}.</strong> Na página, só aparece no período.{" "}
          <button type="button" onClick={() => setVer(null)}>
            Voltar ao normal
          </button>
        </p>
      )}
      {/* a mesma árvore nas três telas (o vazio no lugar da barra do navegador e da base guarda
          o lugar): os iframes não são recriados ao trocar de tela. O palco só tem papel na folha:
          é a área que sobra para o aparelho */}
      <div className={estilos.palco}>
      <div className={estilos.aparelho} data-tela={tela}>
        <div className={estilos.aparelhoCorpo}>
          {tela === "computador" && (
            <div className={estilos.navegador} aria-hidden="true">
              <i /><i /><i />
              <span>dnms.fun/{slug}</span>
            </div>
          )}
          <div ref={area} className={estilos.aparelhoTela} style={simulada ? { height: simulada.altura * escala } : undefined}>
            {[atual, proxima].map((endereco) => {
              if (!endereco) return null;
              const aVista = endereco === atual;
              return (
                <iframe
                  key={endereco}
                  src={endereco}
                  title={aVista ? `Prévia de ${slug}` : "Prévia carregando a versão nova"}
                  data-previa={aVista ? "" : undefined}
                  aria-hidden={aVista ? undefined : true}
                  tabIndex={aVista ? undefined : -1}
                  className={aVista ? undefined : estilos.previaProxima}
                  onLoad={aVista ? undefined : (evento) => quandoCarregar(evento, endereco)}
                  style={tamanho}
                />
              );
            })}
          </div>
        </div>
        {tela === "computador" && <div className={estilos.aparelhoBase} aria-hidden="true" />}
      </div>
      </div>
    </div>
    {/* abre a folha (até 1100 px; no computador fica escondido). Fora do celular, diz a tela
        que está sendo editada */}
    <button
      ref={botaoVer}
      type="button"
      className={`${estilos.btn} ${estilos.verPrevia}`}
      data-tela={tela}
      aria-controls="previa"
      aria-expanded={folha !== "fechada"}
      onClick={() => mudarFolha("meia")}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
        <path d="M10.5 18.5h3" />
      </svg>
      Prévia{tela !== "celular" && ` · ${nomeDaTela(tela)}`}
    </button>
    </>
  );
}
