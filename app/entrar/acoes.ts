"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { conferirSenha, fingirConferencia } from "@/lib/senha";
import { abrirSessao, fecharSessao } from "@/lib/acesso";
import { chavesDoAcesso, erroDeSenha, liberar, mensagemDaTrava, reservarTentativa } from "@/lib/bloqueio";

/** travadoAte (ISO): a tela trava os campos até essa hora (FormEntrar). */
export type EstadoEntrar = { erro?: string; email?: string; travadoAte?: string };

const travado = (ate: Date, email: string): EstadoEntrar => ({ erro: mensagemDaTrava(ate), email, travadoAte: ate.toISOString() });

export async function entrar(_anterior: EstadoEntrar, dados: FormData): Promise<EstadoEntrar> {
  const email = String(dados.get("email") ?? "").trim().toLowerCase();
  const senha = String(dados.get("senha") ?? "");
  const destino = String(dados.get("destino") ?? "");

  // 5 erros em 30 minutos travam o aparelho ou o e-mail por 30 minutos (lib/bloqueio.ts).
  // A tentativa conta antes de a senha ser conferida.
  const chaves = await chavesDoAcesso(email);
  const reserva = await reservarTentativa(chaves);
  if ("travadoAte" in reserva) return travado(reserva.travadoAte, email);

  const usuario = await prisma.usuario.findUnique({ where: { email } });

  // Mesma mensagem e o mesmo tempo para e-mail inexistente e senha errada: o formulário não
  // confirma quem tem conta. Só admin entra enquanto o acesso do cliente não for liberado.
  const pode = usuario && usuario.ativo && usuario.papel === "admin" && usuario.senhaHash;
  const confere = pode ? await conferirSenha(senha, usuario.senhaHash!) : await fingirConferencia(senha);
  if (!usuario || !pode || !confere) {
    const depois = await erroDeSenha(reserva.contagens);
    if ("travadoAte" in depois) return travado(depois.travadoAte, email);
    const aviso =
      depois.restam <= 2 ? ` Mais ${depois.restam === 1 ? "1 erro" : `${depois.restam} erros`} e o acesso trava por 30 minutos.` : "";
    return { erro: `E-mail ou senha incorretos.${aviso}`, email };
  }

  await liberar(chaves);
  await prisma.usuario.update({ where: { id: usuario.id }, data: { ultimoAcessoEm: new Date() } });
  await abrirSessao(usuario.id);
  redirect(destino.startsWith("/gestao") ? destino : "/gestao");
}

export async function sair() {
  await fecharSessao();
  redirect("/entrar");
}
