// Se conecta al obs-websocket local y entrega el nivel de una fuente de audio (0..1).
// Uso: conectarMic("Mic/Aux", (nivel) => { ... })
async function sha256b64(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

// Estado visible con ?debug=1 en la URL
const micEstado = { texto: "iniciando", eventos: 0 };
function micDebug(t) {
  micEstado.texto = t;
  const el = document.getElementById("mic-debug");
  if (el) el.textContent = t;
}
if (new URLSearchParams(location.search).get("debug") === "1") {
  addEventListener("DOMContentLoaded", () => {
    const el = document.createElement("div");
    el.id = "mic-debug";
    el.style.cssText = "position:fixed;left:4px;top:4px;z-index:9;font:bold 22px monospace;color:#0f0;background:#000c;padding:4px 8px;white-space:pre";
    document.body.appendChild(el);
  });
}

async function conectarMic(inputName, onLevel) {
  let cfg = { port: 4455, password: "" };
  try {
    cfg = await (await fetch("/obs")).json();
  } catch (e) {
    micDebug("sin /obs: " + e);
  }
  if (!window.crypto || !crypto.subtle) micDebug("ERROR: crypto.subtle no disponible");
  micDebug("conectando ws:" + cfg.port);
  let ws;
  try {
    ws = new WebSocket(`ws://127.0.0.1:${cfg.port}`);
  } catch (e) {
    micDebug("ERROR ws: " + e);
    return setTimeout(() => conectarMic(inputName, onLevel), 3000);
  }
  ws.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.op === 0) {
      const d = { rpcVersion: 1, eventSubscriptions: 1 << 16 }; // InputVolumeMeters
      try {
        if (msg.d.authentication) {
          const { salt, challenge } = msg.d.authentication;
          d.authentication = await sha256b64((await sha256b64(cfg.password + salt)) + challenge);
        }
      } catch (e) {
        micDebug("ERROR auth: " + e);
      }
      ws.send(JSON.stringify({ op: 1, d }));
    } else if (msg.op === 2) {
      micDebug("conectado, esperando audio");
    } else if (msg.op === 5 && msg.d.eventType === "InputVolumeMeters") {
      micEstado.eventos++;
      const input = msg.d.eventData.inputs.find((i) => i.inputName === inputName);
      if (!input || !input.inputLevelsMul.length) {
        micDebug(`no encuentro "${inputName}" (eventos ${micEstado.eventos})`);
        return onLevel(0);
      }
      let peak = 0;
      for (const ch of input.inputLevelsMul) peak = Math.max(peak, ch[1]);
      if (micEstado.eventos % 5 === 0) micDebug(`OK nivel ${peak.toFixed(3)} (eventos ${micEstado.eventos})`);
      onLevel(peak);
    }
  };
  ws.onclose = (e) => {
    micDebug(`ws cerrado code=${e.code} ${e.reason || ""}`);
    onLevel(0);
    setTimeout(() => conectarMic(inputName, onLevel), 3000);
  };
}
