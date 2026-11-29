import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { TAMANHO_MAXIMO, type UsoImagem } from "@/lib/imagens-limites";

export { LIMITE_ENVIO, type UsoImagem } from "@/lib/imagens-limites";

/**
 * Imagens do PageLinks: chegam em WebP, PNG ou JPEG pelo painel, saem sempre em WebP
 * q90, no tamanho máximo que a página usa, e ficam no Supabase Storage, no bucket
 * público "imagens", em <clienteId>/<uso>-<id>.webp. O nome nunca se repete, então
 * o arquivo pode ficar em cache para sempre.
 *
 * Fala com o Storage pela API REST, sem o supabase-js: são três chamadas.
 */

const BUCKET = "imagens";

/**
 * Reduz ao tamanho que a página usa e grava em WebP q90. Se chegou um WebP que
 * já cabe e é mais leve que a regravação, fica o original: otimizar nunca pode
 * deixar o arquivo mais pesado. Lança erro se não for WebP, PNG ou JPEG de verdade
 * (a extensão do nome não conta, quem decide é o conteúdo). O JPEG é a foto do celular,
 * que o painel já reduz antes de enviar; o .rotate() põe em pé a que vem deitada.
 */
export async function otimizarImagem(entrada: Buffer, uso: UsoImagem) {
  const imagem = sharp(entrada, { animated: true });
  const { format, width = 0, pageHeight, height = 0 } = await imagem.metadata();
  if (format !== "webp" && format !== "png" && format !== "jpeg") throw new Error("O arquivo não é WebP, PNG nem JPEG.");

  const { largura, altura } = TAMANHO_MAXIMO[uso];
  const alturaDoQuadro = pageHeight ?? height;
  const precisaReduzir = width > largura || (altura !== undefined && alturaDoQuadro > altura);

  const saida = await imagem
    .rotate()
    .resize({ width: largura, height: altura, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 90 })
    .toBuffer();

  const manterOriginal = format === "webp" && !precisaReduzir && saida.length >= entrada.length;
  return manterOriginal ? entrada : saida;
}

export type TamanhoDaImagem = { largura: number; altura: number };

/**
 * Largura e altura do arquivo, em px (num WebP animado, a de um quadro). Vai para o banco ao
 * lado do endereço, e a página põe no <img>: o navegador guarda o lugar da imagem antes de ela
 * chegar, e a página não pula (CLS). null se não der para medir.
 */
export async function medirImagem(conteudo: Buffer): Promise<TamanhoDaImagem | null> {
  try {
    const { width, height, pageHeight } = await sharp(conteudo, { animated: true }).metadata();
    const altura = pageHeight ?? height;
    return width && altura ? { largura: width, altura } : null;
  } catch {
    return null;
  }
}

function storage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!url || !chave) {
    throw new Error("Envio de imagem desligado: falta SUPABASE_SECRET_KEY ou NEXT_PUBLIC_SUPABASE_URL no ambiente.");
  }
  return { url, cabecalhos: { apikey: chave, Authorization: `Bearer ${chave}` } };
}

function prefixoPublico() {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`;
}

/** Sobe a imagem já otimizada e devolve o endereço público. */
export async function guardarImagem(clienteId: string, uso: UsoImagem, conteudo: Buffer) {
  const { url, cabecalhos } = storage();
  const caminho = `${clienteId}/${uso}-${Date.now().toString(36)}${randomBytes(4).toString("hex")}.webp`;

  const resposta = await fetch(`${url}/storage/v1/object/${BUCKET}/${caminho}`, {
    method: "POST",
    headers: {
      ...cabecalhos,
      "Content-Type": "image/webp",
      "cache-control": "max-age=31536000",
      "x-upsert": "false",
    },
    body: new Uint8Array(conteudo),
  });
  if (!resposta.ok) throw new Error(`O Storage recusou a imagem (${resposta.status}): ${await resposta.text()}`);

  return prefixoPublico() + caminho;
}

/**
 * Apaga do bucket as imagens que nenhuma página, bloco, carrossel, unidade ou programação usa mais. Endereço de
 * fora do bucket é ignorado. Confere o banco antes porque duplicar um bloco
 * copia o endereço: dois blocos podem apontar para o mesmo arquivo.
 * Falha aqui não volta para a tela: no pior caso sobra um arquivo no bucket.
 */
export async function apagarImagensOrfas(urls: (string | null | undefined)[]) {
  const candidatas = [...new Set(urls)].filter((u): u is string => !!u && u.startsWith(prefixoPublico()));
  if (candidatas.length === 0) return;

  try {
    const orfas: string[] = [];
    for (const u of candidatas) {
      const [paginas, cards, carrosseis, unidades, fotos, aparencias] = await Promise.all([
        prisma.pagina.count({
          where: {
            OR: [
              { avatarUrl: u },
              { cabecalhoImagemUrl: u },
              { fundoImagemUrl: u },
              { seoImagemUrl: u },
              { faviconUrl: u },
            ],
          },
        }),
        prisma.card.count({ where: { imagemUrl: u } }),
        prisma.imagemCarrossel.count({ where: { imagemUrl: u } }),
        prisma.unidade.count({ where: { imagemUrl: u } }),
        // a aparência programada pode usar a mesma imagem de fundo da página (lib/programacoes.ts)
        prisma.fotoProgramada.count({ where: { imagemUrl: u } }),
        prisma.aparenciaProgramada.count({ where: { fundoImagemUrl: u } }),
      ]);
      if (paginas + cards + carrosseis + unidades + fotos + aparencias === 0) orfas.push(u.slice(prefixoPublico().length));
    }
    if (orfas.length === 0) return;

    const { url, cabecalhos } = storage();
    const resposta = await fetch(`${url}/storage/v1/object/${BUCKET}`, {
      method: "DELETE",
      headers: { ...cabecalhos, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: orfas }),
    });
    if (!resposta.ok) console.error(`Storage não apagou ${orfas.join(", ")} (${resposta.status})`);
  } catch (erro) {
    console.error("Falha ao limpar imagens órfãs:", erro);
  }
}
