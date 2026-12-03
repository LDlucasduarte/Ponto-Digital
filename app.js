"use strict";

// ========================================
// 01. CONEXAO E ESTADO COMPARTILHADO
// ========================================

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

const $ = (id) => document.getElementById(id);

const FUSO = "America/Sao_Paulo";

let usuario = null;
let perfil = null;
let ocupado = false;
let abaAtual = "ponto";

let diaConsultado = null;
let atualizacaoPendente = false;

let anotacaoCarregada = false;
let dataAnotacao = null;
let textoOriginal = "";
let versaoAnotacao = null;
let conflitoRascunho = false;

// ========================================
// 02. FUNCOES UTILITARIAS
// ========================================

function dataISO(data = new Date()) {
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(data));

  const valor = (tipo) => partes.find((p) => p.type === tipo).value;

  return `${valor("year")}-${valor("month")}-${valor("day")}`;
}

function formatarData(data) {
  return data ? data.split("-").reverse().join("/") : "--";
}

function formatarHorario(data) {
  return new Date(data).toLocaleTimeString("pt-BR", {
    timeZone: FUSO,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
}

function formatarMinutos(minutos, sinal = false) {
  if (minutos == null) return "--";

  const n = Math.abs(Math.trunc(minutos));

  const prefixo = minutos < 0 ? "-" : minutos > 0 && sinal ? "+" : "";

  const horas = String(Math.floor(n / 60)).padStart(2, "0");
  const min = String(n % 60).padStart(2, "0");

  return `${prefixo}${horas}h ${min}m`;
}

function mensagem(id, texto = "", tipo = "") {
  const el = $(id);

  if (!el) return;

  el.textContent = texto;
  el.className = `message ${tipo}`;
}

function statusConexao(texto, tipo = "") {
  $("connection-status").textContent = texto;
  $("connection-status").className = `connection-status ${tipo}`;
}

function elemento(tag, texto = "", classe = "") {
  const el = document.createElement(tag);

  el.textContent = texto;

  if (classe) el.className = classe;

  return el;
}

function exigirSucesso(resposta) {
  if (resposta.error) throw resposta.error;

  return resposta.data;
}

function registroUnico(data) {
  return Array.isArray(data) ? data[0] : data;
}

function nomeTipo(tipo) {
  return tipo === "entrada" ? "Entrada" : "Saída";
}

function invalidarRelatorio() {
  $("report-content").classList.add("hidden");
}

function acessoSomenteLocal() {
  return typeof sessaoSomenteLocal !== "undefined" && sessaoSomenteLocal;
}

function acessoOnlineDisponivel() {
  return (
    Boolean(usuario) && !acessoSomenteLocal() && navigator.onLine !== false
  );
}

// ========================================
// 03. APARENCIA E TEMAS
// ========================================

const CHAVE_TEMA = "ponto-digital:tema";

const temaSistema = window.matchMedia("(prefers-color-scheme: dark)");

let temaEscolhido = "auto";

try {
  const tema = localStorage.getItem(CHAVE_TEMA);

  if (["auto", "light", "dark"].includes(tema)) {
    temaEscolhido = tema;
  }
} catch {
  // Utilizar configuracao do dispositivo.
}

function aplicarTema() {
  document.documentElement.dataset.theme =
    temaEscolhido === "auto"
      ? temaSistema.matches
        ? "dark"
        : "light"
      : temaEscolhido;

  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute(
      "content",
      document.documentElement.dataset.theme === "dark" ? "#171717" : "#f5f5f5",
    );

  document.querySelectorAll("[data-theme-select]").forEach((el) => {
    el.value = temaEscolhido;
  });
}

function inserirSeletorTema(destino, id, compacto = false) {
  if (!destino || $(id)) return;

  const bloco = elemento(
    "div",
    "",
    compacto ? "theme-login" : "card theme-card",
  );

  if (!compacto) {
    bloco.append(elemento("h3", "Aparência"));
  }

  const label = elemento("label", "Tema");

  label.htmlFor = id;

  const select = elemento("select");

  select.id = id;
  select.dataset.themeSelect = "";

  for (const [valor, titulo] of [
    ["auto", "Automático (sistema)"],
    ["light", "Claro"],
    ["dark", "Escuro"],
  ]) {
    const opcao = elemento("option", titulo);

    opcao.value = valor;

    select.append(opcao);
  }

  select.value = temaEscolhido;

  select.addEventListener("change", () => {
    temaEscolhido = select.value;

    try {
      localStorage.setItem(CHAVE_TEMA, temaEscolhido);
    } catch {
      // Preferencia mantida durante a sessao.
    }

    aplicarTema();
  });

  bloco.append(label, select);

  if (!compacto) {
    bloco.append(
      elemento("p", "A preferência fica salva neste navegador.", "muted"),
    );
  }

  if (compacto) {
    destino.append(bloco);
  } else {
    destino.insertBefore(bloco, destino.children[1] || null);
  }
}

aplicarTema();

if (temaSistema.addEventListener) {
  temaSistema.addEventListener("change", aplicarTema);
} else if (temaSistema.addListener) {
  temaSistema.addListener(aplicarTema);
}

// ========================================
// 04. CONTROLE DE OPERACOES
// ========================================

function atualizarControles() {
  document.querySelectorAll("[data-busy]").forEach((el) => {
    el.disabled = ocupado || !usuario;
  });

  $("login-button").disabled = ocupado;

  const semInternet = navigator.onLine === false;

  $("note-text").disabled = ocupado || !usuario || !anotacaoCarregada;

  $("save-note").disabled =
    ocupado || !usuario || !anotacaoCarregada || semInternet;

  $("note-date").disabled = ocupado || !usuario || semInternet;

  if ($("offline-sync")) {
    $("offline-sync").disabled = ocupado || !usuario || semInternet;
  }

  if (!usuario || ocupado) return;

  if (acessoSomenteLocal()) {
    // Permitir somente operacoes essenciais.

    document.querySelectorAll("[data-busy]").forEach((el) => {
      el.disabled = true;
    });

    $("note-text").disabled = true;
    $("save-note").disabled = true;
    $("note-date").disabled = true;

    $("punch-button").disabled = false;

    if ($("offline-type")) {
      $("offline-type").disabled = !semInternet;
    }

    document
      .querySelectorAll('[data-tab="ponto"], [data-tab="perfil"]')
      .forEach((el) => {
        el.disabled = false;
      });

    $("logout-button").disabled = semInternet;

    let pendente = null;

    try {
      pendente = localStorage.getItem(chavePendente(usuario.id));
    } catch {
      $("punch-button").disabled = true;

      statusConexao("Armazenamento local indisponível.", "falha");

      return;
    }

    $("punch-button").textContent = !semInternet
      ? "Verificar sessão"
      : pendente
        ? "Verificar tentativa"
        : "Bater ponto";

    return;
  }

  try {
    const pendente = localStorage.getItem(chavePendente(usuario.id));

    $("punch-button").textContent = pendente
      ? "Verificar tentativa"
      : "Bater ponto";
  } catch {
    $("punch-button").disabled = true;

    statusConexao("Armazenamento local indisponível.", "falha");
  }
}

async function executar(tarefa, campoMensagem) {
  if (ocupado) return;

  ocupado = true;

  atualizarControles();

  try {
    await tarefa();
  } catch (error) {
    console.error(error);

    if (campoMensagem) {
      mensagem(
        campoMensagem,
        error.message || "Não foi possível concluir a operação.",
        "erro",
      );
    }
  } finally {
    ocupado = false;

    atualizarControles();

    // Recuperar eventos de rede ocorridos
    // durante outra operacao.

    if (atualizacaoPendente && usuario) {
      atualizacaoPendente = false;

      queueMicrotask(solicitarAtualizacao);
    }
  }
}

// ========================================
// 05. RELOGIO
// ========================================

function atualizarRelogio() {
  const agora = new Date();

  $("clock").textContent = formatarHorario(agora);

  $("current-date").textContent = agora.toLocaleDateString("pt-BR", {
    timeZone: FUSO,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// ========================================
// 06. NAVEGACAO ENTRE AS CINCO ABAS
// ========================================

function abrirAba(nome) {
  const abas = ["ponto", "historico", "jornada", "relatorios", "perfil"];

  if (!abas.includes(nome)) return;

  if (acessoSomenteLocal() && !["ponto", "perfil"].includes(nome)) {
    return;
  }

  abaAtual = nome;

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("hidden", tab.id !== `tab-${nome}`);
  });

  document.querySelectorAll("[data-tab]").forEach((botao) => {
    const ativa = botao.dataset.tab === nome;

    botao.classList.toggle("active", ativa);

    if (ativa) {
      botao.setAttribute("aria-current", "page");
    } else {
      botao.removeAttribute("aria-current");
    }
  });

  window.scrollTo(0, 0);
}

document.querySelectorAll("[data-tab]").forEach((botao) => {
  botao.addEventListener("click", () => {
    if (!usuario || ocupado) return;

    const destino = botao.dataset.tab;

    if (acessoSomenteLocal() && !["ponto", "perfil"].includes(destino)) {
      return;
    }

    abrirAba(destino);

    // ABA PONTO

    if (destino === "ponto") {
      solicitarAtualizacao();
    }

    // ABA JORNADA

    if (destino === "jornada") {
      void executar(async () => {
        if (!acessoOnlineDisponivel()) {
          mensagem(
            "pendencias-message",
            "Conecte-se à internet para consultar a jornada atualizada.",
            "aviso",
          );

          return;
        }

        await carregarCentralJornada();
      }, "pendencias-message");
    }

    // ABA RELATORIOS

    if (destino === "relatorios" && !acessoOnlineDisponivel()) {
      mensagem(
        "report-message",
        "A consulta atualizada dos relatórios exige internet.",
        "aviso",
      );
    }

    // O historico.js controla o Historico.
    // O Perfil possui dados e configuracoes.
  });
});

// ========================================
// 07. AUTENTICACAO E LIMPEZA DA INTERFACE
// ========================================

function mostrarLogin() {
  if (typeof sessaoSomenteLocal !== "undefined") {
    sessaoSomenteLocal = false;
  }

  usuario = null;
  perfil = null;
  diaConsultado = null;
  atualizacaoPendente = false;

  anotacaoCarregada = false;
  dataAnotacao = null;
  textoOriginal = "";
  versaoAnotacao = null;
  conflitoRascunho = false;

  $("app-screen").classList.add("hidden");
  $("login-screen").classList.remove("hidden");

  [
    "records-list",
    "report-days",
    "schedule-list",
    "history-list",
    "jornada-list",
  ].forEach((id) => $(id)?.replaceChildren());

  invalidarRelatorio();

  $("note-text").value = "";
  $("weekly-total").textContent = "--";

  $("next-punch").textContent = "Consultando marcações...";

  statusConexao("Consultando banco...");

  // Limpar Historico.

  if (typeof fecharFormularioHistorico === "function") {
    fecharFormularioHistorico();

    contaHistorico = null;
    dataHistoricoCarregada = null;
    registrosHistorico = [];
  }

  $("history-pending")?.classList.add("hidden");
  $("history-add")?.classList.add("hidden");

  // Limpar Jornada.

  if (typeof limparFormularioJornada === "function") {
    contaJornada = null;

    limparFormularioJornada();
  }

  if (typeof limparCentralJornada === "function") {
    limparCentralJornada();
  }

  // Limpar somente a interface offline.
  // Nao excluir pontos pendentes.

  if (typeof limparInterfaceOffline === "function") {
    limparInterfaceOffline();
  }

  [
    "user-name",
    "profile-name",
    "profile-email",
    "profile-message",
    "app-message",
    "note-message",
    "report-message",
    "history-message",
    "jornada-message",
    "jornada-list-message",
    "header-avatar",
    "profile-avatar",
  ].forEach((id) => {
    if ($(id)) $(id).textContent = "";
  });

  atualizarContador();
  atualizarControles();
}

// ========================================
// 08. EXIBIR PONTOS DA SESSAO LOCAL
// ========================================

async function atualizarPontosSessaoLocal() {
  if (!usuario) return;

  const idUsuario = usuario.id;
  const hoje = dataISO();

  const estado = await consultarEstadoLocal(idUsuario, hoje);

  if (usuario?.id !== idUsuario) return;

  exibirPontosIntegrados(estado);

  exibirStatusOffline(estado, false);

  diaConsultado = hoje;

  if (navigator.onLine !== false) {
    statusConexao("● Sessão aguardando validação", "pendente");
  }
}

// ========================================
// 09. ABRIR APLICATIVO
// ========================================

async function mostrarAplicativo(user, perfilLocal = null) {
  const acessoLocal = perfilLocal !== null;

  const dados = acessoLocal
    ? perfilLocal
    : exigirSucesso(
        await db.from("perfis").select("id,nome").eq("id", user.id).single(),
      );

  if (!dados || dados.id !== user.id) {
    throw new Error("Perfil do usuário não encontrado.");
  }

  usuario = user;
  perfil = dados;

  sessaoSomenteLocal = acessoLocal;

  let avisoLocal = "";

  // Renovar autorizacao somente apos
  // autenticacao online.

  if (!acessoLocal) {
    try {
      SessaoLocal.salvar(user, dados);
    } catch (error) {
      console.error(error);

      avisoLocal = "Não foi possível preparar a abertura offline.";
    }
  }

  const inicial = (perfil.nome || "?").charAt(0).toUpperCase();

  $("user-name").textContent = `Olá, ${perfil.nome}!`;

  $("profile-name").textContent = perfil.nome;

  $("profile-email").textContent = acessoLocal
    ? "Sessão local — aguardando validação"
    : user.email || "";

  $("header-avatar").textContent = $("profile-avatar").textContent = inicial;

  const hoje = dataISO();

  $("note-date").value = hoje;
  $("report-end").value = hoje;

  $("report-start").value = hoje.slice(0, 7) + "-01";

  if ($("history-date")) {
    $("history-date").value = hoje;
    $("history-date").max = hoje;
  }

  if ($("offline-type")) {
    $("offline-type").value = "auto";
  }

  invalidarRelatorio();

  mensagem("login-message");

  $("login-screen").classList.add("hidden");
  $("app-screen").classList.remove("hidden");

  abrirAba("ponto");

  // ======================================
  // ABERTURA EXCLUSIVAMENTE LOCAL
  // ======================================

  if (acessoLocal) {
    anotacaoCarregada = false;
    dataAnotacao = null;
    textoOriginal = "";
    versaoAnotacao = null;
    conflitoRascunho = false;

    $("note-text").value = "";

    atualizarContador();

    await atualizarPontosSessaoLocal();

    if (usuario?.id !== user.id) return;

    mensagem(
      "app-message",
      "Aplicativo aberto com acesso local. " +
        "Os pontos serão sincronizados quando a conexão retornar.",
      "aviso",
    );

    mensagem(
      "note-message",
      "Conecte-se à internet para consultar suas anotações.",
      "aviso",
    );

    if (navigator.onLine !== false) {
      atualizacaoPendente = true;
    }

    return;
  }

  // ======================================
  // ABERTURA COM INTERNET
  // ======================================

  const resultados = await Promise.allSettled([
    atualizarPonto(),
    carregarAnotacao(),
    carregarJornada(),
  ]);

  if (usuario?.id !== user.id) return;

  resultados.forEach((resultado, i) => {
    if (resultado.status === "rejected") {
      console.error(resultado.reason);

      mensagem(
        ["app-message", "note-message", "profile-message"][i],
        resultado.reason?.message || "Falha na consulta.",
        "aviso",
      );
    }
  });

  if (avisoLocal) {
    mensagem("profile-message", avisoLocal, "aviso");
  }
}

// ========================================
// 10. LOGIN
// ========================================

$("login-form").addEventListener("submit", (event) => {
  event.preventDefault();

  void executar(async () => {
    mensagem("login-message");

    if (navigator.onLine === false) {
      mensagem(
        "login-message",
        "Conecte-se à internet para entrar na conta.",
        "aviso",
      );

      return;
    }

    $("login-button").textContent = "Entrando...";

    try {
      const dados = exigirSucesso(
        await db.auth.signInWithPassword({
          email: $("email").value.trim(),
          password: $("password").value,
        }),
      );

      if (!dados.user) {
        throw new Error("Usuário não encontrado.");
      }

      await mostrarAplicativo(dados.user);
    } catch (error) {
      mostrarLogin();

      mensagem(
        "login-message",
        "Não foi possível entrar. Confira os dados, perfil e conexão.",
        "erro",
      );

      console.error(error);
    } finally {
      $("password").value = "";

      $("login-button").textContent = "Entrar";
    }
  }, "login-message");
});

// ========================================
// 11. RECUPERAR SESSAO
// ========================================

async function verificarSessao() {
  await executar(async () => {
    $("login-button").textContent = "Verificando sessão...";

    try {
      // Sem internet, recuperar autorizacao
      // local previamente estabelecida.

      if (navigator.onLine === false) {
        await abrirSessaoLocal();

        return;
      }

      const dados = exigirSucesso(await db.auth.getSession());

      if (!dados.session) {
        SessaoLocal.revogar();

        mostrarLogin();

        return;
      }

      const autenticacao = exigirSucesso(await db.auth.getUser());

      if (!autenticacao.user) {
        throw new Error("Sessão inválida.");
      }

      await mostrarAplicativo(autenticacao.user);
    } catch (error) {
      console.error(error);

      // Se a internet caiu durante a verificacao,
      // tentar recuperar o acesso local.

      if (navigator.onLine === false) {
        try {
          await abrirSessaoLocal();

          return;
        } catch (erroLocal) {
          console.error(erroLocal);
        }
      }

      // Revogar somente em caso de rejeicao
      // reconhecida da autenticacao.

      const sessaoInvalida =
        [401, 403].includes(error.status) ||
        [
          "session_not_found",
          "refresh_token_not_found",
          "refresh_token_already_used",
          "bad_jwt",
          "user_not_found",
        ].includes(error.code) ||
        error.name === "AuthSessionMissingError";

      if (sessaoInvalida) {
        SessaoLocal.revogar();
      }

      mostrarLogin();

      mensagem(
        "login-message",
        "Não foi possível recuperar a sessão. " +
          "Confira sua conexão e entre novamente.",
        "aviso",
      );
    } finally {
      $("login-button").textContent = "Entrar";
    }
  }, "login-message");
}

// ========================================
// 12. INFORMACOES PENDENTES
// ========================================

function temRascunho() {
  return anotacaoCarregada && $("note-text").value !== textoOriginal;
}

async function temPendencia() {
  if (!usuario) return false;

  const idUsuario = usuario.id;

  try {
    const totalOffline = await PontoSync.quantidadePendente(idUsuario);

    if (totalOffline > 0) return true;

    if (usuario?.id !== idUsuario) return true;

    const prefixo = `anotacao:${idUsuario}:`;

    const rascunhos = Object.keys(localStorage).some((chave) =>
      chave.startsWith(prefixo),
    );

    return Boolean(
      localStorage.getItem(chavePendente(idUsuario)) ||
      localStorage.getItem(`ponto-ajuste:${idUsuario}`) ||
      rascunhos ||
      temRascunho(),
    );
  } catch {
    return true;
  }
}

// ========================================
// 13. ENCERRAR SESSAO
// ========================================

$("logout-button").addEventListener("click", () => {
  void executar(async () => {
    if (!usuario) return;

    if (navigator.onLine === false) {
      mensagem(
        "profile-message",
        "Conecte-se à internet para encerrar a sessão com segurança.",
        "aviso",
      );

      return;
    }

    const idUsuario = usuario.id;

    if (
      (await temPendencia()) &&
      !window.confirm(
        "Existem informações locais não confirmadas. " +
          "Os pontos pendentes permanecerão neste aparelho. " +
          "Deseja sair mesmo assim?",
      )
    ) {
      return;
    }

    if (usuario?.id !== idUsuario) return;

    if (
      temRascunho() &&
      !rascunhoPreservado() &&
      !window.confirm(
        "Existe uma anotação que não foi preservada localmente. " +
          "Deseja descartá-la e sair?",
      )
    ) {
      return;
    }

    exigirSucesso(
      await db.auth.signOut({
        scope: "local",
      }),
    );

    // Revogar explicitamente o acesso local.

    SessaoLocal.revogar();

    mostrarLogin();

    $("login-form").reset();
  }, "profile-message");
});

db.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    if (typeof SessaoLocal !== "undefined") {
      SessaoLocal.revogar();
    }

    mostrarLogin();
  } else if (usuario && session?.user && session.user.id !== usuario.id) {
    if (typeof SessaoLocal !== "undefined") {
      SessaoLocal.revogar();
    }

    window.location.reload();
  }
});

// ========================================
// 14. CONTROLE DE TENTATIVA ONLINE
// ========================================

function chavePendente(idUsuario = usuario.id) {
  return `ponto-pendente:${idUsuario}`;
}

async function consultarPendente(idUsuario, registroId) {
  return exigirSucesso(
    await db
      .from("registros_ponto")
      .select("*")
      .eq("usuario_id", idUsuario)
      .eq("id", registroId)
      .maybeSingle(),
  );
}

function removerPendente(idUsuario, registroId) {
  const chave = chavePendente(idUsuario);

  if (localStorage.getItem(chave) === registroId) {
    localStorage.removeItem(chave);
  }
}

function confirmarPonto(registro, idUsuario, registroId) {
  if (
    !registro ||
    registro.id !== registroId ||
    registro.usuario_id !== idUsuario ||
    !["entrada", "saida"].includes(registro.tipo) ||
    !Number.isFinite(Date.parse(registro.horario))
  ) {
    throw new Error("Confirmação de ponto inválida.");
  }

  let aviso = "";

  try {
    removerPendente(idUsuario, registroId);
  } catch {
    aviso = " A limpeza da tentativa local está pendente.";
  }

  if (usuario?.id !== idUsuario) return;

  mensagem(
    "app-message",
    `${nomeTipo(registro.tipo)} confirmada em ` +
      `${formatarData(dataISO(registro.horario))} ` +
      `às ${formatarHorario(registro.horario)}.${aviso}`,
    "sucesso",
  );

  statusConexao("● Registro salvo no banco de dados");

  invalidarRelatorio();
}

// ========================================
// 15. REGISTRAR PONTO ONLINE
// ========================================

async function registrarPontoOnline(somentePendente = false) {
  if (!usuario) return;

  if (!acessoOnlineDisponivel()) {
    mensagem(
      "app-message",
      "Conecte-se e valide sua sessão antes do registro online.",
      "aviso",
    );

    return;
  }

  const idUsuario = usuario.id;
  const chave = chavePendente(idUsuario);

  let registroId = null;
  let confirmado = false;

  mensagem("app-message");

  try {
    registroId = localStorage.getItem(chave);

    let registro = null;

    // Recuperar tentativa anterior.

    if (registroId) {
      registro = await consultarPendente(idUsuario, registroId);

      if (usuario?.id !== idUsuario) return;

      if (!registro) {
        const reenviar = window.confirm(
          "A tentativa anterior não foi encontrada no banco.\n\n" +
            "Deseja reenviar a solicitação?\n\n" +
            "Se o registro ainda não existir, será utilizado " +
            "o horário ATUAL do servidor.",
        );

        if (!reenviar) return;
      }
    } else {
      if (somentePendente) return;

      registroId = crypto.randomUUID();

      localStorage.setItem(chave, registroId);

      if (localStorage.getItem(chave) !== registroId) {
        throw new Error("Não foi possível preservar a solicitação.");
      }
    }

    if (usuario?.id !== idUsuario) return;

    // Enviar ao servidor.

    if (!registro) {
      $("punch-button").textContent = "Registrando...";

      statusConexao("● Aguardando confirmação", "pendente");

      registro = registroUnico(
        exigirSucesso(
          await db.rpc("bater_ponto", {
            p_registro_id: registroId,
          }),
        ),
      );
    }

    confirmarPonto(registro, idUsuario, registroId);

    confirmado = true;

    if (usuario?.id === idUsuario) {
      await carregarPontos();
    }
  } catch (error) {
    console.error(error);

    if (usuario?.id !== idUsuario) return;

    if (confirmado) {
      mensagem(
        "app-message",
        "Ponto salvo. Não foi possível atualizar a lista.",
        "aviso",
      );

      statusConexao("● Registro confirmado no banco");

      return;
    }

    // Bloqueio de cliques duplicados.

    if (
      error.code === "P0001" &&
      error.message === "Aguarde 10 segundos entre marcacoes."
    ) {
      try {
        const existente = registroId
          ? await consultarPendente(idUsuario, registroId)
          : null;

        if (usuario?.id !== idUsuario) return;

        if (existente) {
          confirmarPonto(existente, idUsuario, registroId);
        } else {
          removerPendente(idUsuario, registroId);

          mensagem(
            "app-message",
            "Aguarde 10 segundos entre marcações. " +
              "Nenhum novo ponto foi registrado.",
            "aviso",
          );
        }

        await carregarPontos();
      } catch (erroConsulta) {
        console.error(erroConsulta);

        mensagem(
          "app-message",
          "Não foi possível verificar a tentativa.",
          "aviso",
        );

        statusConexao("● Confirmação pendente", "pendente");
      }

      return;
    }

    // Nao converter tentativa incerta
    // automaticamente em ponto offline.

    mensagem(
      "app-message",
      "Registro não confirmado. " +
        "Verifique a tentativa antes de bater ponto novamente.",
      "aviso",
    );

    statusConexao("● Confirmação pendente", "pendente");
  }
}

// ========================================
// 16. INTEGRACAO DO BOTAO BATER PONTO
// ========================================

async function processarBatidaPonto() {
  if (!usuario) return;

  const idUsuario = usuario.id;

  // Se a conexao retornou, validar
  // primeiro a sessao recuperada.

  if (acessoSomenteLocal() && navigator.onLine !== false) {
    atualizacaoPendente = true;

    mensagem(
      "app-message",
      "Validando sessão. Confira a confirmação antes de bater ponto.",
      "aviso",
    );

    return;
  }

  // Verificar validade da autorizacao local.

  if (navigator.onLine === false && !SessaoLocal.ler(idUsuario)) {
    if (temRascunho() && !rascunhoPreservado()) {
      mensagem(
        "app-message",
        "O acesso offline expirou. Reconecte-se. " +
          "Existe uma anotação ainda não preservada.",
        "aviso",
      );

      return;
    }

    mostrarLogin();

    mensagem(
      "login-message",
      "O acesso offline expirou. " +
        "Conecte-se à internet para entrar novamente.",
      "aviso",
    );

    return;
  }

  const pendenteOnline = localStorage.getItem(chavePendente(idUsuario));

  // Recuperar tentativa online anterior.

  if (pendenteOnline) {
    if (navigator.onLine === false) {
      mensagem(
        "app-message",
        "Existe uma tentativa online ainda não confirmada. " +
          "Reconecte-se para verificá-la antes de registrar outro ponto.",
        "aviso",
      );

      statusConexao("● Confirmação pendente", "pendente");

      return;
    }

    await registrarPontoOnline(true);

    if (usuario?.id !== idUsuario) return;

    if (
      !localStorage.getItem(chavePendente(idUsuario)) &&
      acessoOnlineDisponivel()
    ) {
      await atualizarPontoInterno();
    }

    return;
  }

  // Sessao local deve registrar somente
  // no armazenamento do aparelho.

  if (acessoSomenteLocal()) {
    await registrarPontoLocal();

    return;
  }

  // O ponto-integrado.js escolhe
  // o registro online ou offline.

  await registrarPonto();
}

$("punch-button").addEventListener("click", () => {
  void executar(async () => {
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
              "Outra aba está realizando uma operação.",
              "aviso",
            );

            return;
          }

          if (usuario?.id !== idUsuario) return;

          await processarBatidaPonto();
        },
      );
    } else {
      await processarBatidaPonto();
    }
  }, "app-message");
});

// ========================================
// 17. ANOTACOES DIARIAS
// ========================================

function chaveRascunho(data) {
  return `anotacao:${usuario.id}:${data}`;
}

function atualizarContador() {
  $("note-counter").textContent = `${$("note-text").value.length} / 4000`;
}

function rascunhoPreservado() {
  if (!usuario || !dataAnotacao) return false;

  try {
    const valor = localStorage.getItem(chaveRascunho(dataAnotacao));

    if (valor === null) return false;

    let dados;

    try {
      dados = JSON.parse(valor);
    } catch {
      return valor === $("note-text").value;
    }

    if (dados && typeof dados.texto === "string") {
      return dados.texto === $("note-text").value;
    }

    return valor === $("note-text").value;
  } catch {
    return false;
  }
}

async function buscarAnotacao(data) {
  if (!acessoOnlineDisponivel()) {
    throw new Error("Consulta de anotação indisponível offline.");
  }

  return exigirSucesso(
    await db
      .from("anotacoes_diarias")
      .select("observacao,atualizado_em")
      .eq("usuario_id", usuario.id)
      .eq("data_referencia", data)
      .maybeSingle(),
  );
}

// ========================================
// 18. CARREGAR ANOTACAO
// ========================================

async function carregarAnotacao() {
  if (!usuario) return;

  if (!acessoOnlineDisponivel()) {
    mensagem(
      "note-message",
      "Sem sessão online validada. A consulta de anotações está indisponível.",
      "aviso",
    );

    return;
  }

  const idUsuario = usuario.id;
  const data = $("note-date").value;

  anotacaoCarregada = false;
  dataAnotacao = null;
  conflitoRascunho = false;

  $("note-text").value = "";

  atualizarContador();

  mensagem("note-message", "Consultando anotação...", "aviso");

  if (!data) {
    mensagem("note-message", "Selecione uma data.", "aviso");

    return;
  }

  const anotacao = await buscarAnotacao(data);

  if (usuario?.id !== idUsuario || $("note-date").value !== data) return;

  dataAnotacao = data;

  textoOriginal = anotacao?.observacao || "";

  versaoAnotacao = anotacao?.atualizado_em || null;

  $("note-text").value = textoOriginal;

  anotacaoCarregada = true;

  let rascunho = null;

  try {
    const chave = chaveRascunho(data);

    const bruto = localStorage.getItem(chave);

    if (bruto !== null) {
      try {
        const obj = JSON.parse(bruto);

        rascunho =
          obj && typeof obj.texto === "string"
            ? obj
            : {
                texto: bruto,
                versao: undefined,
              };
      } catch {
        rascunho = {
          texto: bruto,
          versao: undefined,
        };
      }

      if (rascunho.texto === textoOriginal) {
        localStorage.removeItem(chave);

        rascunho = null;
      }
    }
  } catch (error) {
    console.error(error);
  }

  if (rascunho) {
    $("note-text").value = rascunho.texto;

    conflitoRascunho = rascunho.versao !== versaoAnotacao;

    mensagem(
      "note-message",
      conflitoRascunho
        ? "Rascunho recuperado. A versão do banco pode ter mudado; confira antes de salvar."
        : "Rascunho local recuperado. Salve para enviá-lo à nuvem.",
      "aviso",
    );
  } else {
    mensagem(
      "note-message",
      anotacao?.observacao
        ? "Anotação recuperada do banco."
        : "Nenhuma anotação nesta data.",
      anotacao?.observacao ? "sucesso" : "",
    );
  }

  atualizarContador();
}

// ========================================
// 19. PRESERVAR RASCUNHO LOCAL
// ========================================

$("note-text").addEventListener("input", () => {
  atualizarContador();

  if (!usuario || !anotacaoCarregada || !dataAnotacao) return;

  try {
    const chave = chaveRascunho(dataAnotacao);

    if (!temRascunho()) {
      localStorage.removeItem(chave);

      conflitoRascunho = false;

      mensagem("note-message", "Sem alterações pendentes.", "sucesso");
    } else {
      const valor = JSON.stringify({
        texto: $("note-text").value,
        versao: conflitoRascunho ? undefined : versaoAnotacao,
      });

      localStorage.setItem(chave, valor);

      if (localStorage.getItem(chave) !== valor) {
        throw new Error("Rascunho não preservado.");
      }

      mensagem(
        "note-message",
        !acessoOnlineDisponivel()
          ? "Rascunho local. Reconecte-se para salvar no banco."
          : "Rascunho local. Clique em Salvar anotação.",
        "aviso",
      );
    }
  } catch {
    mensagem(
      "note-message",
      "Não foi possível manter o rascunho local. " + "Salve antes de sair.",
      "aviso",
    );
  }
});

// ========================================
// 20. ALTERAR DATA DA ANOTACAO
// ========================================

$("note-date").addEventListener("change", () => {
  if (!acessoOnlineDisponivel()) {
    if (dataAnotacao) {
      $("note-date").value = dataAnotacao;
    }

    mensagem(
      "note-message",
      "Conecte-se à internet para consultar outra data.",
      "aviso",
    );

    return;
  }

  if (
    temRascunho() &&
    !rascunhoPreservado() &&
    !window.confirm("O texto ainda não foi salvo. Deseja trocar de data?")
  ) {
    $("note-date").value = dataAnotacao;

    return;
  }

  void executar(carregarAnotacao, "note-message");
});

// ========================================
// 21. SALVAR ANOTACAO NO SUPABASE
// ========================================

$("save-note").addEventListener("click", () => {
  void executar(async () => {
    if (!usuario || !anotacaoCarregada || dataAnotacao !== $("note-date").value)
      return;

    if (!acessoOnlineDisponivel()) {
      mensagem(
        "note-message",
        "Preserve o rascunho e salve após reconectar.",
        "aviso",
      );

      return;
    }

    const idUsuario = usuario.id;
    const data = dataAnotacao;
    const texto = $("note-text").value;

    if (
      textoOriginal &&
      !texto.trim() &&
      !window.confirm("Deseja limpar a anotação desta data?")
    )
      return;

    const atual = await buscarAnotacao(data);

    if (usuario?.id !== idUsuario) return;

    if ((atual?.atualizado_em || null) !== versaoAnotacao) {
      mensagem(
        "note-message",
        "A anotação mudou em outro dispositivo. " +
          "Copie seu texto e recarregue antes de salvar.",
        "aviso",
      );

      return;
    }

    if (conflitoRascunho) {
      const confirmar = window.confirm(
        "O rascunho recuperado pode ser de uma versão anterior.\n\n" +
          "Anotação atual no banco:\n" +
          (atual?.observacao || "(vazia)") +
          "\n\nDeseja substituí-la pelo texto que está no campo?",
      );

      if (!confirmar) return;
    }

    mensagem("note-message", "Salvando no banco...", "aviso");

    const resultado = registroUnico(
      exigirSucesso(
        await db.rpc("salvar_anotacao", {
          p_data: data,
          p_observacao: texto,
        }),
      ),
    );

    if (
      !resultado ||
      resultado.usuario_id !== idUsuario ||
      resultado.data_referencia !== data ||
      resultado.observacao !== texto
    ) {
      throw new Error("Salvamento ainda não confirmado.");
    }

    if (usuario?.id !== idUsuario) return;

    textoOriginal = resultado.observacao;
    versaoAnotacao = resultado.atualizado_em;
    conflitoRascunho = false;

    try {
      localStorage.removeItem(chaveRascunho(data));
    } catch (error) {
      console.error(error);
    }

    mensagem("note-message", "Anotação salva no banco de dados.", "sucesso");

    invalidarRelatorio();
  }, "note-message");
});

// ========================================
// 22. JORNADA HABITUAL
// ========================================

async function carregarJornada() {
  if (!usuario) return;

  if (!acessoOnlineDisponivel()) {
    return;
  }

  const idUsuario = usuario.id;

  const dados = exigirSucesso(
    await db
      .from("jornadas")
      .select("*")
      .eq("usuario_id", idUsuario)
      .lte("vigencia_inicio", dataISO())
      .order("vigencia_inicio", { ascending: false }),
  );

  if (usuario?.id !== idUsuario) return;

  const jornadas = new Map();

  for (const j of dados || []) {
    if (!jornadas.has(j.dia_semana)) {
      jornadas.set(j.dia_semana, j);
    }
  }

  const dias = [
    "Segunda-feira",
    "Terça-feira",
    "Quarta-feira",
    "Quinta-feira",
    "Sexta-feira",
    "Sábado",
    "Domingo",
  ];

  const lista = $("schedule-list");

  lista.replaceChildren();

  let total = 0;

  dias.forEach((dia, i) => {
    const j = jornadas.get(i + 1);

    const linha = elemento("div", "", "schedule-item");

    const cabecalho = elemento("div", "", "schedule-heading");

    cabecalho.append(
      elemento("span", dia),

      elemento("strong", formatarMinutos(j?.minutos_previstos)),
    );

    linha.append(cabecalho);

    let horarios = "Não configurado";

    if (j) {
      total += j.minutos_previstos;

      if (!j.minutos_previstos) {
        horarios = "Descanso";
      } else if (j.entrada_1 && j.saida_1) {
        horarios = `${j.entrada_1.slice(0, 5)} – ` + j.saida_1.slice(0, 5);

        if (j.entrada_2 && j.saida_2) {
          horarios +=
            ` | ${j.entrada_2.slice(0, 5)} – ` + j.saida_2.slice(0, 5);
        }
      } else {
        horarios = "Horários não cadastrados";
      }
    }

    linha.append(elemento("p", horarios, "muted"));

    lista.append(linha);
  });

  $("weekly-total").textContent =
    jornadas.size === 7 ? formatarMinutos(total) : "Incompleta";
}

// ========================================
// 23. RELATORIOS - CONFIGURACOES
// ========================================

const statusDia = {
  concluido: "Concluído",
  em_andamento: "Em andamento",
  incompleto: "Incompleto",
  inconsistente: "Inconsistente",
  sem_registro: "Sem registro",
  sem_jornada: "Sem jornada cadastrada",
  futuro: "Dia futuro",
};

function formatarMarcacaoRelatorio(ponto, curto = false) {
  if (typeof textoMarcacaoRelatorio === "function") {
    return textoMarcacaoRelatorio(ponto, curto);
  }

  const tipo = curto
    ? ponto.tipo === "entrada"
      ? "E"
      : "S"
    : nomeTipo(ponto.tipo);

  return `${tipo} ${formatarHorario(ponto.horario)}`;
}

// ========================================
// 24. CALCULAR TOTAIS DO RELATORIO
// ========================================


function calcularTotais(resumo) {
  const totais = {
    previsto: 0,
    trabalhado: 0,
    positivo: 0,
    negativo: 0,
    saldo: 0,
    pendentes: 0,
  };

  for (const dia of resumo) {
    if (dia.status === "futuro") continue;

    totais.previsto +=
      dia.minutos_previstos || 0;

    totais.trabalhado +=
      dia.minutos_trabalhados || 0;

    if (
      ["concluido", "em_andamento"].includes(dia.status) &&
      dia.saldo_minutos != null
    ) {
      totais.saldo += dia.saldo_minutos;

      if (dia.saldo_minutos > 0) {
        totais.positivo += dia.saldo_minutos;
      } else {
        totais.negativo += dia.saldo_minutos;
      }

    } else if (dia.status !== "em_andamento") {
      totais.pendentes++;
    }
  }

  return totais;
}

// ========================================
// 25. ORGANIZAR INFORMACOES DO RELATORIO
// ========================================

function organizarRelatorio(dados) {
  const pontos = new Map();
  const notas = new Map();
  const excecoes = new Map();

  for (const ponto of dados.pontos) {
    const dia = dataISO(ponto.horario);

    if (!pontos.has(dia)) {
      pontos.set(dia, []);
    }

    pontos.get(dia).push(ponto);
  }

  for (const anotacao of dados.anotacoes) {
    notas.set(anotacao.data_referencia, anotacao.observacao);
  }

  for (const excecao of dados.excecoes) {
    excecoes.set(excecao.data_referencia, excecao);
  }

  return dados.resumo.map((dia) => ({
    ...dia,

    pontos: pontos.get(dia.dia) || [],

    anotacao: notas.get(dia.dia) || "",

    excecao: excecoes.get(dia.dia) || null,
  }));
}

// ========================================
// 26. IDENTIFICAR PONTOS CORRIGIDOS
// ========================================

async function identificarCorrecoes(pontos, idUsuario) {
  const faltantes = pontos.filter(
    (ponto) => !Object.prototype.hasOwnProperty.call(ponto, "ajuste"),
  );

  const ids = faltantes.map((ponto) => ponto.id);

  const ultimas = new Map();

  for (let i = 0; i < ids.length; i += 100) {
    for (let inicio = 0; ; inicio += 500) {
      const dados = exigirSucesso(
        await db
          .from("correcoes_ponto")
          .select("id,registro_id,acao")
          .eq("usuario_id", idUsuario)
          .in("registro_id", ids.slice(i, i + 100))
          .order("id", {
            ascending: false,
          })
          .range(inicio, inicio + 499),
      );

      if (usuario?.id !== idUsuario) {
        throw new Error("A sessão foi alterada.");
      }

      for (const correcao of dados) {
        if (!ultimas.has(correcao.registro_id)) {
          ultimas.set(correcao.registro_id, correcao.acao);
        }
      }

      if (dados.length < 500) break;
    }
  }

  return pontos.map((ponto) => ({
    ...ponto,

    ajuste: ponto.ajuste ?? ultimas.get(ponto.id) ?? null,
  }));
}

// ========================================
// 27. EXIBIR RELATORIO
// ========================================

function exibirRelatorio(dias, totais) {
  for (const [id, valor, sinal] of [
    ["total-planned", totais.previsto, false],
    ["total-worked", totais.trabalhado, false],
    ["total-positive", totais.positivo, true],
    ["total-negative", totais.negativo, false],
    ["total-balance", totais.saldo, true],
  ]) {
    $(id).textContent = formatarMinutos(valor, sinal);
  }

  $("total-balance").className =
    totais.saldo > 0 ? "positive" : totais.saldo < 0 ? "negative" : "";

  $("total-positive").classList.toggle(
  "positive",
  totais.positivo > 0
);

$("total-negative").classList.toggle(
  "negative",
  totais.negativo < 0
);

  $("pending-days").textContent = `${totais.pendentes} dia(s) pendente(s)`;

  const lista = $("report-days");

  lista.replaceChildren();

  for (const dia of dias) {
    const item = elemento("article", "", "day-item");

    const cabecalho = elemento("div", "", "day-heading");

    cabecalho.append(
      elemento("strong", formatarData(dia.dia)),

      elemento(
        "span",
        formatarMinutos(dia.saldo_minutos, true),
        dia.saldo_minutos > 0
          ? "positive"
          : dia.saldo_minutos < 0
            ? "negative"
            : "muted",
      ),
    );

    item.append(
      cabecalho,

      elemento("p", rotuloDiaRelatorio(dia), "muted"),

      elemento(
        "p",
        `Previsto: ${formatarMinutos(dia.minutos_previstos)} | ` +
          `Trabalhado: ${formatarMinutos(dia.minutos_trabalhados)}`,
        "day-details",
      ),
    );

    if (dia.pontos.length) {
      item.append(
        elemento(
          "p",
          dia.pontos
            .map((ponto) => formatarMarcacaoRelatorio(ponto))
            .join("\n"),
          "day-punches",
        ),
      );
    }

    const texto = textoAnotacaoRelatorio(dia);

    if (texto.trim()) {
      item.append(elemento("div", texto, "day-note"));
    }

    lista.append(item);
  }

  $("report-content").classList.remove("hidden");
}

// ========================================
// 28. CONSULTAR RELATORIO NO SUPABASE
// ========================================

async function carregarRelatorio() {
  if (!usuario) return null;

  const idUsuario = usuario.id;
  const inicio = $("report-start").value;
  const fim = $("report-end").value;

  invalidarRelatorio();

  if (!acessoOnlineDisponivel()) {
    throw new Error(
      "Conecte-se à internet e valide sua sessão para consultar o relatório.",
    );
  }

  if (
    !inicio ||
    !fim ||
    inicio > fim ||
    (Date.parse(fim) - Date.parse(inicio)) / 86400000 > 365
  ) {
    throw new Error("Selecione um período válido de até 366 dias.");
  }

  if (
    typeof rotuloDiaRelatorio !== "function" ||
    typeof textoAnotacaoRelatorio !== "function"
  ) {
    throw new Error("Confira se jornada.js foi carregado.");
  }

  mensagem("report-message", "Consultando informações...", "aviso");

  const dados = exigirSucesso(
    await db.rpc("relatorio_periodo_com_excecoes", {
      p_inicio: inicio,
      p_fim: fim,
    }),
  );

  if (usuario?.id !== idUsuario) return null;

  if (
    !dados ||
    !["resumo", "pontos", "anotacoes", "excecoes"].every((chave) =>
      Array.isArray(dados[chave]),
    )
  ) {
    throw new Error("Resposta de relatório inválida.");
  }

  dados.pontos = await identificarCorrecoes(dados.pontos, idUsuario);

  if (usuario?.id !== idUsuario) return null;

  let pendentesOffline = null;

  try {
    pendentesOffline = await PontoSync.quantidadePendente(idUsuario);
  } catch (error) {
    console.error(error);
  }

  if (usuario?.id !== idUsuario) return null;

  const dias = organizarRelatorio(dados);

  const totais = calcularTotais(dados.resumo);

  exibirRelatorio(dias, totais);

  let aviso = "";

  if (pendentesOffline > 0) {
    aviso =
      ` Existem ${pendentesOffline} marcação(ões) ` +
      "na fila local. Sincronize antes de considerar os totais definitivos.";
  } else if (pendentesOffline === null) {
    aviso = " Não foi possível verificar a fila local.";
  }

  if (localStorage.getItem(chavePendente(idUsuario))) {
    aviso += " Existe uma tentativa online aguardando confirmação.";
  }

  if (
  dados.resumo.some(
    dia =>
      dia.status === "em_andamento" &&
      dia.saldo_minutos != null
  )
) {
  aviso += " O saldo do dia atual é provisório.";
}
  mensagem(
    "report-message",
    "Relatório atualizado com os dados do banco." + aviso,
    aviso ? "aviso" : "sucesso",
  );

  return {
    inicio,
    fim,
    dias,
    totais,
    nome: perfil.nome,
    avisoLocal: aviso,
  };
}

$("load-report").addEventListener("click", () => {
  void executar(carregarRelatorio, "report-message");
});

["report-start", "report-end"].forEach((id) => {
  $(id).addEventListener("change", () => {
    invalidarRelatorio();

    mensagem("report-message", "Consulte o novo período.");
  });
});

// ========================================
// 29. GERAR PDF MONOCROMATICO
// ========================================

function gerarPDF({ inicio, fim, dias, totais, nome, avisoLocal = "" }) {
  if (!window.jspdf?.jsPDF) {
    throw new Error("Biblioteca de PDF indisponível.");
  }

  const doc = new window.jspdf.jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  if (typeof doc.autoTable !== "function") {
    throw new Error("Biblioteca de tabelas PDF indisponível.");
  }

  const grafite = [38, 38, 38];

  const tabela = {
    headStyles: {
      fillColor: grafite,
      textColor: 255,
    },

    alternateRowStyles: {
      fillColor: [245, 245, 245],
    },

    margin: {
      top: 14,
      bottom: 20,
      left: 14,
      right: 14,
    },
  };

  // CABECALHO

  doc.setFillColor(...grafite);
  doc.rect(0, 0, 210, 32, "F");

  doc.setTextColor(255);
  doc.setFontSize(20);

  doc.text("PONTO DIGITAL", 14, 14);

  doc.setFontSize(10);

  doc.text("Relatório individual de jornada", 14, 23);

  doc.setTextColor(35);
  doc.setFontSize(11);

  doc.text(`Colaborador: ${nome}`, 14, 42);

  doc.text(`Período: ${formatarData(inicio)} a ${formatarData(fim)}`, 14, 49);

  // RESUMO DE HORAS

  doc.autoTable({
    ...tabela,

    startY: 57,

    head: [["Previstas*", "Trabalhadas*", "Positivas", "Negativas", "Saldo"]],

    body: [
      [
        formatarMinutos(totais.previsto),
        formatarMinutos(totais.trabalhado),
        formatarMinutos(totais.positivo, true),
        formatarMinutos(totais.negativo),
        formatarMinutos(totais.saldo, true),
      ],
    ],

    styles: {
      fontSize: 9,
    },
  });

  let y = doc.lastAutoTable.finalY + 7;

  doc.setFontSize(9);

  doc.text(
    `${totais.pendentes} dia(s) pendente(s). ` +
      "Saldo de dias concluídos e saldo provisório do dia atual.",
    14,
    y,
  );

  const linhas = doc.splitTextToSize(
    "* Previstas até hoje, quando cadastradas. " +
      "Trabalhadas incluem pares fechados de dias pendentes, " +
      "quando calculáveis.",
    182,
  );

  doc.text(linhas, 14, y + 5);

  y += 5 + linhas.length * 4;

  // AVISO DE REGISTROS LOCAIS

  if (avisoLocal.trim()) {
    const aviso = doc.splitTextToSize("ATENÇÃO: " + avisoLocal.trim(), 182);

    doc.text(aviso, 14, y + 5);

    y += 5 + aviso.length * 4;
  }

  // HISTORICO DIARIO

  doc.autoTable({
    ...tabela,

    startY: y + 5,

    head: [["Data", "Marcações", "Prev.", "Trab.", "Saldo", "Situação"]],

    body: dias.map((dia) => [
      formatarData(dia.dia),

      dia.pontos
        .map((ponto) => formatarMarcacaoRelatorio(ponto, true))
        .join("\n") || "-",

      formatarMinutos(dia.minutos_previstos),

      formatarMinutos(dia.minutos_trabalhados),

      formatarMinutos(dia.saldo_minutos, true),

      rotuloDiaRelatorio(dia),
    ]),

    styles: {
      fontSize: 8,
      cellPadding: 2.3,
      overflow: "linebreak",
      valign: "middle",
    },

    columnStyles: {
      0: { cellWidth: 23 },
      1: { cellWidth: 47 },
      2: { cellWidth: 21 },
      3: { cellWidth: 21 },
      4: { cellWidth: 21 },
      5: { cellWidth: 49 },
    },
  });

  // ANOTACOES E EXCECOES

  y = doc.lastAutoTable.finalY + 12;

  if (y > 245) {
    doc.addPage();
    y = 18;
  }

  doc.setTextColor(...grafite);
  doc.setFontSize(13);

  doc.text("Anotações e observações do período", 14, y);

  const notas = dias.filter((dia) => textoAnotacaoRelatorio(dia).trim());

  doc.autoTable({
    ...tabela,

    startY: y + 5,

    head: [["Data", "Observações"]],

    body: notas.length
      ? notas.map((dia) => [formatarData(dia.dia), textoAnotacaoRelatorio(dia)])
      : [["-", "Nenhuma anotação registrada."]],

    styles: {
      fontSize: 10,
      overflow: "linebreak",
      valign: "top",
    },

    columnStyles: {
      0: { cellWidth: 28 },
    },
  });

  y = doc.lastAutoTable.finalY + 8;

  if (y > 245) {
    doc.addPage();
    y = 18;
  }

  doc.setFontSize(9);
  doc.setTextColor(85);

  doc.text(
    "Pontos anulados não participam do cálculo. " +
      "Exceções ajustam a jornada prevista. " +
      "O saldo é de controle pessoal, não de folha de pagamento.",
    14,
    y,
    { maxWidth: 182 },
  );

  // RODAPE E NUMERACAO

  const paginas = doc.getNumberOfPages();

  for (let pagina = 1; pagina <= paginas; pagina++) {
    doc.setPage(pagina);

    doc.setDrawColor(210);
    doc.line(14, 280, 196, 280);

    doc.setFontSize(8);
    doc.setTextColor(100);

    doc.text("Controle pessoal de jornada | E: entrada | S: saída", 14, 285);

    doc.text(`${pagina} / ${paginas}`, 196, 285, { align: "right" });
  }

  doc.save(`Ponto-Digital_${inicio}_${fim}.pdf`);
}

// ========================================
// 30. EXPORTAR PDF
// ========================================

$("download-pdf").addEventListener("click", () => {
  void executar(async () => {
    if (!usuario) return;

    if (!acessoOnlineDisponivel()) {
      throw new Error(
        "Conecte-se à internet para gerar o relatório atualizado.",
      );
    }

    const idUsuario = usuario.id;

    const possuiPendencia = await temPendencia();

    if (
      possuiPendencia &&
      !window.confirm(
        "Há informações locais não confirmadas. " +
          "O PDF incluirá somente os dados armazenados no banco.\n\n" +
          "Deseja continuar?",
      )
    )
      return;

    if (usuario?.id !== idUsuario) return;

    const relatorio = await carregarRelatorio();

    if (!relatorio || usuario?.id !== idUsuario) return;

    if (possuiPendencia) {
      relatorio.avisoLocal +=
        " Podem existir registros ou anotações " +
        "locais ainda não confirmados.";
    }

    gerarPDF(relatorio);

    mensagem(
      "report-message",
      "PDF gerado com os dados consultados." + relatorio.avisoLocal,
      relatorio.avisoLocal ? "aviso" : "sucesso",
    );
  }, "report-message");
});

// ========================================
// 31. ATUALIZAR AO RETORNAR
// ========================================

function atualizarAoRetornar() {
  if (!usuario) return;

  if (ocupado) {
    atualizacaoPendente = true;

    return;
  }

  // ======================================
  // REVALIDAR SESSAO LOCAL
  // ======================================

  if (acessoSomenteLocal()) {
    if (navigator.onLine !== false) {
      void executar(revalidarSessaoLocal, "app-message");

      return;
    }

    if (!SessaoLocal.ler(usuario.id)) {
      mostrarLogin();

      mensagem(
        "login-message",
        "O acesso offline expirou. Entre novamente com internet.",
        "aviso",
      );

      return;
    }

    // Consultar exclusivamente o
    // armazenamento local.

    if (abaAtual === "ponto") {
      void executar(atualizarPontosSessaoLocal, "app-message");
    }

    return;
  }

  // ======================================
  // ATUALIZAR ABA PONTO
  // ======================================

  if (abaAtual === "ponto") {
    void executar(async () => {
      const idUsuario = usuario.id;

      await atualizarPonto();

      if (
        usuario?.id === idUsuario &&
        acessoOnlineDisponivel() &&
        !anotacaoCarregada
      ) {
        try {
          await carregarAnotacao();
        } catch (error) {
          mensagem(
            "note-message",
            error.message || "Não foi possível recuperar a anotação.",
            "aviso",
          );
        }
      }
    }, "app-message");

    return;
  }

  // Outras consultas exigem internet.

  if (!acessoOnlineDisponivel()) return;

  // Sincronizar mesmo em outras abas.

  void executar(
    async () => {
      if (!usuario) return;

      const idUsuario = usuario.id;

      const total = await PontoSync.quantidadePendente(idUsuario);

      if (usuario?.id !== idUsuario) return;

      if (total > 0 || localStorage.getItem(chavePendente(idUsuario))) {
        await atualizarPonto();
      }

      if (
        usuario?.id === idUsuario &&
        abaAtual === "historico" &&
        typeof edicaoHistorico !== "undefined" &&
        !edicaoHistorico
      ) {
        await carregarHistorico(true);
      }
    },
    abaAtual === "historico" ? "history-message" : "app-message",
  );
}

// ========================================
// 32. SOLICITAR ATUALIZACAO
// ========================================

function solicitarAtualizacao() {
  if (!usuario) return;

  if (ocupado) {
    atualizacaoPendente = true;

    return;
  }

  atualizarAoRetornar();
}

// ========================================
// 33. EVENTOS DE CONEXAO
// ========================================

window.addEventListener("online", () => {
  if (!usuario) {
    return;
  }

  statusConexao(
    "● Conexão restabelecida — verificando registros...",
    "pendente",
  );

  atualizarControles();

  solicitarAtualizacao();
});

window.addEventListener("offline", () => {
  if (!usuario) return;

  invalidarRelatorio();

  statusConexao("● Sem conexão", "pendente");

  atualizarControles();

  solicitarAtualizacao();
});

// ========================================
// 34. RETORNO AO APLICATIVO
// ========================================

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    solicitarAtualizacao();
  }
});

// ========================================
// 35. ALTERACOES ENTRE ABAS DO NAVEGADOR
// ========================================

window.addEventListener("storage", (event) => {
  // Atualizar tema.

  if (event.key === CHAVE_TEMA) {
    temaEscolhido = ["auto", "light", "dark"].includes(event.newValue)
      ? event.newValue
      : "auto";

    aplicarTema();
  }

  // Verificar revogacao da sessao local.

  if (
    typeof SessaoLocal !== "undefined" &&
    event.key === SessaoLocal.CHAVE &&
    usuario &&
    !SessaoLocal.ler(usuario.id)
  ) {
    mostrarLogin();

    return;
  }

  if (!usuario) return;

  // Atualizar tentativas pendentes.

  if (
    [chavePendente(usuario.id), `ponto-ajuste:${usuario.id}`].includes(
      event.key,
    )
  ) {
    invalidarRelatorio();

    solicitarAtualizacao();
  }
});

// ========================================
// 36. PROTEGER DADOS NAO PRESERVADOS
// ========================================

window.addEventListener("beforeunload", (event) => {
  if (usuario && temRascunho() && !rascunhoPreservado()) {
    event.preventDefault();

    event.returnValue = "";
  }
});

// ========================================
// 37. INICIALIZAR APLICATIVO
// ========================================

function iniciarAplicativo() {
  // Inserir seletores de tema.

  inserirSeletorTema($("tab-perfil"), "theme-select-profile");

  inserirSeletorTema(
    document.querySelector(".login-card"),
    "theme-select-login",
    true,
  );

  aplicarTema();

  atualizarRelogio();

  let ultimoDia = dataISO();

  setInterval(() => {
    atualizarRelogio();

    const hoje = dataISO();

    // Detectar mudanca de dia.

    if (hoje !== ultimoDia) {
      ultimoDia = hoje;

      diaConsultado = null;

      if ($("history-date")) {
        $("history-date").max = hoje;
      }

      if (usuario) {
        invalidarRelatorio();

        solicitarAtualizacao();
      }
    }

    // Encerrar acesso local expirado.

    if (
      usuario &&
      !ocupado &&
      acessoSomenteLocal() &&
      navigator.onLine === false &&
      typeof SessaoLocal !== "undefined" &&
      !SessaoLocal.ler(usuario.id)
    ) {
      mostrarLogin();

      mensagem(
        "login-message",
        "O acesso offline expirou. Conecte-se à internet para entrar.",
        "aviso",
      );
    }
  }, 1000);

  // ======================================
  // VALIDAR CARREGAMENTO DOS MODULOS
  // ======================================

  const modulosDisponiveis =
    typeof PontoOffline !== "undefined" &&
    typeof PontoSync !== "undefined" &&
    typeof SessaoLocal !== "undefined" &&
    typeof sessaoSomenteLocal !== "undefined" &&
    typeof abrirSessaoLocal === "function" &&
    typeof revalidarSessaoLocal === "function" &&
    typeof consultarEstadoLocal === "function" &&
    typeof exibirPontosIntegrados === "function" &&
    typeof exibirStatusOffline === "function" &&
    typeof carregarPontos === "function" &&
    typeof atualizarPonto === "function" &&
    typeof atualizarPontoInterno === "function" &&
    typeof registrarPonto === "function" &&
    typeof registrarPontoLocal === "function" &&
    typeof carregarHistorico === "function" &&
    typeof carregarCentralJornada === "function";

  if (!modulosDisponiveis) {
    mostrarLogin();

    $("login-button").disabled = true;

    mensagem(
      "login-message",
      "Falha ao carregar os módulos do aplicativo. " +
        "Confira os arquivos e as importações no index.html.",
      "erro",
    );

    return;
  }

  void verificarSessao();
}

// ========================================
// 38. AGUARDAR TODOS OS SCRIPTS
// ========================================

if (document.readyState === "complete") {
  iniciarAplicativo();
} else {
  document.addEventListener("DOMContentLoaded", iniciarAplicativo, {
    once: true,
  });
}
