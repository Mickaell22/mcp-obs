// Se conecta al obs-websocket local y entrega el nivel de una fuente de audio (0..1).
// Uso: conectarMic("Mic/Aux", (nivel) => { ... })
async function sha256b64(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

async function conectarMic(inputName, onLevel) {
  let cfg = { port: 4455, password: "" };
  try {
    cfg = await (await fetch("/obs")).json();
  } catch {}
  const ws = new WebSocket(`ws://127.0.0.1:${cfg.port}`);
  ws.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.op === 0) {
      const d = { rpcVersion: 1, eventSubscriptions: 1 << 16 }; // InputVolumeMeters
      if (msg.d.authentication) {
        const { salt, challenge } = msg.d.authentication;
        d.authentication = await sha256b64((await sha256b64(cfg.password + salt)) + challenge);
      }
      ws.send(JSON.stringify({ op: 1, d }));
    } else if (msg.op === 5 && msg.d.eventType === "InputVolumeMeters") {
      const input = msg.d.eventData.inputs.find((i) => i.inputName === inputName);
      if (!input || !input.inputLevelsMul.length) return onLevel(0);
      let peak = 0;
      for (const ch of input.inputLevelsMul) peak = Math.max(peak, ch[1]);
      onLevel(peak);
    }
  };
  ws.onclose = () => {
    onLevel(0);
    setTimeout(() => conectarMic(inputName, onLevel), 3000);
  };
}
