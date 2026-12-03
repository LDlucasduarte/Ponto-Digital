"use strict";

// ========================================
// 01. CONTROLE DE VERSAO DO CACHE
// ========================================

const VERSAO = "v12.4";

const PREFIXO = `ponto-digital:${self.registration.scope}:`;

const CACHE = PREFIXO + VERSAO;

// ========================================
// 02. ARQUIVOS DO APLICATIVO
// ========================================

const ARQUIVOS_LOCAIS = [
  "./index.html",
  "./style.css",
  "./config.js",
  "./offline.js",
  "./sync.js",
  "./sessao-local.js",
  "./app.js",
  "./historico.js",
  "./jornada.js",
  "./ponto-integrado.js",
  "./pwa.js",

  // Manifesto da PWA

  "./manifest.json",

  // Icones do aplicativo

  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

const BIBLIOTECAS = [
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",

  "https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js",

  "https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.9/dist/jspdf.plugin.autotable.min.js",
];

const ARQUIVOS = [
  ...ARQUIVOS_LOCAIS.map(
    (arquivo) => new URL(arquivo, self.registration.scope).href,
  ),

  ...BIBLIOTECAS,
];

const PAGINA_INICIAL = new URL(
  "./index.html",

  self.registration.scope,
).href;

// ========================================
// 03. INSTALAR SERVICE WORKER
// ========================================

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);

      const requisicoes = ARQUIVOS.map(
        (url) =>
          new Request(url, {
            cache: "reload",

            mode: "cors",
          }),
      );

      // A instalacao somente termina
      // se todos os arquivos forem obtidos.

      await cache.addAll(requisicoes);
    })(),
  );
});

// ========================================
// 04. ATIVAR NOVA VERSAO
// ========================================

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const chaves = await caches.keys();

      await Promise.all(
        chaves
          .filter((chave) => chave.startsWith(PREFIXO) && chave !== CACHE)
          .map((chave) => caches.delete(chave)),
      );

      await self.clients.claim();
    })(),
  );
});

// ========================================
// 05. CARREGAR ARQUIVOS OFFLINE
// ========================================

self.addEventListener("fetch", (event) => {
  const requisicao = event.request;

  // Nao interceptar gravacoes
  // ou alteracoes no banco.

  if (requisicao.method !== "GET") return;

  const url = new URL(requisicao.url);

  const origem = new URL(self.registration.scope).origin;

  // Carregar a interface principal.

  if (
    requisicao.mode === "navigate" &&
    url.origin === origem &&
    (url.pathname === new URL(self.registration.scope).pathname ||
      url.pathname === new URL(PAGINA_INICIAL).pathname)
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);

        const pagina = await cache.match(PAGINA_INICIAL);

        return pagina || fetch(requisicao);
      })(),
    );

    return;
  }

  // Interceptar somente arquivos
  // explicitamente autorizados.

  if (!ARQUIVOS.includes(url.href)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);

      const arquivo = await cache.match(
        url.href,

        { ignoreVary: true },
      );

      return arquivo || fetch(requisicao);
    })(),
  );
});
