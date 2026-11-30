/**
 * Cria (ou acerta) os buckets do Supabase Storage. Rodar uma vez, e de novo se a regra mudar:
 *
 *   npm run storage:preparar
 *
 * "imagens": leitura pública (a página do cliente mostra as imagens sem login), só WebP,
 * até 5 MB por arquivo. Escrita só com a chave secreta, que fica no servidor.
 *
 * "sites": privado. Os sites estáticos de cliente (lib/sites.ts) só saem pela rota
 * app/api/sites/, no endereço do dnms.fun; sem a chave secreta ninguém lê direto.
 */
import "dotenv/config";
import { BUCKET_SITES, TIPOS_SITE } from "../lib/sites";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const chave = process.env.SUPABASE_SECRET_KEY;
const BUCKETS = [
  { id: "imagens", resumo: "público · só WebP · até 5 MB", config: { public: true, file_size_limit: 5 * 1024 * 1024, allowed_mime_types: ["image/webp"] } },
  {
    id: BUCKET_SITES,
    resumo: "privado · tipos de site estático · até 5 MB",
    config: {
      public: false,
      file_size_limit: 5 * 1024 * 1024,
      allowed_mime_types: [...new Set(Object.values(TIPOS_SITE).map((t) => t.split(";")[0]))],
    },
  },
];

async function main() {
  if (!url || !chave) throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SECRET_KEY no .env.");
  const cabecalhos = { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" };

  for (const { id, resumo, config } of BUCKETS) {
    const existe = await fetch(`${url}/storage/v1/bucket/${id}`, { headers: cabecalhos });
    const resposta = existe.ok
      ? await fetch(`${url}/storage/v1/bucket/${id}`, { method: "PUT", headers: cabecalhos, body: JSON.stringify(config) })
      : await fetch(`${url}/storage/v1/bucket`, { method: "POST", headers: cabecalhos, body: JSON.stringify({ id, name: id, ...config }) });

    if (!resposta.ok) throw new Error(`Storage respondeu ${resposta.status} para "${id}": ${await resposta.text()}`);
    console.log(`ok · bucket "${id}" ${existe.ok ? "atualizado" : "criado"} · ${resumo}`);
  }
}

main().catch((erro) => {
  console.error(erro.message);
  process.exitCode = 1;
});
