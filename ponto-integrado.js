"use strict";

// ========================================
// 01. ESTADO LOCAL DAS MARCACOES
// ========================================

async function consultarEstadoLocal(idUsuario, data, registrosServidor = null) {
  const [cache, pendentes] = await Promise.all([
    PontoOffline.consultarCacheDia(idUsuario, data),

    PontoOffline.listarPendentes(idUsuario),
  ]);

  const registros = new Map();

  const base = registrosServidor ?? cache?.registros ?? [];

  for (const ponto of base) {
    registros.set(ponto.id, ponto);
  }

  const pendentesDia = pendentes.filter((p) => dataISO(p.horario) === data);

  for (const ponto of pendentesDia) {
    if (!registros.has(ponto.id)) {
      registros.set(ponto.id, ponto);
    }
  }

  const marcacoes = [...registros.values()].sort(
    (a, b) =>
      Date.parse(a.horario) - Date.parse(b.horario) || a.id.localeCompare(b.id),
  );

  return {
    cache,

    pendentes,

    pendentesDia,

    marcacoes,

    baseConhecida: registrosServidor !== null || cache?.completo === true,
  };
}

// ========================================
// 02. SUGERIR PROXIMO TIPO
// ========================================

function sugerirTipoOffline(estado) {
  const ultimo = estado.marcacoes.at(-1);

  // Sem historico conhecido, nao presumir
  // automaticamente uma entrada.

  if (!ultimo && !estado.baseConhecida) {
    return null;
  }

  return ultimo?.tipo === "entrada" ? "saida" : "entrada";
}

// ========================================
// 03. LIMPAR INTERFACE LOCAL
// ========================================

function limparInterfaceOffline() {
  $("offline-controls").classList.add("hidden");

  $("offline-summary").classList.add("hidden");

  $("offline-count").textContent = "";

  $("offline-type").value = "auto";
}

// ========================================
// 04. EXIBIR MARCACOES
// ========================================

function exibirPontosIntegrados(estado) {
  const lista = $("records-list");

  lista.replaceChildren();

  const idsPendentes = new Set(estado.pendentesDia.map((p) => p.id));

  if (!estado.marcacoes.length) {
    lista.append(
      elemento(
        "p",

        estado.baseConhecida
          ? "Nenhuma marcação encontrada hoje."
          : "Nenhuma marcação disponível neste aparelho.",

        "empty-records",
      ),
    );
  }

  for (const ponto of estado.marcacoes) {
    const linha = elemento("div", "", "record-item");

    const info = elemento("div");

    info.append(elemento("p", nomeTipo(ponto.tipo), "record-type"));

    if (idsPendentes.has(ponto.id)) {
      info.append(
        elemento("p", "Salvo neste aparelho — pendente", "offline-pending"),
      );
    } else {
      const origem = {
        manual: "Inclusão manual",

        offline: "Registro offline sincronizado",

        importacao: "Registro importado",
      }[ponto.origem];

      if (origem) {
        info.append(elemento("p", origem, "muted"));
      }
    }

    linha.append(
      info,

      elemento("span", formatarHorario(ponto.horario), "record-time"),
    );

    lista.append(linha);
  }

  const sugerido = sugerirTipoOffline(estado);

  $("next-punch").textContent = sugerido
    ? `Próxima marcação sugerida: ${nomeTipo(sugerido).toLowerCase()}`
    : "Selecione entrada ou saída.";
}

// ========================================
// 05. EXIBIR STATUS DE SINCRONIZACAO
// ========================================

function exibirStatusOffline(estado, servidorConsultado) {
  const semInternet = navigator.onLine === false;

  const total = estado.pendentes.length;

  $("offline-controls").classList.toggle("hidden", !semInternet);

  $("offline-summary").classList.toggle("hidden", total === 0);

  $("offline-sync").classList.toggle("hidden", semInternet);

  $("offline-count").textContent =
    `${total} marcação(ões) aguardando sincronização.`;

  if (localStorage.getItem(chavePendente())) {
    statusConexao("● Tentativa online aguardando verificação", "pendente");

    return;
  }

  if (semInternet) {
    statusConexao("● Modo offline — horário do aparelho", "pendente");
  } else if (total > 0) {
    statusConexao("● Existem marcações ainda não sincronizadas", "pendente");
  } else if (servidorConsultado) {
    statusConexao("● Marcações consultadas no banco");
  } else {
    statusConexao("● Banco indisponível — exibindo dados locais", "falha");
  }
}

// ========================================
// 06. CONSULTAR PONTOS ONLINE OU LOCAIS
// ========================================

async function carregarPontos() {
  if (!usuario) return null;

  const idUsuario = usuario.id;

  const data = dataISO();

  let registrosServidor = null;

  let erroConsulta = null;

  if (navigator.onLine !== false) {
    try {
      const dados = exigirSucesso(await db.rpc("pontos_hoje"));

      if (usuario?.id !== idUsuario) {
        return null;
      }

      if (!Array.isArray(dados)) {
        throw new Error("Resposta inválida do banco.");
      }

      if (dataISO() !== data) {
        return carregarPontos();
      }

      // Armazenar somente registros
      // pertencentes ao usuario e ao dia.

      await PontoOffline.salvarCacheDia(idUsuario, data, dados);

      registrosServidor = dados;
    } catch (error) {
      erroConsulta = error;

      console.error("Falha na consulta online ou cache:", error);
    }
  }

  if (usuario?.id !== idUsuario) {
    return null;
  }

  const estado = await consultarEstadoLocal(idUsuario, data, registrosServidor);

  if (usuario?.id !== idUsuario) {
    return null;
  }

  if (dataISO() !== data) {
    return carregarPontos();
  }

  exibirPontosIntegrados(estado);

  exibirStatusOffline(
    estado,

    registrosServidor !== null,
  );

  diaConsultado = data;

  return {
    ...estado,

    servidorConsultado: registrosServidor !== null,

    erroConsulta,
  };
}

// ========================================
// 07. SINCRONIZAR COM O SUPABASE
// ========================================

async function sincronizarFilaPontos() {
  if (!usuario) return null;

  const idUsuario = usuario.id;

  const total = await PontoSync.quantidadePendente(idUsuario);

  if (usuario?.id !== idUsuario) {
    return null;
  }

  if (total === 0) {
    return {
      confirmados: 0,
      restantes: 0,
      erro: null,
    };
  }

  // Nao sincronizar enquanto uma tentativa
  // online anterior estiver indefinida.

  if (localStorage.getItem(chavePendente(idUsuario))) {
    return {
      confirmados: 0,

      restantes: total,

      erro: "Verifique primeiro a tentativa online anterior.",
    };
  }

  statusConexao(
    `● Sincronizando ${total} marcação(ões)...`,

    "pendente",
  );

  return PontoSync.sincronizar(idUsuario);
}

// ========================================
// 08. ATUALIZAR PONTOS E RECUPERAR ENVIOS
// ========================================

async function atualizarPontoInterno() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  let resultadoSync = null;

  let erroVerificacao = null;

  if (navigator.onLine !== false) {
    // Recuperar eventual tentativa
    // online anterior.

    const pendente = localStorage.getItem(chavePendente(idUsuario));

    if (pendente) {
      try {
        const registro = await consultarPendente(idUsuario, pendente);

        if (usuario?.id !== idUsuario) {
          return;
        }

        if (registro) {
          confirmarPonto(
            registro,

            idUsuario,

            pendente,
          );
        } else {
          erroVerificacao = "Existe uma tentativa online ainda não confirmada.";
        }
      } catch (error) {
        console.error(error);

        erroVerificacao = "Não foi possível verificar a tentativa anterior.";
      }
    }

    if (usuario?.id !== idUsuario) {
      return;
    }

    // Sincronizar somente apos verificar
    // as tentativas online.

    if (!erroVerificacao) {
      resultadoSync = await sincronizarFilaPontos();
    }
  }

  if (usuario?.id !== idUsuario) return;

  const estado = await carregarPontos();

  if (usuario?.id !== idUsuario || !estado) return;

  if (erroVerificacao) {
    mensagem("app-message", erroVerificacao, "aviso");
  } else if (resultadoSync?.erro) {
    mensagem(
      "app-message",

      resultadoSync.erro + " Os pontos não confirmados permanecem no aparelho.",

      "aviso",
    );
  } else if (resultadoSync?.confirmados > 0) {
    mensagem(
      "app-message",

      `${resultadoSync.confirmados} marcação(ões) sincronizada(s).` +
        (estado.servidorConsultado
          ? ""
          : " Atualização da lista ainda pendente."),

      "sucesso",
    );
  }
}

// ========================================
// 09. BLOQUEIO DE OPERACOES ENTRE ABAS
// ========================================

async function atualizarPonto() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  if (navigator.locks?.request) {
    await navigator.locks.request(
      `ponto-digital:${idUsuario}`,

      { ifAvailable: true },

      async (lock) => {
        if (!lock) {
          mensagem(
            "app-message",

            "Outra aba está realizando uma operação. Consulte novamente.",

            "aviso",
          );

          return;
        }

        if (usuario?.id === idUsuario) {
          await atualizarPontoInterno();
        }
      },
    );
  } else {
    await atualizarPontoInterno();
  }
}

// ========================================
// 10. REGISTRAR PONTO SEM INTERNET
// ========================================

async function registrarPontoLocal() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  // Capturar o horario no momento
  // em que a operacao foi solicitada.

  const agora = new Date();

  const data = dataISO(agora);

  if (localStorage.getItem(chavePendente(idUsuario))) {
    throw new Error(
      "Existe uma tentativa online não confirmada. " +
        "Reconecte-se para verificá-la antes de registrar outro ponto.",
    );
  }

  const estado = await consultarEstadoLocal(
    idUsuario,

    data,
  );

  if (usuario?.id !== idUsuario) return;

  // Verificar novamente a tentativa
  // online apos a leitura do IndexedDB.

  if (localStorage.getItem(chavePendente(idUsuario))) {
    throw new Error("Verifique a tentativa online anterior.");
  }

  const escolha = $("offline-type").value;

  const tipo = escolha === "auto" ? sugerirTipoOffline(estado) : escolha;

  if (!["entrada", "saida"].includes(tipo)) {
    throw new Error(
      "Não há histórico suficiente. " +
        "Selecione manualmente entrada ou saída.",
    );
  }

  const ultimo = estado.marcacoes.at(-1);

  if (ultimo) {
    const diferenca = agora.getTime() - Date.parse(ultimo.horario);

    if (diferenca < 0) {
      throw new Error(
        "O relógio do aparelho está anterior à última marcação conhecida. " +
          "Confira a data e a hora do celular.",
      );
    }

    if (diferenca < 10000) {
      throw new Error("Aguarde 10 segundos entre marcações.");
    }
  }

  // Persistir antes de informar sucesso.

  const ponto = await PontoOffline.guardarPonto(
    {
      id: crypto.randomUUID(),

      usuario_id: idUsuario,

      horario: agora.toISOString(),

      tipo,
    },

    estado.pendentes.map((p) => p.id),
  );

  if (usuario?.id !== idUsuario) return;

  invalidarRelatorio();

  $("offline-type").value = "auto";

  mensagem(
    "app-message",

    `${nomeTipo(ponto.tipo)} salva neste aparelho às ` +
      `${formatarHorario(ponto.horario)}. ` +
      "Aguardando sincronização.",

    "sucesso",
  );

  try {
    await carregarPontos();
  } catch (error) {
    console.error(error);

    mensagem(
      "app-message",

      "Ponto salvo localmente. Não foi possível atualizar a lista.",

      "aviso",
    );
  }
}

// ========================================
// 11. ESCOLHER REGISTRO ONLINE OU OFFLINE
// ========================================

async function registrarPonto() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  if (navigator.onLine === false) {
    await registrarPontoLocal();

    return;
  }

  // Antes de registrar um novo ponto
  // online, enviar os offline anteriores.

  const resultado = await sincronizarFilaPontos();

  if (usuario?.id !== idUsuario) return;

  if (resultado?.restantes > 0 || resultado?.erro) {
    await carregarPontos();

    throw new Error(
      "Existem marcações não sincronizadas. " +
        (resultado.erro || "Tente sincronizar novamente."),
    );
  }

  if (resultado?.confirmados > 0) {
    await carregarPontos();
  }

  if (usuario?.id !== idUsuario) return;

  // Caso a conexao tenha caido antes
  // de iniciar a solicitacao online.

  if (navigator.onLine === false) {
    await carregarPontos();

    throw new Error(
      "A conexão foi interrompida. " +
        "Confira o tipo de marcação e tente novamente.",
    );
  }

  // Utilizar a funcao online original.

  await registrarPontoOnline();
}

// ========================================
// 12. SINCRONIZACAO MANUAL
// ========================================

$("offline-sync").addEventListener(
  "click",

  () => {
    void executar(
      atualizarPonto,

      "app-message",
    );
  },
);

// ========================================
// 13. REDE INTERROMPIDA
// ========================================

window.addEventListener(
  "offline",

  () => {
    if (!usuario || ocupado) return;

    void executar(
      carregarPontos,

      "app-message",
    );
  },
);
