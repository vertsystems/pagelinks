import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { FUSO } from "@/lib/horario";

/**
 * Trava da tela de entrar (29/11/2026, pedido do Bruno): 5 erros de senha em 30 minutos travam
 * o acesso por 30 minutos. Antes dava para tentar senha sem parar.
 *
 * Conta em duas linhas de BloqueioAcesso: a do aparelho (o IP) e a do e-mail digitado, exista ou
 * não a conta (a tela não pode confirmar quem tem conta). Errar 5 vezes de um aparelho trava esse
 * aparelho; errar 5 vezes com um e-mail, de onde for, trava esse e-mail. Quem já está logado não é
 * afetado: a sessão dura 30 dias e não passa por aqui.
 *
 * A tentativa é contada antes de conferir a senha, numa conta só no banco (contar): com várias
 * tentativas ao mesmo tempo, só as 5 primeiras chegam a conferir a senha. Entrar certo apaga as
 * duas linhas.
 */

export const ERROS_PARA_TRAVAR = 5;
const JANELA = 30 * 60 * 1000;

/** O IP de quem está na tela. Na Vercel, o x-forwarded-for é escrito por ela, não pelo navegador. */
async function ipDoAparelho() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "sem-ip";
}

/** HMAC com o segredo da sessão: o banco não guarda IP nem e-mail, e não dá para adivinhar um pelo outro. */
function chave(tipo: "ip" | "email", valor: string) {
  const segredo = process.env.SESSAO_SEGREDO;
  if (!segredo) throw new Error("SESSAO_SEGREDO não definido: o painel não abre sem ele.");
  return createHmac("sha256", segredo).update(`bloqueio:${tipo}:${valor}`).digest("base64url");
}

export const chaveDoAparelho = async () => chave("ip", await ipDoAparelho());
export const chavesDoAcesso = async (email: string) => [await chaveDoAparelho(), chave("email", email)];

const HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
export const mensagemDaTrava = (ate: Date) =>
  `Muitas tentativas erradas. Por segurança, o acesso fica travado até as ${HORA.format(ate)} (30 minutos).`;

/** Até quando alguma das chaves está travada, ou null. */
export async function travadoAte(chaves: string[]) {
  const linha = await prisma.bloqueioAcesso.findFirst({
    where: { chave: { in: chaves }, travadoAte: { gt: new Date() } },
    orderBy: { travadoAte: "desc" },
    select: { travadoAte: true },
  });
  return linha?.travadoAte ?? null;
}

/**
 * Conta mais uma tentativa na chave, de uma vez no banco. Começa de novo (1) quando a primeira é
 * de mais de 30 minutos atrás ou quando a trava já passou; travada, não conta.
 */
async function contar(chave: string, agora: Date) {
  const janela = new Date(agora.getTime() - JANELA);
  const [linha] = await prisma.$queryRaw<{ erros: number; travadoAte: Date | null }[]>`
    INSERT INTO "BloqueioAcesso" AS b ("chave", "erros", "primeiroErroEm")
    VALUES (${chave}, 1, ${agora})
    ON CONFLICT ("chave") DO UPDATE SET
      "erros" = CASE
        WHEN b."travadoAte" > ${agora} THEN b."erros"
        WHEN b."travadoAte" IS NOT NULL OR b."primeiroErroEm" < ${janela} THEN 1
        ELSE b."erros" + 1 END,
      "primeiroErroEm" = CASE
        WHEN b."travadoAte" > ${agora} THEN b."primeiroErroEm"
        WHEN b."travadoAte" IS NOT NULL OR b."primeiroErroEm" < ${janela} THEN ${agora}
        ELSE b."primeiroErroEm" END,
      "travadoAte" = CASE WHEN b."travadoAte" > ${agora} THEN b."travadoAte" ELSE NULL END
    RETURNING "erros", "travadoAte"`;
  return { chave, erros: Number(linha.erros), travadoAte: linha.travadoAte };
}

type Contagem = Awaited<ReturnType<typeof contar>>;

async function travar(contagens: Contagem[], agora: Date) {
  const ate = new Date(agora.getTime() + JANELA);
  await prisma.bloqueioAcesso.updateMany({
    where: { chave: { in: contagens.map((c) => c.chave) }, OR: [{ travadoAte: null }, { travadoAte: { lte: agora } }] },
    data: { travadoAte: ate },
  });
  return ate;
}

/**
 * Antes de conferir a senha. Devolve `travadoAte` se não pode tentar (já travado, ou passou da
 * 5ª numa rajada); senão, as contagens, para o erroDeSenha.
 */
export async function reservarTentativa(chaves: string[]): Promise<{ travadoAte: Date } | { contagens: Contagem[] }> {
  const agora = new Date();
  const contagens = await Promise.all(chaves.map((c) => contar(c, agora)));
  const travada = contagens.find((c) => c.travadoAte && c.travadoAte > agora)?.travadoAte;
  if (travada) return { travadoAte: travada };
  const passou = contagens.filter((c) => c.erros > ERROS_PARA_TRAVAR);
  if (passou.length) return { travadoAte: await travar(passou, agora) };
  return { contagens };
}

/** Depois da senha errada: trava o que chegou a 5. Devolve até quando, ou quantos erros ainda cabem. */
export async function erroDeSenha(contagens: Contagem[]): Promise<{ travadoAte: Date } | { restam: number }> {
  const chegou = contagens.filter((c) => c.erros >= ERROS_PARA_TRAVAR);
  if (chegou.length) return { travadoAte: await travar(chegou, new Date()) };
  return { restam: ERROS_PARA_TRAVAR - Math.max(...contagens.map((c) => c.erros)) };
}

/** Entrou certo: começa do zero. */
export async function liberar(chaves: string[]) {
  await prisma.bloqueioAcesso.deleteMany({ where: { chave: { in: chaves } } });
}

/** Para o /api/manter-banco/: as linhas sem trava em vigor e sem erro nas últimas 24 horas. */
export async function limparBloqueiosVelhos() {
  const agora = new Date();
  const { count } = await prisma.bloqueioAcesso.deleteMany({
    where: {
      primeiroErroEm: { lt: new Date(agora.getTime() - 24 * 60 * 60 * 1000) },
      OR: [{ travadoAte: null }, { travadoAte: { lt: agora } }],
    },
  });
  return count;
}
