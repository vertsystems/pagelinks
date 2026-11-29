import { NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { destinoDoIcone, numeroDoWhatsApp } from "@/lib/redes";
import { emVigor } from "@/lib/linksProgramados";
import { COOKIE_SESSAO, lerToken } from "@/lib/sessao";

/**
 * Redirecionador que conta o clique.
 * Passar pelo servidor em vez de contar no navegador significa que o número não
 * depende de JavaScript, de bloqueador de anúncio nem de consentimento de cookie —
 * e nenhuma informação da pessoa é guardada, só que o card foi clicado.
 *
 * Bloco de redes: cada ícone vem como /ir/<cardId>?icone=<iconeId>, e o clique
 * guarda também qual ícone foi. Carrossel: cada imagem com link vem como
 * /ir/<cardId>?imagem=<id>, e cada unidade, /ir/<cardId>?unidade=<id> (o clique conta para o bloco).
 *
 * 28/11/2026 (revisão):
 * - Bloco que a página não mostra (escondido, fora do período, página fora do ar ou cliente
 *   inativo) não leva mais ao destino: volta para a página, sem contar. Antes, aba antiga e robô
 *   continuavam caindo no link da promoção que já tinha acabado. Quem está logado no painel segue
 *   para o destino, para testar a página em rascunho pela prévia
 * - Clique de quem está logado ou vindo da prévia do editor não conta, como a visita (medirVisita
 *   em app/[slug]/page.tsx): os testes na prévia entravam no DMetric como clique de gente
 * - A contagem vai no after(): solta, a Vercel podia suspender a função antes de gravar
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ cardId: string }> },
) {
  const { cardId } = await params;
  const busca = new URL(request.url).searchParams;
  const iconeId = busca.get("icone");
  const imagemId = busca.get("imagem");
  const unidadeId = busca.get("unidade");

  const card = await prisma.card.findUnique({
    where: { id: cardId },
    select: {
      id: true,
      url: true,
      tipo: true,
      telefone: true,
      mensagem: true,
      ativo: true,
      publicarEm: true,
      despublicarEm: true,
      pagina: { select: { publicada: true, cliente: { select: { ativo: true, slug: true } } } },
      icones: iconeId ? { where: { id: iconeId }, select: { id: true, rede: true, url: true } } : false,
      imagens: imagemId ? { where: { id: imagemId }, select: { id: true, url: true } } : false,
      unidades: unidadeId ? { where: { id: unidadeId }, select: { id: true, url: true } } : false,
      // link programado no ar agora, no lugar do endereço de destino (lib/linksProgramados.ts)
      programados: { where: emVigor(new Date()), orderBy: { inicio: "desc" }, take: 1, select: { url: true } },
    },
  });

  if (!card) return NextResponse.redirect(new URL("/", request.url));

  // só o cookie, sem ir ao banco (como o proxy): basta para não contar e para deixar testar
  const logado = !!lerToken((await cookies()).get(COOKIE_SESSAO)?.value);
  const origem = request.headers.get("referer") ?? undefined;

  // as mesmas regras de buscarPagina (app/[slug]/page.tsx)
  const agora = new Date();
  const noAr =
    card.ativo &&
    card.pagina.publicada &&
    card.pagina.cliente.ativo &&
    (!card.publicarEm || card.publicarEm <= agora) &&
    (!card.despublicarEm || card.despublicarEm >= agora);
  if (!noAr && !logado) return NextResponse.redirect(new URL(`/${card.pagina.cliente.slug}/`, request.url));

  const icone = card.icones?.[0];
  const imagem = card.imagens?.[0];
  const unidade = card.unidades?.[0];
  let destino = card.programados[0]?.url ?? card.url ?? "/";
  if (icone) {
    destino = destinoDoIcone(icone.rede, icone.url);
  } else if (imagem) {
    destino = imagem.url ?? "/";
  } else if (unidade) {
    destino = unidade.url ?? "/";
  } else if (card.tipo === "whatsapp" && card.telefone) {
    const texto = card.mensagem ? `?text=${encodeURIComponent(card.mensagem)}` : "";
    destino = `https://wa.me/${numeroDoWhatsApp(card.telefone)}${texto}`;
  }

  // Não bloquear o redirecionamento por causa da contagem: se o registro falhar,
  // a pessoa segue para o destino do mesmo jeito. O item (a unidade, a imagem do
  // carrossel) vai junto: o DMetric mostra qual loja ou imagem rende mais.
  const daPrevia = !!origem && /[?&]previa=/.test(origem);
  if (!logado && !daPrevia) {
    after(() =>
      prisma.clique
        .create({ data: { cardId: card.id, iconeId: icone?.id, itemId: imagem?.id ?? unidade?.id, origem } })
        .catch(() => {}),
    );
  }

  // link gravado torto (com espaço no endereço do site) fazia o new URL lançar erro, e o /ir dava 500
  let para: URL;
  try {
    para = new URL(destino, request.url);
  } catch {
    para = new URL(`/${card.pagina.cliente.slug}/`, request.url);
  }
  return NextResponse.redirect(para, { status: 302 });
}
