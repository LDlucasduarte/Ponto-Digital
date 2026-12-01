"use strict";

// ========================================
// 01. CONFIGURACOES DO INDEXEDDB
// ========================================

function criarBancoOffline(nomeBanco = "ponto_digital") {
  const VERSAO = 1;

  const PENDENTES = "pontos_pendentes";
  const CACHE = "pontos_cache";
  const PERFIL = "perfil_cache";
  const ANOTACOES = "anotacoes_pendentes";

  const FUSO_LOCAL = "America/Sao_Paulo";

  // ====================================
  // 02. ABRIR OU CRIAR BANCO LOCAL
  // ====================================

  function abrir() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB indisponível neste navegador."));

        return;
      }

      const req = indexedDB.open(nomeBanco, VERSAO);

      let bloqueado = false;

      req.onupgradeneeded = () => {
        const banco = req.result;

        if (!banco.objectStoreNames.contains(PENDENTES)) {
          const store = banco.createObjectStore(
            PENDENTES,

            {
              keyPath: ["usuario_id", "id"],
            },
          );

          store.createIndex("usuario_id", "usuario_id");
        }

        if (!banco.objectStoreNames.contains(CACHE)) {
          const store = banco.createObjectStore(
            CACHE,

            {
              keyPath: ["usuario_id", "data"],
            },
          );

          store.createIndex("usuario_id", "usuario_id");
        }

        if (!banco.objectStoreNames.contains(PERFIL)) {
          banco.createObjectStore(
            PERFIL,

            {
              keyPath: "usuario_id",
            },
          );
        }

        if (!banco.objectStoreNames.contains(ANOTACOES)) {
          banco.createObjectStore(
            ANOTACOES,

            {
              keyPath: ["usuario_id", "data_referencia"],
            },
          );
        }
      };

      req.onsuccess = () => {
        const banco = req.result;

        if (bloqueado) {
          banco.close();

          return;
        }

        banco.onversionchange = () => {
          banco.close();
        };

        resolve(banco);
      };

      req.onerror = () => {
        reject(req.error || new Error("Falha ao abrir o banco local."));
      };

      req.onblocked = () => {
        bloqueado = true;

        reject(
          new Error("Banco local bloqueado. Feche outras abas do aplicativo."),
        );
      };
    });
  }

  // ====================================
  // 03. CONTROLAR TRANSACOES
  // ====================================

  async function transacao(tabelas, modo, operacao) {
    const banco = await abrir();

    return new Promise((resolve, reject) => {
      let tx;

      let resultado;

      let erroInterno;

      try {
        if (modo === "readwrite") {
          try {
            tx = banco.transaction(
              tabelas,

              modo,

              {
                durability: "strict",
              },
            );
          } catch (erro) {
            if (!(erro instanceof TypeError)) {
              throw erro;
            }

            tx = banco.transaction(tabelas, modo);
          }
        } else {
          tx = banco.transaction(tabelas, modo);
        }
      } catch (erro) {
        banco.close();

        reject(erro);

        return;
      }

      function definirResultado(valor) {
        resultado = valor;
      }

      function falhar(erro) {
        erroInterno = erro;

        try {
          tx.abort();
        } catch {
          banco.close();

          reject(erro);
        }
      }

      function receber(req, callback) {
        req.onsuccess = () => {
          try {
            callback(req.result);
          } catch (erro) {
            falhar(erro);
          }
        };
      }

      // Confirmar somente quando toda
      // a transacao estiver concluida.

      tx.oncomplete = () => {
        banco.close();

        resolve(resultado);
      };

      tx.onabort = () => {
        banco.close();

        reject(
          erroInterno || tx.error || new Error("Transação local cancelada."),
        );
      };

      try {
        operacao(tx, definirResultado, receber);
      } catch (erro) {
        falhar(erro);
      }
    });
  }

  // ====================================
  // 04. VALIDACOES
  // ====================================

  function validarUUID(valor) {
    return (
      typeof valor === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        valor,
      )
    );
  }

  function validarUsuario(idUsuario) {
    if (!validarUUID(idUsuario)) {
      throw new Error("Identificador de usuário inválido.");
    }
  }

  function validarData(data) {
    if (
      typeof data !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data) ||
      !Number.isFinite(Date.parse(data)) ||
      new Date(data).toISOString().slice(0, 10) !== data
    ) {
      throw new Error("Data de referência inválida.");
    }
  }

  function dataLocal(horario) {
    const partes = new Intl.DateTimeFormat(
      "pt-BR",

      {
        timeZone: FUSO_LOCAL,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      },
    ).formatToParts(new Date(horario));

    const valor = (tipo) => partes.find((p) => p.type === tipo).value;

    return `${valor("year")}-` + `${valor("month")}-` + valor("day");
  }

  function validarPonto(ponto) {
    if (!ponto) {
      throw new Error("Marcação não informada.");
    }

    validarUsuario(ponto.usuario_id);

    if (!validarUUID(ponto.id)) {
      throw new Error("Identificador de ponto inválido.");
    }

    if (!["entrada", "saida"].includes(ponto.tipo)) {
      throw new Error("Tipo de marcação inválido.");
    }

    if (
      typeof ponto.horario !== "string" ||
      !Number.isFinite(Date.parse(ponto.horario))
    ) {
      throw new Error("Horário da marcação inválido.");
    }
  }

  // ====================================
  // 05. GUARDAR PONTO PENDENTE
  // ====================================

  async function guardarPonto(ponto) {
    validarPonto(ponto);

    const registro = {
      id: ponto.id,

      usuario_id: ponto.usuario_id,

      horario: new Date(ponto.horario).toISOString(),

      tipo: ponto.tipo,

      origem: "offline",

      criado_em_local: new Date().toISOString(),
    };

    return transacao(
      [PENDENTES],

      "readwrite",

      (tx, definirResultado, receber) => {
        const store = tx.objectStore(PENDENTES);

        // ADD, e nao PUT.
        // Impede sobrescrever um ponto
        // ja existente com o mesmo ID.

        receber(
          store.add(registro),

          () => {
            definirResultado(registro);
          },
        );
      },
    );
  }

  // ====================================
  // 06. CONSULTAR PONTOS PENDENTES
  // ====================================

  async function listarPendentes(idUsuario) {
    validarUsuario(idUsuario);

    return transacao(
      [PENDENTES],

      "readonly",

      (tx, definirResultado, receber) => {
        const indice = tx.objectStore(PENDENTES).index("usuario_id");

        receber(
          indice.getAll(idUsuario),

          (registros) => {
            registros.sort(
              (a, b) =>
                Date.parse(a.horario) - Date.parse(b.horario) ||
                a.id.localeCompare(b.id),
            );

            definirResultado(registros);
          },
        );
      },
    );
  }

  // ====================================
  // 07. ARMAZENAR CACHE DE UM DIA
  // ====================================

  async function salvarCacheDia(idUsuario, data, registros) {
    validarUsuario(idUsuario);

    validarData(data);

    if (!Array.isArray(registros)) {
      throw new Error("Lista de marcações inválida.");
    }

    for (const registro of registros) {
      validarPonto(registro);

      if (
        registro.usuario_id !== idUsuario ||
        dataLocal(registro.horario) !== data
      ) {
        throw new Error(
          "Marcação não pertence ao usuário ou à data consultada.",
        );
      }
    }

    const cache = {
      usuario_id: idUsuario,

      data,

      registros,

      completo: true,

      consultado_em: new Date().toISOString(),
    };

    return transacao(
      [CACHE],

      "readwrite",

      (tx, definirResultado, receber) => {
        receber(
          tx.objectStore(CACHE).put(cache),

          () => {
            definirResultado(cache);
          },
        );
      },
    );
  }

  // ====================================
  // 08. CONSULTAR CACHE DO DIA
  // ====================================

  async function consultarCacheDia(idUsuario, data) {
    validarUsuario(idUsuario);

    validarData(data);

    return transacao(
      [CACHE],

      "readonly",

      (tx, definirResultado, receber) => {
        receber(
          tx.objectStore(CACHE).get([idUsuario, data]),

          (resultado) => {
            definirResultado(resultado || null);
          },
        );
      },
    );
  }

  // ====================================
  // 09. CONFIRMAR PONTO SINCRONIZADO
  // ====================================

  async function confirmarPonto(idUsuario, idRegistro, respostaServidor) {
    validarUsuario(idUsuario);

    validarPonto(respostaServidor);

    if (
      respostaServidor.usuario_id !== idUsuario ||
      respostaServidor.id !== idRegistro ||
      respostaServidor.origem !== "offline" ||
      !Number.isFinite(Date.parse(respostaServidor.recebido_em))
    ) {
      throw new Error("Confirmação do servidor inválida.");
    }

    // Atualizar o cache e remover a pendencia
    // dentro da mesma transacao.

    return transacao(
      [PENDENTES, CACHE],

      "readwrite",

      (tx, definirResultado, receber) => {
        const pendentes = tx.objectStore(PENDENTES);

        const cacheStore = tx.objectStore(CACHE);

        const chave = [idUsuario, idRegistro];

        receber(
          pendentes.get(chave),

          (pendente) => {
            if (!pendente) {
              definirResultado(false);

              return;
            }

            // Conferir se os dados
            // originais foram preservados.

            if (
              Date.parse(pendente.horario) !==
                Date.parse(respostaServidor.horario) ||
              pendente.tipo !== respostaServidor.tipo
            ) {
              throw new Error(
                "Os dados confirmados diferem da marcação local.",
              );
            }

            const data = dataLocal(pendente.horario);

            receber(
              cacheStore.get([idUsuario, data]),

              (cacheAtual) => {
                const cache = cacheAtual || {
                  usuario_id: idUsuario,

                  data,

                  registros: [],

                  consultado_em: null,
                };

                const existe = cache.registros.some((p) => p.id === idRegistro);

                if (!existe) {
                  cache.registros.push(respostaServidor);
                }

                cache.registros.sort(
                  (a, b) =>
                    Date.parse(a.horario) - Date.parse(b.horario) ||
                    a.id.localeCompare(b.id),
                );

                // Cache parcial ate
                // uma nova consulta.

                cache.completo = false;

                cacheStore.put(cache);

                pendentes.delete(chave);

                definirResultado(true);
              },
            );
          },
        );
      },
    );
  }

  // ====================================
  // 10. VERIFICAR DISPONIBILIDADE
  // ====================================

  async function verificar() {
    const banco = await abrir();

    const informacoes = {
      nome: banco.name,

      versao: banco.version,

      tabelas: Array.from(banco.objectStoreNames),
    };

    banco.close();

    return informacoes;
  }

  // ====================================
  // 11. FUNCOES PUBLICAS DO MODULO
  // ====================================

  return Object.freeze({
    verificar,

    guardarPonto,

    listarPendentes,

    salvarCacheDia,

    consultarCacheDia,

    confirmarPonto,
  });
}

// ========================================
// 12. BANCO LOCAL DO APLICATIVO
// ========================================

const PontoOffline = criarBancoOffline();
