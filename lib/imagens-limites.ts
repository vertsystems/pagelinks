/**
 * Regras das imagens que o navegador e o servidor precisam enxergar iguais.
 * Fica fora de lib/imagens.ts porque aquele usa o sharp, que só roda no servidor.
 */

export type UsoImagem = "avatar" | "cabecalho" | "card" | "fundo";
export type CampoImagemPagina = "avatarUrl" | "cabecalhoImagemUrl" | "fundoImagemUrl";

/**
 * Entra WebP, PNG ou JPEG (a foto do celular, desde 29/11/2026); sai sempre WebP q90. É também o
 * accept dos campos do editor: sem image/heic na lista, o iPhone entrega a foto da galeria (HEIC)
 * já em JPEG. O HEIC que chegar mesmo assim, o navegador converte antes de enviar
 * (app/gestao/[slug]/prepararImagem.ts): o sharp do servidor não abre HEIC.
 */
export const FORMATOS_ACEITOS = ["image/webp", "image/png", "image/jpeg"];

/** Teto do envio. A Vercel corta o corpo da requisição em 4,5 MB. */
export const LIMITE_ENVIO = 4 * 1024 * 1024;

// A coluna da página tem 620 px: bloco e cabeçalho limitam só a largura (1240
// cobre tela 2x), porque arte comprida é comum e não pode perder nitidez.
// A foto do topo vai até 640 px: redonda (até 200 px) em tela 3x, ou logo sem cortar; o fundo cobre a tela.
export const TAMANHO_MAXIMO: Record<UsoImagem, { largura: number; altura?: number }> = {
  avatar: { largura: 640, altura: 640 }, // até 200 px redonda em tela 3x, ou logo sem cortar até 320 px
  cabecalho: { largura: 1240 },
  card: { largura: 1240 },
  fundo: { largura: 1920, altura: 1920 },
};

export const USO_DO_CAMPO: Record<CampoImagemPagina, UsoImagem> = {
  avatarUrl: "avatar",
  cabecalhoImagemUrl: "cabecalho",
  fundoImagemUrl: "fundo",
};

/**
 * Tamanho de exibição na página, escolhido na barra do painel. A foto é o
 * diâmetro em px; cabeçalho e imagem de bloco, a largura em % da coluna (620 px).
 * O fundo não tem barra: ele sempre cobre a tela.
 */
export type ExibicaoImagem = { min: number; max: number; passo: number; padrao: number; unidade: "px" | "%" };

export const TAMANHO_NA_PAGINA: Record<Exclude<UsoImagem, "fundo">, ExibicaoImagem> = {
  avatar: { min: 48, max: 320, passo: 4, padrao: 104, unidade: "px" },
  cabecalho: { min: 20, max: 100, passo: 5, padrao: 100, unidade: "%" },
  card: { min: 20, max: 100, passo: 5, padrao: 100, unidade: "%" },
};
