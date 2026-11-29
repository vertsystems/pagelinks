import type { NextConfig } from "next";

// O cardápio online da Casa do Tita é um site estático à parte (projeto `casadotita-menuonline`
// da Vercel, gerado na pasta do cliente). O dnms.fun só mostra esse site no próprio endereço,
// sem trocar o link na barra do navegador: o conteúdo do cliente não entra neste repositório.
const CARDAPIO_CASADOTITA = "https://casadotita-menuonline.vercel.app";

const nextConfig: NextConfig = {
  // Antes das rotas dinâmicas ([slug] e [slug]/[...resto]), então ganha do redirecionamento
  // do painel. Com trailingSlash, a página leva a barra; os arquivos (com extensão) não.
  async rewrites() {
    return [
      { source: "/casadotita/menuonline/", destination: `${CARDAPIO_CASADOTITA}/` },
      { source: "/casadotita/menuonline/:caminho*", destination: `${CARDAPIO_CASADOTITA}/:caminho*` },
    ];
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
