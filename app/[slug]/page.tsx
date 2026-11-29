import { Fragment, cache } from "react";
import type { Metadata, Viewport } from "next";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { temImagemDeFundo, variaveisDoTema } from "@/lib/tema";
import { variaveisDeAjuste, variaveisDeLinha } from "@/lib/ajustes";
import { REDE_POR_ID, destinoDoIcone, numeroDoWhatsApp } from "@/lib/redes";
import { TEMPO_PADRAO } from "@/lib/carrossel";
import { lerItens, lerMarcador } from "@/lib/lista";
import { corValida, estiloDoTexto, fonteDoTexto, lerFormato, urlDaFonteDoTexto } from "@/lib/fontes";
import { lerTrechos, type Trecho } from "@/lib/textoRico";
import { animacaoValida } from "@/lib/animacoes";
import { usuarioLogado } from "@/lib/acesso";
import { destinoDoRedirecionamento } from "@/lib/redirecionamentos";
import { emVigor } from "@/lib/linksProgramados";
import { comAparencia, comFoto, lerVer } from "@/lib/programacoes";
import { capaDoVimeo, capaDoYouTube, comAutoplay, lerVideo, linksDoBloco, orientacaoDoVideo } from "@/lib/video";
import DesenhoRede from "./DesenhoRede";
import Carrossel from "./Carrossel";
import VideoComCapa, { PlayerDoVideo } from "./VideoComCapa";
import VideoGaleria from "./VideoGaleria";
import { familiaDaFonte } from "./fontes";
import estilos from "./pagina.module.css";

type Props = { params: Promise<{ slug: string }>; searchParams?: Promise<{ previa?: string; ver?: string; [chave: string]: string | string[] | undefined }> };

/**
 * DMetric (dspace.verts.me): conta as visitas e mede a página no aparelho de quem visita.
 * O mesmo script para todos os clientes; o DMetric reconhece o site pelo domínio e separa
 * cada cliente pelo caminho (/anajulia, /lojasmari…).
 */
const SCRIPT_DE_METRICAS = "https://dspace.verts.me/dm.js";

/**
 * Busca a página publicada de um cliente ativo, com os cards visíveis agora.
 * No cache() do React: o generateMetadata e a página pedem a mesma coisa na mesma
 * visita, e assim o banco é consultado uma vez só, não duas.
 *
 * rascunho (só para quem está logado no painel, verRascunho): também a página fora do ar e a de
 * cliente inativo. 28/11/2026: a prévia do editor usa esta rota, e um cliente novo (que nasce
 * fora do ar) aparecia como "Página não encontrada" enquanto se montava a página. Os blocos
 * seguem as regras de sempre: a prévia mostra o que a página vai mostrar.
 */
const buscarPagina = cache(async (slug: string, rascunho: boolean) => {
  const agora = new Date();
  const cliente = await prisma.cliente.findFirst({
    where: rascunho ? { slug } : { slug, ativo: true },
    include: {
      paginas: {
        where: rascunho ? {} : { publicada: true },
        take: 1,
        include: {
          cards: {
            where: {
              ativo: true,
              AND: [
                { OR: [{ publicarEm: null }, { publicarEm: { lte: agora } }] },
                { OR: [{ despublicarEm: null }, { despublicarEm: { gte: agora } }] },
              ],
            },
            orderBy: { ordem: "asc" },
            include: {
              icones: { orderBy: { ordem: "asc" } },
              imagens: { orderBy: { ordem: "asc" } },
              unidades: { orderBy: { ordem: "asc" } },
              programados: { where: emVigor(agora), orderBy: { inicio: "desc" }, take: 1, select: { url: true } },
            },
          },
          // a foto e a aparência programadas que estão no ar agora (lib/programacoes.ts)
          fotosProgramadas: { where: emVigor(agora), orderBy: { inicio: "desc" }, take: 1, select: { imagemUrl: true, largura: true, altura: true } },
          aparenciasProgramadas: { where: emVigor(agora), orderBy: { inicio: "desc" }, take: 1 },
        },
      },
    },
  });
  const encontrada = cliente?.paginas[0];
  if (!encontrada) return null;
  // No período de uma foto ou aparência programada, ela vale no lugar da de sempre: trocada
  // aqui, vale para a página toda e para a imagem de compartilhar (generateMetadata).
  const { fotosProgramadas, aparenciasProgramadas, ...pagina } = encontrada;
  // No período de um link programado, o bloco leva para ele no lugar do endereço de destino
  // (lib/linksProgramados.ts). Trocado aqui, vale para tudo abaixo: o vídeo, a imagem que vira
  // link, a nova aba. O clique em si passa pelo /ir, que faz a mesma conta.
  return {
    ...comAparencia(comFoto(pagina, fotosProgramadas[0]), aparenciasProgramadas[0]),
    cards: pagina.cards.map(({ programados, ...card }) => ({ ...card, url: programados[0]?.url ?? card.url })),
  };
});

/**
 * A prévia do painel mostra uma foto ou aparência programada antes de ela entrar no ar
 * (?ver=foto.<id> ou aparencia.<id>, lib/programacoes.ts). Só para quem está logado, e só
 * uma programação da própria página: para todo o resto, a página fica como está.
 */
async function comProgramacaoVista<T extends NonNullable<Awaited<ReturnType<typeof buscarPagina>>>>(pagina: T, ver: unknown): Promise<T> {
  const pedida = lerVer(ver);
  if (!pedida) return pagina;
  if (pedida.tipo === "foto") {
    const foto = await prisma.fotoProgramada.findFirst({ where: { id: pedida.id, paginaId: pagina.id }, select: { imagemUrl: true, largura: true, altura: true } });
    return comFoto(pagina, foto);
  }
  return comAparencia(pagina, await prisma.aparenciaProgramada.findFirst({ where: { id: pedida.id, paginaId: pagina.id } }));
}

/** Quem pode ver a página fora do ar (buscarPagina): o admin logado. Sem o cookie, não vai ao banco. */
const verRascunho = async () => (await usuarioLogado())?.papel === "admin";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const pagina = await buscarPagina(slug, await verRascunho());
  if (!pagina) return { title: "Página não encontrada" };

  const titulo = pagina.seoTitulo || pagina.titulo;
  const descricao = pagina.seoDescricao || pagina.bio || undefined;
  const imagem = pagina.seoImagemUrl || pagina.avatarUrl || pagina.cabecalhoImagemUrl || undefined;

  return {
    title: titulo,
    description: descricao,
    // sem ícone próprio, a chave nem entra: icons: undefined apagava o ícone do PageLinks (app/layout.tsx)
    ...(pagina.faviconUrl && { icons: [{ url: pagina.faviconUrl }] }),
    openGraph: {
      title: titulo,
      description: descricao,
      images: imagem ? [imagem] : undefined,
      type: "profile",
    },
    twitter: { card: "summary_large_image", title: titulo, description: descricao },
  };
}

/**
 * A barra do navegador no celular na cor de fundo da página (28/11/2026), em vez do branco.
 * O buscarPagina está no cache(): não vai ao banco de novo.
 */
export async function generateViewport({ params }: Props): Promise<Viewport> {
  const { slug } = await params;
  const cor = corValida((await buscarPagina(slug, await verRascunho()))?.corFundo);
  return cor ? { themeColor: cor } : {};
}

/**
 * O texto de um bloco de título ou de texto: os trechos formatados, ou o texto puro.
 * Elementos do React (o texto é escapado), as mesmas marcas do editor: a cor por fora,
 * para o sublinhado e o riscado saírem na cor do trecho.
 */
function textoDoBloco(rico: string | null, titulo: string | null) {
  const trechos = lerTrechos(rico);
  if (!trechos) return titulo;
  return trechos.map((t: Trecho, i) => {
    let no: React.ReactNode = t.texto;
    if (t.riscado) no = <s>{no}</s>;
    if (t.sublinhado) no = <u>{no}</u>;
    if (t.italico) no = <em>{no}</em>;
    if (t.negrito) no = <strong>{no}</strong>;
    if (t.cor) no = <span style={{ color: t.cor }}>{no}</span>;
    return <Fragment key={i}>{no}</Fragment>;
  });
}

/**
 * O estilo de um bloco de título ou de texto (lib/fontes.ts), com a fonte própria servida pelo
 * próprio dnms.fun quando ela é uma das 14 da página (./fontes.ts) e tem o que o bloco pede
 * (itálico). 28/11/2026: antes ela vinha sempre do Google por um <link> no começo do <body>, que
 * segurava a primeira pintura da página inteira (0,3 a 0,9 s a mais no 4G ruim). A prévia ao vivo do
 * painel continua pondo a do Google por cima, enquanto não salva (EstiloDoTexto.tsx).
 */
function fonteDoBlocoDaqui(card: { fonte: string | null; tipo: string; formato: string | null; rico: string | null }) {
  const fonte = fonteDoTexto(card.fonte);
  if (!fonte) return null;
  const italico = lerFormato(card.formato, card.tipo).includes("italico") || !!lerTrechos(card.rico)?.some((t) => t.italico);
  const familia = familiaDaFonte(fonte.nome, italico);
  return familia ? `${familia}, ${fonte.reserva}` : null;
}

function estiloDoBloco(card: { fonte: string | null; corTexto: string | null; tipo: string; formato: string | null; rico: string | null }) {
  const estilo = estiloDoTexto(card.fonte, card.corTexto, lerFormato(card.formato, card.tipo));
  const daqui = fonteDoBlocoDaqui(card);
  return daqui ? { ...estilo, fontFamily: daqui } : estilo;
}

/**
 * O endereço da unidade com o CEP inteiro numa linha (28/11/2026): no cartão estreito ele quebrava
 * no hífen, "18150-" numa linha e "000" na outra (pagina.module.css, .cep).
 */
function comCepInteiro(endereco: string) {
  return endereco.split(/(\d{5}-\d{3})/).map((trecho, i) => (i % 2 ? <span key={i} className={estilos.cep}>{trecho}</span> : trecho));
}

function linkDoWhatsApp(telefone: string, mensagem?: string | null) {
  const texto = mensagem ? `?text=${encodeURIComponent(mensagem)}` : "";
  return `https://wa.me/${numeroDoWhatsApp(telefone)}${texto}`;
}

/**
 * Link de bloco e de ícone abre em nova aba. E-mail, telefone e SMS ficam na mesma: abrem
 * o aplicativo, e a aba nova ficaria em branco. noopener por segurança; sem noreferrer, para
 * o /ir continuar sabendo de onde veio o clique.
 */
function abrirEmNovaAba(destinoFinal: string | null | undefined) {
  return destinoFinal && /^(mailto|tel|sms):/i.test(destinoFinal) ? {} : { target: "_blank", rel: "noopener" };
}

export default async function PaginaPublica({ params, searchParams }: Props) {
  const { slug } = await params;
  // Fora da conta: a prévia do painel (recarrega a cada ajuste, cada um contaria como visita)
  // e quem está logado no painel olhando a página. Sem o cookie do painel, isto não vai ao banco.
  const [busca, usuario] = await Promise.all([searchParams, usuarioLogado()]);
  // 28/11/2026: o endereço é sempre minúsculo (gerarSlug), e dnms.fun/LojasMari dava 404. Vai para
  // o minúsculo, com a mesma busca: o endereço certo continua um só
  if (slug !== slug.toLowerCase()) {
    const consulta = new URLSearchParams();
    for (const [chave, valor] of Object.entries(busca ?? {})) {
      for (const v of [valor ?? []].flat()) consulta.append(chave, v);
    }
    redirect(`/${encodeURIComponent(slug.toLowerCase())}/${consulta.size ? `?${consulta}` : ""}`);
  }
  const medirVisita = busca?.previa === undefined && !usuario;
  const noAr = await buscarPagina(slug, usuario?.papel === "admin");
  if (!noAr) {
    // Sem página no ar: pode ser um endereço antigo com redirecionamento (lib/redirecionamentos.ts).
    const destino = await destinoDoRedirecionamento([slug], busca, !usuario);
    if (destino) redirect(destino);
    notFound();
  }
  const pagina = usuario && busca?.ver ? await comProgramacaoVista(noAr, busca.ver) : noAr;

  // a fonte vem do próprio dnms.fun (./fontes.ts), não mais do Google Fonts
  const familia = familiaDaFonte(pagina.fonte);
  // Tamanhos, espaços e larguras por tela (lib/ajustes.ts) vão como variáveis de CSS na
  // página e em cada bloco; o pagina.module.css escolhe a da tela. data-pl-tela e
  // data-pl-bloco são por onde as barras do painel mexem na prévia ao vivo.
  const avatar = pagina.avatarTamanho ?? 104;

  // Prioridade das imagens dos blocos, na ordem da página. A primeira costuma ser o maior
  // elemento à vista, o que o Google mede como carregamento (LCP): vai na frente das outras.
  // Da quarta em diante, só quando a pessoa rola até perto: não disputam banda com as do topo.
  const comArte = pagina.cards.filter(
    (c) => c.imagemUrl && !["titulo", "texto", "lista", "separador", "video", "redes", "carrossel", "unidades"].includes(c.tipo) && (c.tipo !== "whatsapp" || c.telefone),
  );
  const posicaoDaArte = new Map(comArte.map((c, i) => [c.id, i]));
  const prioridade = (cardId: string) => {
    const i = posicaoDaArte.get(cardId) ?? 0;
    return i === 0 ? { fetchPriority: "high" as const } : i >= 3 ? { loading: "lazy" as const } : {};
  };
  // O carrossel só baixa as imagens quando chega perto da tela (Carrossel.tsx). Entre os dois
  // primeiros blocos da página ele já está à vista: baixa de cara, sem esperar o JavaScript
  const naFrente = new Set(pagina.cards.slice(0, 2).filter((c) => c.tipo === "carrossel").map((c) => c.id));
  const fundoDoNavegador = corValida(pagina.corFundo);

  // Capa dos vídeos (lib/video.ts), todas buscadas juntas aqui: a do YouTube conferida (a grande,
  // ou a hq quando o vídeo não tem a grande), guardada por uma semana; a do Vimeo pela API dele,
  // guardada por um dia. Sem capa, a página mostra o player do serviço direto. Num bloco com vários
  // vídeos, cada um tem a sua: a chave é o bloco e a posição do vídeo (linksDoBloco)
  const capas = new Map(
    await Promise.all(
      pagina.cards
        .filter((c) => c.tipo === "video")
        .flatMap((c) => linksDoBloco(c.url, c.itens).map((link, i) => ({ chave: `${c.id}#${i}`, video: lerVideo(link) })))
        .filter((v) => v.video?.capa || v.video?.vimeo)
        .map(async (v) => [v.chave, v.video!.capa ? await capaDoYouTube(v.video!) : await capaDoVimeo(v.video!)] as const),
    ),
  );

  /** O que um bloco mostra na página; null quando não tem o que mostrar (imagem sem arquivo, WhatsApp sem número…). */
  function conteudoDoBloco(card: NonNullable<typeof pagina>["cards"][number]) {
    const destino = `/ir/${card.id}/`; // com a barra: vai direto, sem redirecionar antes
    // O destino de verdade vai em data-dm-link, para o DMetric (o dm.js do <head>) contar o
    // clique pelo lugar aonde ele leva: WhatsApp, Mapa, Instagram… O /ir/ é do próprio dnms.fun
    // e, sem isto, o clique parecia navegação dentro da página e não contava (23/10/2026).
    const real = (card.tipo === "whatsapp" && card.telefone ? linkDoWhatsApp(card.telefone, card.mensagem) : card.url) ?? undefined;
    const aba = abrirEmNovaAba(card.tipo === "whatsapp" ? null : card.url); // WhatsApp é sempre https
    // A imagem vai numa moldura do tamanho dela: é por onde o reflexo passa (uma <img> não
    // tem ::after) e o que pulsa ou treme; largura e encosto ficam na moldura. --arte é a
    // própria imagem, para o reflexo só aparecer onde ela não é transparente.
    const imagem = card.imagemUrl ? (
      <span className={estilos.moldura} style={{ "--arte": `url(${JSON.stringify(card.imagemUrl)})` } as React.CSSProperties}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {/* largura e altura do arquivo: o navegador guarda o lugar antes de a imagem chegar */}
        <img src={card.imagemUrl} alt={card.titulo ?? ""} width={card.imagemLargura ?? undefined} height={card.imagemAltura ?? undefined} {...prioridade(card.id)} />
      </span>
    ) : null;
    // Card clicável com imagem: a arte é o próprio card, com o texto já desenhado nela
    // (era assim nas páginas do WordPress). O título fica só como texto alternativo.
    const banner = imagem && <a key={card.id} href={destino} data-dm-link={real} {...aba}>{imagem}</a>;

    switch (card.tipo) {
      // fonte, cor e formato próprios (lib/fontes.ts); sem nada gravado, o estilo de sempre
      case "titulo":
        return <p key={card.id} className={estilos.tituloSecao} style={estiloDoBloco(card)}>{textoDoBloco(card.rico, card.titulo)}</p>;

      case "texto":
        return <p key={card.id} className={estilos.texto} style={estiloDoBloco(card)}>{textoDoBloco(card.rico, card.titulo)}</p>;

      case "lista": {
        // sem item, nada aparece (bloco recém-criado fica fora da página até ter o primeiro)
        const itens = lerItens(card.itens);
        if (!itens.length) return null;
        const marcador = lerMarcador(card.marcador);
        const Itens = marcador === "numero" ? "ol" : "ul";
        return (
          <div key={card.id} className={estilos.lista} data-marcador={marcador}>
            {card.titulo && <p className={estilos.listaTitulo}>{card.titulo}</p>}
            <Itens className={estilos.listaItens}>
              {itens.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </Itens>
          </div>
        );
      }

      case "separador":
        return <hr key={card.id} className={estilos.separador} />;

      case "imagem":
        if (!imagem) return null;
        return card.url ? banner : <div key={card.id}>{imagem}</div>;

      // O vídeo fica no serviço dele (YouTube, Vimeo, Instagram, TikTok…), deitado ou em pé
      // (lib/video.ts), numa moldura de borda em degradê. YouTube e Vimeo entram com capa: só a
      // imagem e o play, e o player chega quando a pessoa aperta (VideoComCapa). Os outros não
      // dão a imagem do vídeo: vai o player deles direto. Com mais de um vídeo no bloco, eles
      // passam para o lado (VideoGaleria), todos no mesmo formato e tamanho. Embaixo, o título
      // e a legenda do bloco (pedido do Bruno, 26/10/2026), um para o bloco todo, na largura do
      // vídeo: o <figure> é quem tem a largura e o formato, e o vídeo ou a galeria o preenchem
      case "video": {
        const videos = linksDoBloco(card.url, card.itens)
          .map((link, i) => ({ video: lerVideo(link), capa: capas.get(`${card.id}#${i}`) ?? null }))
          .filter((v) => v.video);
        if (!videos.length) return null;
        const vertical = orientacaoDoVideo(card.formato, card.url) === "vertical";
        const titulo = card.titulo || "Vídeo";
        const [{ video, capa }] = videos;
        return (
          <figure key={card.id} className={estilos.videoBloco} data-video="" data-orientacao={vertical ? "vertical" : undefined}>
            {videos.length > 1 ? (
              <VideoGaleria
                titulo={titulo}
                videos={videos.map(({ video, capa }) => ({ player: video!.player, tocar: comAutoplay(video!.player), capa, reserva: video!.capa?.reserva }))}
              />
            ) : (
              <div className={estilos.video}>
                {capa ? (
                  <VideoComCapa player={comAutoplay(video!.player)} capa={capa} reserva={video!.capa?.reserva} titulo={titulo} />
                ) : (
                  <PlayerDoVideo src={video!.player} titulo={titulo} adiado />
                )}
              </div>
            )}
            {(card.titulo || card.subtitulo) && (
              <figcaption className={estilos.videoTexto}>
                {card.titulo && <p className={estilos.videoTitulo}>{card.titulo}</p>}
                {card.subtitulo && <p className={estilos.videoLegenda}>{card.subtitulo}</p>}
              </figcaption>
            )}
          </figure>
        );
      }

      case "whatsapp":
        if (!card.telefone) return null;
        if (banner) return banner;
        return (
          <a key={card.id} className={`${estilos.botao} ${card.destaque ? estilos.destaque : ""}`} href={destino} data-dm-link={real} {...aba}>
            {card.titulo ?? "Chamar no WhatsApp"}
            {card.subtitulo && <span className={estilos.sub}>{card.subtitulo}</span>}
          </a>
        );

      case "redes":
        if (card.icones.length) {
          return (
            <nav
              key={card.id}
              className={estilos.redes}
              aria-label={card.titulo ?? "Redes sociais"}
              data-cor={card.iconeCor === "marcas" ? "marcas" : undefined}
              style={card.iconeCor?.startsWith("#") ? { color: card.iconeCor } : undefined}
            >
              {card.icones.map((icone, i) => {
                const rede = REDE_POR_ID[icone.rede];
                return rede ? (
                  <a
                    key={icone.id}
                    className={estilos.icone}
                    href={`${destino}?icone=${icone.id}`}
                    data-dm-link={destinoDoIcone(icone.rede, icone.url)}
                    {...abrirEmNovaAba(destinoDoIcone(icone.rede, icone.url))}
                    aria-label={rede.nome}
                    title={rede.nome}
                    // --i: a vez do ícone na animação (o reflexo corre de um a um)
                    style={{ ...(rede.cor && { "--marca": rede.cor }), "--i": i } as React.CSSProperties}
                  >
                    <DesenhoRede rede={rede} tamanho={28} />
                  </a>
                ) : null;
              })}
            </nav>
          );
        }
        // Sem ícone: só aparece se tiver link (o botão de antes). Os blocos de redes
        // que vieram do WordPress sem link eram espaço reservado e levavam para lugar nenhum.
        if (!card.url) return null;
        return (
          <a key={card.id} className={`${estilos.botao} ${estilos.secundario}`} href={destino} data-dm-link={real} {...aba}>
            {card.titulo}
          </a>
        );

      // unidades: foto horizontal em cima, nome e endereço embaixo, e a seta com o mesmo link
      // da foto. A foto é um atalho para quem toca nela: fora do Tab e do leitor de tela, que
      // já têm a seta (com o nome da unidade). Cores do cartão: corFundo e corTexto do bloco.
      case "unidades": {
        if (!card.unidades.length) return null;
        const cores = { "--cor-cartao": corValida(card.corFundo) ?? undefined, "--cor-cartao-texto": corValida(card.corTexto) ?? undefined } as React.CSSProperties;
        return (
          <div key={card.id} className={estilos.unidades} style={cores}>
            {card.unidades.map((u) => {
              const link = u.url ? `${destino}?unidade=${u.id}` : null;
              const abaDaUnidade = abrirEmNovaAba(u.url);
              // eslint-disable-next-line @next/next/no-img-element
              const foto = u.imagemUrl ? <img src={u.imagemUrl} alt="" loading="lazy" /> : null;
              return (
                <article key={u.id} className={estilos.unidade}>
                  {foto &&
                    (link ? (
                      <a href={link} data-dm-link={u.url ?? undefined} {...abaDaUnidade} className={estilos.unidadeFoto} tabIndex={-1} aria-hidden="true">
                        {foto}
                      </a>
                    ) : (
                      <div className={estilos.unidadeFoto}>{foto}</div>
                    ))}
                  <div className={estilos.unidadeTexto}>
                    <p className={estilos.unidadeNome}>{u.nome}</p>
                    {u.endereco && <p className={estilos.unidadeEndereco}>{comCepInteiro(u.endereco)}</p>}
                    {link && (
                      <a href={link} data-dm-link={u.url ?? undefined} {...abaDaUnidade} className={estilos.unidadeSeta} aria-label={`${u.nome}: abrir`}>
                        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h14M13 6l6 6-6 6" />
                        </svg>
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        );
      }

      case "carrossel":
        if (!card.imagens.length) return null;
        return (
          <Carrossel
            key={card.id}
            titulo={card.titulo || "Imagens"}
            tempo={card.carrosselTempo ?? TEMPO_PADRAO}
            naFrente={naFrente.has(card.id)}
            itens={card.imagens.map((i) => ({
              id: i.id,
              imagemUrl: i.imagemUrl,
              largura: i.largura,
              altura: i.altura,
              destino: i.url ? `${destino}?imagem=${i.id}` : null,
              link: i.url,
              novaAba: !!i.url && "target" in abrirEmNovaAba(i.url),
            }))}
          />
        );

      case "link":
      case "destaque":
      default:
        if (banner) return banner;
        return (
          <a
            key={card.id}
            className={`${estilos.botao} ${card.destaque || card.tipo === "destaque" ? estilos.destaque : ""} ${card.tipo === "redes" ? estilos.secundario : ""}`}
            href={destino}
            data-dm-link={real}
            {...aba}
            style={card.corFundo ? { background: card.corFundo, color: card.corTexto ?? undefined } : undefined}
          >
            {card.titulo}
            {card.subtitulo && <span className={estilos.sub}>{card.subtitulo}</span>}
          </a>
        );
    }
  }

  // Só os blocos que aparecem entram na conta das linhas: cada um vai numa célula com
  // os ajustes dele por tela e a fração real da linha em cada tela (lib/ajustes.ts),
  // lidos pelo pagina.module.css.
  const blocos = pagina.cards
    .map((card) => ({ card, conteudo: conteudoDoBloco(card) }))
    .filter((b) => b.conteudo !== null);
  const linhasDosBlocos = variaveisDeLinha(blocos.map((b) => b.card));
  // as fontes próprias dos blocos de título e de texto que não são servidas daqui (fonteDoBlocoDaqui),
  // uma <link> por fonte (só as usadas)
  const fontesDosBlocos = [
    ...new Map(
      blocos
        .filter((b) => (b.card.tipo === "titulo" || b.card.tipo === "texto") && !fonteDoBlocoDaqui(b.card))
        .map((b) => fonteDoTexto(b.card.fonte))
        .filter((f) => f !== null)
        .map((f) => [f.nome, f]),
    ).values(),
  ];

  return (
    <>
      {medirVisita && <script defer src={SCRIPT_DE_METRICAS} />}
      {/* 28/11/2026: a cor de fundo também no <html>. Só no <main>, o resto era branco: a faixa que
          aparece ao puxar a página no iPhone e as laterais com o celular deitado, numa página escura */}
      {fundoDoNavegador && <style>{`html{background-color:${fundoDoNavegador}}`}</style>}
      {/* a conexão com os arquivos das fontes do Google abre junto com a do CSS delas */}
      {fontesDosBlocos.length > 0 && <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />}
      {fontesDosBlocos.map((f) => (
        <link key={f.nome} rel="stylesheet" href={urlDaFonteDoTexto(f)} />
      ))}
      <main
        className={estilos.tela}
        data-fundo={temImagemDeFundo(pagina) ? "imagem" : undefined}
        style={{
          ...variaveisDoTema(pagina),
          ...variaveisDeAjuste(pagina, "pagina"),
          ...(familia && { fontFamily: `${familia}, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` }),
        }}
        data-pl-tela
      >
        <div className={estilos.conteudo} data-sem-titulo={pagina.semTitulo && !pagina.cabecalhoImagemUrl ? "" : undefined}>
          {pagina.avatarUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={estilos.avatar}
              src={pagina.avatarUrl}
              alt={pagina.titulo}
              width={avatar}
              // no formato livre, a altura sai da proporção do arquivo: o lugar fica guardado
              height={pagina.avatarFormato !== "livre" ? avatar : pagina.avatarLargura && pagina.avatarAltura ? Math.round((avatar * pagina.avatarAltura) / pagina.avatarLargura) : undefined}
              data-pl-avatar
              data-formato={pagina.avatarFormato ?? undefined}
            />
          )}
          {pagina.cabecalhoImagemUrl ? (
            // A arte da marca já traz o nome e a frase: ela é o título da página.
            <h1 className={estilos.cabecalho}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pagina.cabecalhoImagemUrl}
                alt={[pagina.titulo, pagina.bio].filter(Boolean).join(" — ")}
                width={pagina.cabecalhoLargura ?? undefined}
                height={pagina.cabecalhoAltura ?? undefined}
              />
            </h1>
          ) : pagina.semTitulo ? (
            // sem título à vista (só a foto ou logo): o título fica para o leitor de tela
            <h1 className={estilos.somenteLeitor}>{pagina.titulo}</h1>
          ) : (
            <>
              <h1 className={estilos.titulo} data-pl-texto-topo>
                {pagina.titulo}
              </h1>
              {pagina.bio && (
                <p className={estilos.bio} data-pl-texto-topo>
                  {pagina.bio}
                </p>
              )}
            </>
          )}

          <div className={estilos.blocos}>
            {blocos.map(({ card, conteudo }) => (
              <div
                key={card.id}
                className={estilos.celula}
                data-pl-bloco={card.id}
                data-animacao={animacaoValida(card.animacao) ?? undefined}
                style={{ ...variaveisDeAjuste(card, "card"), ...linhasDosBlocos.get(card.id) }}
              >
                {conteudo}
              </div>
            ))}
          </div>

          {/* a assinatura leva para a página de vendas do PageLinks (pedido do Bruno, 20/10/2026) */}
          <p className={estilos.rodape}>
            <a href="https://www.dunamiscompany.com.br/pagelinks/" target="_blank" rel="noopener">
              {/* celular: ícone smartphone do Lucide (licença ISC) */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
                <path d="M12 18h.01" />
              </svg>
              <span>
                <em>feito com</em> <strong>PageLinks</strong>
              </span>
            </a>
          </p>
        </div>
      </main>
    </>
  );
}

export const dynamic = "force-dynamic";
export { linkDoWhatsApp };
