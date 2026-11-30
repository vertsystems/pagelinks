/**
 * Sites estáticos de cliente servidos pelo dnms.fun (hoje, só o cardápio online da Casa do Tita).
 * Os arquivos ficam no bucket privado "sites" do Supabase Storage, em <cliente>/<site>/…, e saem
 * pela rota app/api/sites/[...caminho]. O endereço público é um rewrite no next.config.ts. Quem
 * sobe é o prisma/publicar-site.ts, chamado da pasta do cliente: o conteúdo nunca entra neste
 * repositório e não vira projeto à parte na Vercel.
 */

export const BUCKET_SITES = "sites";

/** Tipos que um site estático pode ter. Arquivo com outra extensão não sobe e não sai. */
export const TIPOS_SITE: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
  svg: "image/svg+xml",
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  ico: "image/x-icon",
  woff2: "font/woff2",
};

export function tipoDoArquivo(nome: string) {
  const ponto = nome.lastIndexOf(".");
  return ponto > 0 ? TIPOS_SITE[nome.slice(ponto + 1).toLowerCase()] : undefined;
}

/** Pedaço de caminho aceito: letra, número, ponto, hífen e sublinhado, sem começar por ponto. */
export const PEDACO_VALIDO = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
