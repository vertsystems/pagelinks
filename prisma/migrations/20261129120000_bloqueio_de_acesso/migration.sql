-- Trava da tela de entrar (29/11/2026): 5 erros de senha em 30 minutos travam o aparelho ou o
-- e-mail por 30 minutos (lib/bloqueio.ts). Só cria a tabela: nada do que existe muda.

-- CreateTable
CREATE TABLE "BloqueioAcesso" (
    "chave" TEXT NOT NULL,
    "erros" INTEGER NOT NULL DEFAULT 0,
    "primeiroErroEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "travadoAte" TIMESTAMP(3),

    CONSTRAINT "BloqueioAcesso_pkey" PRIMARY KEY ("chave")
);


-- Down: desfazer à mão, o Prisma não roda esta parte
-- DROP TABLE "BloqueioAcesso";
