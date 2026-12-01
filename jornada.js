"use strict";

// ========================================
// 01. CONFIGURACOES
// ========================================

let contaJornada = null;
let edicaoJornada = null;

const tiposExcecao = {
  feriado: "Feriado",
  ferias: "Férias",
  folga: "Folga",
  abono: "Abono de horas",
  falta: "Falta",
  outro: "Outro",
};

const tiposGerenciaveis = ["feriado", "ferias", "folga", "abono"];

// ========================================
// 02. CONTROLE DO FORMULARIO
// ========================================

function atualizarCamposJornada() {
  const abono = $("jornada-tipo").value === "abono";

  const individual = abono || Boolean(edicaoJornada);

  $("jornada-abono-group").classList.toggle("hidden", !abono);

  $("jornada-fim-group").classList.toggle("hidden", individual);

  $("jornada-fim").required = !individual;

  $("jornada-horas").required = abono;

  $("jornada-minutos").required = abono;

  $("jornada-inicio").readOnly = Boolean(edicaoJornada);

  $("jornada-fim").min = $("jornada-inicio").value;

  if (individual || $("jornada-fim").value < $("jornada-inicio").value) {
    $("jornada-fim").value = $("jornada-inicio").value;
  }
}

function limparFormularioJornada() {
  edicaoJornada = null;

  $("jornada-form").reset();

  $("jornada-tipo").value = "feriado";

  $("jornada-inicio").value = dataISO();

  $("jornada-fim").value = dataISO();

  $("jornada-horas").value = "0";

  $("jornada-minutos").value = "0";

  $("jornada-edit-title").textContent = "Nova exceção";

  $("jornada-save").textContent = "Salvar exceção";

  $("jornada-cancel").classList.add("hidden");

  atualizarCamposJornada();
}

$("jornada-tipo").addEventListener("change", atualizarCamposJornada);

$("jornada-inicio").addEventListener("change", atualizarCamposJornada);

$("jornada-cancel").addEventListener("click", () => {
  limparFormularioJornada();

  mensagem("jornada-message");
});

// ========================================
// 03. CONSULTAR JORNADA ORIGINAL
// ========================================

async function consultarJornadaOriginal(data) {
  if (!usuario) return null;

  const diaSemana = new Date(`${data}T12:00:00Z`).getUTCDay() || 7;

  const dados = exigirSucesso(
    await db
      .from("jornadas")
      .select("minutos_previstos")
      .eq("usuario_id", usuario.id)
      .eq("dia_semana", diaSemana)
      .lte("vigencia_inicio", data)
      .order("vigencia_inicio", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );

  return dados?.minutos_previstos ?? null;
}

// ========================================
// 04. PREPARAR EDICAO
// ========================================

async function editarExcecao(registro) {
  if (!usuario) return;

  const idUsuario = usuario.id;

  let abono = 0;

  if (registro.tipo === "abono") {
    const previsto = await consultarJornadaOriginal(registro.data_referencia);

    if (usuario?.id !== idUsuario) return;

    if (previsto === null || previsto < registro.minutos_previstos) {
      throw new Error(
        "Não foi possível recuperar a jornada original deste abono.",
      );
    }

    abono = previsto - registro.minutos_previstos;
  }

  edicaoJornada = registro;

  $("jornada-tipo").value = registro.tipo;

  $("jornada-inicio").value = registro.data_referencia;

  $("jornada-fim").value = registro.data_referencia;

  $("jornada-observacao").value = registro.observacao || "";

  $("jornada-horas").value = Math.floor(abono / 60);

  $("jornada-minutos").value = abono % 60;

  $("jornada-edit-title").textContent = `Editando exceção de ${formatarData(
    registro.data_referencia,
  )}`;

  $("jornada-save").textContent = "Salvar alterações";

  $("jornada-cancel").classList.remove("hidden");

  atualizarCamposJornada();

  mensagem("jornada-message");

  $("jornada-card").scrollIntoView({
    behavior: "smooth",
    block: "start",
  });
}

// ========================================
// 05. EXIBIR EXCECOES
// ========================================

function exibirExcecoes(registros) {
  const lista = $("jornada-list");

  lista.replaceChildren();

  if (!registros.length) {
    lista.append(
      elemento("p", "Nenhuma exceção cadastrada neste ano.", "empty-records"),
    );

    return;
  }

  registros.forEach((registro) => {
    const item = elemento("article", "", "jornada-item");

    const cabecalho = elemento("div", "", "jornada-heading");

    cabecalho.append(
      elemento(
        "span",
        tiposExcecao[registro.tipo] || registro.tipo,
        "jornada-tipo",
      ),

      elemento(
        "span",
        formatarMinutos(registro.minutos_previstos),
        "jornada-previsto",
      ),
    );

    item.append(cabecalho);

    item.append(
      elemento("p", formatarData(registro.data_referencia), "muted"),

      elemento("p", "Carga horária prevista após o ajuste", "muted"),
    );

    if (registro.observacao) {
      item.append(elemento("p", registro.observacao, "jornada-observacao"));
    }

    // Apenas os tipos gerenciados pelo
    // aplicativo podem ser alterados aqui.

    if (tiposGerenciaveis.includes(registro.tipo)) {
      const acoes = elemento("div", "", "history-actions");

      const editar = elemento("button", "Editar", "outline-button");

      editar.type = "button";
      editar.dataset.busy = "";

      editar.addEventListener("click", () => {
        void executar(() => editarExcecao(registro), "jornada-list-message");
      });

      const remover = elemento("button", "Remover", "danger-button");

      remover.type = "button";
      remover.dataset.busy = "";

      remover.addEventListener("click", () => {
        void executar(() => removerExcecao(registro), "jornada-list-message");
      });

      acoes.append(editar, remover);

      item.append(acoes);
    }

    lista.append(item);
  });
}

// ========================================
// 06. CARREGAR EXCECOES DO BANCO
// ========================================

async function carregarExcecoes() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  // Reiniciar campos ao trocar de conta.

  if (contaJornada !== idUsuario) {
    contaJornada = idUsuario;

    limparFormularioJornada();

    mensagem("jornada-message");

    $("jornada-ano").value = dataISO().slice(0, 4);
  }

  const ano = Number($("jornada-ano").value);

  if (!Number.isInteger(ano) || ano < 1900 || ano > 9999) {
    throw new Error("Informe um ano válido.");
  }

  $("jornada-list").textContent = "Consultando exceções...";

  mensagem("jornada-list-message");

  try {
    const dados = exigirSucesso(
      await db
        .from("excecoes_jornada")
        .select("*")
        .eq("usuario_id", idUsuario)
        .gte("data_referencia", `${ano}-01-01`)
        .lte("data_referencia", `${ano}-12-31`)
        .order("data_referencia", { ascending: true }),
    );

    if (usuario?.id !== idUsuario) return;

    exibirExcecoes(dados || []);

    mensagem(
      "jornada-list-message",
      `${dados?.length || 0} exceção(ões) cadastrada(s).`,
    );
  } catch (error) {
    if (usuario?.id === idUsuario) {
      $("jornada-list").textContent = "Não foi possível consultar as exceções.";
    }

    throw error;
  }
}

// ========================================
// 07. SALVAR EXCECAO
// ========================================

async function salvarExcecao() {
  if (!usuario) return;

  if (!navigator.onLine) {
    throw new Error("Conecte-se à internet para salvar.");
  }

  const idUsuario = usuario.id;

  const tipo = $("jornada-tipo").value;

  const inicio = $("jornada-inicio").value;

  const fim =
    tipo === "abono" || edicaoJornada ? inicio : $("jornada-fim").value;

  const observacao = $("jornada-observacao").value.trim();

  if (!tiposGerenciaveis.includes(tipo) || !inicio || !fim || inicio > fim) {
    throw new Error("Informe um período válido.");
  }

  const dias = (Date.parse(fim) - Date.parse(inicio)) / 86400000 + 1;

  if (dias > 366) {
    throw new Error("O período máximo é de 366 dias.");
  }

  let minutosAbono = null;

  if (tipo === "abono") {
    const horas = Number($("jornada-horas").value);

    const minutos = Number($("jornada-minutos").value);

    if (
      !Number.isInteger(horas) ||
      !Number.isInteger(minutos) ||
      horas < 0 ||
      horas > 24 ||
      minutos < 0 ||
      minutos > 59
    ) {
      throw new Error("Informe horas e minutos válidos.");
    }

    minutosAbono = horas * 60 + minutos;

    if (minutosAbono <= 0) {
      throw new Error("Informe a quantidade de horas abonadas.");
    }
  }

  const editando = Boolean(edicaoJornada);

  const confirmar = editando
    ? "Deseja salvar esta alteração?"
    : `Deseja cadastrar ${dias} dia(s) de ${tiposExcecao[tipo]}?`;

  if (!window.confirm(confirmar)) return;

  mensagem("jornada-message", "Salvando no banco...", "aviso");

  let dados;

  try {
    dados = exigirSucesso(
      await db.rpc("salvar_excecoes_jornada", {
        p_inicio: inicio,

        p_fim: fim,

        p_tipo: tipo,

        p_minutos_abono: minutosAbono,

        p_observacao: observacao,

        p_id: edicaoJornada?.id || null,

        p_versao: edicaoJornada?.atualizado_em || null,
      }),
    );
  } catch (error) {
    throw new Error(
      (error.message || "Falha no salvamento.") +
        " Consulte as exceções antes de tentar novamente.",
    );
  }

  if (usuario?.id !== idUsuario) return;

  if (
    !Array.isArray(dados) ||
    dados.length !== dias ||
    new Set(dados.map((d) => d.data_referencia)).size !== dias ||
    dados.some(
      (d) =>
        d.usuario_id !== idUsuario ||
        d.tipo !== tipo ||
        d.data_referencia < inicio ||
        d.data_referencia > fim ||
        d.observacao !== observacao,
    )
  ) {
    throw new Error(
      "Salvamento não confirmado. Consulte o período antes de repetir.",
    );
  }

  invalidarRelatorio();

  await atualizarPendenciasJornada();

  if (usuario?.id !== idUsuario) return;

  limparFormularioJornada();

  $("jornada-ano").value = inicio.slice(0, 4);

  mensagem(
    "jornada-message",
    editando
      ? "Exceção atualizada com sucesso."
      : "Exceção cadastrada com sucesso.",
    "sucesso",
  );

  try {
    await carregarExcecoes();
  } catch (error) {
    console.error(error);

    mensagem(
      "jornada-list-message",
      "Salvamento confirmado. Atualize a lista para visualizar.",
      "aviso",
    );
  }
}

// ========================================
// 08. REMOVER EXCECAO
// ========================================

async function removerExcecao(registro) {
  if (!usuario) return;

  const idUsuario = usuario.id;

  if (!navigator.onLine) {
    throw new Error("Conecte-se à internet para remover.");
  }

  if (
    !window.confirm(
      `Remover a exceção de ${formatarData(
        registro.data_referencia,
      )}? A jornada habitual será restabelecida.`,
    )
  )
    return;

  let resultado;

  try {
    resultado = registroUnico(
      exigirSucesso(
        await db.rpc("remover_excecao_jornada", {
          p_id: registro.id,

          p_versao: registro.atualizado_em,
        }),
      ),
    );
  } catch (error) {
    throw new Error(
      (error.message || "Falha na remoção.") +
        " Consulte a lista antes de tentar novamente.",
    );
  }

  if (usuario?.id !== idUsuario) return;

  if (
    !resultado ||
    resultado.id !== registro.id ||
    resultado.usuario_id !== idUsuario
  ) {
    throw new Error("Remoção não confirmada. Consulte novamente.");
  }

  if (edicaoJornada?.id === registro.id) {
    limparFormularioJornada();
  }

  invalidarRelatorio();

  await atualizarPendenciasJornada();

  if (usuario?.id !== idUsuario) return;

  try {
    await carregarExcecoes();

    mensagem(
      "jornada-list-message",
      "Exceção removida com sucesso.",
      "sucesso",
    );
  } catch (error) {
    console.error(error);

    mensagem(
      "jornada-list-message",
      "Remoção confirmada. Atualize a lista.",
      "aviso",
    );
  }
}

// ========================================
// 09. EVENTOS
// ========================================

$("jornada-form").addEventListener("submit", (event) => {
  event.preventDefault();

  void executar(salvarExcecao, "jornada-message");
});

$("jornada-refresh").addEventListener("click", () => {
  void executar(carregarExcecoes, "jornada-list-message");
});

// ========================================
// 10. INTEGRACAO COM RELATORIOS
// ========================================

function rotuloDiaRelatorio(dia) {
  const status = statusDia[dia.status] || dia.status;

  if (!dia.excecao) return status;

  const tipo = tiposExcecao[dia.excecao.tipo] || dia.excecao.tipo;

  return `${tipo} — ${status}`;
}

function textoAnotacaoRelatorio(dia) {
  const textos = [];

  if (dia.anotacao?.trim()) {
    textos.push(dia.anotacao);
  }

  if (dia.excecao?.observacao?.trim()) {
    const tipo = tiposExcecao[dia.excecao.tipo] || dia.excecao.tipo;

    textos.push(`${tipo}: ${dia.excecao.observacao}`);
  }

  return textos.join("\n\n");
}

// ========================================
// 11. CENTRAL DE JORNADA
// ========================================

function selecionarPainelJornada(nome) {
  document.querySelectorAll(".jornada-painel").forEach((painel) => {
    painel.classList.toggle("hidden", painel.id !== `jornada-painel-${nome}`);
  });

  document.querySelectorAll("[data-jornada-painel]").forEach((botao) => {
    const ativo = botao.dataset.jornadaPainel === nome;

    botao.classList.toggle("active", ativo);

    botao.setAttribute("aria-pressed", String(ativo));
  });
}

function prepararPeriodoPendencias() {
  const hoje = dataISO();

  $("pendencias-inicio").max = hoje;
  $("pendencias-fim").max = hoje;

  if (!$("pendencias-inicio").value) {
    $("pendencias-inicio").value = hoje.slice(0, 7) + "-01";
  }

  if (!$("pendencias-fim").value) {
    $("pendencias-fim").value = hoje;
  }
}

function limparCentralJornada() {
  $("pendencias-inicio").value = "";
  $("pendencias-fim").value = "";

  $("pendencias-list").replaceChildren();

  $("jornada-pendentes-total").textContent = "--";

  mensagem("pendencias-message");

  selecionarPainelJornada("pendencias");
}

// ========================================
// 12. CLASSIFICAR PENDENCIAS
// ========================================

function identificarPendencias(resumo) {
  const hoje = dataISO();

  return resumo.filter((dia) => {
    // Nao avaliar dias atuais ou futuros.

    if (dia.dia >= hoje) return false;

    // Dias com problemas de marcacao.

    if (["incompleto", "inconsistente", "sem_registro"].includes(dia.status)) {
      return true;
    }

    // Dias concluidos com deficit.

    return (
      dia.status === "concluido" &&
      dia.saldo_minutos != null &&
      dia.saldo_minutos < 0
    );
  });
}

function descricaoPendencia(dia) {
  const descricoes = {
    incompleto: "Marcações incompletas",

    inconsistente: "Sequência de marcações inconsistente",

    sem_registro: "Nenhuma marcação registrada",
  };

  return descricoes[dia.status] || "Jornada parcialmente cumprida";
}

// ========================================
// 13. DIRECIONAR PARA O HISTORICO
// ========================================

async function corrigirPontosDaJornada(data) {
  if (!usuario) return;

  contaHistorico = usuario.id;

  $("history-date").value = data;
  $("history-date").max = dataISO();

  abrirAba("historico");

  await carregarHistorico();
}

// ========================================
// 14. DIRECIONAR PARA JUSTIFICATIVA
// ========================================

async function justificarDiaJornada(dia, excecao) {
  if (!usuario) return;

  if (excecao && !tiposGerenciaveis.includes(excecao.tipo)) {
    throw new Error("Esta exceção não pode ser editada pelo aplicativo.");
  }

  selecionarPainelJornada("cadastro");

  limparFormularioJornada();

  mensagem("jornada-message");

  if (excecao) {
    // Editar excecao ja existente.

    await editarExcecao(excecao);

    return;
  }

  // Preparar novo cadastro na data
  // selecionada, sem salvar automaticamente.

  $("jornada-inicio").value = dia.dia;
  $("jornada-fim").value = dia.dia;

  $("jornada-tipo").value = "abono";

  $("jornada-horas").value = "0";
  $("jornada-minutos").value = "0";

  $("jornada-observacao").value = "";

  atualizarCamposJornada();

  mensagem(
    "jornada-message",

    "Selecione o tipo de justificativa e informe os dados autorizados para esta data.",

    "aviso",
  );
  selecionarPainelJornada("cadastro");
  $("jornada-card").scrollIntoView({
    behavior: "smooth",
    block: "start",
  });
}

// ========================================
// 15. EXIBIR PENDENCIAS
// ========================================

function exibirPendencias(pendencias, excecoes) {
  const lista = $("pendencias-list");

  lista.replaceChildren();

  $("jornada-pendentes-total").textContent = String(pendencias.length);

  const excecoesPorDia = new Map(excecoes.map((e) => [e.data_referencia, e]));

  if (!pendencias.length) {
    lista.append(
      elemento(
        "p",
        "Nenhuma pendência de marcação ou saldo negativo no período.",
        "empty-records",
      ),
    );

    return;
  }

  const ordenadas = [...pendencias].sort((a, b) => b.dia.localeCompare(a.dia));

  for (const dia of ordenadas) {
    const excecao = excecoesPorDia.get(dia.dia) || null;

    const item = elemento("article", "", "pendencia-item");

    const cabecalho = elemento("div", "", "pendencia-heading");

    const negativo = dia.status === "concluido" && dia.saldo_minutos < 0;

    cabecalho.append(
      elemento("strong", formatarData(dia.dia)),

      elemento(
        "strong",

        negativo ? formatarMinutos(dia.saldo_minutos, true) : "Pendente",

        negativo ? "pendencia-status negative" : "pendencia-status",
      ),
    );

    item.append(
      cabecalho,

      elemento("p", descricaoPendencia(dia), "muted"),
    );

    const detalhes = elemento("div", "", "pendencia-details");

    for (const [rotulo, valor] of [
      ["Horas previstas", dia.minutos_previstos],

      ["Horas trabalhadas", dia.minutos_trabalhados],
    ]) {
      const coluna = elemento("div");

      coluna.append(
        elemento("span", rotulo, "muted"),

        elemento("strong", formatarMinutos(valor)),
      );

      detalhes.append(coluna);
    }

    item.append(detalhes);

    if (excecao) {
      const tipo = tiposExcecao[excecao.tipo] || excecao.tipo;

      item.append(
        elemento(
          "p",

          `Exceção existente: ${tipo}`,

          "muted",
        ),
      );
    }

    const acoes = elemento("div", "", "pendencia-actions");

    // Todos os problemas podem ser
    // revisados no Historico.

    const corrigir = elemento(
      "button",

      "Revisar pontos",

      "outline-button",
    );

    corrigir.type = "button";
    corrigir.dataset.busy = "";

    corrigir.addEventListener("click", () => {
      void executar(
        () => corrigirPontosDaJornada(dia.dia),

        "history-message",
      );
    });

    acoes.append(corrigir);

    // Justificativas nao corrigem sequencias
    // incompletas ou inconsistentes.

    const podeJustificar =
      (negativo || dia.status === "sem_registro") &&
      (!excecao || tiposGerenciaveis.includes(excecao.tipo));

    if (podeJustificar) {
      const justificar = elemento(
        "button",

        excecao ? "Editar justificativa" : "Justificar jornada",
      );

      justificar.type = "button";
      justificar.dataset.busy = "";

      justificar.addEventListener("click", () => {
        void executar(
          () => justificarDiaJornada(dia, excecao),

          "jornada-message",
        );
      });

      acoes.append(justificar);
    }

    item.append(acoes);

    lista.append(item);
  }
}

// ========================================
// 16. CONSULTAR PENDENCIAS
// ========================================

async function carregarPendencias() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  prepararPeriodoPendencias();

  const inicio = $("pendencias-inicio").value;
  const fim = $("pendencias-fim").value;

  $("jornada-pendentes-total").textContent = "--";

  $("pendencias-list").replaceChildren();

  if (
    !inicio ||
    !fim ||
    inicio > fim ||
    fim > dataISO() ||
    (Date.parse(fim) - Date.parse(inicio)) / 86400000 > 365
  ) {
    throw new Error(
      "Informe um período válido de até 366 dias, sem datas futuras.",
    );
  }

  mensagem("pendencias-message", "Consultando jornada...", "aviso");

  const dados = exigirSucesso(
    await db.rpc(
      "relatorio_periodo_com_excecoes",

      {
        p_inicio: inicio,
        p_fim: fim,
      },
    ),
  );

  if (usuario?.id !== idUsuario) return;

  if (
    !dados ||
    !Array.isArray(dados.resumo) ||
    !Array.isArray(dados.excecoes)
  ) {
    throw new Error("Resposta de jornada inválida.");
  }

  const pendencias = identificarPendencias(dados.resumo);

  exibirPendencias(pendencias, dados.excecoes);

  // Dias sem jornada cadastrada nao devem
  // ser confundidos com deficit confirmado.

  const semJornada = dados.resumo.filter(
    (d) => d.dia < dataISO() && d.status === "sem_jornada",
  ).length;

  let texto = `${pendencias.length} dia(s) para revisar.`;

  if (semJornada > 0) {
    texto +=
      ` ${semJornada} dia(s) sem jornada cadastrada, ` +
      "não incluídos neste contador.";
  }

  if (inicio === dataISO()) {
    texto += " O dia atual ainda não gera pendências.";
  }

  mensagem("pendencias-message", texto, semJornada > 0 ? "aviso" : "sucesso");
}

async function atualizarPendenciasJornada() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  try {
    await carregarPendencias();
  } catch (error) {
    console.error(error);

    if (usuario?.id !== idUsuario) return;

    $("pendencias-list").textContent =
      "Não foi possível consultar as pendências.";

    mensagem(
      "pendencias-message",

      error.message || "Falha na consulta.",

      "erro",
    );
  }
}

// ========================================
// 17. CARREGAR CENTRAL DE JORNADA
// ========================================

async function carregarCentralJornada() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  selecionarPainelJornada("pendencias");

  prepararPeriodoPendencias();

  const resultados = await Promise.allSettled([
    carregarJornada(),

    carregarExcecoes(),

    atualizarPendenciasJornada(),
  ]);

  if (usuario?.id !== idUsuario) return;

  if (resultados[0].status === "rejected") {
    $("schedule-list").textContent = "Não foi possível consultar a jornada.";

    $("weekly-total").textContent = "--";

    console.error(resultados[0].reason);
  }

  if (resultados[1].status === "rejected") {
    mensagem(
      "jornada-list-message",

      resultados[1].reason.message || "Falha na consulta de exceções.",

      "erro",
    );
  }
}

// ========================================
// 18. EVENTOS DA CENTRAL
// ========================================

document.querySelectorAll("[data-jornada-painel]").forEach((botao) => {
  botao.addEventListener("click", () => {
    if (!usuario || ocupado) return;

    selecionarPainelJornada(botao.dataset.jornadaPainel);
  });
});

$("pendencias-load").addEventListener(
  "click",

  () => {
    void executar(
      atualizarPendenciasJornada,

      "pendencias-message",
    );
  },
);

["pendencias-inicio", "pendencias-fim"].forEach((id) => {
  $(id).addEventListener("change", () => {
    $("jornada-pendentes-total").textContent = "--";

    $("pendencias-list").replaceChildren();

    mensagem(
      "pendencias-message",

      "Consulte o novo período.",
    );
  });
});
