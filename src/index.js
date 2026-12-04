#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { call, callBatch, url } from "./obs.js";

const server = new McpServer({ name: "obs", version: "1.0.0" });

const ok = (data) => ({
  content: [{ type: "text", text: data === undefined ? "OK" : JSON.stringify(data, null, 2) }],
});
const fail = (err) => ({ content: [{ type: "text", text: `Error: ${err.message ?? err}` }], isError: true });

// Anotaciones MCP. Una herramienta con varias acciones lleva las de su acción más riesgosa.
const hints = (readOnlyHint, destructiveHint, idempotentHint, openWorldHint) => ({
  readOnlyHint,
  destructiveHint,
  idempotentHint,
  openWorldHint,
});
const LECTURA = hints(true, false, true, false);
const CREA = hints(false, false, false, false);
const CREA_EXTERNO = hints(false, false, false, true); // puede cargar una URL o salir a internet
const AJUSTA = hints(false, false, true, false); // cambio reversible
const SOBRESCRIBE = hints(false, true, true, false); // borra o reemplaza, repetirlo no cambia nada más
const SOBRESCRIBE_EXTERNO = hints(false, true, true, true);
const DESTRUYE = hints(false, true, false, false);
const DESTRUYE_EXTERNO = hints(false, true, false, true);

/** Registra una herramienta con sus anotaciones y manejo de errores uniforme. */
function tool(name, annotations, description, inputSchema, handler) {
  server.registerTool(name, { description, inputSchema, annotations }, async (args) => {
    try {
      return await handler(args ?? {});
    } catch (err) {
      return fail(err);
    }
  });
}

/** Ejecuta una petición OBS y devuelve el resultado como texto. */
const run = (type, data) => call(type, data).then(ok);

/** Quita claves undefined para no mandar basura a OBS. */
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

async function itemId(sceneName, sourceName) {
  const { sceneItemId } = await call("GetSceneItemId", { sceneName, sourceName });
  return sceneItemId;
}

const json = z.record(z.string(), z.any());

// ───────────────────────── General / genérico ─────────────────────────

tool(
  "obs_estado",
  LECTURA,
  "Resumen del estado de OBS: versión, escena actual, streaming, grabación, replay buffer, cámara virtual, modo estudio y estadísticas de rendimiento.",
  {},
  async () => {
    const r = await callBatch(
      [
        { requestType: "GetVersion" },
        { requestType: "GetCurrentProgramScene" },
        { requestType: "GetStreamStatus" },
        { requestType: "GetRecordStatus" },
        { requestType: "GetStudioModeEnabled" },
        { requestType: "GetVirtualCamStatus" },
        { requestType: "GetReplayBufferStatus" },
        { requestType: "GetStats" },
        { requestType: "GetVideoSettings" },
        { requestType: "GetProfileList" },
        { requestType: "GetSceneCollectionList" },
      ],
      { haltOnFailure: false }
    );
    const out = {};
    for (const x of r) {
      if (x.requestStatus.result) {
        const d = { ...x.responseData };
        if (x.requestType === "GetVersion") delete d.availableRequests;
        out[x.requestType] = d;
      } else out[x.requestType] = { error: x.requestStatus.comment ?? x.requestStatus.code };
    }
    out.url = url;
    return ok(out);
  }
);

tool(
  "obs_request",
  DESTRUYE_EXTERNO,
  "Ejecuta CUALQUIER petición del protocolo obs-websocket v5 (p. ej. SetProfileParameter, SetInputAudioTracks, OpenInputPropertiesDialog, SetOutputSettings...). Úsala para todo lo que no tenga herramienta dedicada. Consulta obs_listar_requests para ver los nombres disponibles.",
  {
    requestType: z.string().describe("Nombre exacto de la petición, p. ej. 'GetInputSettings'"),
    requestData: json.optional().describe("Objeto con los parámetros de la petición"),
  },
  ({ requestType, requestData }) => run(requestType, requestData)
);

tool(
  "obs_batch",
  DESTRUYE_EXTERNO,
  "Ejecuta varias peticiones obs-websocket seguidas en un solo viaje. Útil para configurar muchas cosas a la vez. Puede incluir {requestType:'Sleep', requestData:{sleepMillis}}.",
  {
    requests: z
      .array(z.object({ requestType: z.string(), requestData: json.optional() }))
      .min(1),
    haltOnFailure: z.boolean().optional().describe("Detener al primer error (por defecto false)"),
  },
  async ({ requests, haltOnFailure }) => ok(await callBatch(requests, { haltOnFailure: haltOnFailure ?? false }))
);

tool(
  "obs_listar_requests",
  LECTURA,
  "Lista todas las peticiones (requestType) que soporta la versión de OBS conectada.",
  { filtro: z.string().optional().describe("Texto para filtrar, p. ej. 'Filter' o 'Audio'") },
  async ({ filtro }) => {
    const { availableRequests } = await call("GetVersion");
    const f = filtro?.toLowerCase();
    return ok(f ? availableRequests.filter((r) => r.toLowerCase().includes(f)) : availableRequests);
  }
);

// ───────────────────────── Escenas ─────────────────────────

tool("obs_escenas_listar", LECTURA, "Lista todas las escenas y cuál está en programa/vista previa.", {}, () => run("GetSceneList"));

tool(
  "obs_escena_cambiar",
  AJUSTA,
  "Cambia la escena en programa (en vivo), o en vista previa si preview=true (requiere modo estudio).",
  { sceneName: z.string(), preview: z.boolean().optional() },
  ({ sceneName, preview }) =>
    run(preview ? "SetCurrentPreviewScene" : "SetCurrentProgramScene", { sceneName })
);

tool("obs_escena_crear", CREA, "Crea una escena nueva.", { sceneName: z.string() }, ({ sceneName }) =>
  run("CreateScene", { sceneName })
);

tool("obs_escena_eliminar", SOBRESCRIBE, "Elimina una escena.", { sceneName: z.string() }, ({ sceneName }) =>
  run("RemoveScene", { sceneName })
);

tool(
  "obs_escena_renombrar",
  AJUSTA,
  "Renombra una escena.",
  { sceneName: z.string(), newSceneName: z.string() },
  (a) => run("SetSceneName", a)
);

tool(
  "obs_escena_transicion_override",
  AJUSTA,
  "Define (o quita con null) una transición específica para cuando se entra a una escena.",
  {
    sceneName: z.string(),
    transitionName: z.string().nullable().optional(),
    transitionDuration: z.number().int().nullable().optional(),
  },
  (a) => run("SetSceneSceneTransitionOverride", a)
);

// ───────────────────────── Items de escena (fuentes dentro de escenas) ─────────────────────────

tool(
  "obs_items_listar",
  LECTURA,
  "Lista las fuentes (scene items) de una escena o grupo, con id, orden, visibilidad y bloqueo.",
  { sceneName: z.string(), grupo: z.boolean().optional().describe("true si sceneName es un grupo") },
  ({ sceneName, grupo }) => run(grupo ? "GetGroupSceneItemList" : "GetSceneItemList", { sceneName })
);

tool(
  "obs_fuente_crear",
  CREA_EXTERNO,
  "Crea una fuente nueva (input) y la añade a una escena. Tipos comunes en Windows: 'text_gdiplus_v3' (texto), 'image_source', 'ffmpeg_source' (multimedia), 'browser_source', 'dshow_input' (webcam), 'monitor_capture', 'window_capture', 'game_capture', 'wasapi_input_capture' (micrófono), 'wasapi_output_capture' (audio escritorio), 'color_source_v3', 'vlc_source'. Usa obs_fuente_tipos para ver todos.",
  {
    sceneName: z.string(),
    inputName: z.string(),
    inputKind: z.string(),
    inputSettings: json.optional(),
    sceneItemEnabled: z.boolean().optional(),
  },
  (a) => run("CreateInput", clean(a))
);

tool(
  "obs_item_agregar_existente",
  CREA,
  "Añade una fuente que ya existe a otra escena (como referencia, comparte configuración).",
  { sceneName: z.string(), sourceName: z.string(), sceneItemEnabled: z.boolean().optional() },
  (a) => run("CreateSceneItem", clean(a))
);

tool(
  "obs_item_duplicar",
  CREA,
  "Duplica un item de una escena en la misma u otra escena.",
  { sceneName: z.string(), sourceName: z.string(), destinationSceneName: z.string().optional() },
  async ({ sceneName, sourceName, destinationSceneName }) =>
    run("DuplicateSceneItem", clean({ sceneName, sceneItemId: await itemId(sceneName, sourceName), destinationSceneName }))
);

tool(
  "obs_item_quitar",
  DESTRUYE,
  "Quita una fuente de una escena (no borra la fuente de las demás escenas).",
  { sceneName: z.string(), sourceName: z.string() },
  async ({ sceneName, sourceName }) =>
    run("RemoveSceneItem", { sceneName, sceneItemId: await itemId(sceneName, sourceName) })
);

tool(
  "obs_item_visibilidad",
  AJUSTA,
  "Muestra u oculta una fuente dentro de una escena.",
  { sceneName: z.string(), sourceName: z.string(), visible: z.boolean() },
  async ({ sceneName, sourceName, visible }) =>
    run("SetSceneItemEnabled", {
      sceneName,
      sceneItemId: await itemId(sceneName, sourceName),
      sceneItemEnabled: visible,
    })
);

tool(
  "obs_item_bloquear",
  AJUSTA,
  "Bloquea o desbloquea una fuente dentro de una escena.",
  { sceneName: z.string(), sourceName: z.string(), locked: z.boolean() },
  async ({ sceneName, sourceName, locked }) =>
    run("SetSceneItemLocked", {
      sceneName,
      sceneItemId: await itemId(sceneName, sourceName),
      sceneItemLocked: locked,
    })
);

tool(
  "obs_item_orden",
  AJUSTA,
  "Cambia el orden (capa) de una fuente en la escena. 0 = la más abajo.",
  { sceneName: z.string(), sourceName: z.string(), index: z.number().int() },
  async ({ sceneName, sourceName, index }) =>
    run("SetSceneItemIndex", {
      sceneName,
      sceneItemId: await itemId(sceneName, sourceName),
      sceneItemIndex: index,
    })
);

tool(
  "obs_item_transform_obtener",
  LECTURA,
  "Obtiene posición, escala, rotación, recorte, tamaño y bounds de una fuente en una escena.",
  { sceneName: z.string(), sourceName: z.string() },
  async ({ sceneName, sourceName }) =>
    run("GetSceneItemTransform", { sceneName, sceneItemId: await itemId(sceneName, sourceName) })
);

tool(
  "obs_item_transform",
  AJUSTA,
  "Mueve/escala/rota/recorta una fuente. Solo envía los campos que quieras cambiar. alignment: 5=arriba-izq, 0=centro, 1=izq, 2=der, 4=arriba, 8=abajo (suma bits). boundsType: OBS_BOUNDS_NONE, OBS_BOUNDS_STRETCH, OBS_BOUNDS_SCALE_INNER, OBS_BOUNDS_SCALE_OUTER, OBS_BOUNDS_SCALE_TO_WIDTH, OBS_BOUNDS_SCALE_TO_HEIGHT, OBS_BOUNDS_MAX_ONLY.",
  {
    sceneName: z.string(),
    sourceName: z.string(),
    positionX: z.number().optional(),
    positionY: z.number().optional(),
    scaleX: z.number().optional(),
    scaleY: z.number().optional(),
    rotation: z.number().optional(),
    alignment: z.number().int().optional(),
    cropTop: z.number().int().optional(),
    cropBottom: z.number().int().optional(),
    cropLeft: z.number().int().optional(),
    cropRight: z.number().int().optional(),
    boundsType: z.string().optional(),
    boundsWidth: z.number().optional(),
    boundsHeight: z.number().optional(),
    boundsAlignment: z.number().int().optional(),
  },
  async ({ sceneName, sourceName, ...t }) =>
    run("SetSceneItemTransform", {
      sceneName,
      sceneItemId: await itemId(sceneName, sourceName),
      sceneItemTransform: clean(t),
    })
);

tool(
  "obs_item_ajustar_pantalla",
  AJUSTA,
  "Ajusta una fuente al lienzo completo: 'llenar' (estirar), 'ajustar' (mantener proporción, dentro) o 'cubrir' (mantener proporción, recortando).",
  { sceneName: z.string(), sourceName: z.string(), modo: z.enum(["llenar", "ajustar", "cubrir"]).optional() },
  async ({ sceneName, sourceName, modo }) => {
    const { baseWidth, baseHeight } = await call("GetVideoSettings");
    const boundsType = {
      llenar: "OBS_BOUNDS_STRETCH",
      ajustar: "OBS_BOUNDS_SCALE_INNER",
      cubrir: "OBS_BOUNDS_SCALE_OUTER",
    }[modo ?? "ajustar"];
    return run("SetSceneItemTransform", {
      sceneName,
      sceneItemId: await itemId(sceneName, sourceName),
      sceneItemTransform: {
        positionX: baseWidth / 2,
        positionY: baseHeight / 2,
        alignment: 0,
        rotation: 0,
        boundsType,
        boundsAlignment: 0,
        boundsWidth: baseWidth,
        boundsHeight: baseHeight,
      },
    });
  }
);

tool(
  "obs_item_blend",
  AJUSTA,
  "Cambia el modo de fusión de una fuente: OBS_BLEND_NORMAL, OBS_BLEND_ADDITIVE, OBS_BLEND_SUBTRACT, OBS_BLEND_SCREEN, OBS_BLEND_MULTIPLY, OBS_BLEND_LIGHTEN, OBS_BLEND_DARKEN.",
  { sceneName: z.string(), sourceName: z.string(), blendMode: z.string() },
  async ({ sceneName, sourceName, blendMode }) =>
    run("SetSceneItemBlendMode", {
      sceneName,
      sceneItemId: await itemId(sceneName, sourceName),
      sceneItemBlendMode: blendMode,
    })
);

// ───────────────────────── Fuentes / inputs ─────────────────────────

tool(
  "obs_fuentes_listar",
  LECTURA,
  "Lista todas las fuentes (inputs) existentes, opcionalmente filtradas por tipo.",
  { inputKind: z.string().optional() },
  (a) => run("GetInputList", clean(a))
);

tool("obs_fuente_tipos", LECTURA, "Lista los tipos de fuente (inputKind) disponibles.", {}, () =>
  run("GetInputKindList", { unversioned: false })
);

tool(
  "obs_fuente_config_obtener",
  LECTURA,
  "Obtiene la configuración actual de una fuente (y sus valores por defecto para ver qué claves existen).",
  { inputName: z.string() },
  async ({ inputName }) => {
    const cur = await call("GetInputSettings", { inputName });
    const def = await call("GetInputDefaultSettings", { inputKind: cur.inputKind }).catch(() => null);
    return ok({ ...cur, defaultInputSettings: def?.defaultInputSettings });
  }
);

tool(
  "obs_fuente_config",
  SOBRESCRIBE_EXTERNO,
  "Cambia la configuración de una fuente (texto, archivo, URL de navegador, dispositivo, color, etc.). overlay=true (por defecto) solo cambia las claves enviadas.",
  { inputName: z.string(), inputSettings: json, overlay: z.boolean().optional() },
  ({ inputName, inputSettings, overlay }) =>
    run("SetInputSettings", { inputName, inputSettings, overlay: overlay ?? true })
);

tool(
  "obs_fuente_opciones",
  LECTURA,
  "Lista las opciones válidas de una propiedad tipo lista de una fuente (p. ej. 'video_device_id' de una webcam, 'monitor' de captura de pantalla, 'window', 'device_id' de audio).",
  { inputName: z.string(), propertyName: z.string() },
  (a) => run("GetInputPropertiesListPropertyItems", a)
);

tool(
  "obs_fuente_boton",
  DESTRUYE_EXTERNO,
  "Pulsa un botón de las propiedades de una fuente (p. ej. 'refreshnocache' en navegador, 'activate' en webcam).",
  { inputName: z.string(), propertyName: z.string() },
  (a) => run("PressInputPropertiesButton", a)
);

tool(
  "obs_fuente_renombrar",
  AJUSTA,
  "Renombra una fuente.",
  { inputName: z.string(), newInputName: z.string() },
  (a) => run("SetInputName", a)
);

tool("obs_fuente_eliminar", SOBRESCRIBE, "Elimina una fuente por completo (de todas las escenas).", { inputName: z.string() }, (a) =>
  run("RemoveInput", a)
);

tool(
  "obs_texto",
  SOBRESCRIBE,
  "Atajo para cambiar el texto de una fuente de texto.",
  { inputName: z.string(), text: z.string() },
  ({ inputName, text }) => run("SetInputSettings", { inputName, inputSettings: { text }, overlay: true })
);

tool(
  "obs_captura",
  SOBRESCRIBE,
  "Toma una captura (imagen) de una fuente o escena para VER lo que muestra OBS. Si no se indica sourceName usa la escena en programa. Opcionalmente la guarda en archivo.",
  {
    sourceName: z.string().optional(),
    width: z.number().int().optional().describe("Ancho de la imagen (por defecto 960)"),
    guardarEn: z.string().optional().describe("Ruta absoluta .png/.jpg para guardar en disco"),
  },
  async ({ sourceName, width, guardarEn }) => {
    const name = sourceName ?? (await call("GetCurrentProgramScene")).currentProgramSceneName;
    if (guardarEn) {
      const p = resolve(guardarEn);
      mkdirSync(dirname(p), { recursive: true });
      await call("SaveSourceScreenshot", {
        sourceName: name,
        imageFormat: p.toLowerCase().endsWith(".jpg") || p.toLowerCase().endsWith(".jpeg") ? "jpg" : "png",
        imageFilePath: p,
        imageWidth: width,
      });
    }
    const { imageData } = await call("GetSourceScreenshot", {
      sourceName: name,
      imageFormat: "jpg",
      imageWidth: width ?? 960,
      imageCompressionQuality: 80,
    });
    const b64 = imageData.replace(/^data:image\/\w+;base64,/, "");
    return {
      content: [
        { type: "image", data: b64, mimeType: "image/jpeg" },
        { type: "text", text: `Captura de "${name}"${guardarEn ? ` (guardada en ${guardarEn})` : ""}` },
      ],
    };
  }
);

// ───────────────────────── Audio ─────────────────────────

tool(
  "obs_audio_estado",
  LECTURA,
  "Volumen, mute, balance, desfase de sincronía, monitoreo y pistas de una fuente de audio.",
  { inputName: z.string() },
  async ({ inputName }) => {
    const reqs = [
      "GetInputVolume",
      "GetInputMute",
      "GetInputAudioBalance",
      "GetInputAudioSyncOffset",
      "GetInputAudioMonitorType",
      "GetInputAudioTracks",
    ].map((requestType) => ({ requestType, requestData: { inputName } }));
    const r = await callBatch(reqs, { haltOnFailure: false });
    return ok(Object.fromEntries(r.map((x) => [x.requestType, x.requestStatus.result ? x.responseData : x.requestStatus.comment])));
  }
);

tool(
  "obs_audio_fuentes",
  LECTURA,
  "Lista las fuentes de audio especiales globales (Escritorio, Mic/Aux) configuradas.",
  {},
  () => run("GetSpecialInputs")
);

tool(
  "obs_audio",
  AJUSTA,
  "Ajusta el audio de una fuente: volumen (dB o multiplicador 0-20), mute, balance (0=izq, 0.5=centro, 1=der), syncOffsetMs, monitorType (OBS_MONITORING_TYPE_NONE | OBS_MONITORING_TYPE_MONITOR_ONLY | OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT), pistas {'1':true,'2':false,...}.",
  {
    inputName: z.string(),
    volumeDb: z.number().optional(),
    volumeMul: z.number().optional(),
    muted: z.boolean().optional(),
    toggleMute: z.boolean().optional(),
    balance: z.number().min(0).max(1).optional(),
    syncOffsetMs: z.number().int().optional(),
    monitorType: z.string().optional(),
    tracks: z.record(z.string(), z.boolean()).optional(),
  },
  async (a) => {
    const n = { inputName: a.inputName };
    const reqs = [];
    if (a.volumeDb !== undefined) reqs.push({ requestType: "SetInputVolume", requestData: { ...n, inputVolumeDb: a.volumeDb } });
    if (a.volumeMul !== undefined) reqs.push({ requestType: "SetInputVolume", requestData: { ...n, inputVolumeMul: a.volumeMul } });
    if (a.muted !== undefined) reqs.push({ requestType: "SetInputMute", requestData: { ...n, inputMuted: a.muted } });
    if (a.toggleMute) reqs.push({ requestType: "ToggleInputMute", requestData: n });
    if (a.balance !== undefined) reqs.push({ requestType: "SetInputAudioBalance", requestData: { ...n, inputAudioBalance: a.balance } });
    if (a.syncOffsetMs !== undefined) reqs.push({ requestType: "SetInputAudioSyncOffset", requestData: { ...n, inputAudioSyncOffset: a.syncOffsetMs } });
    if (a.monitorType !== undefined) reqs.push({ requestType: "SetInputAudioMonitorType", requestData: { ...n, monitorType: a.monitorType } });
    if (a.tracks !== undefined) reqs.push({ requestType: "SetInputAudioTracks", requestData: { ...n, inputAudioTracks: a.tracks } });
    if (!reqs.length) throw new Error("No indicaste ningún cambio de audio.");
    return ok(await callBatch(reqs, { haltOnFailure: false }));
  }
);

// ───────────────────────── Filtros ─────────────────────────

tool("obs_filtros_listar", LECTURA, "Lista los filtros de una fuente o escena.", { sourceName: z.string() }, (a) =>
  run("GetSourceFilterList", a)
);

tool("obs_filtro_tipos", LECTURA, "Lista los tipos de filtro disponibles.", {}, () => run("GetSourceFilterKindList"));

tool(
  "obs_filtro_crear",
  CREA,
  "Añade un filtro a una fuente/escena. Tipos comunes: 'noise_suppress_filter_v2', 'noise_gate_filter', 'compressor_filter', 'limiter_filter', 'gain_filter', 'expander_filter', 'color_filter_v2' (corrección de color), 'chroma_key_filter_v2', 'color_key_filter_v2', 'crop_filter', 'mask_filter_v2', 'sharpness_filter_v2', 'scroll_filter', 'async_delay_filter', 'luma_key_filter_v2', 'gpu_delay', 'basic_eq_filter', 'vst_filter'.",
  { sourceName: z.string(), filterName: z.string(), filterKind: z.string(), filterSettings: json.optional() },
  (a) => run("CreateSourceFilter", clean(a))
);

tool(
  "obs_filtro_config_obtener",
  LECTURA,
  "Obtiene la configuración de un filtro (y los valores por defecto de su tipo).",
  { sourceName: z.string(), filterName: z.string() },
  async (a) => {
    const f = await call("GetSourceFilter", a);
    const def = await call("GetSourceFilterDefaultSettings", { filterKind: f.filterKind }).catch(() => null);
    return ok({ ...f, defaultFilterSettings: def?.defaultFilterSettings });
  }
);

tool(
  "obs_filtro_config",
  SOBRESCRIBE,
  "Cambia la configuración de un filtro.",
  { sourceName: z.string(), filterName: z.string(), filterSettings: json, overlay: z.boolean().optional() },
  (a) => run("SetSourceFilterSettings", { ...a, overlay: a.overlay ?? true })
);

tool(
  "obs_filtro_activar",
  AJUSTA,
  "Activa o desactiva un filtro.",
  { sourceName: z.string(), filterName: z.string(), enabled: z.boolean() },
  ({ sourceName, filterName, enabled }) => run("SetSourceFilterEnabled", { sourceName, filterName, filterEnabled: enabled })
);

tool(
  "obs_filtro_orden",
  AJUSTA,
  "Cambia la posición de un filtro en la cadena (0 = primero).",
  { sourceName: z.string(), filterName: z.string(), index: z.number().int() },
  ({ sourceName, filterName, index }) => run("SetSourceFilterIndex", { sourceName, filterName, filterIndex: index })
);

tool(
  "obs_filtro_renombrar",
  AJUSTA,
  "Renombra un filtro.",
  { sourceName: z.string(), filterName: z.string(), newFilterName: z.string() },
  (a) => run("SetSourceFilterName", a)
);

tool("obs_filtro_eliminar", SOBRESCRIBE, "Elimina un filtro.", { sourceName: z.string(), filterName: z.string() }, (a) =>
  run("RemoveSourceFilter", a)
);

// ───────────────────────── Transiciones / modo estudio ─────────────────────────

tool("obs_transiciones_listar", LECTURA, "Lista las transiciones y la actual.", {}, () => run("GetSceneTransitionList"));

tool(
  "obs_transicion",
  AJUSTA,
  "Cambia la transición actual, su duración (ms) y/o su configuración.",
  { transitionName: z.string().optional(), durationMs: z.number().int().optional(), settings: json.optional() },
  async ({ transitionName, durationMs, settings }) => {
    const reqs = [];
    if (transitionName) reqs.push({ requestType: "SetCurrentSceneTransition", requestData: { transitionName } });
    if (durationMs !== undefined) reqs.push({ requestType: "SetCurrentSceneTransitionDuration", requestData: { transitionDuration: durationMs } });
    if (settings) reqs.push({ requestType: "SetCurrentSceneTransitionSettings", requestData: { transitionSettings: settings, overlay: true } });
    if (!reqs.length) return run("GetCurrentSceneTransition");
    return ok(await callBatch(reqs, { haltOnFailure: true }));
  }
);

tool(
  "obs_modo_estudio",
  CREA,
  "Activa/desactiva el modo estudio, o ejecuta la transición de vista previa a programa (accion='transicionar').",
  { accion: z.enum(["activar", "desactivar", "transicionar"]) },
  ({ accion }) =>
    accion === "transicionar"
      ? run("TriggerStudioModeTransition")
      : run("SetStudioModeEnabled", { studioModeEnabled: accion === "activar" })
);

// ───────────────────────── Salidas: stream, grabación, replay, cámara virtual ─────────────────────────

tool(
  "obs_stream",
  DESTRUYE_EXTERNO,
  "Controla la transmisión en vivo: iniciar, detener, alternar, estado, o enviar subtítulo (caption).",
  { accion: z.enum(["iniciar", "detener", "alternar", "estado", "caption"]), captionText: z.string().optional() },
  ({ accion, captionText }) =>
    run(
      { iniciar: "StartStream", detener: "StopStream", alternar: "ToggleStream", estado: "GetStreamStatus", caption: "SendStreamCaption" }[accion],
      accion === "caption" ? { captionText } : undefined
    )
);

tool(
  "obs_stream_servicio",
  SOBRESCRIBE_EXTERNO,
  "Obtiene o configura el servicio de streaming. Para Twitch/YouTube/etc: streamServiceType='rtmp_common' y settings {service:'Twitch', server:'auto', key:'...'}; para servidor propio: 'rtmp_custom' con {server:'rtmp://...', key:'...'}. Sin parámetros devuelve la configuración actual (la clave se oculta).",
  { streamServiceType: z.string().optional(), streamServiceSettings: json.optional() },
  async ({ streamServiceType, streamServiceSettings }) => {
    if (!streamServiceType) {
      const r = await call("GetStreamServiceSettings");
      if (r.streamServiceSettings?.key) r.streamServiceSettings.key = "***oculta***";
      return ok(r);
    }
    return run("SetStreamServiceSettings", { streamServiceType, streamServiceSettings: streamServiceSettings ?? {} });
  }
);

tool(
  "obs_grabacion",
  DESTRUYE,
  "Controla la grabación: iniciar, detener, alternar, pausar, reanudar, alternar_pausa, estado, dividir (nuevo archivo), capitulo.",
  {
    accion: z.enum(["iniciar", "detener", "alternar", "pausar", "reanudar", "alternar_pausa", "estado", "dividir", "capitulo"]),
    chapterName: z.string().optional(),
  },
  ({ accion, chapterName }) =>
    run(
      {
        iniciar: "StartRecord",
        detener: "StopRecord",
        alternar: "ToggleRecord",
        pausar: "PauseRecord",
        reanudar: "ResumeRecord",
        alternar_pausa: "ToggleRecordPause",
        estado: "GetRecordStatus",
        dividir: "SplitRecordFile",
        capitulo: "CreateRecordChapter",
      }[accion],
      accion === "capitulo" ? clean({ chapterName }) : undefined
    )
);

tool(
  "obs_grabacion_carpeta",
  SOBRESCRIBE,
  "Obtiene o cambia la carpeta donde se guardan las grabaciones.",
  { recordDirectory: z.string().optional() },
  ({ recordDirectory }) => (recordDirectory ? run("SetRecordDirectory", { recordDirectory }) : run("GetRecordDirectory"))
);

tool(
  "obs_replay_buffer",
  DESTRUYE,
  "Controla el búfer de repetición: iniciar, detener, alternar, guardar, estado, ultimo (ruta del último replay).",
  { accion: z.enum(["iniciar", "detener", "alternar", "guardar", "estado", "ultimo"]) },
  ({ accion }) =>
    run(
      {
        iniciar: "StartReplayBuffer",
        detener: "StopReplayBuffer",
        alternar: "ToggleReplayBuffer",
        guardar: "SaveReplayBuffer",
        estado: "GetReplayBufferStatus",
        ultimo: "GetLastReplayBufferReplay",
      }[accion]
    )
);

tool(
  "obs_camara_virtual",
  CREA,
  "Controla la cámara virtual: iniciar, detener, alternar, estado.",
  { accion: z.enum(["iniciar", "detener", "alternar", "estado"]) },
  ({ accion }) =>
    run({ iniciar: "StartVirtualCam", detener: "StopVirtualCam", alternar: "ToggleVirtualCam", estado: "GetVirtualCamStatus" }[accion])
);

tool(
  "obs_salidas",
  SOBRESCRIBE_EXTERNO,
  "Lista las salidas (outputs) o obtiene/cambia la configuración de una salida concreta.",
  { outputName: z.string().optional(), outputSettings: json.optional() },
  ({ outputName, outputSettings }) => {
    if (!outputName) return run("GetOutputList");
    if (outputSettings) return run("SetOutputSettings", { outputName, outputSettings });
    return run("GetOutputSettings", { outputName });
  }
);

// ───────────────────────── Video / perfiles / colecciones ─────────────────────────

tool(
  "obs_video",
  SOBRESCRIBE,
  "Obtiene o cambia la resolución base (lienzo), resolución de salida y FPS. Ej: baseWidth 1920, baseHeight 1080, outputWidth 1280, outputHeight 720, fpsNumerator 60, fpsDenominator 1. No se puede cambiar mientras hay salidas activas.",
  {
    baseWidth: z.number().int().optional(),
    baseHeight: z.number().int().optional(),
    outputWidth: z.number().int().optional(),
    outputHeight: z.number().int().optional(),
    fpsNumerator: z.number().int().optional(),
    fpsDenominator: z.number().int().optional(),
  },
  (a) => {
    const d = clean(a);
    return Object.keys(d).length ? run("SetVideoSettings", d) : run("GetVideoSettings");
  }
);

tool(
  "obs_perfil",
  DESTRUYE,
  "Perfiles de OBS: listar, cambiar, crear, eliminar; o leer/escribir un parámetro del perfil (config de salida avanzada, encoder, bitrate...). Ej. parámetro: category 'SimpleOutput', name 'VBitrate', value '6000'; category 'Output', name 'Mode', value 'Advanced'.",
  {
    accion: z.enum(["listar", "cambiar", "crear", "eliminar", "leer_parametro", "escribir_parametro"]),
    profileName: z.string().optional(),
    parameterCategory: z.string().optional(),
    parameterName: z.string().optional(),
    parameterValue: z.string().nullable().optional(),
  },
  ({ accion, profileName, parameterCategory, parameterName, parameterValue }) => {
    switch (accion) {
      case "listar":
        return run("GetProfileList");
      case "cambiar":
        return run("SetCurrentProfile", { profileName });
      case "crear":
        return run("CreateProfile", { profileName });
      case "eliminar":
        return run("RemoveProfile", { profileName });
      case "leer_parametro":
        return run("GetProfileParameter", { parameterCategory, parameterName });
      case "escribir_parametro":
        return run("SetProfileParameter", { parameterCategory, parameterName, parameterValue: parameterValue ?? null });
    }
  }
);

tool(
  "obs_coleccion_escenas",
  DESTRUYE,
  "Colecciones de escenas: listar, cambiar o crear.",
  { accion: z.enum(["listar", "cambiar", "crear"]), sceneCollectionName: z.string().optional() },
  ({ accion, sceneCollectionName }) =>
    run(
      { listar: "GetSceneCollectionList", cambiar: "SetCurrentSceneCollection", crear: "CreateSceneCollection" }[accion],
      accion === "listar" ? undefined : { sceneCollectionName }
    )
);

// ───────────────────────── Multimedia ─────────────────────────

tool(
  "obs_media",
  CREA,
  "Controla una fuente multimedia (video/audio): play, pausa, detener, reiniciar, siguiente, anterior, estado, o buscar (cursorMs absoluto / offsetMs relativo).",
  {
    inputName: z.string(),
    accion: z.enum(["play", "pausa", "detener", "reiniciar", "siguiente", "anterior", "estado", "buscar"]),
    cursorMs: z.number().optional(),
    offsetMs: z.number().optional(),
  },
  ({ inputName, accion, cursorMs, offsetMs }) => {
    if (accion === "estado") return run("GetMediaInputStatus", { inputName });
    if (accion === "buscar") {
      return cursorMs !== undefined
        ? run("SetMediaInputCursor", { inputName, mediaCursor: cursorMs })
        : run("OffsetMediaInputCursor", { inputName, mediaCursorOffset: offsetMs ?? 0 });
    }
    const map = {
      play: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PLAY",
      pausa: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PAUSE",
      detener: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_STOP",
      reiniciar: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART",
      siguiente: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_NEXT",
      anterior: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PREVIOUS",
    };
    return run("TriggerMediaInputAction", { inputName, mediaAction: map[accion] });
  }
);

// ───────────────────────── Hotkeys / UI ─────────────────────────

tool(
  "obs_hotkeys",
  DESTRUYE_EXTERNO,
  "Lista los nombres de hotkeys, o dispara uno por nombre (hotkeyName) o por combinación de teclas (keyId como 'OBS_KEY_F1' + modificadores).",
  {
    hotkeyName: z.string().optional(),
    keyId: z.string().optional(),
    shift: z.boolean().optional(),
    control: z.boolean().optional(),
    alt: z.boolean().optional(),
    command: z.boolean().optional(),
  },
  ({ hotkeyName, keyId, shift, control, alt, command }) => {
    if (hotkeyName) return run("TriggerHotkeyByName", { hotkeyName });
    if (keyId) return run("TriggerHotkeyByKeySequence", { keyId, keyModifiers: clean({ shift, control, alt, command }) });
    return run("GetHotkeyList");
  }
);

tool(
  "obs_proyector",
  CREA,
  "Abre un proyector (ventana o pantalla completa) de la salida de video o de una fuente/escena. monitorIndex -1 = ventana.",
  { sourceName: z.string().optional(), monitorIndex: z.number().int().optional() },
  ({ sourceName, monitorIndex }) =>
    sourceName
      ? run("OpenSourceProjector", clean({ sourceName, monitorIndex }))
      : run("OpenVideoMixProjector", clean({ videoMixType: "OBS_WEBSOCKET_VIDEO_MIX_TYPE_PROGRAM", monitorIndex }))
);

// ───────────────────────── Arranque ─────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
