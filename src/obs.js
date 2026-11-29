import { OBSWebSocket } from "obs-websocket-js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

/**
 * Lee la contraseña del servidor WebSocket desde la config local de OBS
 * (solo si OBS corre en esta misma máquina y no se definió OBS_PASSWORD).
 */
function readLocalPassword() {
  const candidates = [
    process.env.APPDATA && join(process.env.APPDATA, "obs-studio", "plugin_config", "obs-websocket", "config.json"),
    join(homedir(), ".config", "obs-studio", "plugin_config", "obs-websocket", "config.json"),
    join(homedir(), "Library", "Application Support", "obs-studio", "plugin_config", "obs-websocket", "config.json"),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      const cfg = JSON.parse(readFileSync(file, "utf8"));
      if (cfg.auth_required === false) return undefined;
      if (cfg.server_password) return cfg.server_password;
    } catch {
      /* siguiente */
    }
  }
  return undefined;
}

const host = process.env.OBS_HOST || "127.0.0.1";
const port = process.env.OBS_PORT || "4455";
const url = process.env.OBS_URL || `ws://${host}:${port}`;
const isLocal = ["127.0.0.1", "localhost", "::1"].includes(host) && !process.env.OBS_URL;

const obs = new OBSWebSocket();
let connected = false;
let connecting = null;

obs.on("ConnectionClosed", () => {
  connected = false;
});

export async function ensureConnected() {
  if (connected) return obs;
  if (connecting) return connecting;
  connecting = (async () => {
    const password = process.env.OBS_PASSWORD ?? (isLocal ? readLocalPassword() : undefined);
    try {
      await obs.connect(url, password, { rpcVersion: 1 });
      connected = true;
      return obs;
    } catch (err) {
      throw new Error(
        `No se pudo conectar a OBS en ${url}: ${err.message}. ` +
          `Verifica que OBS esté abierto y que en Herramientas > Ajustes del servidor WebSocket ` +
          `esté activado "Habilitar servidor WebSocket" (y la contraseña en OBS_PASSWORD si no es local).`
      );
    } finally {
      connecting = null;
    }
  })();
  return connecting;
}

export async function call(requestType, requestData) {
  const client = await ensureConnected();
  return client.call(requestType, requestData);
}

export async function callBatch(requests, options) {
  const client = await ensureConnected();
  return client.callBatch(requests, options);
}

export { obs, url };
