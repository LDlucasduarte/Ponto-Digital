"use strict";

// ========================================
// 01. MOTOR DE SINCRONIZACAO
// ========================================

const PontoSync = (() => {
  const emAndamento = new Map();

  // ====================================
  // 02. VALIDAR CONFIRMACAO DO SERVIDOR
  // ====================================

  function validarConfirmacao(local, servidor) {
    if (
      !servidor ||
      servidor.id !== local.id ||
      servidor.usuario_id !== local.usuario_id ||
      servidor.tipo !== local.tipo ||
      servidor.origem !== "offline" ||
      Date.parse(servidor.horario) !== Date.parse(local.horario) ||
      !Number.isFinite(Date.parse(servidor.recebido_em))
    ) {
      throw new Error(
        "A confirmação do servidor não corresponde ao ponto local.",
      );
    }
  }

  // ====================================
  // 03. PROCESSAR FILA DE MARCACOES
  // ====================================

  async function processar(idUsuario) {
    let confirmados = 0;
    let erro = null;

    try {
      if (usuario?.id !== idUsuario) {
        throw new Error("A sessão do usuário foi alterada.");
      }

      const pendentes = await PontoOffline.listarPendentes(idUsuario);

      if (!pendentes.length) {
        return {
          confirmados: 0,
          restantes: 0,
          erro: null,
        };
      }

      // Verificar conexao

      if (navigator.onLine === false) {
        throw new Error("Sem conexão com a internet.");
      }

      // Validar autenticacao no servidor

      const autenticacao = exigirSucesso(await db.auth.getUser());

      if (autenticacao.user?.id !== idUsuario || usuario?.id !== idUsuario) {
        throw new Error("Sessão inválida para sincronização.");
      }

      // Enviar pontos em ordem cronologica

      for (const ponto of pendentes) {
        if (usuario?.id !== idUsuario) {
          throw new Error("A sessão foi alterada.");
        }

        if (navigator.onLine === false) {
          throw new Error("Conexão interrompida.");
        }

        // Enviar marcacao original

        const resposta = await db.rpc(
          "sincronizar_ponto_offline_seguro",

          {
            p_usuario_id: idUsuario,

            p_registro_id: ponto.id,

            p_horario: ponto.horario,

            p_tipo: ponto.tipo,
          },
        );

        const registro = registroUnico(exigirSucesso(resposta));

        // Conferir resposta do banco

        validarConfirmacao(ponto, registro);

        if (usuario?.id !== idUsuario) {
          throw new Error("A sessão foi alterada durante o envio.");
        }

        // Atualizar cache e remover
        // pendencia em uma transacao local

        await PontoOffline.confirmarPonto(
          idUsuario,

          ponto.id,

          registro,
        );

        confirmados++;

        invalidarRelatorio();
      }
    } catch (error) {
      console.error("Sincronização interrompida:", error);

      erro = error.message || "Não foi possível sincronizar.";
    }

    // Conferir quantos pontos permanecem
    // armazenados localmente

    const restantes = await PontoOffline.listarPendentes(idUsuario);

    return {
      confirmados,

      restantes: restantes.length,

      erro,
    };
  }

  // ====================================
  // 04. IMPEDIR SINCRONIZACOES SIMULTANEAS
  // ====================================

  function sincronizar(idUsuario) {
    if (emAndamento.has(idUsuario)) {
      return emAndamento.get(idUsuario);
    }

    const tarefa = processar(idUsuario).finally(() => {
      emAndamento.delete(idUsuario);
    });

    emAndamento.set(idUsuario, tarefa);

    return tarefa;
  }

  // ====================================
  // 05. CONSULTAR QUANTIDADE PENDENTE
  // ====================================

  async function quantidadePendente(idUsuario) {
    const registros = await PontoOffline.listarPendentes(idUsuario);

    return registros.length;
  }

  // ====================================
  // 06. FUNCOES PUBLICAS
  // ====================================

  return Object.freeze({
    sincronizar,

    quantidadePendente,
  });
})();
