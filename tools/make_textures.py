#!/usr/bin/env python3
"""
Media Hues - Explorer A7
Procedural 4K (4096 x 4096) PBR texture generator.

Writes master PNGs to ../textures/4k:
  armor_white   _albedo / _normal / _orm   glossy painted composite plates   (tile = 1.00 m)
  fabric_black  _albedo / _normal / _orm   smart fabric, twill + ripstop      (tile = 0.25 m)
  metal_brushed _albedo / _normal / _orm   brushed steel hardware             (tile = 0.25 m)
  rubber_dark   _albedo / _normal / _orm   pebbled rubber (soles, hoses)      (tile = 0.25 m)
  visor_orm                                mirror visor roughness (smudges)   (tile = 1.00 m)
  hud_chest_emissive, hud_back_emissive    glowing display graphics
  decals_albedo                            RGBA decal atlas (A7, stripes, stencil text...)

ORM = glTF packed map: R = ambient occlusion, G = roughness, B = metalness.
All tiling maps are periodic (FFT noise / wrapped drawing) so they repeat without seams.
"""
import os, sys, json, time, math, gc
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

N = 4096
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'textures', '4k'))
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(20260712)

_fy = np.fft.fftfreq(N).astype(np.float32)[:, None]
_fx = np.fft.rfftfreq(N).astype(np.float32)[None, :]
_T0 = time.time()


def log(msg):
    print(f'[{time.time() - _T0:6.1f}s] {msg}', flush=True)


# ----------------------------------------------------------------------------- noise tools
def noise(beta=2.0, lo=0.0, hi=0.5):
    """Periodic band-limited 1/f^beta noise, zero mean / unit std."""
    w = rng.standard_normal((N, N), dtype=np.float32)
    F = np.fft.rfft2(w)
    r = np.sqrt(_fx * _fx + _fy * _fy)
    r[0, 0] = 1.0
    filt = (r ** -beta) * ((r >= lo) & (r <= hi))
    filt[0, 0] = 0.0
    F *= filt.astype(np.float32)
    out = np.fft.irfft2(F, s=(N, N)).astype(np.float32)
    out -= out.mean()
    out /= (out.std() + 1e-8)
    return out


def aniso_noise(ax, ay):
    """Periodic noise with gaussian spectrum; ax/ay = cutoff (cycles/px) along x / y."""
    w = rng.standard_normal((N, N), dtype=np.float32)
    F = np.fft.rfft2(w)
    filt = np.exp(-((_fx / ax) ** 2 + (_fy / ay) ** 2)).astype(np.float32)
    filt[0, 0] = 0.0
    F *= filt
    out = np.fft.irfft2(F, s=(N, N)).astype(np.float32)
    out -= out.mean()
    out /= (out.std() + 1e-8)
    return out


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def scratches(count, minlen, maxlen, width=(1, 2), blur=0.7):
    """Wrapped (tileable) random scratch mask 0..1."""
    img = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(img)
    for _ in range(count):
        x, y = rng.uniform(0, N, 2)
        ang = rng.uniform(0, math.pi)
        L = rng.uniform(minlen, maxlen)
        dx, dy = math.cos(ang) * L, math.sin(ang) * L
        w = int(rng.integers(width[0], width[1] + 1))
        val = int(rng.uniform(90, 255))
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                d.line([(x + ox, y + oy), (x + dx + ox, y + dy + oy)], fill=val, width=w)
    if blur > 0:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img, dtype=np.float32) / 255.0


def normal_from_height(h_px, strength=1.0):
    """h_px: height in pixels (1 unit = 1 texel). Returns float (N,N,3) in 0..1, OpenGL/glTF convention."""
    dx = (np.roll(h_px, -1, axis=1) - np.roll(h_px, 1, axis=1)) * 0.5
    dy = (np.roll(h_px, -1, axis=0) - np.roll(h_px, 1, axis=0)) * 0.5
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    out = np.empty((N, N, 3), np.float32)
    out[..., 0] = nx * inv * 0.5 + 0.5
    out[..., 1] = ny * inv * 0.5 + 0.5
    out[..., 2] = nz * inv * 0.5 + 0.5
    return out


def save_png(name, arr):
    a = np.clip(arr, 0.0, 1.0)
    a = (a * 255.0 + 0.5).astype(np.uint8)
    path = os.path.join(OUT, name + '.png')
    Image.fromarray(a).save(path, compress_level=3)
    log(f'saved {name}.png  ({os.path.getsize(path) / 1e6:.1f} MB)')


def orm(ao, rough, metal):
    out = np.empty((N, N, 3), np.float32)
    out[..., 0] = ao
    out[..., 1] = rough
    out[..., 2] = metal
    return out


def font(size, mono=False, bold=True):
    names = ('consolab.ttf', 'consola.ttf') if mono else ('bahnschrift.ttf', 'arialbd.ttf', 'segoeuib.ttf', 'arial.ttf')
    for n in names:
        p = os.path.join(r'C:\Windows\Fonts', n)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default(size)


# ----------------------------------------------------------------------------- materials
def make_armor_white():
    log('armor_white ...')
    g1 = smoothstep(0.2, 1.7, noise(2.6, 0.0004, 0.006))
    g2 = smoothstep(1.0, 2.5, noise(1.2, 0.002, 0.05))
    g = np.clip(g1 * 0.55 + g2 * 0.35, 0.0, 1.0)
    del g1, g2
    tint = noise(2.4, 0.0003, 0.01) * 0.007
    sc = scratches(1500, 12, 150, (1, 1))
    sc2 = scratches(260, 60, 500, (1, 1))
    specks = smoothstep(3.0, 3.7, noise(0.0, 0.12, 0.5))
    peel = noise(0.3, 0.04, 0.35)
    wave = noise(2.0, 0.002, 0.02)

    base = np.array([229, 231, 234], np.float32) / 255.0
    alb = np.empty((N, N, 3), np.float32)
    k = (1.0 + tint) * (1.0 - 0.15 * g) * (1.0 - 0.14 * sc) * (1.0 - 0.22 * specks)
    warm = np.array([1.0, 0.988, 0.955], np.float32)
    for c in range(3):
        alb[..., c] = base[c] * k * (warm[c] ** g)
    save_png('armor_white_albedo', alb)
    del alb, k

    h = peel * 0.16 + wave * 1.1 - sc * 0.8 - sc2 * 0.5 - specks * 0.5
    save_png('armor_white_normal', normal_from_height(h, 1.0))
    del h

    ao = 1.0 - 0.20 * g - 0.1 * sc2
    rough = 0.44 + 0.22 * g + 0.12 * sc + 0.02 * peel
    save_png('armor_white_orm', orm(ao, rough, np.zeros((N, N), np.float32)))
    gc.collect()


def make_fabric_black():
    log('fabric_black ...')
    P = 32
    n_th = N // P
    X = np.arange(N)[None, :]
    Y = np.arange(N)[:, None]
    xi, yi = X // P, Y // P
    u = (X % P) / P
    v = (Y % P) / P
    warp_top = ((xi - yi) % 4) < 2
    hw = 0.5 + 0.5 * np.sin(np.pi * u)          # vertical (warp) thread, profile across x
    hv = 0.5 + 0.5 * np.sin(np.pi * v)          # horizontal (weft) thread, profile across y
    rw = rng.uniform(0.88, 1.10, n_th)[xi]      # per-thread variation
    rf = rng.uniform(0.88, 1.10, n_th)[yi]
    h = np.where(warp_top, hw * rw, hv * rf * 0.9).astype(np.float32)
    rip = ((xi % 8) == 0) | ((yi % 8) == 0)     # ripstop reinforcement grid
    h = h * np.where(rip, 1.14, 1.0).astype(np.float32)
    fuzz = noise(0.0, 0.15, 0.5)
    h += fuzz * 0.03
    thread_var = np.where(warp_top, rw, rf).astype(np.float32)

    base = np.array([37, 38, 43], np.float32) / 255.0
    shade = (0.50 + 0.50 * np.clip(h, 0, 1.2)) * thread_var * (1.0 + 0.05 * rip)
    alb = np.empty((N, N, 3), np.float32)
    for c in range(3):
        alb[..., c] = base[c] * shade * (1.0 + 0.05 * fuzz)
    save_png('fabric_black_albedo', alb)
    del alb

    save_png('fabric_black_normal', normal_from_height(h * 7.0, 1.0))

    ao = 0.52 + 0.48 * np.clip(h, 0, 1.2)
    rough = 0.80 - 0.12 * np.clip(h, 0, 1.2) + fuzz * 0.03
    save_png('fabric_black_orm', orm(ao, rough, np.zeros((N, N), np.float32)))
    gc.collect()


def make_metal_brushed():
    log('metal_brushed ...')
    streak = aniso_noise(0.0012, 0.30)
    fine = aniso_noise(0.0040, 0.45)
    sc = scratches(1600, 30, 500)
    pits = smoothstep(3.2, 3.9, noise(0.0, 0.1, 0.5))
    base = np.array([172, 175, 182], np.float32) / 255.0
    alb = np.empty((N, N, 3), np.float32)
    k = (1.0 + 0.05 * streak + 0.03 * fine) * (1.0 - 0.18 * sc) * (1.0 - 0.35 * pits)
    for c in range(3):
        alb[..., c] = base[c] * k
    save_png('metal_brushed_albedo', alb)
    del alb, k

    h = streak * 0.55 + fine * 0.28 - sc * 1.6 - pits * 1.2
    save_png('metal_brushed_normal', normal_from_height(h, 1.0))

    rough = 0.30 + 0.05 * streak + 0.03 * fine + 0.22 * sc + 0.15 * pits
    metal = 1.0 - 0.12 * pits
    save_png('metal_brushed_orm', orm(np.ones((N, N), np.float32), rough, metal))
    gc.collect()


def make_rubber_dark():
    log('rubber_dark ...')
    peb = noise(0.0, 0.03, 0.25)
    wave = noise(2.0, 0.002, 0.02)
    sc = scratches(1200, 20, 220)
    var = noise(1.5, 0.001, 0.02)
    base = np.array([28, 28, 31], np.float32) / 255.0
    alb = np.empty((N, N, 3), np.float32)
    k = (1.0 + 0.10 * var + 0.05 * peb) * (1.0 + 0.5 * sc)
    for c in range(3):
        alb[..., c] = base[c] * k
    save_png('rubber_dark_albedo', alb)
    del alb, k
    h = peb * 0.9 + wave * 1.0 - sc * 0.8
    save_png('rubber_dark_normal', normal_from_height(h, 1.1))
    rough = 0.80 + 0.05 * peb - 0.10 * sc
    save_png('rubber_dark_orm', orm(0.9 + 0.1 * peb * 0, rough, np.zeros((N, N), np.float32)))
    gc.collect()


def make_visor_orm():
    log('visor_orm ...')
    smudge = smoothstep(0.4, 2.2, noise(2.8, 0.0008, 0.012))
    fp = smoothstep(1.2, 2.6, noise(1.6, 0.003, 0.03)) * smudge     # finer oily patches inside smudges
    sc = scratches(260, 40, 420, (1, 1), blur=0.6)
    dust = smoothstep(3.2, 3.9, noise(0.0, 0.1, 0.5))
    rough = 0.022 + 0.06 * smudge + 0.07 * fp + 0.22 * sc + 0.3 * dust
    save_png('visor_orm', orm(np.ones((N, N), np.float32), rough, np.ones((N, N), np.float32)))
    gc.collect()


# ----------------------------------------------------------------------------- emissive HUDs
CY = (60, 225, 255)
DIM = (16, 96, 116)
FAINT = (5, 32, 40)
HOT = (255, 170, 64)
WHITE = (214, 250, 255)


def add_glow(img):
    base = np.asarray(img, dtype=np.float32)
    b1 = np.asarray(img.filter(ImageFilter.GaussianBlur(9)), dtype=np.float32)
    b2 = np.asarray(img.filter(ImageFilter.GaussianBlur(36)), dtype=np.float32)
    return np.clip(base + 0.85 * b1 + 0.55 * b2, 0, 255) / 255.0


def make_hud_chest():
    log('hud_chest_emissive ...')
    img = Image.new('RGB', (N, N), (0, 0, 0))
    d = ImageDraw.Draw(img)
    x0, x1 = 512, 3584          # content region: 3072 x 4096  (aspect 3:4)
    cx = (x0 + x1) // 2
    for gx in range(x0, x1 + 1, 128):
        d.line([(gx, 0), (gx, N)], fill=FAINT, width=3)
    for gy in range(0, N + 1, 128):
        d.line([(x0, gy), (x1, gy)], fill=FAINT, width=3)
    d.rounded_rectangle([x0 + 70, 70, x1 - 70, N - 70], radius=190, outline=CY, width=28)
    d.rounded_rectangle([x0 + 140, 140, x1 - 140, N - 140], radius=140, outline=DIM, width=8)

    d.text((cx, 330), 'EXPLORER', font=font(300), fill=CY, anchor='mm')
    d.text((cx, 700), 'A7', font=font(540), fill=WHITE, anchor='mm')
    d.line([(x0 + 260, 960), (x1 - 260, 960)], fill=CY, width=14)

    gcy, R = 1800, 740
    d.ellipse([cx - R, gcy - R, cx + R, gcy + R], outline=DIM, width=10)
    d.arc([cx - R, gcy - R, cx + R, gcy + R], start=135, end=135 + 270 * 0.98, fill=CY, width=70)
    R2 = R - 130
    d.arc([cx - R2, gcy - R2, cx + R2, gcy + R2], start=135, end=135 + 270 * 0.72, fill=WHITE, width=36)
    for k in range(41):
        a = math.radians(135 + 270 * k / 40)
        r0, r1 = R + 40, R + (110 if k % 5 == 0 else 75)
        d.line([(cx + r0 * math.cos(a), gcy + r0 * math.sin(a)),
                (cx + r1 * math.cos(a), gcy + r1 * math.sin(a))], fill=CY if k % 5 == 0 else DIM, width=10)
    d.text((cx, gcy - 50), '98', font=font(620), fill=WHITE, anchor='mm')
    d.text((cx, gcy + 290), 'O2  %', font=font(170, mono=True), fill=CY, anchor='mm')

    for i, (lab, val, col) in enumerate([('TEMP', 0.62, CY), ('CO2', 0.18, CY), ('PWR', 0.87, CY), ('RAD', 0.35, HOT)]):
        y = 2860 + i * 235
        d.text((x0 + 270, y), lab, font=font(130), fill=col, anchor='lm')
        bx0, bx1 = x0 + 830, x1 - 270
        d.rounded_rectangle([bx0, y - 52, bx1, y + 52], radius=22, outline=DIM, width=8)
        d.rounded_rectangle([bx0 + 16, y - 36, bx0 + 16 + (bx1 - bx0 - 32) * val, y + 36], radius=14, fill=col)

    pts = []
    for i in range(0, 2400, 12):
        t = i / 2400
        y = 3760 + 70 * math.sin(t * 22) * math.sin(t * math.pi) + 25 * math.sin(t * 71)
        pts.append((x0 + 340 + i, y))
    d.line(pts, fill=CY, width=12, joint='curve')
    d.text((cx, 3925), 'LINK 4.7 GHZ  //  QNT-COM OK', font=font(78, mono=True), fill=DIM, anchor='mm')
    save_png('hud_chest_emissive', add_glow(img))
    del img
    gc.collect()
    return {'u0': x0 / N, 'u1': x1 / N, 'v0': 0.0, 'v1': 1.0}


def make_hud_back():
    log('hud_back_emissive ...')
    img = Image.new('RGB', (N, N), (0, 0, 0))
    d = ImageDraw.Draw(img)
    x0, x1 = 1194, 2901         # content region: 1707 x 4096  (aspect ~5:12)
    cx = (x0 + x1) // 2
    d.rounded_rectangle([x0 + 40, 60, x1 - 40, N - 60], radius=130, outline=CY, width=26)
    d.rounded_rectangle([x0 + 100, 120, x1 - 100, N - 120], radius=90, outline=DIM, width=8)
    d.text((cx, 330), 'O2', font=font(360), fill=WHITE, anchor='mm')
    d.text((cx, 600), 'RENEWABLE', font=font(105, mono=True), fill=CY, anchor='mm')
    n, seg_h, gap, top = 20, 112, 40, 800
    for k in range(n):
        y = top + k * (seg_h + gap)
        lvl = 1.0 - k / n
        on = k < 17
        col = tuple(int(c * (0.30 + 0.70 * lvl)) for c in (CY if k < 15 else HOT)) if on else FAINT
        d.rounded_rectangle([cx - 190, y, cx + 190, y + seg_h], radius=18, fill=col)
        if k % 4 == 0:
            d.text((x0 + 210, y + seg_h // 2), f'{100 - k * 5:3d}', font=font(80, mono=True), fill=DIM, anchor='mm')
            d.line([(x0 + 290, y + seg_h // 2), (cx - 230, y + seg_h // 2)], fill=DIM, width=6)
    d.line([(cx + 260, top), (cx + 260, top + n * (seg_h + gap) - gap)], fill=CY, width=10)
    for k in range(0, n * 4):
        y = top + k * (seg_h + gap) / 4
        d.line([(cx + 260, y), (cx + 260 + (60 if k % 4 == 0 else 30), y)], fill=CY, width=6)
    for i in range(3):
        yy = N - 420 + i * 100
        d.ellipse([cx - 190, yy - 24, cx - 142, yy + 24], fill=CY if i != 2 else HOT)
        d.text((cx - 100, yy), ['FLOW  NOMINAL', 'SCRUB  ACTIVE', 'RESERVE  BYPASS'][i], font=font(66, mono=True), fill=DIM, anchor='lm')
    save_png('hud_back_emissive', add_glow(img))
    del img
    gc.collect()
    return {'u0': x0 / N, 'u1': x1 / N, 'v0': 0.0, 'v1': 1.0}


# ----------------------------------------------------------------------------- decal atlas
def make_decals():
    log('decals_albedo ...')
    INK = (34, 38, 46)
    ORG = (236, 124, 24)
    img = Image.new('RGBA', (N, N), INK + (0,))
    d = ImageDraw.Draw(img)
    rects = {}

    def reg(name, x0, y0, x1, y1):
        rects[name] = {'x': [x0, x1], 'y': [y0, y1],
                       'u': [x0 / N, x1 / N], 'v': [y0 / N, y1 / N], 'aspect': (x1 - x0) / (y1 - y0)}

    # A7 (shoulder)
    reg('a7', 0, 0, 2048, 1024)
    d.text((1024, 520), 'A7', font=font(980), fill=INK + (255,), anchor='mm')
    # hazard chevrons
    reg('chevrons', 2048, 0, 4096, 512)
    tile = Image.new('RGBA', (2048, 512), (0, 0, 0, 0))
    td = ImageDraw.Draw(tile)
    for k in range(-2, 22):
        xk = k * 160
        td.polygon([(xk, 512), (xk + 80, 512), (xk + 80 + 256, 0), (xk + 256, 0)], fill=ORG + (255,))
    mask = Image.new('L', (2048, 512), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, 2047, 511], radius=24, fill=255)
    tile.putalpha(Image.fromarray(np.minimum(np.asarray(tile.getchannel('A')), np.asarray(mask))))
    img.alpha_composite(tile, (2048, 0))
    # orange bar
    reg('bar', 2048, 512, 4096, 768)
    d.rounded_rectangle([2048, 512, 4095, 767], radius=60, fill=ORG + (255,))
    # stencil text
    reg('stencil', 0, 1024, 2048, 1536)
    d.text((1024, 1150), 'EXPLORER A7  //  EVA SUIT', font=font(150), fill=INK + (255,), anchor='mm')
    d.text((1024, 1330), 'MEDIA HUES  ADV. EXPLORATION', font=font(110, mono=True), fill=INK + (255,), anchor='mm')
    d.text((1024, 1460), 'SN 07-A7-0042   MAX 2.4 ATM', font=font(90, mono=True), fill=INK + (255,), anchor='mm')
    # barcode
    reg('barcode', 2048, 1024, 3072, 1536)
    xx = 2078
    while xx < 3040:
        w = int(rng.integers(4, 22))
        d.rectangle([xx, 1054, xx + w, 1500], fill=INK + (255,))
        xx += w + int(rng.integers(6, 18))
    # warning triangle
    reg('warning', 3072, 1024, 4096, 2048)
    d.polygon([(3584, 1070), (4050, 1960), (3118, 1960)], fill=ORG + (255,))
    d.polygon([(3584, 1190), (3955, 1900), (3213, 1900)], outline=INK + (255,), width=0)
    d.text((3584, 1700), '!', font=font(520), fill=INK + (255,), anchor='mm')
    # ruler ticks
    reg('ticks', 0, 1536, 2048, 1792)
    for k in range(0, 101):
        xk = 24 + k * 20
        d.line([(xk, 1560), (xk, 1560 + (150 if k % 10 == 0 else 90 if k % 5 == 0 else 55))], fill=INK + (255,), width=8)
    # rings
    reg('ring_orange', 0, 2048, 1024, 3072)
    d.arc([60, 2108, 964, 3012], 20, 330, fill=ORG + (255,), width=60)
    reg('ring_thin', 1024, 2048, 2048, 3072)
    d.ellipse([1084, 2108, 1988, 3012], outline=INK + (255,), width=18)
    d.ellipse([1180, 2204, 1892, 2916], outline=INK + (255,), width=8)

    path = os.path.join(OUT, 'decals_albedo.png')
    img.save(path, compress_level=4)
    log(f'saved decals_albedo.png  ({os.path.getsize(path) / 1e6:.1f} MB)')
    return rects


# ----------------------------------------------------------------------------- main
if __name__ == '__main__':
    only = set(sys.argv[1:])
    run = lambda name: (not only) or (name in only)
    layout = {}
    lp = os.path.join(OUT, 'layout.json')
    if os.path.exists(lp):
        layout = json.load(open(lp))
    if run('armor'):
        make_armor_white()
    if run('fabric'):
        make_fabric_black()
    if run('metal'):
        make_metal_brushed()
    if run('rubber'):
        make_rubber_dark()
    if run('visor'):
        make_visor_orm()
    if run('hud'):
        layout['hud_chest'] = make_hud_chest()
        layout['hud_back'] = make_hud_back()
    if run('decals'):
        layout['decals'] = make_decals()
    json.dump(layout, open(lp, 'w'), indent=2)
    log('done')
