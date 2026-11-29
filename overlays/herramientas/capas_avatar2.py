"""
Capas de la pose 2 (pelo largo) para que también reaccione a la voz y parpadee.
Entrada: web/img/avatar-2.png (generada por recortar_y_alinear.py)
Salida:  web/img/a2-boca-cerrada.png, web/img/a2-ojos-cerrados.png
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

IMG = Path(__file__).resolve().parent.parent / "web" / "img"
base = Image.open(IMG / "avatar-2.png").convert("RGBA")
b = np.array(base).astype(np.int32)
H, W = b.shape[:2]
ys, xs = np.mgrid[0:H, 0:W]


def crecer(mask, n):
    im = Image.fromarray((mask * 255).astype(np.uint8))
    for _ in range(n):
        im = im.filter(ImageFilter.MaxFilter(3))
    return np.array(im) > 0


def parche(mask, lineas, ancho=3):
    img = b.copy()
    for x in range(W):
        col = np.where(mask[:, x])[0]
        if not len(col):
            continue
        y0, y1 = col.min(), col.max()
        x0, x1 = max(0, x - 4), min(W, x + 5)
        top = np.median(b[max(0, y0 - 3), x0:x1, :3], axis=0)
        bot = np.median(b[min(H - 1, y1 + 3), x0:x1, :3], axis=0)
        if top.mean() < 120 and bot.mean() >= 120:
            top = bot
        elif bot.mean() < 120 and top.mean() >= 120:
            bot = top
        for y in col:
            t = (y - y0) / max(1, y1 - y0)
            img[y, x, :3] = top * (1 - t) + bot * t
            img[y, x, 3] = 255
    pil = Image.fromarray(img.astype(np.uint8))
    msoft = Image.fromarray((mask * 255).astype(np.uint8))
    pil = Image.composite(pil.filter(ImageFilter.GaussianBlur(2)), pil, msoft.filter(ImageFilter.GaussianBlur(1)))
    d = ImageDraw.Draw(pil)
    for pts in lineas:
        d.line(pts, fill=(45, 28, 26, 255), width=ancho, joint="curve")
    capa = pil.copy()
    capa.putalpha(Image.fromarray((crecer(mask, 2) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1)))
    return capa


# boca
m = Image.new("L", (W, H), 0)
ImageDraw.Draw(m).polygon([(192, 188), (199, 197), (214, 201), (233, 199), (247, 187), (253, 166), (248, 159),
                           (240, 167), (226, 179), (208, 186), (195, 185)], fill=255)
boca = parche(np.array(m) > 0, [[(199, 190), (213, 193), (228, 188), (240, 179), (248, 167)]])

# ojos
lum = b[..., :3].mean(axis=2)
r, bl = b[..., 0], b[..., 2]
zona = ((xs >= 152) & (xs <= 202) & (ys >= 141) & (ys <= 171)) | ((xs >= 213) & (xs <= 263) & (ys >= 120) & (ys <= 151))
negro = (lum < 75) & ((r - bl) < 18)
blanco = (lum > 150) & ((r - bl) < 25)
ojos_m = crecer(zona & (negro | blanco), 3) & zona & ~(((r - bl) >= 18) & (lum < 110))
ojos = parche(ojos_m, [[(156, 156), (168, 163), (182, 165), (194, 161), (201, 151)],
                       [(216, 135), (229, 140), (243, 140), (255, 134), (262, 124)]], ancho=4)

boca.save(IMG / "a2-boca-cerrada.png")
ojos.save(IMG / "a2-ojos-cerrados.png")
print("listo")
