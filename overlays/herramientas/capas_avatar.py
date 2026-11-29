"""
Genera las capas del avatar animado en web/img/ a partir de los originales:

  originales/avatar-3.jpg  -> dibujo base (sin lentes, ojos visibles)
  originales/avatar-1.png  -> mismo dibujo con lentes y corona (recortado 10 px por lado)

Capas (todas de 491x491 para superponerse sin alinear):
  cuerpo.png         base con boca abierta
  boca-cerrada.png   parche: boca cerrada (sonrisa)
  ojos-cerrados.png  parche: ojos cerrados (parpadeo)
  lentes.png         lentes pixelados ("deal with it")
  corona.png         corona
Requiere haber corrido antes recortar_y_alinear.py (genera _tmp/avatar-3-alineado.png).
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERR = Path(__file__).resolve().parent
BASE = HERR.parent
OUT = BASE / "web" / "img"
OUT.mkdir(parents=True, exist_ok=True)

base = Image.open(HERR / "_tmp" / "avatar-3-alineado.png").convert("RGBA")
con = Image.open(BASE / "originales" / "avatar-1.png").convert("RGBA")
b = np.array(base).astype(np.int32)
c = np.array(con).astype(np.int32)
H, W = b.shape[:2]
ys, xs = np.mgrid[0:H, 0:W]


def suavizar_mascara(mask, crecer=1):
    im = Image.fromarray((mask * 255).astype(np.uint8))
    for _ in range(crecer):
        im = im.filter(ImageFilter.MaxFilter(3))
    return np.array(im) > 0


def capa_desde_diferencia(zona, umbral=45):
    """Píxeles donde avatar-1 difiere de la base (lo que se añadió encima)."""
    diff = np.abs(c[..., :3] - b[..., :3]).max(axis=2)
    nuevo = (c[..., 3] > 30) & ((b[..., 3] < 30) | (diff > umbral))
    m = suavizar_mascara(nuevo & zona, 1) & (c[..., 3] > 0) & zona
    out = np.zeros_like(c)
    out[m] = c[m]
    return out, m


# ---- lentes y corona ----
lentes, m_lentes = capa_desde_diferencia((xs >= 88) & (xs <= 282) & (ys >= 125) & (ys <= 212))
corona, m_corona = capa_desde_diferencia((xs >= 245) & (ys <= 112), umbral=35)


def parche(mask_poly_o_array, lineas, ancho=3):
    """Rellena una zona con la piel de alrededor (interpolando por columnas) y dibuja líneas encima."""
    if isinstance(mask_poly_o_array, np.ndarray):
        mask = mask_poly_o_array
    else:
        m = Image.new("L", (W, H), 0)
        ImageDraw.Draw(m).polygon(mask_poly_o_array, fill=255)
        mask = np.array(m) > 0
    img = b.copy()
    for x in range(W):
        col = np.where(mask[:, x])[0]
        if not len(col):
            continue
        y0, y1 = col.min(), col.max()
        x0, x1 = max(0, x - 4), min(W, x + 5)
        top = np.median(b[max(0, y0 - 3), x0:x1, :3], axis=0)
        bot = np.median(b[min(H - 1, y1 + 3), x0:x1, :3], axis=0)
        # si un extremo cae en pelo/línea oscura, usar solo el otro
        if top.mean() < 120 and bot.mean() >= 120:
            top = bot
        elif bot.mean() < 120 and top.mean() >= 120:
            bot = top
        for y in col:
            t = (y - y0) / max(1, y1 - y0)
            img[y, x, :3] = top * (1 - t) + bot * t
            img[y, x, 3] = 255
    pil = Image.fromarray(img.astype(np.uint8))
    blur = pil.filter(ImageFilter.GaussianBlur(2))
    msoft = Image.fromarray((mask * 255).astype(np.uint8))
    pil = Image.composite(blur, pil, msoft.filter(ImageFilter.GaussianBlur(1)))
    d = ImageDraw.Draw(pil)
    for pts in lineas:
        d.line(pts, fill=(45, 28, 26, 255), width=ancho, joint="curve")
    # solo devolver la zona del parche (+ margen) para usarla como capa
    zona = Image.fromarray((suavizar_mascara(mask, 2) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1))
    capa = pil.copy()
    capa.putalpha(zona)  # sin oscurecer el borde
    return capa


# ---- boca cerrada ----
boca = parche(
    [(186, 202), (193, 213), (210, 221), (233, 221), (249, 208), (256, 186), (252, 176),
     (243, 182), (228, 193), (208, 199), (190, 199)],
    [[(196, 204), (210, 207), (226, 203), (240, 195), (250, 184)], [(250, 184), (254, 181)], [(193, 202), (197, 205)]],
)

# ---- ojos cerrados: zona oscura/blanca de cada ojo, dilatada ----
lum = b[..., :3].mean(axis=2)
ojo_i = (xs >= 141) & (xs <= 198) & (ys >= 155) & (ys <= 187)
ojo_d = (xs >= 212) & (xs <= 265) & (ys >= 131) & (ys <= 160)
r, g, bl = b[..., 0], b[..., 1], b[..., 2]
negro = (lum < 75) & ((r - bl) < 18)            # pupila/ojo negro (el pelo es café: r-b alto)
blanco = (lum > 150) & ((r - bl) < 25)          # brillo blanco del ojo
ojos_mask = suavizar_mascara((ojo_i | ojo_d) & (negro | blanco), 3) & (ojo_i | ojo_d)
ojos_mask &= ~(((r - bl) >= 18) & (lum < 110))  # nunca tapar pelo
ojos = parche(
    ojos_mask,
    [[(145, 171), (158, 178), (172, 180), (186, 176), (196, 166)],
     [(215, 150), (228, 155), (242, 155), (254, 149), (264, 139)]],
    ancho=4,
)

Image.fromarray(b.astype(np.uint8)).save(OUT / "cuerpo.png")
boca.save(OUT / "boca-cerrada.png")
ojos.save(OUT / "ojos-cerrados.png")
Image.fromarray(lentes.astype(np.uint8)).save(OUT / "lentes.png")
Image.fromarray(corona.astype(np.uint8)).save(OUT / "corona.png")
for n, m in (("lentes", m_lentes), ("corona", m_corona)):
    yy, xx = np.where(m)
    print(f"{n}: bbox x{xx.min()}-{xx.max()} y{yy.min()}-{yy.max()} ({m.sum()} px)")
