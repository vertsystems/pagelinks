"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";
import { exigirAdmin } from "@/lib/acesso";
import { SLUGS_RESERVADOS, gerarSlug } from "@/lib/slug";
import { REDE_POR_ID, corDosIconesValida } from "@/lib/redes";
import { AJUSTES, TELAS, lerJson, normalizarAjuste, type ChaveAjuste, type Tela, type ValorAjuste } from "@/lib/ajustes";
import { apagarImagensOrfas, guardarImagem, medirImagem, otimizarImagem, type TamanhoDaImagem } from "@/lib/imagens";
import { FORMATOS_ACEITOS, LIMITE_ENVIO, USO_DO_CAMPO, type CampoImagemPagina, type UsoImagem } from "@/lib/imagens-limites";
import { MAXIMO_DE_IMAGENS, TEMPOS, TEMPO_PADRAO } from "@/lib/carrossel";
import { lerMarcador } from "@/lib/lista";
import { corValida, fonteDoTexto, formatoParaGravar } from "@/lib/fontes";
import { normalizarTrechos, temFormatacao, textoSimples } from "@/lib/textoRico";
import { TIPOS_COM_ANIMACAO, animacaoValida } from "@/lib/animacoes";
import { dataHoraCurta, deHorarioDeBrasilia } from "@/lib/horario";
import { MAXIMO_DE_LINKS_PROGRAMADOS, TIPOS_COM_LINK_PROGRAMADO, lerLink } from "@/lib/linksProgramados";
import { MAXIMO_DE_VIDEOS, linkDoVideo, lerVideo } from "@/lib/video";
import { MAXIMO_DE_PROGRAMACOES, lerAparencia, lerPeriodo, periodoQueBate, type Aparencia } from "@/lib/programacoes";
import { limparProgramacoesVencidas } from "@/lib/programacoes-banco";

export type EstadoForm = { erro?: string; ok?: boolean };

function revalidar(slug?: string) {
  revalidatePath("/gestao");
  if (slug) {
    revalidatePath(`/gestao/${slug}`);
    revalidatePath(`/${slug}`);
  }
}

// ---------- cliente ----------

export async function criarCliente(_anterior: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await exigirAdmin();
  const nome = String(dados.get("nome") ?? "").trim();
  if (!nome) return { erro: "O nome é obrigatório." };

  const slug = gerarSlug(String(dados.get("slug") ?? "") || nome);
  // 28/11/2026: "@loja" ou "---" viravam endereço vazio, e o cliente nascia sem como abrir o editor
  if (!slug) return { erro: "Use letras ou números no endereço da página." };
  if (SLUGS_RESERVADOS.includes(slug)) return { erro: `O endereço /${slug} é reservado pelo sistema.` };
  const existe = await prisma.cliente.findUnique({ where: { slug } });
  if (existe) return { erro: `O endereço /${slug} já está em uso por "${existe.nome}".` };

  await prisma.cliente.create({
    data: {
      nome,
      slug,
      paginas: { create: { titulo: nome, publicada: false } },
    },
  });

  revalidar(slug);
  redirect(`/gestao/${slug}`);
}

export async function salvarCliente(id: string, _anterior: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await exigirAdmin();
  const nome = String(dados.get("nome") ?? "").trim();
  const slugNovo = gerarSlug(String(dados.get("slug") ?? ""));
  if (!nome || !slugNovo) return { erro: "Nome e endereço são obrigatórios." };
  if (SLUGS_RESERVADOS.includes(slugNovo)) return { erro: `O endereço /${slugNovo} é reservado pelo sistema.` };

  const conflito = await prisma.cliente.findFirst({
    where: { slug: slugNovo, NOT: { id } },
  });
  if (conflito) return { erro: `O endereço /${slugNovo} já está em uso por "${conflito.nome}".` };

  const antes = await prisma.cliente.findUnique({ where: { id }, select: { slug: true } });
  await prisma.cliente.update({
    where: { id },
    data: {
      nome,
      slug: slugNovo,
      ativo: dados.get("ativo") === "on",
      observacao: String(dados.get("observacao") ?? "") || null,
    },
  });

  revalidar(antes?.slug);
  revalidar(slugNovo);
  if (antes && antes.slug !== slugNovo) redirect(`/gestao/${slugNovo}`);
  return { ok: true };
}

export async function excluirCliente(id: string) {
  await exigirAdmin();
  const c = await prisma.cliente.findUnique({
    where: { id },
    select: {
      slug: true,
      paginas: {
        select: {
          avatarUrl: true,
          cabecalhoImagemUrl: true,
          fundoImagemUrl: true,
          seoImagemUrl: true,
          faviconUrl: true,
          cards: { select: { imagemUrl: true, imagens: { select: { imagemUrl: true } }, unidades: { select: { imagemUrl: true } } } },
          fotosProgramadas: { select: { imagemUrl: true } },
          aparenciasProgramadas: { select: { fundoImagemUrl: true } },
        },
      },
    },
  });
  await prisma.cliente.delete({ where: { id } });

  const { paginas = [] } = c ?? {};
  await apagarImagensOrfas(
    paginas.flatMap((p) => [
      p.avatarUrl,
      p.cabecalhoImagemUrl,
      p.fundoImagemUrl,
      p.seoImagemUrl,
      p.faviconUrl,
      ...p.cards.flatMap((card) => [card.imagemUrl, ...card.imagens.map((i) => i.imagemUrl), ...card.unidades.map((u) => u.imagemUrl)]),
      ...p.fotosProgramadas.map((f) => f.imagemUrl),
      ...p.aparenciasProgramadas.map((a) => a.fundoImagemUrl),
    ]),
  );
  revalidar(c?.slug);
  redirect("/gestao");
}

// ---------- página ----------

const CAMPOS_OBRIGATORIOS = ["corFundo", "corTexto", "corDestaque", "corTextoBotao", "fonte", "estiloBotao", "fundoTipo"] as const;
const CAMPOS_OPCIONAIS = ["fundoCorFim", "seoTitulo", "seoDescricao", "seoImagemUrl", "faviconUrl"] as const;

/**
 * O editor tem três formulários para a mesma página (topo, aparência, Google).
 * Cada um manda só os campos dele, e só o que veio é gravado: antes, salvar o
 * topo zerava cores e SEO. As imagens (foto, cabeçalho, fundo) não passam por
 * aqui: têm envio próprio, em enviarImagem/removerImagem.
 */
export async function salvarPagina(paginaId: string, dados: FormData) {
  await exigirAdmin();
  const pagina = await prisma.pagina.findUnique({
    where: { id: paginaId },
    select: { cabecalhoImagemUrl: true, cliente: { select: { slug: true, nome: true } } },
  });
  if (!pagina) return;

  const texto = (campo: string) => {
    const v = String(dados.get(campo) ?? "").trim();
    return v || null;
  };
  const data: Prisma.PaginaUpdateInput = {};

  // Com imagem no cabeçalho, título e frase ficam travados até a imagem sair.
  if (!pagina.cabecalhoImagemUrl) {
    // título vazio vira o nome do cliente: ele é o nome da página na aba e no Google
    // (antes virava "Sem título"), mesmo quando não aparece na página (semTitulo)
    if (dados.has("titulo")) data.titulo = texto("titulo") ?? pagina.cliente.nome;
    if (dados.has("bio")) data.bio = texto("bio");
  }
  // O formulário que tem a chave manda também um "publicada" vazio: checkbox
  // desmarcado não vai no envio, e sem isso não daria para distinguir de "não é deste formulário".
  if (dados.has("publicada")) data.publicada = dados.getAll("publicada").includes("on");
  if (dados.has("semTitulo")) data.semTitulo = dados.getAll("semTitulo").includes("on");
  for (const campo of CAMPOS_OBRIGATORIOS) {
    const valor = texto(campo);
    if (valor) data[campo] = valor;
  }
  for (const campo of CAMPOS_OPCIONAIS) if (dados.has(campo)) data[campo] = texto(campo);

  await prisma.pagina.update({ where: { id: paginaId }, data });
  revalidar(pagina.cliente.slug);
}

// ---------- card ----------

export async function criarCard(paginaId: string, tipo: string) {
  await exigirAdmin();
  const ultimo = await prisma.card.findFirst({
    where: { paginaId },
    orderBy: { ordem: "desc" },
    select: { ordem: true },
  });

  const rotuloPadrao: Record<string, string> = {
    link: "Novo link",
    destaque: "Botão em destaque",
    whatsapp: "Chamar no WhatsApp",
    titulo: "Título da seção",
    texto: "Escreva o texto aqui",
    imagem: "",
    video: "",
    redes: "Redes sociais",
    separador: "",
    carrossel: "Carrossel",
    lista: "",
    unidades: "Nossas unidades",
  };

  const card = await prisma.card.create({
    data: {
      paginaId,
      tipo,
      titulo: rotuloPadrao[tipo] ?? "Novo bloco",
      ordem: (ultimo?.ordem ?? 0) + 1,
    },
  });

  const p = await prisma.pagina.findUnique({
    where: { id: paginaId },
    select: { cliente: { select: { slug: true } } },
  });
  revalidar(p?.cliente.slug);
}

export async function salvarCard(cardId: string, dados: FormData) {
  await exigirAdmin();
  const texto = (campo: string) => {
    const v = String(dados.get(campo) ?? "").trim();
    return v || null;
  };
  // o campo datetime-local vem sem fuso: é o horário de Brasília (lib/horario.ts)
  const data = (campo: string) => deHorarioDeBrasilia(String(dados.get(campo) ?? ""));

  const tipo = String(dados.get("tipo") ?? "link");
  // título e texto com o editor de trechos: o texto puro sai dos trechos, e os trechos só
  // ficam gravados quando têm alguma formatação (sem nenhuma, vale o texto puro)
  let trechos: ReturnType<typeof normalizarTrechos> | null = null;
  if (dados.has("rico")) {
    try {
      trechos = normalizarTrechos(JSON.parse(String(dados.get("rico"))));
    } catch {
      trechos = null;
    }
  }
  await prisma.card.update({
    where: { id: cardId },
    data: {
      tipo,
      // título e texto vêm de caixa de várias linhas: o navegador manda a quebra como \r\n
      titulo: trechos ? textoSimples(trechos) || null : (texto("titulo")?.replace(/\r\n?/g, "\n") ?? null),
      ...(trechos && { rico: temFormatacao(trechos) ? JSON.stringify(trechos) : null }),
      // a legenda do vídeo vem de caixa de várias linhas, como o título acima
      subtitulo: texto("subtitulo")?.replace(/\r\n?/g, "\n") ?? null,
      // vídeo: do código <iframe> colado fica só o link dele (lib/video.ts); o que não é link fica
      // como veio, para o painel mostrar o que foi digitado e dizer que não toca
      url: tipo === "video" ? (linkDoVideo(texto("url")) ?? texto("url")) : texto("url"),
      telefone: texto("telefone"),
      mensagem: texto("mensagem"),
      // cor, fonte e formato só quando o formulário traz o campo: antes, salvar qualquer
      // bloco apagava a cor (nenhum formulário mandava corFundo nem corTexto)
      ...(dados.has("corFundo") && { corFundo: corValida(texto("corFundo")) }),
      ...(dados.has("corTexto") && { corTexto: corValida(texto("corTexto")) }),
      ...(dados.has("fonte") && { fonte: fonteDoTexto(texto("fonte"))?.nome ?? null }),
      ...(dados.has("formato") && { formato: formatoParaGravar(String(dados.get("formato") ?? ""), tipo) }),
      destaque: dados.get("destaque") === "on",
      ativo: dados.get("ativo") === "on",
      publicarEm: data("publicarEm"),
      despublicarEm: data("despublicarEm"),
      // lista: só quando o formulário traz os campos, para trocar o tipo do bloco não apagar os itens
      ...(dados.has("itens") && { itens: String(dados.get("itens") ?? "").trim().slice(0, 5000) || null }),
      ...(dados.has("marcador") && { marcador: lerMarcador(String(dados.get("marcador"))) === "ponto" ? null : lerMarcador(String(dados.get("marcador"))) }),
      // vídeo: os outros vídeos do bloco, um por linha em itens (lib/video.ts), cada um já como link
      // quando veio o código <iframe>. O marcador outrosVideos vem sempre: tirar o último também apaga
      ...(tipo === "video" && dados.has("outrosVideos") && {
        itens:
          dados
            .getAll("outroVideo")
            .map((v) => String(v).replace(/\s+/g, " ").trim())
            .map((v) => linkDoVideo(v) ?? v)
            .filter(Boolean)
            .slice(0, MAXIMO_DE_VIDEOS - 1)
            .join("\n") || null,
      }),
    },
  });
  if (dados.has("icones")) await salvarIcones(cardId, dados);

  const c = await prisma.card.findUnique({
    where: { id: cardId },
    select: { pagina: { select: { cliente: { select: { slug: true } } } } },
  });
  revalidar(c?.pagina.cliente.slug);
}

/**
 * Ícones do bloco de redes, na ordem da tela. O formulário manda as linhas em
 * campos repetidos (iconeId, iconeRede, iconeUrl). Ícone que já existia é
 * atualizado e guarda o histórico de cliques; o que sumiu da lista é apagado.
 * Só vale id que já é deste bloco: o resto do navegador vira ícone novo.
 */
async function salvarIcones(cardId: string, dados: FormData) {
  const ids = dados.getAll("iconeId").map(String);
  const urls = dados.getAll("iconeUrl").map((v) => String(v).trim());
  const linhas = dados
    .getAll("iconeRede")
    .map((rede, i) => ({ id: ids[i] ?? "", rede: String(rede), url: urls[i] ?? "", ordem: i }))
    .filter((l) => l.url && REDE_POR_ID[l.rede])
    .slice(0, 30);

  const existentes = new Set(
    (await prisma.icone.findMany({ where: { cardId }, select: { id: true } })).map((i) => i.id),
  );
  const manter = linhas.filter((l) => existentes.has(l.id)).map((l) => l.id);

  await prisma.$transaction([
    prisma.icone.deleteMany({ where: { cardId, id: { notIn: manter } } }),
    ...linhas.map(({ id, rede, url, ordem }) =>
      existentes.has(id)
        ? prisma.icone.update({ where: { id }, data: { rede, url, ordem } })
        : prisma.icone.create({ data: { cardId, rede, url, ordem } }),
    ),
  ]);
}

export async function alternarCard(cardId: string) {
  await exigirAdmin();
  const card = await prisma.card.findUnique({ where: { id: cardId }, select: { ativo: true } });
  if (!card) return;
  await prisma.card.update({ where: { id: cardId }, data: { ativo: !card.ativo } });

  const c = await prisma.card.findUnique({
    where: { id: cardId },
    select: { pagina: { select: { cliente: { select: { slug: true } } } } },
  });
  revalidar(c?.pagina.cliente.slug);
}

export async function excluirCard(cardId: string) {
  await exigirAdmin();
  const c = await prisma.card.findUnique({
    where: { id: cardId },
    select: {
      imagemUrl: true,
      imagens: { select: { imagemUrl: true } },
      unidades: { select: { imagemUrl: true } },
      paginaId: true,
      pagina: { select: { cliente: { select: { slug: true } } } },
    },
  });
  await prisma.card.delete({ where: { id: cardId } });
  // o bloco sumiu e não tem mais data para contar: a página guarda a mudança (a lista
  // de clientes ordena pela última mudança da página e dos blocos)
  if (c) await prisma.pagina.update({ where: { id: c.paginaId }, data: { atualizadoEm: new Date() } });
  await apagarImagensOrfas([c?.imagemUrl, ...(c?.imagens.map((i) => i.imagemUrl) ?? []), ...(c?.unidades.map((u) => u.imagemUrl) ?? [])]);
  revalidar(c?.pagina.cliente.slug);
}

/**
 * Grava a ordem dos blocos como ficou depois de arrastar: a lista inteira, de uma vez.
 * Só aceita a lista exata dos blocos da página (nenhum a mais, a menos ou repetido);
 * se ela mudou no meio do caminho, recusa em vez de gravar meia ordem. Só os blocos
 * que trocaram de posição são regravados.
 */
export async function reordenarCards(paginaId: string, ids: string[]): Promise<EstadoImagem> {
  await exigirAdmin();
  const pagina = await prisma.pagina.findUnique({
    where: { id: String(paginaId) },
    select: { cliente: { select: { slug: true } }, cards: { select: { id: true, ordem: true } } },
  });
  if (!pagina) return { erro: "Página não encontrada." };

  const lista = Array.isArray(ids) ? ids.map(String) : [];
  const atual = new Map(pagina.cards.map((c) => [c.id, c.ordem]));
  if (lista.length !== atual.size || new Set(lista).size !== lista.length || lista.some((id) => !atual.has(id))) {
    return { erro: "Os blocos mudaram enquanto você arrastava. Recarregue a página e tente de novo." };
  }

  const mudaram = lista.map((id, i) => ({ id, ordem: i + 1 })).filter((c) => atual.get(c.id) !== c.ordem);
  if (mudaram.length) {
    await prisma.$transaction(mudaram.map((c) => prisma.card.update({ where: { id: c.id }, data: { ordem: c.ordem } })));
  }
  revalidar(pagina.cliente.slug);
  return {};
}

/** Duplica um card logo abaixo do original. */
export async function duplicarCard(cardId: string) {
  await exigirAdmin();
  const card = await prisma.card.findUnique({ where: { id: cardId } });
  if (!card) return;

  const { id, criadoEm, atualizadoEm, ...resto } = card;
  await prisma.card.updateMany({
    where: { paginaId: card.paginaId, ordem: { gt: card.ordem } },
    data: { ordem: { increment: 1 } },
  });
  const copia = await prisma.card.create({ data: { ...resto, ordem: card.ordem + 1 } });
  const icones = await prisma.icone.findMany({ where: { cardId }, select: { rede: true, url: true, ordem: true } });
  if (icones.length) await prisma.icone.createMany({ data: icones.map((i) => ({ ...i, cardId: copia.id })) });
  // o carrossel copia os endereços das imagens: os arquivos ficam compartilhados (apagarImagensOrfas confere)
  const imagens = await prisma.imagemCarrossel.findMany({ where: { cardId }, select: { imagemUrl: true, largura: true, altura: true, url: true, ordem: true } });
  if (imagens.length) await prisma.imagemCarrossel.createMany({ data: imagens.map((i) => ({ ...i, cardId: copia.id })) });
  const unidades = await prisma.unidade.findMany({ where: { cardId }, select: { nome: true, endereco: true, url: true, imagemUrl: true, ordem: true } });
  if (unidades.length) await prisma.unidade.createMany({ data: unidades.map((u) => ({ ...u, cardId: copia.id })) });
  const programados = await prisma.linkProgramado.findMany({ where: { cardId, fim: { gt: new Date() } }, select: { url: true, inicio: true, fim: true } });
  if (programados.length) await prisma.linkProgramado.createMany({ data: programados.map((p) => ({ ...p, cardId: copia.id })) });

  const c = await prisma.pagina.findUnique({
    where: { id: card.paginaId },
    select: { cliente: { select: { slug: true } } },
  });
  revalidar(c?.cliente.slug);
}

// ---------- imagens ----------

export type AlvoImagem = { tipo: "pagina"; id: string; campo: CampoImagemPagina } | { tipo: "card"; id: string } | { tipo: "unidade"; id: string };
export type EstadoImagem = { url?: string | null; erro?: string };

/**
 * Onde a imagem mora, de qual cliente é e qual endereço tem agora. O alvo vem
 * do navegador, então só passa campo que está na lista acima.
 */
/** O JSON de ajustes de uma tela sem uma chave (null se ficar vazio). */
function semAjuste(texto: string | null, chave: ChaveAjuste) {
  const ajustes = lerJson(texto);
  delete ajustes[chave];
  return Object.keys(ajustes).length ? JSON.stringify(ajustes) : null;
}

async function localizarAlvo(alvo: AlvoImagem) {
  if (alvo?.tipo === "unidade") {
    const id = String(alvo.id);
    const unidade = await prisma.unidade.findUnique({
      where: { id },
      select: { imagemUrl: true, cardId: true, card: { select: { pagina: { select: { clienteId: true, cliente: { select: { slug: true } } } } } } },
    });
    if (!unidade) return null;
    return {
      uso: "card" as UsoImagem,
      atual: unidade.imagemUrl,
      clienteId: unidade.card.pagina.clienteId,
      slug: unidade.card.pagina.cliente.slug,
      // a foto é da unidade; o bloco é marcado para a prévia recarregar e a lista ordenar
      // a foto da unidade tem formato fixo (16:9, cortada): o tamanho do arquivo não importa
      gravar: async (url: string | null, _tamanho?: TamanhoDaImagem | null) => {
        await prisma.unidade.update({ where: { id }, data: { imagemUrl: url } });
        await prisma.card.update({ where: { id: unidade.cardId }, data: { atualizadoEm: new Date() } });
      },
    };
  }

  if (alvo?.tipo === "card") {
    const id = String(alvo.id);
    const card = await prisma.card.findUnique({
      where: { id },
      select: {
        imagemUrl: true,
        ajustesTablet: true,
        ajustesComputador: true,
        pagina: { select: { clienteId: true, cliente: { select: { slug: true } } } },
      },
    });
    if (!card) return null;
    return {
      uso: "card" as UsoImagem,
      atual: card.imagemUrl,
      clienteId: card.pagina.clienteId,
      slug: card.pagina.cliente.slug,
      // sem imagem, o tamanho volta ao padrão nas três telas: a próxima imagem não herda o ajuste
      gravar: (url: string | null, tamanho?: TamanhoDaImagem | null) =>
        prisma.card.update({
          where: { id },
          data: url
            ? { imagemUrl: url, imagemLargura: tamanho?.largura ?? null, imagemAltura: tamanho?.altura ?? null }
            : {
                imagemUrl: null,
                imagemLargura: null,
                imagemAltura: null,
                imagemTamanho: null,
                ajustesTablet: semAjuste(card.ajustesTablet, "imagem"),
                ajustesComputador: semAjuste(card.ajustesComputador, "imagem"),
              },
        }),
    };
  }

  if (alvo?.tipo === "pagina" && Object.hasOwn(USO_DO_CAMPO, alvo.campo)) {
    const id = String(alvo.id);
    const campo = alvo.campo;
    const pagina = await prisma.pagina.findUnique({
      where: { id },
      select: {
        avatarUrl: true,
        cabecalhoImagemUrl: true,
        fundoImagemUrl: true,
        ajustesTablet: true,
        ajustesComputador: true,
        clienteId: true,
        cliente: { select: { slug: true } },
      },
    });
    if (!pagina) return null;
    const chaveDoTamanho: ChaveAjuste | null = campo === "avatarUrl" ? "avatar" : campo === "cabecalhoImagemUrl" ? "cabecalho" : null;
    return {
      uso: USO_DO_CAMPO[campo],
      atual: pagina[campo],
      clienteId: pagina.clienteId,
      slug: pagina.cliente.slug,
      gravar: (url: string | null, tamanho?: TamanhoDaImagem | null) => {
        const data: Prisma.PaginaUpdateInput = {};
        data[campo] = url;
        // tamanho real do arquivo, para a página guardar o lugar dele (o fundo não precisa)
        if (campo === "avatarUrl") Object.assign(data, { avatarLargura: tamanho?.largura ?? null, avatarAltura: tamanho?.altura ?? null });
        if (campo === "cabecalhoImagemUrl") Object.assign(data, { cabecalhoLargura: tamanho?.largura ?? null, cabecalhoAltura: tamanho?.altura ?? null });
        if (!url && chaveDoTamanho) {
          if (chaveDoTamanho === "avatar") data.avatarTamanho = null;
          else data.cabecalhoTamanho = null;
          data.ajustesTablet = semAjuste(pagina.ajustesTablet, chaveDoTamanho);
          data.ajustesComputador = semAjuste(pagina.ajustesComputador, chaveDoTamanho);
        }
        return prisma.pagina.update({ where: { id }, data });
      },
    };
  }

  return null;
}

/** Confere o arquivo enviado (WebP, PNG ou JPEG, até 4 MB) e devolve em WebP q90 no tamanho do uso. */
async function arquivoOtimizado(dados: FormData, uso: UsoImagem): Promise<{ otimizada: Buffer; tamanho: TamanhoDaImagem | null } | { erro: string }> {
  const arquivo = dados.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Escolha uma imagem." };
  if (arquivo.type && !FORMATOS_ACEITOS.includes(arquivo.type)) return { erro: "A imagem precisa estar em WebP, PNG ou JPEG." };
  if (arquivo.size > LIMITE_ENVIO) return { erro: "A imagem passa de 4 MB. Exporte de novo num tamanho menor." };
  try {
    const otimizada = await otimizarImagem(Buffer.from(await arquivo.arrayBuffer()), uso);
    return { otimizada, tamanho: await medirImagem(otimizada) };
  } catch {
    return { erro: "Esse arquivo não é uma imagem WebP, PNG ou JPEG válida." };
  }
}

/** Guarda no Storage; o erro volta em texto para a tela. */
async function guardarNoStorage(clienteId: string, uso: UsoImagem, otimizada: Buffer): Promise<{ url: string } | { erro: string }> {
  try {
    return { url: await guardarImagem(clienteId, uso, otimizada) };
  } catch (erro) {
    console.error(erro);
    const desligado = erro instanceof Error && erro.message.startsWith("Envio de imagem desligado");
    return { erro: desligado ? erro.message : "Não consegui guardar a imagem agora. Tente de novo em instantes." };
  }
}

/** Recebe WebP, PNG ou JPEG, converte para WebP q90, guarda no Storage e já grava no banco: não depende de apertar Salvar. */
export async function enviarImagem(alvo: AlvoImagem, dados: FormData): Promise<EstadoImagem> {
  await exigirAdmin();
  const local = await localizarAlvo(alvo);
  if (!local) return { erro: "Não encontrei onde guardar essa imagem. Recarregue a página." };

  const arquivo = await arquivoOtimizado(dados, local.uso);
  if ("erro" in arquivo) return arquivo;
  const guardada = await guardarNoStorage(local.clienteId, local.uso, arquivo.otimizada);
  if ("erro" in guardada) return guardada;

  await local.gravar(guardada.url, arquivo.tamanho);
  await apagarImagensOrfas([local.atual]);
  revalidar(local.slug);
  return { url: guardada.url };
}

export async function removerImagem(alvo: AlvoImagem): Promise<EstadoImagem> {
  await exigirAdmin();
  const local = await localizarAlvo(alvo);
  if (!local) return { erro: "Não encontrei essa imagem. Recarregue a página." };

  await local.gravar(null);
  await apagarImagensOrfas([local.atual]);
  revalidar(local.slug);
  return { url: null };
}

/**
 * Grava um ajuste de layout (tamanho, espaço, largura) numa tela. No celular vai para
 * a coluna de sempre, e o padrão do celular fica gravado como vazio. No tablet e no
 * computador vai para o JSON da tela, e null apaga: a tela volta a seguir a menor.
 * Valor fora do intervalo encosta no limite (lib/ajustes.ts).
 */
export async function salvarAjuste(
  alvo: { tipo: "pagina" | "card"; id: string },
  chave: ChaveAjuste,
  tela: Tela,
  valor: ValorAjuste | null,
): Promise<EstadoImagem> {
  await exigirAdmin();
  const def = Object.hasOwn(AJUSTES, chave) ? AJUSTES[chave] : null;
  if (!def || def.alvo !== alvo?.tipo || !TELAS.some((t) => t.id === tela)) return { erro: "Esse ajuste não pode ser gravado." };
  const normal = normalizarAjuste(chave, valor);
  if (!normal.ok) return { erro: "Esse valor não serve para esse ajuste." };
  // o padrão do celular vira vazio, menos em ajuste que segue outro (o "lado" segue o
  // espaço entre os blocos): ali vazio quer dizer "igual ao outro", não o número padrão
  // nem a letra, cujo padrão depende do bloco (15 viraria vazio, e o título voltaria a 13)
  const segueOutro = ("segue" in def && def.segue) || ("padraoPorBloco" in def && def.padraoPorBloco);
  const gravar = tela === "celular" && !segueOutro && normal.valor === def.padrao.celular ? null : normal.valor;
  const id = String(alvo.id);

  try {
    const atual =
      alvo.tipo === "pagina"
        ? await prisma.pagina.findUnique({
            where: { id },
            select: { ajustesTablet: true, ajustesComputador: true, cliente: { select: { slug: true } } },
          })
        : await prisma.card.findUnique({
            where: { id },
            select: { ajustesTablet: true, ajustesComputador: true, pagina: { select: { cliente: { select: { slug: true } } } } },
          });
    if (!atual) return { erro: "Não encontrei o que ajustar. Recarregue a página." };

    const data: Record<string, ValorAjuste | null> = {};
    if (tela === "celular") {
      data[def.coluna] = gravar;
    } else {
      const coluna = tela === "tablet" ? "ajustesTablet" : "ajustesComputador";
      const ajustes = lerJson(atual[coluna]);
      if (gravar === null) delete ajustes[chave];
      else ajustes[chave] = gravar;
      data[coluna] = Object.keys(ajustes).length ? JSON.stringify(ajustes) : null;
    }

    if (alvo.tipo === "pagina") await prisma.pagina.update({ where: { id }, data: data as Prisma.PaginaUpdateInput });
    else await prisma.card.update({ where: { id }, data: data as Prisma.CardUpdateInput });

    revalidar("cliente" in atual ? atual.cliente.slug : atual.pagina.cliente.slug);
    return {};
  } catch {
    return { erro: "Não consegui gravar o ajuste. Recarregue a página." };
  }
}

/** Cor dos ícones de um bloco de redes: null (cor do texto), "marcas" ou "#RRGGBB". Grava na hora. */
export async function salvarCorIcones(cardId: string, cor: string | null): Promise<EstadoImagem> {
  await exigirAdmin();
  if (!corDosIconesValida(cor)) return { erro: "Essa cor não serve." };
  try {
    const card = await prisma.card.update({
      where: { id: String(cardId) },
      data: { iconeCor: cor },
      select: { pagina: { select: { cliente: { select: { slug: true } } } } },
    });
    revalidar(card.pagina.cliente.slug);
    return {};
  } catch {
    return { erro: "Não consegui gravar a cor. Recarregue a página." };
  }
}

/** Formato da foto do topo: "redonda" (padrão, fica vazio) ou "livre" (o logo inteiro, sem cortar). */
export async function salvarFormatoFoto(paginaId: string, formato: string): Promise<EstadoImagem> {
  await exigirAdmin();
  if (formato !== "redonda" && formato !== "livre") return { erro: "Esse formato não existe." };
  try {
    const pagina = await prisma.pagina.update({
      where: { id: String(paginaId) },
      data: { avatarFormato: formato === "livre" ? "livre" : null },
      select: { cliente: { select: { slug: true } } },
    });
    revalidar(pagina.cliente.slug);
    return {};
  } catch {
    return { erro: "Não consegui gravar o formato. Recarregue a página." };
  }
}

/** Marcação de revisão do cliente: conferido (verde) ou faltando algo (amarelo). Recebe o valor, não alterna: dois cliques seguidos não se atropelam. */
export async function marcarConferido(clienteId: string, conferido: boolean): Promise<EstadoImagem> {
  await exigirAdmin();
  try {
    const cliente = await prisma.cliente.update({ where: { id: String(clienteId) }, data: { conferido: conferido === true }, select: { slug: true } });
    revalidar(cliente.slug);
    return {};
  } catch {
    return { erro: "Não consegui gravar a marcação." };
  }
}

// ---------- carrossel ----------

export type ImagemDoCarrossel = { id: string; imagemUrl: string; url: string | null };

/**
 * Bloco de carrossel com o cliente dele. Toda mudança nas imagens marca o bloco
 * (atualizadoEm): é por essa data que a prévia recarrega e a lista de clientes ordena.
 */
async function carrossel(cardId: string) {
  return prisma.card.findFirst({
    where: { id: String(cardId), tipo: "carrossel" },
    select: { id: true, pagina: { select: { clienteId: true, cliente: { select: { slug: true } } } } },
  });
}
const marcarBloco = (cardId: string) => prisma.card.update({ where: { id: cardId }, data: { atualizadoEm: new Date() } });

/** Uma imagem nova no fim do carrossel. Grava na hora, como o campo de imagem. */
export async function adicionarImagemCarrossel(cardId: string, dados: FormData): Promise<{ imagem?: ImagemDoCarrossel; erro?: string }> {
  await exigirAdmin();
  const card = await carrossel(cardId);
  if (!card) return { erro: "Não encontrei esse carrossel. Recarregue a página." };
  const ultima = await prisma.imagemCarrossel.findFirst({ where: { cardId: card.id }, orderBy: { ordem: "desc" }, select: { ordem: true } });
  if ((await prisma.imagemCarrossel.count({ where: { cardId: card.id } })) >= MAXIMO_DE_IMAGENS) {
    return { erro: `O carrossel já tem ${MAXIMO_DE_IMAGENS} imagens, o máximo.` };
  }

  const arquivo = await arquivoOtimizado(dados, "card");
  if ("erro" in arquivo) return arquivo;
  const guardada = await guardarNoStorage(card.pagina.clienteId, "card", arquivo.otimizada);
  if ("erro" in guardada) return guardada;

  const imagem = await prisma.imagemCarrossel.create({
    data: { cardId: card.id, imagemUrl: guardada.url, largura: arquivo.tamanho?.largura, altura: arquivo.tamanho?.altura, ordem: (ultima?.ordem ?? 0) + 1 },
    select: { id: true, imagemUrl: true, url: true },
  });
  await marcarBloco(card.id);
  revalidar(card.pagina.cliente.slug);
  return { imagem };
}

/** Tira uma imagem do carrossel (e o arquivo, se nada mais usa). */
export async function removerImagemCarrossel(imagemId: string): Promise<EstadoImagem> {
  await exigirAdmin();
  const imagem = await prisma.imagemCarrossel.findUnique({
    where: { id: String(imagemId) },
    select: { imagemUrl: true, cardId: true, card: { select: { pagina: { select: { cliente: { select: { slug: true } } } } } } },
  });
  if (!imagem) return { erro: "Essa imagem já não está no carrossel. Recarregue a página." };
  await prisma.imagemCarrossel.delete({ where: { id: String(imagemId) } });
  await marcarBloco(imagem.cardId);
  await apagarImagensOrfas([imagem.imagemUrl]);
  revalidar(imagem.card.pagina.cliente.slug);
  return {};
}

/**
 * Link de imagem do carrossel ou de unidade: vazio = sem link; o resto passa pelo lerLink, que põe o
 * https:// que faltar. 28/11/2026: gravados como vinham, "maps.app.goo.gl/x" virava caminho do
 * próprio dnms.fun no /ir e dava "Página não encontrada".
 */
function linkOpcional(valor: string | null): { url: string | null } | { erro: string } {
  const bruto = String(valor ?? "").trim();
  return bruto ? lerLink(bruto) : { url: null };
}

/** Para onde a imagem leva. Vazio = a imagem só aparece, sem link. */
export async function salvarLinkCarrossel(imagemId: string, link: string): Promise<EstadoImagem> {
  await exigirAdmin();
  const lido = linkOpcional(link);
  if ("erro" in lido) return { erro: lido.erro };
  const url = lido.url;
  try {
    const imagem = await prisma.imagemCarrossel.update({
      where: { id: String(imagemId) },
      data: { url },
      select: { cardId: true, card: { select: { pagina: { select: { cliente: { select: { slug: true } } } } } } },
    });
    await marcarBloco(imagem.cardId);
    revalidar(imagem.card.pagina.cliente.slug);
    return {};
  } catch {
    return { erro: "Não consegui gravar o link. Recarregue a página." };
  }
}

/** A ordem das imagens como ficou no painel: a lista inteira, como a dos blocos (reordenarCards). */
export async function ordenarImagensCarrossel(cardId: string, ids: string[]): Promise<EstadoImagem> {
  await exigirAdmin();
  const card = await carrossel(cardId);
  if (!card) return { erro: "Não encontrei esse carrossel. Recarregue a página." };
  const atuais = new Map((await prisma.imagemCarrossel.findMany({ where: { cardId: card.id }, select: { id: true, ordem: true } })).map((i) => [i.id, i.ordem]));
  const lista = Array.isArray(ids) ? ids.map(String) : [];
  if (lista.length !== atuais.size || new Set(lista).size !== lista.length || lista.some((id) => !atuais.has(id))) {
    return { erro: "As imagens mudaram enquanto você mexia. Recarregue a página e tente de novo." };
  }
  const mudaram = lista.map((id, i) => ({ id, ordem: i + 1 })).filter((i) => atuais.get(i.id) !== i.ordem);
  if (mudaram.length) {
    await prisma.$transaction(mudaram.map((i) => prisma.imagemCarrossel.update({ where: { id: i.id }, data: { ordem: i.ordem } })));
    await marcarBloco(card.id);
  }
  revalidar(card.pagina.cliente.slug);
  return {};
}

/** Segundos em cada imagem. O padrão (4) fica gravado como vazio. */
export async function salvarTempoCarrossel(cardId: string, segundos: number): Promise<EstadoImagem> {
  await exigirAdmin();
  if (!TEMPOS.includes(segundos as (typeof TEMPOS)[number])) return { erro: "Esse tempo não está na lista." };
  const card = await carrossel(cardId);
  if (!card) return { erro: "Não encontrei esse carrossel. Recarregue a página." };
  await prisma.card.update({ where: { id: card.id }, data: { carrosselTempo: segundos === TEMPO_PADRAO ? null : segundos } });
  revalidar(card.pagina.cliente.slug);
  return {};
}

// ---------- unidades ----------

export type UnidadeDoBloco = { id: string; nome: string; endereco: string | null; url: string | null; imagemUrl: string | null };
const CAMPOS_DA_UNIDADE = { nome: 120, endereco: 400, url: 2000 } as const;
const MAXIMO_DE_UNIDADES = 30;

async function blocoDeUnidades(cardId: string) {
  return prisma.card.findFirst({
    where: { id: String(cardId), tipo: "unidades" },
    select: { id: true, pagina: { select: { cliente: { select: { slug: true } } } } },
  });
}

/** Uma unidade nova no fim do bloco, com nome provisório (a foto e o resto vêm depois). */
export async function criarUnidade(cardId: string): Promise<{ unidade?: UnidadeDoBloco; erro?: string }> {
  await exigirAdmin();
  const card = await blocoDeUnidades(cardId);
  if (!card) return { erro: "Não encontrei esse bloco. Recarregue a página." };
  if ((await prisma.unidade.count({ where: { cardId: card.id } })) >= MAXIMO_DE_UNIDADES) {
    return { erro: `O bloco já tem ${MAXIMO_DE_UNIDADES} unidades, o máximo.` };
  }
  const ultima = await prisma.unidade.findFirst({ where: { cardId: card.id }, orderBy: { ordem: "desc" }, select: { ordem: true } });
  const unidade = await prisma.unidade.create({
    data: { cardId: card.id, nome: "Nova unidade", ordem: (ultima?.ordem ?? 0) + 1 },
    select: { id: true, nome: true, endereco: true, url: true, imagemUrl: true },
  });
  await marcarBloco(card.id);
  revalidar(card.pagina.cliente.slug);
  return { unidade };
}

/** Grava um campo da unidade (nome, endereço ou link), ao sair do campo no painel. */
export async function salvarUnidade(unidadeId: string, campo: string, valor: string): Promise<EstadoImagem> {
  await exigirAdmin();
  if (!Object.hasOwn(CAMPOS_DA_UNIDADE, campo)) return { erro: "Esse campo não existe." };
  const limite = CAMPOS_DA_UNIDADE[campo as keyof typeof CAMPOS_DA_UNIDADE];
  let texto: string | null = String(valor ?? "").replace(/\r\n?/g, "\n").trim().slice(0, limite);
  if (campo === "nome" && !texto) return { erro: "A unidade precisa de um nome." };
  if (campo === "url") {
    const lido = linkOpcional(texto);
    if ("erro" in lido) return { erro: lido.erro };
    texto = lido.url;
  }
  try {
    const unidade = await prisma.unidade.update({
      where: { id: String(unidadeId) },
      data: { [campo]: texto || null },
      select: { cardId: true, card: { select: { pagina: { select: { cliente: { select: { slug: true } } } } } } },
    });
    await marcarBloco(unidade.cardId);
    revalidar(unidade.card.pagina.cliente.slug);
    return {};
  } catch {
    return { erro: "Não consegui gravar. Recarregue a página." };
  }
}

/** Tira a unidade do bloco (e a foto dela, se nada mais usa). */
export async function removerUnidade(unidadeId: string): Promise<EstadoImagem> {
  await exigirAdmin();
  const unidade = await prisma.unidade.findUnique({
    where: { id: String(unidadeId) },
    select: { imagemUrl: true, cardId: true, card: { select: { pagina: { select: { cliente: { select: { slug: true } } } } } } },
  });
  if (!unidade) return { erro: "Essa unidade já não está no bloco. Recarregue a página." };
  await prisma.unidade.delete({ where: { id: String(unidadeId) } });
  await marcarBloco(unidade.cardId);
  await apagarImagensOrfas([unidade.imagemUrl]);
  revalidar(unidade.card.pagina.cliente.slug);
  return {};
}

/** A ordem das unidades como ficou no painel: a lista inteira, como a dos blocos. */
export async function ordenarUnidades(cardId: string, ids: string[]): Promise<EstadoImagem> {
  await exigirAdmin();
  const card = await blocoDeUnidades(cardId);
  if (!card) return { erro: "Não encontrei esse bloco. Recarregue a página." };
  const atuais = new Map((await prisma.unidade.findMany({ where: { cardId: card.id }, select: { id: true, ordem: true } })).map((u) => [u.id, u.ordem]));
  const lista = Array.isArray(ids) ? ids.map(String) : [];
  if (lista.length !== atuais.size || new Set(lista).size !== lista.length || lista.some((id) => !atuais.has(id))) {
    return { erro: "As unidades mudaram enquanto você mexia. Recarregue a página e tente de novo." };
  }
  const mudaram = lista.map((id, i) => ({ id, ordem: i + 1 })).filter((u) => atuais.get(u.id) !== u.ordem);
  if (mudaram.length) {
    await prisma.$transaction(mudaram.map((u) => prisma.unidade.update({ where: { id: u.id }, data: { ordem: u.ordem } })));
    await marcarBloco(card.id);
  }
  revalidar(card.pagina.cliente.slug);
  return {};
}

// ---------- animação ----------

/** Animação do bloco (reflexo, pulsar, tremida ou parado). Grava na hora, como a cor dos ícones. */
export async function salvarAnimacao(cardId: string, valor: string | null): Promise<EstadoImagem> {
  await exigirAdmin();
  const animacao = valor === null ? null : animacaoValida(valor);
  if (valor !== null && !animacao) return { erro: "Essa animação não existe." };
  const card = await prisma.card.findUnique({ where: { id: String(cardId) }, select: { tipo: true, pagina: { select: { cliente: { select: { slug: true } } } } } });
  if (!card || !TIPOS_COM_ANIMACAO.includes(card.tipo)) return { erro: "Esse bloco não tem o que animar." };
  await prisma.card.update({ where: { id: String(cardId) }, data: { animacao } });
  revalidar(card.pagina.cliente.slug);
  return {};
}

/**
 * Vídeo deitado (16:9) ou em pé (9:16), em Card.formato (lib/video.ts). Grava sozinho, como a
 * animação: a prévia já mudou na hora pelo data-orientacao do player.
 */
export async function salvarOrientacao(cardId: string, orientacao: string): Promise<{ erro?: string }> {
  await exigirAdmin();
  if (orientacao !== "horizontal" && orientacao !== "vertical") return { erro: "Esse formato de vídeo não existe." };
  const card = await prisma.card.findUnique({ where: { id: String(cardId) }, select: { tipo: true, pagina: { select: { cliente: { select: { slug: true } } } } } });
  if (!card || card.tipo !== "video") return { erro: "Esse bloco não é de vídeo." };
  await prisma.card.update({ where: { id: String(cardId) }, data: { formato: orientacao } });
  revalidar(card.pagina.cliente.slug);
  return {};
}

// ---------- links programados ----------

export type LinkProgramadoDoBloco = { id: string; url: string; inicio: Date; fim: Date };

/**
 * Cria (id null) ou muda um link programado do bloco: no período, ele vale no lugar do
 * endereço de destino (lib/linksProgramados.ts). Início e fim chegam como o campo
 * datetime-local manda, no horário de Brasília. Recusa período que já acabou, que bate com
 * outro do mesmo bloco (um link por vez) e o 11º. Os que já acabaram são apagados aqui:
 * somem do editor e abrem espaço no limite.
 */
export async function salvarLinkProgramado(cardId: string, id: string | null, link: string, inicioTexto: string, fimTexto: string): Promise<{ erro?: string; id?: string }> {
  await exigirAdmin();
  const card = await prisma.card.findUnique({
    where: { id: String(cardId) },
    select: { id: true, tipo: true, pagina: { select: { cliente: { select: { slug: true } } } } },
  });
  if (!card) return { erro: "Não encontrei esse bloco. Recarregue a página." };
  if (!TIPOS_COM_LINK_PROGRAMADO.includes(card.tipo)) return { erro: "Esse tipo de bloco não tem endereço de destino para programar." };

  // vídeo: vale o link ou o código <iframe>, como no endereço principal do bloco
  const doVideo = card.tipo === "video" ? linkDoVideo(link) : null;
  const lido = card.tipo === "video" ? (doVideo ? { url: doVideo } : { erro: "Cole o link do vídeo ou o código de incorporação, começando com https://." }) : lerLink(link);
  if ("erro" in lido) return lido;
  if (card.tipo === "video" && !lerVideo(lido.url)) return { erro: "Esse link não toca na página. Use o link do vídeo (no TikTok, o completo, com /video/) ou o de incorporação." };

  const inicio = deHorarioDeBrasilia(inicioTexto);
  const fim = deHorarioDeBrasilia(fimTexto);
  if (!inicio || !fim) return { erro: "Preencha quando começa e quando acaba." };
  if (fim <= inicio) return { erro: "O fim precisa vir depois do começo." };
  const agora = new Date();
  if (fim <= agora) return { erro: "Esse período já acabou. Escolha um fim daqui para a frente." };

  await prisma.linkProgramado.deleteMany({ where: { cardId: card.id, fim: { lte: agora } } });
  const outros = await prisma.linkProgramado.findMany({
    where: { cardId: card.id, ...(id ? { NOT: { id: String(id) } } : {}) },
    select: { inicio: true, fim: true },
  });
  const bate = outros.find((o) => o.inicio < fim && o.fim > inicio);
  if (bate) {
    return { erro: `Bate com a programação de ${dataHoraCurta(bate.inicio, agora)} a ${dataHoraCurta(bate.fim, agora)}. Um link por vez: ajuste as datas para uma acabar antes da outra começar (pode ser no mesmo minuto).` };
  }

  let gravado = id ? String(id) : null;
  if (gravado) {
    const mudou = await prisma.linkProgramado.updateMany({ where: { id: gravado, cardId: card.id }, data: { url: lido.url, inicio, fim } });
    if (!mudou.count) return { erro: "Essa programação não existe mais (já tinha acabado?). Recarregue a página." };
  } else {
    if (outros.length >= MAXIMO_DE_LINKS_PROGRAMADOS) {
      return { erro: `O bloco já tem ${MAXIMO_DE_LINKS_PROGRAMADOS} programações. Quando uma acabar (ou se tirar uma), abre espaço.` };
    }
    gravado = (await prisma.linkProgramado.create({ data: { cardId: card.id, url: lido.url, inicio, fim }, select: { id: true } })).id;
  }
  await marcarBloco(card.id);
  revalidar(card.pagina.cliente.slug);
  return { id: gravado };
}

export async function removerLinkProgramado(id: string): Promise<EstadoImagem> {
  await exigirAdmin();
  const programado = await prisma.linkProgramado.findUnique({
    where: { id: String(id) },
    select: { cardId: true, card: { select: { pagina: { select: { cliente: { select: { slug: true } } } } } } },
  });
  if (!programado) return {};
  await prisma.linkProgramado.delete({ where: { id: String(id) } });
  await marcarBloco(programado.cardId);
  revalidar(programado.card.pagina.cliente.slug);
  return {};
}

// ---------- foto e aparência programadas ----------

export type FotoProgramadaDaPagina = { id: string; imagemUrl: string; inicio: Date; fim: Date };
export type AparenciaProgramadaDaPagina = Aparencia & { id: string; inicio: Date; fim: Date };

const PROGRAMACAO_SUMIU = "Essa programação não existe mais (já tinha acabado?). Recarregue a página.";

/** A página que vai ganhar a programação, com o que as duas ações precisam. */
function paginaParaProgramar(paginaId: string) {
  return prisma.pagina.findUnique({
    where: { id: String(paginaId) },
    select: { id: true, clienteId: true, fundoImagemUrl: true, cliente: { select: { slug: true } } },
  });
}

/** Marca a página como mudada, para a prévia do editor recarregar: a programação pode estar no ar. */
async function marcarPagina(id: string) {
  await prisma.pagina.update({ where: { id }, data: { atualizadoEm: new Date() } });
}

function veioArquivo(dados: FormData) {
  const arquivo = dados.get("arquivo");
  return arquivo instanceof File && arquivo.size > 0;
}

/**
 * Cria (id null) ou muda uma foto programada (lib/programacoes.ts). Chega num FormData: inicio e
 * fim como o datetime-local manda (horário de Brasília) e o arquivo da foto (obrigatório ao criar;
 * ao mudar, só se for trocar). Tudo é conferido antes de a imagem subir: recusa não deixa arquivo
 * solto no bucket. As que já acabaram são apagadas aqui, com a imagem.
 */
export async function salvarFotoProgramada(paginaId: string, id: string | null, dados: FormData): Promise<{ erro?: string; id?: string }> {
  await exigirAdmin();
  const pagina = await paginaParaProgramar(paginaId);
  if (!pagina) return { erro: "Não encontrei essa página. Recarregue." };
  const agora = new Date();
  const periodo = lerPeriodo(dados.get("inicio"), dados.get("fim"), agora);
  if ("erro" in periodo) return periodo;
  const comArquivo = veioArquivo(dados);
  if (!id && !comArquivo) return { erro: "Escolha a foto que vai aparecer no período." };

  await limparProgramacoesVencidas(pagina.id);
  const anterior = id ? await prisma.fotoProgramada.findFirst({ where: { id: String(id), paginaId: pagina.id }, select: { imagemUrl: true } }) : null;
  if (id && !anterior) return { erro: PROGRAMACAO_SUMIU };
  const outras = await prisma.fotoProgramada.findMany({
    where: { paginaId: pagina.id, ...(id ? { NOT: { id: String(id) } } : {}) },
    select: { inicio: true, fim: true },
  });
  const bate = periodoQueBate(outras, periodo);
  if (bate) {
    return { erro: `Bate com a foto programada de ${dataHoraCurta(bate.inicio, agora)} a ${dataHoraCurta(bate.fim, agora)}. Uma foto por vez: ajuste as datas para uma acabar antes da outra começar (pode ser no mesmo minuto).` };
  }
  if (!id && outras.length >= MAXIMO_DE_PROGRAMACOES) {
    return { erro: `A página já tem ${MAXIMO_DE_PROGRAMACOES} fotos programadas. Quando uma acabar (ou se tirar uma), abre espaço.` };
  }

  let imagem: { imagemUrl: string; largura: number | null; altura: number | null } | null = null;
  if (comArquivo) {
    const arquivo = await arquivoOtimizado(dados, "avatar");
    if ("erro" in arquivo) return arquivo;
    const guardada = await guardarNoStorage(pagina.clienteId, "avatar", arquivo.otimizada);
    if ("erro" in guardada) return guardada;
    imagem = { imagemUrl: guardada.url, largura: arquivo.tamanho?.largura ?? null, altura: arquivo.tamanho?.altura ?? null };
  }

  let gravado: string;
  if (id) {
    const mudou = await prisma.fotoProgramada.updateMany({ where: { id: String(id), paginaId: pagina.id }, data: { ...periodo, ...imagem } });
    if (!mudou.count) {
      await apagarImagensOrfas([imagem?.imagemUrl]);
      return { erro: PROGRAMACAO_SUMIU };
    }
    gravado = String(id);
    if (imagem) await apagarImagensOrfas([anterior?.imagemUrl]);
  } else {
    gravado = (await prisma.fotoProgramada.create({ data: { paginaId: pagina.id, ...periodo, ...imagem! }, select: { id: true } })).id;
  }
  await marcarPagina(pagina.id);
  revalidar(pagina.cliente.slug);
  return { id: gravado };
}

export async function removerFotoProgramada(id: string): Promise<EstadoImagem> {
  await exigirAdmin();
  const foto = await prisma.fotoProgramada.findUnique({
    where: { id: String(id) },
    select: { imagemUrl: true, paginaId: true, pagina: { select: { cliente: { select: { slug: true } } } } },
  });
  if (!foto) return {};
  await prisma.fotoProgramada.deleteMany({ where: { id: String(id) } });
  await apagarImagensOrfas([foto.imagemUrl]);
  await marcarPagina(foto.paginaId);
  revalidar(foto.pagina.cliente.slug);
  return {};
}

/**
 * Cria (id null) ou muda uma aparência programada (lib/programacoes.ts). O FormData traz os campos
 * do tema (os mesmos nomes da Pagina), inicio e fim, e a imagem de fundo: um arquivo novo, ou
 * "imagemAtual" para continuar com a que já estava (a desta programação ou, ao criar, a de fundo
 * da página, que vem preenchida). Outro endereço em "imagemAtual" é ignorado.
 */
export async function salvarAparenciaProgramada(paginaId: string, id: string | null, dados: FormData): Promise<{ erro?: string; id?: string }> {
  await exigirAdmin();
  const pagina = await paginaParaProgramar(paginaId);
  if (!pagina) return { erro: "Não encontrei essa página. Recarregue." };
  const lida = lerAparencia(dados);
  if ("erro" in lida) return lida;
  const agora = new Date();
  const periodo = lerPeriodo(dados.get("inicio"), dados.get("fim"), agora);
  if ("erro" in periodo) return periodo;
  const comArquivo = veioArquivo(dados);

  await limparProgramacoesVencidas(pagina.id);
  const anterior = id ? await prisma.aparenciaProgramada.findFirst({ where: { id: String(id), paginaId: pagina.id }, select: { fundoImagemUrl: true } }) : null;
  if (id && !anterior) return { erro: PROGRAMACAO_SUMIU };
  const pedida = String(dados.get("imagemAtual") ?? "") || null;
  const mantida = pedida && (pedida === anterior?.fundoImagemUrl || pedida === pagina.fundoImagemUrl) ? pedida : null;
  if (lida.aparencia.fundoTipo === "imagem" && !comArquivo && !mantida) return { erro: "Escolha a imagem de fundo (ou outro tipo de fundo)." };

  const outras = await prisma.aparenciaProgramada.findMany({
    where: { paginaId: pagina.id, ...(id ? { NOT: { id: String(id) } } : {}) },
    select: { inicio: true, fim: true },
  });
  const bate = periodoQueBate(outras, periodo);
  if (bate) {
    return { erro: `Bate com a aparência programada de ${dataHoraCurta(bate.inicio, agora)} a ${dataHoraCurta(bate.fim, agora)}. Uma aparência por vez: ajuste as datas para uma acabar antes da outra começar (pode ser no mesmo minuto).` };
  }
  if (!id && outras.length >= MAXIMO_DE_PROGRAMACOES) {
    return { erro: `A página já tem ${MAXIMO_DE_PROGRAMACOES} aparências programadas. Quando uma acabar (ou se tirar uma), abre espaço.` };
  }

  let fundoImagemUrl = mantida;
  if (comArquivo) {
    const arquivo = await arquivoOtimizado(dados, "fundo");
    if ("erro" in arquivo) return arquivo;
    const guardada = await guardarNoStorage(pagina.clienteId, "fundo", arquivo.otimizada);
    if ("erro" in guardada) return guardada;
    fundoImagemUrl = guardada.url;
  }

  const data = { ...lida.aparencia, fundoImagemUrl, ...periodo };
  let gravado: string;
  if (id) {
    const mudou = await prisma.aparenciaProgramada.updateMany({ where: { id: String(id), paginaId: pagina.id }, data });
    if (!mudou.count) {
      if (comArquivo) await apagarImagensOrfas([fundoImagemUrl]);
      return { erro: PROGRAMACAO_SUMIU };
    }
    gravado = String(id);
    if (anterior?.fundoImagemUrl !== fundoImagemUrl) await apagarImagensOrfas([anterior?.fundoImagemUrl]);
  } else {
    gravado = (await prisma.aparenciaProgramada.create({ data: { paginaId: pagina.id, ...data }, select: { id: true } })).id;
  }
  await marcarPagina(pagina.id);
  revalidar(pagina.cliente.slug);
  return { id: gravado };
}

export async function removerAparenciaProgramada(id: string): Promise<EstadoImagem> {
  await exigirAdmin();
  const aparencia = await prisma.aparenciaProgramada.findUnique({
    where: { id: String(id) },
    select: { fundoImagemUrl: true, paginaId: true, pagina: { select: { cliente: { select: { slug: true } } } } },
  });
  if (!aparencia) return {};
  await prisma.aparenciaProgramada.deleteMany({ where: { id: String(id) } });
  await apagarImagensOrfas([aparencia.fundoImagemUrl]);
  await marcarPagina(aparencia.paginaId);
  revalidar(aparencia.pagina.cliente.slug);
  return {};
}
