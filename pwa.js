"use strict";

// ========================================
// REGISTRO DO SERVICE WORKER
// ========================================

async function iniciarPWA() {
  if (!("serviceWorker" in navigator)) {
    console.warn("Service Worker indisponível.");

    return;
  }

  try {
    const registro = await navigator.serviceWorker.register(
      "./sw.js",

      {
        scope: "./",

        updateViaCache: "none",
      },
    );

    console.info(
      "PWA registrada:",

      registro.scope,
    );

    await navigator.serviceWorker.ready;

    console.info("Ponto Digital: Service Worker ativo.");
  } catch (error) {
    console.error(
      "Não foi possível preparar a PWA:",

      error,
    );
  }
}

window.addEventListener(
  "load",

  iniciarPWA,

  { once: true },
);
