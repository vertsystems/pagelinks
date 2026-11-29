import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { limparProgramacoesVencidas } from "@/lib/programacoes-banco";
import { bearerConfere } from "@/lib/sessao";
import { limparBloqueiosVelhos } from "@/lib/bloqueio";

export const dynamic = "force-dynamic";

/**
 * Mantém o Supabase acordado. No plano Free o projeto pausa depois de 7 dias sem
 * uso, e a página de todo cliente cai junto. A Vercel chama esta rota a cada
 * 5 dias (vercel.json), com uma consulta de verdade ao banco para contar como atividade.
 * Só responde a quem traz o CRON_SECRET, que é o que a Vercel envia no agendamento.
 *
 * Na mesma passada, apaga as fotos e aparências programadas que já acabaram, com as imagens
 * delas (lib/programacoes-banco.ts): a página que não grava outra programação não as limparia.
 * E as travas da tela de entrar sem erro há mais de 24 horas (lib/bloqueio.ts).
 */
export async function GET(request: Request) {
  if (!bearerConfere(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }

  const clientes = await prisma.cliente.count();
  const programacoesApagadas = await limparProgramacoesVencidas().catch((erro) => {
    console.error("Falha ao limpar programações vencidas:", erro);
    return null;
  });
  const bloqueiosApagados = await limparBloqueiosVelhos().catch((erro) => {
    console.error("Falha ao limpar as travas de acesso velhas:", erro);
    return null;
  });
  return NextResponse.json({ ok: true, clientes, programacoesApagadas, bloqueiosApagados, em: new Date().toISOString() });
}
