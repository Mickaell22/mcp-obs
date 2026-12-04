<div align="center">

<img src="./docs/screenshots/title.svg" alt="mcp-obs" width="600"/>

### Dile a Claude qué quieres en tu stream y OBS lo hace.

**Escenas, fuentes, filtros, audio, stream y grabación desde cualquier cliente MCP.**
<br/>
**Sobre obs-websocket v5, que ya viene integrado en OBS 28+: no hay plugins que instalar.**

<br/>

<img src="./docs/screenshots/pantalla-inicio.png" alt="Pantalla de inicio del stream con cuenta regresiva" width="860"/>

<sub>Pantalla de inicio de los <a href="#overlays">overlays</a> del repo, configurados en OBS con este MCP.</sub>

<br/>
<br/>

[![Stars](https://img.shields.io/github/stars/Mickaell22/mcp-obs?style=social)](https://github.com/Mickaell22/mcp-obs)

[![60 herramientas](https://img.shields.io/badge/60-herramientas-7C3AED?style=for-the-badge)](#herramientas)
[![cualquier petición](https://img.shields.io/badge/obs__request-cualquier_petición-D946EF?style=for-the-badge)](#herramientas)
[![contraseña automática](https://img.shields.io/badge/contraseña-automática_en_local-FF4D6D?style=for-the-badge)](#variables-de-entorno-opcionales)
[![overlays incluidos](https://img.shields.io/badge/overlays-incluidos-A78BFA?style=for-the-badge)](#overlays)

[![OBS Studio 28+](https://img.shields.io/badge/OBS_Studio-28+-302E31?style=flat-square&logo=obsstudio&logoColor=white)](https://obsproject.com)
[![Node 18+](https://img.shields.io/badge/Node.js-18+-339933?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![MCP](https://img.shields.io/badge/protocolo-MCP-555?style=flat-square)](https://modelcontextprotocol.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](LICENSE)

[**Instalar**](#2-instalar) • [**Herramientas**](#herramientas) • [**Ejemplos**](#ejemplos-de-lo-que-puedes-pedir) • [**Overlays**](#overlays)

</div>

---

Servidor [MCP](https://modelcontextprotocol.io) para controlar y configurar **OBS Studio** desde Claude (Claude Code, Claude Desktop o cualquier cliente MCP), usando el protocolo **obs-websocket v5**.

Escenas, fuentes, posiciones, filtros, audio, transiciones, stream, grabación, replay buffer, cámara virtual, resolución, perfiles, hotkeys... y una herramienta genérica para ejecutar **cualquier** petición del protocolo, así que no hay nada de OBS que quede fuera.

```mermaid
flowchart LR
  C["Claude<br/>Code · Desktop · otros"] -- "MCP (stdio)" --> M["mcp-obs<br/>Node.js"]
  M -- "obs-websocket v5<br/>puerto 4455" --> O["OBS Studio"]
```

## Requisitos

- Node.js 18 o superior
- OBS Studio 28 o superior

## 1. Activar el servidor WebSocket en OBS

En OBS: **Herramientas → Ajustes del servidor WebSocket**

1. Marca **Habilitar servidor WebSocket** (puerto 4455 por defecto).
2. Deja activada la autenticación y anota la contraseña (botón *Mostrar información de conexión*).

> Si OBS corre en la misma PC, no necesitas copiar la contraseña: el servidor la lee sola del archivo de configuración de OBS.

## 2. Instalar

```bash
git clone https://github.com/Mickaell22/mcp-obs.git
cd mcp-obs
npm install
```

## 3. Registrar en tu cliente MCP

**Claude Code**

```bash
claude mcp add obs --scope user -- node /ruta/a/mcp-obs/src/index.js
```

**Claude Desktop** (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "obs": {
      "command": "node",
      "args": ["C:/ruta/a/mcp-obs/src/index.js"],
      "env": { "OBS_PASSWORD": "tu_contraseña" }
    }
  }
}
```

### Variables de entorno (opcionales)

| Variable       | Por defecto   | Descripción                                                   |
| -------------- | ------------- | ------------------------------------------------------------- |
| `OBS_HOST`     | `127.0.0.1`   | Host donde corre OBS                                          |
| `OBS_PORT`     | `4455`        | Puerto del servidor WebSocket                                 |
| `OBS_PASSWORD` | (auto, local) | Contraseña; si OBS es local se lee de su config automáticamente |
| `OBS_URL`      | —             | URL completa (`ws://ip:puerto`), reemplaza host y puerto      |

## Herramientas

| Área | Herramientas |
| --- | --- |
| General | `obs_estado`, `obs_request` (cualquier petición), `obs_batch`, `obs_listar_requests` |
| Escenas | `obs_escenas_listar`, `obs_escena_cambiar`, `obs_escena_crear`, `obs_escena_eliminar`, `obs_escena_renombrar`, `obs_escena_transicion_override` |
| Items en escena | `obs_items_listar`, `obs_item_agregar_existente`, `obs_item_duplicar`, `obs_item_quitar`, `obs_item_visibilidad`, `obs_item_bloquear`, `obs_item_orden`, `obs_item_transform_obtener`, `obs_item_transform`, `obs_item_ajustar_pantalla`, `obs_item_blend` |
| Fuentes | `obs_fuentes_listar`, `obs_fuente_tipos`, `obs_fuente_crear`, `obs_fuente_config_obtener`, `obs_fuente_config`, `obs_fuente_opciones`, `obs_fuente_boton`, `obs_fuente_renombrar`, `obs_fuente_eliminar`, `obs_texto`, `obs_captura` (devuelve la imagen) |
| Audio | `obs_audio_estado`, `obs_audio_fuentes`, `obs_audio` (volumen, mute, balance, sync, monitoreo, pistas) |
| Filtros | `obs_filtros_listar`, `obs_filtro_tipos`, `obs_filtro_crear`, `obs_filtro_config_obtener`, `obs_filtro_config`, `obs_filtro_activar`, `obs_filtro_orden`, `obs_filtro_renombrar`, `obs_filtro_eliminar` |
| Transiciones | `obs_transiciones_listar`, `obs_transicion`, `obs_modo_estudio` |
| Salidas | `obs_stream`, `obs_stream_servicio`, `obs_grabacion`, `obs_grabacion_carpeta`, `obs_replay_buffer`, `obs_camara_virtual`, `obs_salidas` |
| Configuración | `obs_video` (resolución/FPS), `obs_perfil` (perfiles y parámetros: encoder, bitrate...), `obs_coleccion_escenas` |
| Otros | `obs_media`, `obs_hotkeys`, `obs_proyector` |

Cada herramienta declara si solo lee, si puede borrar o reemplazar algo, si es idempotente y si sale a internet (anotaciones MCP). `npm test` lo comprueba sin necesitar OBS.

## Ejemplos de lo que puedes pedir

- "Crea una escena *Just Chatting* con mi webcam abajo a la derecha y un texto arriba que diga *En vivo*."
- "Ponle supresión de ruido y un compresor a mi micrófono."
- "Sube el audio del escritorio a -10 dB y silencia Discord."
- "Configura el stream para Twitch con esta clave y empieza a transmitir."
- "Cambia el lienzo a 1920x1080 y la salida a 1280x720 a 60 FPS."
- "Toma una captura de la escena actual y dime qué se ve mal."

## Overlays

En [`overlays/`](overlays/) están los overlays de stream que se configuraron con este MCP. Son páginas HTML que OBS carga como fuentes de navegador, servidas por un mini-servidor local. Detalles y parámetros en [`overlays/README.md`](overlays/README.md).

<table>
<tr>
<td width="62%" align="center"><img src="./docs/screenshots/pantalla-pausa.png" alt="Pantalla de pausa" width="100%"/><br/><b>Pantallas</b> de inicio, pausa, fin y charla</td>
<td width="38%" align="center"><img src="./docs/screenshots/avatar.png" alt="Avatar animado" width="220"/><br/><b>Avatar</b> que mueve la boca con tu voz, parpadea y lleva corona con física</td>
</tr>
<tr>
<td colspan="2" align="center"><img src="./docs/screenshots/banner.png" alt="Banner con mensajes rotando" width="100%"/><br/><b>Banner</b> con tu nombre y mensajes rotando, aparece cada pocos minutos</td>
</tr>
<tr>
<td colspan="2" align="center"><img src="./docs/screenshots/teclas.png" alt="Teclado y mouse en vivo" width="70%"/><br/><b>Teclado 60% y mouse</b> que se iluminan al presionarlos</td>
</tr>
</table>

## Licencia

[MIT](LICENSE)
