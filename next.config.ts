import type { NextConfig } from "next";

// Sites estáticos de cliente (lib/sites.ts): os arquivos ficam no bucket privado "sites" do
// Supabase e saem pela rota /api/sites/, no endereço do cliente aqui no dnms.fun. O conteúdo
// não entra neste repositório. Site novo é mais um par de linhas aqui, com o caminho do bucket.
const SITES_ESTATICOS = ["casadotita/menuonline"];

const nextConfig: NextConfig = {
  // Antes das rotas dinâmicas ([slug] e [slug]/[...resto]), então ganha do redirecionamento
  // do painel. Com trailingSlash, a página leva a barra; os arquivos (com extensão) não.
  async rewrites() {
    return SITES_ESTATICOS.flatMap((site) => [
      { source: `/${site}/`, destination: `/api/sites/${site}/` },
      { source: `/${site}/:caminho*`, destination: `/api/sites/${site}/:caminho*` },
    ]);
  },
  // Endereço com barra no fim (dnms.fun/cliente/), como era no WordPress. O WordPress
  // mandava /cliente para /cliente/ com redirecionamento permanente, que o navegador
  // guarda; se o Next fizesse o contrário, quem já tinha visitado ficava num loop.
  trailingSlash: true,
  experimental: {
    serverActions: {
      // O envio de imagem do painel vai pela ação de servidor, que aceita 1 MB por
      // padrão. 4 MB é o teto de lib/imagens.ts; a Vercel corta em 4,5 MB.
      bodySizeLimit: "4.2mb",
    },
  },
};

export default nextConfig;
