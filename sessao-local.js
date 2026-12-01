"use strict";

// ========================================
// 01. CONTROLE DE ACESSO LOCAL
// ========================================

let sessaoSomenteLocal = false;

const SessaoLocal = (() => {
  const CHAVE = "ponto-digital:sessao-local";

  const DIAS = 7;

  const DURACAO = DIAS * 24 * 60 * 60 * 1000;

  // ======================================
  // 02. SALVAR AUTORIZACAO LOCAL
  // ======================================

  function salvar(user, perfil) {
    if (!user?.id || !perfil?.id || user.id !== perfil.id) {
      throw new Error("Perfil inválido para acesso local.");
    }

    const agora = Date.now();

    const dados = {
      usuario_id: user.id,

      nome: perfil.nome,

      validado_em: agora,

      expira_em: agora + DURACAO,
    };

    const valor = JSON.stringify(dados);

    localStorage.setItem(CHAVE, valor);

    if (localStorage.getItem(CHAVE) !== valor) {
      throw new Error("Não foi possível preservar o acesso local.");
    }

    return dados;
  }

  // ======================================
  // 03. RECUPERAR AUTORIZACAO LOCAL
  // ======================================

  function ler(idEsperado = null) {
    try {
      const bruto = localStorage.getItem(CHAVE);

      if (!bruto) return null;

      const dados = JSON.parse(bruto);

      const agora = Date.now();

      if (
        !dados ||
        typeof dados.usuario_id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          dados.usuario_id,
        ) ||
        typeof dados.nome !== "string" ||
        !Number.isFinite(dados.validado_em) ||
        !Number.isFinite(dados.expira_em) ||
        dados.expira_em !== dados.validado_em + DURACAO ||
        agora < dados.validado_em ||
        agora >= dados.expira_em
      ) {
        return null;
      }

      if (idEsperado && dados.usuario_id !== idEsperado) {
        return null;
      }

      return dados;
    } catch {
      return null;
    }
  }

  // ======================================
  // 04. REVOGAR ACESSO LOCAL
  // ======================================

  function revogar() {
    try {
      localStorage.removeItem(CHAVE);
    } catch (error) {
      console.error("Falha ao remover a autorização local.", error);
    }
  }

  // ======================================
  // 05. FUNCOES PUBLICAS
  // ======================================

  return Object.freeze({
    CHAVE,

    salvar,

    ler,

    revogar,
  });
})();

// ========================================
// 06. ABRIR APLICATIVO SEM INTERNET
// ========================================

async function abrirSessaoLocal() {
  const dados = SessaoLocal.ler();

  if (!dados) {
    mostrarLogin();

    mensagem(
      "login-message",

      "Nenhum acesso offline válido. " + "Conecte-se à internet para entrar.",

      "aviso",
    );

    return false;
  }

  const user = {
    id: dados.usuario_id,

    email: "",
  };

  const perfilLocal = {
    id: dados.usuario_id,

    nome: dados.nome,
  };

  await mostrarAplicativo(
    user,

    perfilLocal,
  );

  return true;
}

// ========================================
// 07. REVALIDAR AO RECUPERAR A INTERNET
// ========================================

async function revalidarSessaoLocal() {
  if (!usuario || !sessaoSomenteLocal) {
    return;
  }

  if (navigator.onLine === false) {
    return;
  }

  const idUsuario = usuario.id;

  statusConexao(
    "● Validando sessão no Supabase...",

    "pendente",
  );

  const resposta = await db.auth.getUser();

  if (usuario?.id !== idUsuario) return;

  if (resposta.error) {
    const erro = resposta.error;

    const sessaoInvalida =
      [401, 403].includes(erro.status) ||
      [
        "session_not_found",

        "refresh_token_not_found",

        "refresh_token_already_used",

        "bad_jwt",

        "user_not_found",
      ].includes(erro.code) ||
      erro.name === "AuthSessionMissingError";

    if (sessaoInvalida) {
      SessaoLocal.revogar();

      mostrarLogin();

      mensagem(
        "login-message",

        "Sua sessão precisa ser renovada. " +
          "Entre novamente. Os pontos locais foram preservados.",

        "aviso",
      );

      return;
    }

    statusConexao(
      "● Não foi possível validar a sessão",

      "falha",
    );

    throw erro;
  }

  const user = resposta.data?.user;

  if (!user || user.id !== idUsuario) {
    SessaoLocal.revogar();

    mostrarLogin();

    mensagem(
      "login-message",

      "Não foi possível confirmar a conta. " + "Entre novamente.",

      "aviso",
    );

    return;
  }

  // Recuperar o perfil oficial e realizar
  // a sincronizacao pela rotina existente.

  await mostrarAplicativo(user);
}
