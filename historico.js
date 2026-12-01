"use strict";

// ========================================
// 01. ESTADO DO HISTORICO
// ========================================

let contaHistorico = null;
let dataHistoricoCarregada = null;
let registrosHistorico = [];
let edicaoHistorico = null;

// ========================================
// 02. SOLICITACOES PENDENTES
// ========================================

function chaveAjuste(idUsuario) {
  return `ponto-ajuste:${idUsuario}`;
}

function lerAjustePendente(idUsuario) {
  const valor = localStorage.getItem(chaveAjuste(idUsuario));

  return valor ? JSON.parse(valor) : null;
}

function guardarAjuste(idUsuario, pendente) {
  const chave = chaveAjuste(idUsuario);
  const valor = JSON.stringify(pendente);

  localStorage.setItem(chave, valor);

  if (localStorage.getItem(chave) !== valor) {
    throw new Error("Não foi possível preservar a solicitação.");
  }
}

function removerAjuste(idUsuario, solicitacaoId) {
  const pendente = lerAjustePendente(idUsuario);

  if (pendente?.args?.p_solicitacao_id === solicitacaoId) {
    localStorage.removeItem(chaveAjuste(idUsuario));
  }
}

function mostrarPendenciaHistorico(pendente) {
  $("history-pending").classList.toggle("hidden", !pendente);

  $("history-add").classList.toggle("hidden", Boolean(pendente));
}

async function consultarAjuste(idUsuario, id) {
  return exigirSucesso(
    await db
      .from("correcoes_ponto")
      .select("*")
      .eq("usuario_id", idUsuario)
      .eq("solicitacao_id", id)
      .maybeSingle(),
  );
}

// ========================================
// 03. FORMULARIO DE EDICAO
// ========================================

function fecharFormularioHistorico() {
  edicaoHistorico = null;

  $("history-form").reset();

  $("history-edit").classList.add("hidden");
}

function abrirFormularioHistorico(acao, registro = null) {
  if (!usuario || ocupado) return;

  if (dataHistoricoCarregada !== $("history-date").value) {
    mensagem(
      "history-message",
      "Consulte a data antes de realizar alterações.",
      "aviso",
    );

    return;
  }

  try {
    if (lerAjustePendente(usuario.id)) {
      mensagem(
        "history-message",
        "Resolva a solicitação pendente primeiro.",
        "aviso",
      );

      return;
    }
  } catch {
    mensagem("history-message", "Armazenamento local indisponível.", "erro");

    return;
  }

  const titulos = {
    inclusao: "Incluir marcação",
    correcao: "Editar marcação",
    anulacao: "Anular marcação",
  };

  edicaoHistorico = {
    acao,
    registro,
    data: dataHistoricoCarregada,
  };

  $("history-title").textContent = titulos[acao];

  $("history-original").textContent = registro
    ? `Marcação atual: ${nomeTipo(registro.tipo)} às ${formatarHorario(registro.horario)}`
    : `Data: ${formatarData(dataHistoricoCarregada)}`;

  $("history-time").value = registro
    ? formatarHorario(registro.horario)
    : "08:00";

  $("history-type").value = registro?.tipo || "entrada";

  $("history-reason").value = "";

  $("history-fields").classList.toggle("hidden", acao === "anulacao");

  $("history-time").required = acao !== "anulacao";

  $("history-save").textContent =
    acao === "anulacao" ? "Confirmar anulação" : "Salvar marcação";

  $("history-edit").classList.remove("hidden");

  $("history-edit").scrollIntoView({
    behavior: "smooth",
    block: "start",
  });
}

// ========================================
// 04. EXIBIR MARCACOES
// ========================================

function exibirHistorico(registros, pendente) {
  const lista = $("history-list");

  lista.replaceChildren();

  if (!registros.length) {
    lista.append(
      elemento("p", "Nenhuma marcação nesta data.", "empty-records"),
    );

    return;
  }

  registros.forEach((registro) => {
    const item = elemento(
      "article",
      "",
      registro.anulado ? "history-item history-cancelled" : "history-item",
    );

    const cabecalho = elemento("div", "", "history-heading");

    const info = elemento("div");

    info.append(
      elemento("p", nomeTipo(registro.tipo), "muted"),

      elemento("p", formatarHorario(registro.horario), "history-time"),
    );

    const corrigido =
      registro.horario !== registro.horario_original ||
      registro.tipo !== registro.tipo_original;

    let rotulo = "Online";
    let classe = "history-tag";

    if (registro.anulado) {
      rotulo = "Anulado";
      classe += " cancelled";
    } else if (corrigido) {
      rotulo = "Corrigido";
      classe += " warning";
    } else if (registro.origem === "manual") {
      rotulo = "Manual";
    } else if (registro.origem === "offline") {
      rotulo = "Offline";
    } else if (registro.origem === "importacao") {
      rotulo = "Importado";
    }

    cabecalho.append(info, elemento("span", rotulo, classe));

    item.append(cabecalho);

    if (corrigido || registro.anulado) {
      item.append(
        elemento(
          "p",
          `Original: ${nomeTipo(registro.tipo_original)} às ${formatarHorario(registro.horario_original)}`,
          "history-details",
        ),
      );
    }

    if (registro.motivo) {
      item.append(
        elemento("p", `Motivo: ${registro.motivo}`, "history-details"),
      );
    }

    // Pontos anulados nao podem ser editados.

    if (!registro.anulado && !pendente) {
      const acoes = elemento("div", "", "history-actions");

      const editar = elemento("button", "Editar", "outline-button");

      editar.type = "button";
      editar.dataset.busy = "";

      editar.addEventListener("click", () => {
        abrirFormularioHistorico("correcao", registro);
      });

      const anular = elemento("button", "Anular", "danger-button");

      anular.type = "button";
      anular.dataset.busy = "";

      anular.addEventListener("click", () => {
        abrirFormularioHistorico("anulacao", registro);
      });

      acoes.append(editar, anular);

      item.append(acoes);
    }

    lista.append(item);
  });
}

// ========================================
// 05. CONFIRMAR ALTERACAO
// ========================================

function confirmarAjuste(resultado, idUsuario, pendente) {
  const args = pendente.args;

  if (
    !resultado ||
    resultado.usuario_id !== idUsuario ||
    resultado.solicitacao_id !== args.p_solicitacao_id ||
    resultado.acao !== args.p_acao ||
    !resultado.registro_id ||
    (args.p_registro_id && resultado.registro_id !== args.p_registro_id)
  ) {
    throw new Error("Confirmação de alteração inválida.");
  }

  let avisoLocal = false;

  try {
    removerAjuste(idUsuario, args.p_solicitacao_id);
  } catch (error) {
    avisoLocal = true;
    console.error(error);
  }

  if (usuario?.id !== idUsuario) return;

  const textos = {
    inclusao: "Marcação incluída com sucesso.",
    correcao: "Marcação corrigida com sucesso.",
    anulacao: "Marcação anulada com sucesso.",
  };

  mensagem(
    "history-message",

    textos[args.p_acao] +
      (avisoLocal
        ? " A limpeza da tentativa local está pendente."
        : " Alteração confirmada no banco."),

    "sucesso",
  );

  // Invalidar relatorio anteriormente consultado.

  $("report-content").classList.add("hidden");

  fecharFormularioHistorico();
}

// ========================================
// 06. CONSULTAR HISTORICO
// ========================================

async function carregarHistorico(preservarMensagem = false) {
  if (!usuario) return;

  const idUsuario = usuario.id;
  const data = $("history-date").value;

  dataHistoricoCarregada = null;
  registrosHistorico = [];

  fecharFormularioHistorico();

  $("history-list").textContent = "Consultando marcações...";

  $("history-add").classList.add("hidden");

  $("history-pending").classList.add("hidden");

  if (!preservarMensagem) {
    mensagem("history-message");
  }

  if (!data || data > dataISO()) {
    $("history-list").textContent = "";

    throw new Error("Selecione uma data válida, não futura.");
  }

  // Verificar alteracoes pendentes.

  let pendente = lerAjustePendente(idUsuario);

  if (pendente) {
    mostrarPendenciaHistorico(true);

    const resultado = await consultarAjuste(
      idUsuario,

      pendente.args.p_solicitacao_id,
    );

    if (usuario?.id !== idUsuario) return;

    if (resultado) {
      confirmarAjuste(resultado, idUsuario, pendente);

      pendente = lerAjustePendente(idUsuario);
    } else {
      mensagem(
        "history-message",
        "Existe uma alteração ainda não confirmada.",
        "aviso",
      );
    }
  }

  // Recuperar os pontos do dia selecionado.

  const dados = exigirSucesso(
    await db.rpc("historico_pontos", {
      p_data: data,
    }),
  );

  if (usuario?.id !== idUsuario || $("history-date").value !== data) return;

  registrosHistorico = dados || [];

  dataHistoricoCarregada = data;

  exibirHistorico(registrosHistorico, pendente);

  mostrarPendenciaHistorico(pendente);
}

// ========================================
// 07. ENVIAR AJUSTE PARA O BANCO
// ========================================

async function enviarAjuste(idUsuario, pendente) {
  if (usuario?.id !== idUsuario) return;

  mostrarPendenciaHistorico(true);

  mensagem("history-message", "Aguardando confirmação do banco...", "aviso");

  try {
    // Verificar se a operacao ja foi processada.

    let resultado = await consultarAjuste(
      idUsuario,

      pendente.args.p_solicitacao_id,
    );

    if (usuario?.id !== idUsuario) return;

    if (!resultado) {
      resultado = registroUnico(
        exigirSucesso(await db.rpc("ajustar_ponto", pendente.args)),
      );
    }

    confirmarAjuste(resultado, idUsuario, pendente);
  } catch (error) {
    console.error(error);

    if (usuario?.id !== idUsuario) return;

    // Rejeicao explicita pelo PostgreSQL.

    if (error.code === "P0001") {
      // Conferir se a solicitacao realmente
      // nao foi processada anteriormente.

      const existente = await consultarAjuste(
        idUsuario,
        pendente.args.p_solicitacao_id,
      );

      if (existente) {
        confirmarAjuste(existente, idUsuario, pendente);
      } else {
        removerAjuste(idUsuario, pendente.args.p_solicitacao_id);

        fecharFormularioHistorico();

        mensagem("history-message", error.message, "aviso");
      }
    } else {
      // Nao perder a solicitacao em caso
      // de falha de conexao.

      fecharFormularioHistorico();

      mostrarPendenciaHistorico(true);

      mensagem(
        "history-message",
        "Alteração não confirmada. Verifique a conexão e use Verificar e reenviar.",
        "aviso",
      );

      return;
    }
  }

  if (usuario?.id === idUsuario) {
    try {
      await carregarHistorico(true);
    } catch (error) {
      console.error(error);

      $("history-list").textContent =
        "Não foi possível atualizar a lista. Consulte novamente.";
    }

    $("history-message").scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }
}

// ========================================
// 08. BLOQUEIO ENTRE ABAS
// ========================================

async function bloquearAjuste(idUsuario, tarefa) {
  if (navigator.locks?.request) {
    return navigator.locks.request(
      `ponto-digital:${idUsuario}`,

      { ifAvailable: true },

      async (lock) => {
        if (!lock) {
          throw new Error("Outra aba está realizando uma operação.");
        }

        return tarefa();
      },
    );
  }

  // O PostgreSQL continua protegendo
  // operacoes simultaneas do usuario.

  return tarefa();
}

// ========================================
// 09. SALVAR INCLUSAO, CORRECAO OU ANULACAO
// ========================================

$("history-form").addEventListener("submit", (event) => {
  event.preventDefault();

  void executar(async () => {
    if (!usuario || !edicaoHistorico) return;

    if (!navigator.onLine) {
      throw new Error("Conecte-se à internet para realizar a alteração.");
    }

    const idUsuario = usuario.id;

    await bloquearAjuste(idUsuario, async () => {
      if (usuario?.id !== idUsuario) return;

      if (lerAjustePendente(idUsuario)) {
        throw new Error("Existe uma solicitação pendente.");
      }

      const { acao, registro, data } = edicaoHistorico;

      if (data !== dataHistoricoCarregada || data !== $("history-date").value) {
        throw new Error("Consulte novamente a data.");
      }

      const motivo = $("history-reason").value.trim();

      if (!motivo) {
        throw new Error("Informe o motivo da alteração.");
      }

      if (
        acao === "anulacao" &&
        !window.confirm(
          "Deseja anular esta marcação? O registro original será preservado.",
        )
      )
        return;

      let hora = $("history-time").value;

      if (acao !== "anulacao" && !hora) {
        throw new Error("Informe o horário da marcação.");
      }

      if (hora.length === 5) {
        hora += ":00";
      }

      const pendente = {
        dataExibicao: data,

        args: {
          p_solicitacao_id: crypto.randomUUID(),

          p_acao: acao,

          p_registro_id: registro?.id || null,

          p_data: acao === "anulacao" ? null : data,

          p_hora: acao === "anulacao" ? null : hora,

          p_tipo: acao === "anulacao" ? null : $("history-type").value,

          p_motivo: motivo,

          p_versao: registro?.versao ?? null,
        },
      };

      guardarAjuste(idUsuario, pendente);

      await enviarAjuste(idUsuario, pendente);
    });
  }, "history-message");
});

// ========================================
// 10. RECUPERAR TENTATIVA PENDENTE
// ========================================

$("history-retry").addEventListener("click", () => {
  void executar(async () => {
    if (!usuario) return;

    const idUsuario = usuario.id;

    await bloquearAjuste(idUsuario, async () => {
      const pendente = lerAjustePendente(idUsuario);

      if (!pendente) {
        await carregarHistorico();

        return;
      }

      if (!navigator.onLine) {
        throw new Error("Conexão indisponível.");
      }

      $("history-date").value = pendente.dataExibicao;

      await enviarAjuste(idUsuario, pendente);
    });
  }, "history-message");
});

// ========================================
// 11. EVENTOS DA INTERFACE
// ========================================

$("history-add").addEventListener("click", () => {
  abrirFormularioHistorico("inclusao");
});

$("history-cancel").addEventListener("click", fecharFormularioHistorico);

$("history-load").addEventListener("click", () => {
  void executar(() => carregarHistorico(), "history-message");
});

$("history-date").addEventListener("change", () => {
  void executar(() => carregarHistorico(), "history-message");
});

// ========================================
// 12. ABRIR A ABA HISTORICO
// ========================================

document
  .querySelector('[data-tab="historico"]')
  .addEventListener("click", () => {
    if (!usuario || ocupado) return;

    if (contaHistorico !== usuario.id) {
      contaHistorico = usuario.id;

      $("history-date").value = dataISO();
    }

    $("history-date").max = dataISO();

    void executar(() => carregarHistorico(), "history-message");
  });

// ========================================
// 13. IDENTIFICACAO NOS RELATORIOS
// ========================================

function textoMarcacaoRelatorio(ponto, curto = false) {
  const tipo = curto
    ? ponto.tipo === "entrada"
      ? "E"
      : "S"
    : nomeTipo(ponto.tipo);

  const identificadores = [];

  if (ponto.origem === "manual") {
    identificadores.push("Manual");
  }

  if (ponto.origem === "offline") {
    identificadores.push("Offline");
  }

  if (ponto.origem === "importacao") {
    identificadores.push("Importado");
  }

  if (ponto.ajuste === "correcao") {
    identificadores.push("Corrigido");
  }

  const complemento = identificadores.length
    ? ` [${identificadores.join(", ")}]`
    : "";

  return `${tipo} ${formatarHorario(ponto.horario)}${complemento}`;
}
