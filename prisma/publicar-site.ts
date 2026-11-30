/**
 * Sobe um site estático de cliente para o bucket "sites" (lib/sites.ts), de onde o dnms.fun entrega:
 *
 *   npm run --silent site:publicar -- <pasta do site> <cliente>/<site>
 *   ex.: npm run --silent site:publicar -- "…/Cardapio Online/site" casadotita/menuonline
 *
 * Quem chama, no dia a dia, é o publicar.sh da pasta do cliente. Sobe primeiro os arquivos e por
 * último os .html, para a página nova nunca apontar para um arquivo que ainda não chegou; depois
 * apaga do bucket o que não existe mais na pasta. Não precisa de deploy do PageLinks.
 */
import "dotenv/config";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { BUCKET_SITES, PEDACO_VALIDO, tipoDoArquivo } from "../lib/sites";

const IGNORAR = new Set(["vercel.json"]);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const chave = process.env.SUPABASE_SECRET_KEY;
const cabecalhos = { apikey: chave ?? "", Authorization: `Bearer ${chave}` };

function arquivosDa(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    if (nome.startsWith(".") || IGNORAR.has(nome)) return [];
    const completo = join(pasta, nome);
    return statSync(completo).isDirectory() ? arquivosDa(completo) : [completo];
  });
}

/** Tudo o que o bucket tem debaixo do prefixo (a listagem do Storage é uma pasta por vez). */
async function noBucket(prefixo: string): Promise<string[]> {
  const resposta = await fetch(`${url}/storage/v1/object/list/${BUCKET_SITES}`, {
    method: "POST",
    headers: { ...cabecalhos, "Content-Type": "application/json" },
    body: JSON.stringify({ prefix: prefixo, limit: 1000, offset: 0 }),
  });
  if (!resposta.ok) throw new Error(`Storage não listou ${prefixo} (${resposta.status}): ${await resposta.text()}`);
  const itens = (await resposta.json()) as { name: string; id: string | null }[];
  const listas = await Promise.all(
    itens.map((i) => (i.id === null ? noBucket(`${prefixo}/${i.name}`) : Promise.resolve([`${prefixo}/${i.name}`]))),
  );
  return listas.flat();
}

async function subir(chaveArquivo: string, conteudo: Buffer, tipo: string) {
  const resposta = await fetch(`${url}/storage/v1/object/${BUCKET_SITES}/${chaveArquivo}`, {
    method: "POST",
    headers: { ...cabecalhos, "Content-Type": tipo, "x-upsert": "true" },
    body: new Uint8Array(conteudo),
  });
  if (!resposta.ok) throw new Error(`Storage recusou ${chaveArquivo} (${resposta.status}): ${await resposta.text()}`);
}

async function main() {
  const [pasta, destino] = process.argv.slice(2);
  if (!pasta || !destino) throw new Error("Uso: npm run --silent site:publicar -- <pasta do site> <cliente>/<site>");
  if (!url || !chave) throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SECRET_KEY no .env do PageLinks.");
  const prefixo = destino.replace(/^\/+|\/+$/g, "");
  if (prefixo.split("/").length < 2 || !prefixo.split("/").every((p) => PEDACO_VALIDO.test(p))) {
    throw new Error(`Destino inválido: "${destino}". Use <cliente>/<site>, ex.: casadotita/menuonline`);
  }

  const locais = arquivosDa(pasta).map((completo) => {
    const nome = relative(pasta, completo).split(sep).join("/");
    const tipo = tipoDoArquivo(nome);
    if (!tipo || !nome.split("/").every((p) => PEDACO_VALIDO.test(p))) throw new Error(`Arquivo que o site não aceita: ${nome}`);
    return { chave: `${prefixo}/${nome}`, completo, tipo };
  });
  if (!locais.some((a) => a.chave === `${prefixo}/index.html`)) throw new Error(`Não achei o index.html em ${pasta}`);

  const paginas = locais.filter((a) => a.tipo.startsWith("text/html"));
  const resto = locais.filter((a) => !a.tipo.startsWith("text/html"));
  for (const grupo of [resto, paginas]) {
    for (let i = 0; i < grupo.length; i += 8) {
      await Promise.all(grupo.slice(i, i + 8).map((a) => subir(a.chave, readFileSync(a.completo), a.tipo)));
    }
  }

  const naPasta = new Set(locais.map((a) => a.chave));
  const sobras = (await noBucket(prefixo)).filter((c) => !naPasta.has(c));
  if (sobras.length) {
    const resposta = await fetch(`${url}/storage/v1/object/${BUCKET_SITES}`, {
      method: "DELETE",
      headers: { ...cabecalhos, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: sobras }),
    });
    if (!resposta.ok) console.error(`Storage não apagou ${sobras.length} arquivo(s) velho(s) (${resposta.status})`);
  }

  console.log(`ok · ${locais.length} arquivos em ${BUCKET_SITES}/${prefixo}/ · ${sobras.length} velho(s) apagado(s)`);
}

main().catch((erro) => {
  console.error(erro.message);
  process.exitCode = 1;
});
