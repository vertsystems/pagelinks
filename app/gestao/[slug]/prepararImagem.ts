import { FORMATOS_ACEITOS, LIMITE_ENVIO, TAMANHO_MAXIMO, type UsoImagem } from "@/lib/imagens-limites";

/**
 * A imagem escolhida num campo do editor, pronta para o envio (CampoImagem, carrossel, foto e
 * aparência programadas). Roda só no navegador.
 *
 * Foto do celular (29/11/2026, pedido do Bruno: editar a página inteira pelo celular): JPEG ou
 * HEIC sempre é reduzida aqui ao tamanho que a página usa. A foto de 12 MP subiria inteira pelo
 * 4G, e o HEIC o servidor nem abre (o sharp não lê HEIC). No iPhone ela já chega em JPEG: o campo
 * não pede image/heic, e aí o próprio iPhone converte a foto da galeria. Sai em WebP; o Safari não
 * grava WebP (devolve PNG, que de foto fica enorme), e então vai em JPEG 0,92. O servidor regrava
 * tudo em WebP q90 do mesmo jeito.
 *
 * WebP e PNG (arte) seguem como antes: vão do jeito que estão, e só são reduzidos aqui se passarem
 * do teto de envio. Assim o servidor ainda pode ficar com o WebP original, quando ele é o mais leve.
 */

const POR_EXTENSAO: Record<string, string> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  heic: "image/heic",
  heif: "image/heif",
};

/** O tipo do arquivo. Alguns celulares mandam o tipo vazio (HEIC, em geral): aí vale a extensão. */
function tipoDo(arquivo: File) {
  return arquivo.type || POR_EXTENSAO[arquivo.name.split(".").pop()?.toLowerCase() ?? ""] || "";
}

const ehFoto = (tipo: string) => tipo === "image/jpeg" || tipo === "image/heic" || tipo === "image/heif";
const ehHeic = (tipo: string) => tipo === "image/heic" || tipo === "image/heif";

const MENSAGEM_FORMATO = "A imagem precisa estar em WebP, PNG ou JPEG.";

/** Confere o formato do arquivo escolhido no campo; devolve o erro, ou null se serve. */
export function erroDoFormato(arquivo: File) {
  const tipo = tipoDo(arquivo);
  return FORMATOS_ACEITOS.includes(tipo) || ehHeic(tipo) ? null : MENSAGEM_FORMATO;
}

async function abrir(arquivo: File) {
  try {
    // a foto do celular vem deitada, com a rotação anotada no arquivo: "from-image" já a desenha em pé
    return await createImageBitmap(arquivo, { imageOrientation: "from-image" });
  } catch {
    return await createImageBitmap(arquivo);
  }
}

/** Algum ponto da imagem é transparente (aí ela não pode ir em JPEG, que pinta o fundo de preto). */
function temTransparencia(ctx: CanvasRenderingContext2D, tela: HTMLCanvasElement) {
  const { data } = ctx.getImageData(0, 0, tela.width, tela.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

/**
 * Reduz ao tamanho que a página usa e regrava: WebP q95 (q85 se ainda passar do teto). Qualidade 1
 * não serve: no teste, uma arte de 16 MB reduzida saiu acima de 4 MB. Sem WebP no navegador (o
 * Safari), a foto vai em JPEG 0,92, e a arte também quando o PNG passa do teto e não tem
 * transparência. Lança erro se o navegador não abrir o arquivo.
 */
async function reduzirNoNavegador(arquivo: File, uso: UsoImagem, foto: boolean): Promise<File> {
  const bitmap = await abrir(arquivo);
  const { largura, altura } = TAMANHO_MAXIMO[uso];
  const escala = Math.min(1, largura / bitmap.width, altura ? altura / bitmap.height : 1);

  const tela = document.createElement("canvas");
  tela.width = Math.round(bitmap.width * escala);
  tela.height = Math.round(bitmap.height * escala);
  const ctx = tela.getContext("2d");
  if (!ctx) {
    bitmap.close();
    if (foto) throw new Error("sem canvas");
    return arquivo;
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, tela.width, tela.height);
  // a foto inteira aberta ocupa ~50 MB de memória: o celular devolve logo
  bitmap.close();

  const gravar = (tipo: string, qualidade: number) => new Promise<Blob | null>((pronto) => tela.toBlob(pronto, tipo, qualidade));
  let blob: Blob | null = null;
  for (const qualidade of [0.95, 0.85]) {
    blob = await gravar("image/webp", qualidade);
    if (!blob || blob.type !== "image/webp" || blob.size <= LIMITE_ENVIO) break;
  }
  // PNG pesado sem transparência no Safari: o PNG regravado passava de 4 MB e a arte era recusada
  const pesada = !!blob && blob.type !== "image/webp" && blob.size > LIMITE_ENVIO && !temTransparencia(ctx, tela);
  if ((foto && blob?.type !== "image/webp") || pesada) blob = await gravar("image/jpeg", 0.92);
  if (!blob) {
    if (foto) throw new Error("sem conversão");
    return arquivo;
  }

  const extensao = blob.type === "image/webp" ? ".webp" : blob.type === "image/jpeg" ? ".jpg" : ".png";
  return new File([blob], arquivo.name.replace(/\.\w+$/, "") + extensao, { type: blob.type });
}

/** O arquivo pronto para o envio, ou o erro em texto para a tela. */
export async function prepararArquivo(arquivo: File, uso: UsoImagem): Promise<{ arquivo: File } | { erro: string }> {
  const problema = erroDoFormato(arquivo);
  if (problema) return { erro: problema };

  const tipo = tipoDo(arquivo);
  let pronto = arquivo;
  try {
    if (ehFoto(tipo) || arquivo.size > LIMITE_ENVIO) pronto = await reduzirNoNavegador(arquivo, uso, ehFoto(tipo));
  } catch {
    return {
      erro: ehHeic(tipo)
        ? "Este navegador não abre fotos HEIC. Envie pelo próprio celular ou salve a foto em JPEG."
        : "Não consegui abrir essa imagem. Confira se o arquivo não está corrompido.",
    };
  }
  if (pronto.size > LIMITE_ENVIO) return { erro: "Mesmo reduzida, a imagem passa de 4 MB. Exporte de novo num tamanho menor." };
  return { arquivo: pronto };
}
