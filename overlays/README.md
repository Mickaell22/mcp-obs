# Overlays de stream (MICKAELL)

Overlays para OBS servidos por un mini-servidor local (`server.py`) en `http://127.0.0.1:8765/`.
Las escenas de OBS los cargan como fuentes de navegador.

## Antes de transmitir

Doble clic en **"Iniciar overlays OBS"** (en el escritorio), o en `iniciar-overlays.vbs`.
Arranca el servidor sin ventana. Si no está corriendo, el avatar, las teclas y las pantallas salen vacíos.

Para detenerlo: Administrador de tareas → `pythonw.exe`.

## Overlays

| Archivo | Fuente en OBS | Qué hace |
| --- | --- | --- |
| `avatar.html` | Avatar | Avatar animado: boca con tu voz, parpadeo, lentes "deal with it", corona con física y rebote al hablar |
| `teclas.html` | Teclas | Teclado 60% + mouse que se iluminan al presionarlos |
| `banner.html` | Banner | Banner animado con tu nombre y mensajes rotando. Aparece 25 s cada 3 min |
| `pantalla.html` | Pantalla inicio/pausa/fin/charla | Pantallas completas (cuenta regresiva en inicio) |
| `banner-canal.html`, `perfil.html` | — | Plantillas de las imágenes en `exportados/` |

### Parámetros por URL (en las propiedades de la fuente)

- **Avatar**: `?umbral=0.02` (sensibilidad: más bajo = reacciona con menos voz) · `&input=Mic/Aux`
  · `&lentes=ciclo|siempre|nunca` · `&conlentes=90&sinlentes=15` (segundos del ciclo)
  · `&debug=1` (muestra si está conectado a OBS y el nivel del micro) · `&skin=2` (pose de pelo largo)
- **Banner**: `?juego=Cyberpunk%202077` · `&siempre=1` (fijo) · `&intervalo=180&duracion=25` (segundos)
- **Pantalla**: `?modo=inicio&minutos=5` · `modo=pausa` · `modo=fin` · `&titulo=...&sub=...` · `&avatar=2` (pose de pelo largo)

## Avatar animado

Imágenes originales en `originales/`:

- `avatar-1.png`: con lentes, corona y texto (es la 3 recortada 10 px por lado)
- `avatar-2.jpg`: pose de pelo largo (se usa en la pantalla de pausa)
- `avatar-3.jpg`: dibujo base sin lentes

Para regenerar las capas de `web/img/`:

```bash
python herramientas/recortar_y_alinear.py   # quita fondos y alinea la 3 con la 1
python herramientas/capas_avatar.py         # cuerpo, boca cerrada, ojos cerrados, lentes, corona
python herramientas/capas_avatar2.py        # boca y ojos cerrados de la pose 2
```

Las coordenadas de boca y ojos están calibradas para estos dibujos.

## Requisitos

Python 3 + `pip install pynput pillow numpy`
