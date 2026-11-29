"""
Servidor local de overlays para OBS.

- Sirve los HTML de ./web en http://127.0.0.1:8765/
- /eventos -> Server-Sent Events con las teclas y clics que presionas (para el overlay de teclas)
- /obs     -> datos de conexión al obs-websocket local (solo para el avatar que reacciona a tu voz)

Ejecuta:  pythonw server.py   (sin ventana)  o  python server.py
"""
import ctypes
import json
import os
import queue
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from pynput import keyboard, mouse

PORT = 8765
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")

clients: list[queue.Queue] = []
clients_lock = threading.Lock()
pressed: set[str] = set()


def broadcast(evt: dict) -> None:
    data = json.dumps(evt)
    with clients_lock:
        for q in clients:
            q.put(data)


def key_name(key) -> str | None:
    vk = getattr(key, "vk", None)
    if vk is not None:
        if 65 <= vk <= 90 or 48 <= vk <= 57:
            return chr(vk)
        if 186 <= vk <= 226:
            # Teclas de símbolos: se identifican por su posición física (scan code),
            # así funciona igual con distribución inglés o latinoamericana.
            scan = ctypes.windll.user32.MapVirtualKeyW(vk, 0)
            return f"sc{scan}"
    name = getattr(key, "name", None)
    if name:
        return {
            "shift_l": "shift", "ctrl_l": "ctrl", "alt_l": "alt", "alt_gr": "alt_r",
            "cmd_l": "cmd", "cmd_r": "cmd",
        }.get(name, name)
    ch = getattr(key, "char", None)
    return ch.upper() if ch else None


def on_press(key):
    k = key_name(key)
    if k and k not in pressed:
        pressed.add(k)
        broadcast({"t": "down", "k": k})


def on_release(key):
    k = key_name(key)
    if k:
        pressed.discard(k)
        broadcast({"t": "up", "k": k})


def on_click(_x, _y, button, is_pressed):
    broadcast({"t": "down" if is_pressed else "up", "k": "mouse_" + button.name})


def on_scroll(_x, _y, _dx, dy):
    broadcast({"t": "scroll", "k": "up" if dy > 0 else "down"})


def obs_config() -> dict:
    path = os.path.join(os.environ.get("APPDATA", ""), "obs-studio", "plugin_config", "obs-websocket", "config.json")
    try:
        with open(path, encoding="utf-8") as f:
            cfg = json.load(f)
        return {
            "port": cfg.get("server_port", 4455),
            "password": cfg.get("server_password", "") if cfg.get("auth_required", True) else "",
        }
    except OSError:
        return {"port": 4455, "password": ""}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *_):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        # Solo atender peticiones de esta misma máquina
        if self.client_address[0] not in ("127.0.0.1", "::1"):
            self.send_error(403)
            return
        if self.path.split("?")[0] == "/obs":
            body = json.dumps(obs_config()).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path == "/eventos":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            q: queue.Queue = queue.Queue()
            with clients_lock:
                clients.append(q)
            try:
                self.wfile.write(b": ok\n\n")
                self.wfile.flush()
                while True:
                    try:
                        data = q.get(timeout=15)
                        self.wfile.write(f"data: {data}\n\n".encode())
                    except queue.Empty:
                        self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass
            finally:
                with clients_lock:
                    clients.remove(q)
            return
        super().do_GET()


def main():
    keyboard.Listener(on_press=on_press, on_release=on_release, daemon=True).start()
    mouse.Listener(on_click=on_click, on_scroll=on_scroll, daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.daemon_threads = True
    print(f"Overlays en http://127.0.0.1:{PORT}/")
    server.serve_forever()


if __name__ == "__main__":
    main()
