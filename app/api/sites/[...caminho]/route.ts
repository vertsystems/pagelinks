import { BUCKET_SITES, PEDACO_VALIDO, tipoDoArquivo } from "@/lib/sites";

/**
 * Entrega um arquivo de site estático de cliente (lib/sites.ts), lido do bucket privado "sites".
 * Caminho sem extensão é pasta e leva o index.html dela. O público não chega aqui pelo /api/: chega
 * pelo endereço do rewrite (dnms.fun/casadotita/menuonline/…), que continua na barra do navegador.
 *
 * Cache: a página revalida no navegador a cada visita, e a CDN da Vercel guarda por 60 s (preço novo
 * aparece em até um minuto depois do publicar). O resto (assets/) muda de endereço a cada versão (?v=),
 * então fica um ano no navegador e na CDN: só o primeiro visitante depois de um deploy vai até o Storage.
 */
export async function GET(_requisicao: Request, { params }: { params: Promise<{ caminho: string[] }> }) {
  const partes = [...(await params).caminho];
  if (partes.length < 2 || partes.some((p) => !PEDACO_VALIDO.test(p))) return naoEncontrado();
  if (!partes[partes.length - 1].includes(".")) partes.push("index.html");

  const tipo = tipoDoArquivo(partes[partes.length - 1]);
  if (!tipo) return naoEncontrado();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!url || !chave) return new Response("Indisponível", { status: 503, headers: { "Cache-Control": "no-store" } });

  const arquivo = await fetch(`${url}/storage/v1/object/authenticated/${BUCKET_SITES}/${partes.join("/")}`, {
    headers: { apikey: chave, Authorization: `Bearer ${chave}` },
    cache: "no-store",
  });
  // O Storage responde 400 (às vezes 404) para arquivo que não existe.
  if (arquivo.status === 400 || arquivo.status === 404) return naoEncontrado();
  if (!arquivo.ok) {
    console.error(`Storage não entregou ${partes.join("/")} (${arquivo.status})`);
    return new Response("Indisponível", { status: 502, headers: { "Cache-Control": "no-store" } });
  }

  const pagina = tipo.startsWith("text/html");
  const cabecalhos = new Headers({
    "Content-Type": tipo,
    "Cache-Control": pagina ? "public, max-age=0, must-revalidate" : "public, max-age=31536000, immutable",
    "Vercel-CDN-Cache-Control": pagina ? "max-age=60, stale-while-revalidate=86400" : "max-age=31536000",
    "X-Content-Type-Options": "nosniff",
  });
  const etag = arquivo.headers.get("etag");
  if (etag) cabecalhos.set("ETag", etag);
  return new Response(arquivo.body, { headers: cabecalhos });
}

function naoEncontrado() {
  return new Response("Não encontrado", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
