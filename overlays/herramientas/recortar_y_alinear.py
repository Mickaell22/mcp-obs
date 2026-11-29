"""
1) Quita el fondo gris liso de originales/avatar-2.jpg y avatar-3.jpg (relleno desde los bordes).
2) Busca la escala y desplazamiento que alinean avatar-3 con avatar-1 (que tiene lentes, corona y texto).
Guarda los recortes en herramientas/_tmp/.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

BASE = Path(__file__).resolve().parent.parent
ORIG = BASE / "originales"
TMP = Path(__file__).resolve().parent / "_tmp"
TMP.mkdir(exist_ok=True)


def quitar_fondo(path, thresh=30):
    rgb = Image.open(path).convert("RGB")
    W, H = rgb.size
    marca = (255, 0, 255)
    work = rgb.copy()
    pts = [(x, 0) for x in range(0, W, 4)] + [(x, H - 1) for x in range(0, W, 4)] + \
          [(0, y) for y in range(0, H, 4)] + [(W - 1, y) for y in range(0, H, 4)]
    bg = np.array(rgb.getpixel((2, 2)))
    for p in pts:
        px = work.getpixel(p)
        # solo sembrar en píxeles que de verdad son fondo (no en la camisa que toca el borde)
        if px != marca and np.abs(np.array(px) - bg).max() <= 6:
            ImageDraw.floodfill(work, p, marca, thresh=thresh)
    fondo = np.all(np.array(work) == marca, axis=2)
    alpha = Image.fromarray(np.where(fondo, 0, 255).astype(np.uint8))
    # borde suave: contrae 1px y difumina
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    out = rgb.convert("RGBA")
    out.putalpha(alpha)
    return out


a2 = quitar_fondo(ORIG / "avatar-2.jpg")
a3 = quitar_fondo(ORIG / "avatar-3.jpg")
a2.save(TMP / "avatar-2-recorte.png")
a2.save(BASE / "web" / "img" / "avatar-2.png")  # pose alternativa (pantalla de pausa)
a3.save(TMP / "avatar-3-recorte.png")

# ---- alineación avatar-3 -> avatar-1 ----
a1 = Image.open(ORIG / "avatar-1.png").convert("RGBA")
ref = np.array(a1).astype(float)
ref_l = np.array(a1.convert("L")).astype(float)
ref_a = ref[..., 3] > 128
# zona de comparación: brazos y camisa (sin lentes, corona ni texto)
zona = np.zeros_like(ref_a)
zona[300:491, :] = True
zona &= ref_a

mejor = None
for s in np.arange(0.94, 1.06, 0.005):
    w = round(512 * s)
    im = a3.resize((w, w), Image.LANCZOS)
    arr_l = np.array(im.convert("L")).astype(float)
    arr_a = np.array(im)[..., 3] > 128
    for dy in range(-20, 21, 2):
        for dx in range(-20, 21, 2):
            canvas_l = np.zeros((491, 491)); canvas_a = np.zeros((491, 491), bool)
            x0, y0 = dx, dy
            sx0, sy0 = max(0, -x0), max(0, -y0)
            tx0, ty0 = max(0, x0), max(0, y0)
            ww = min(w - sx0, 491 - tx0); hh = min(w - sy0, 491 - ty0)
            canvas_l[ty0:ty0 + hh, tx0:tx0 + ww] = arr_l[sy0:sy0 + hh, sx0:sx0 + ww]
            canvas_a[ty0:ty0 + hh, tx0:tx0 + ww] = arr_a[sy0:sy0 + hh, sx0:sx0 + ww]
            m = zona & canvas_a
            if m.sum() < 1000:
                continue
            err = np.abs(canvas_l[m] - ref_l[m]).mean() + 60 * (1 - m.sum() / zona.sum())
            if mejor is None or err < mejor[0]:
                mejor = (err, s, dx, dy)
err, s, dx, dy = mejor
# refinamiento fino
for s2 in np.arange(s - 0.006, s + 0.0061, 0.001):
    w = round(512 * s2)
    im = a3.resize((w, w), Image.LANCZOS)
    arr_l = np.array(im.convert("L")).astype(float); arr_a = np.array(im)[..., 3] > 128
    for dy2 in range(dy - 3, dy + 4):
        for dx2 in range(dx - 3, dx + 4):
            canvas_l = np.zeros((491, 491)); canvas_a = np.zeros((491, 491), bool)
            sx0, sy0 = max(0, -dx2), max(0, -dy2); tx0, ty0 = max(0, dx2), max(0, dy2)
            ww = min(w - sx0, 491 - tx0); hh = min(w - sy0, 491 - ty0)
            canvas_l[ty0:ty0 + hh, tx0:tx0 + ww] = arr_l[sy0:sy0 + hh, sx0:sx0 + ww]
            canvas_a[ty0:ty0 + hh, tx0:tx0 + ww] = arr_a[sy0:sy0 + hh, sx0:sx0 + ww]
            m = zona & canvas_a
            e = np.abs(canvas_l[m] - ref_l[m]).mean() + 60 * (1 - m.sum() / zona.sum())
            if e < mejor[0]:
                mejor = (e, s2, dx2, dy2)
print("mejor: error=%.2f escala=%.3f dx=%d dy=%d" % mejor)
err, s, dx, dy = mejor
w = round(512 * s)
alineado = Image.new("RGBA", (491, 491), (0, 0, 0, 0))
alineado.alpha_composite(a3.resize((w, w), Image.LANCZOS), (max(0, dx), max(0, dy)), (max(0, -dx), max(0, -dy)))
alineado.save(TMP / "avatar-3-alineado.png")
# vista de comprobación: mezcla 50/50
mix = Image.blend(Image.alpha_composite(Image.new("RGBA", (491, 491), "white"), a1),
                  Image.alpha_composite(Image.new("RGBA", (491, 491), "white"), alineado), 0.5)
mix.save(TMP / "mezcla.png")
