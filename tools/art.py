"""4096x4096 artwork atlas for the sculpt: left half = front projection, right half = back projection.
suit_art.jpg (colour multiplier) + suit_art_n.jpg (seams, rivets, chips as normals) + suit_art_r.jpg (R rough, G line glow)."""
import numpy as np, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
N = 4096; K = 2048/138.0; rng = np.random.default_rng(7)
OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'textures', 'suit')); os.makedirs(OUT, exist_ok=True)
H = Image.new('L', (N, N), 128); C = Image.new('RGB', (N, N), (255, 255, 255)); dh, dc = ImageDraw.Draw(H), ImageDraw.Draw(C)
def P(x, v, back=0): return ((-x if back else x)+69)*K+(2048 if back else 0), (v-21)*K
def font(s, mono=0): return ImageFont.truetype(r'C:\Windows\Fonts\%s' % ('consolab.ttf' if mono else 'bahnschrift.ttf'), int(s*K))
def line(pts, back=0, sym=1, w=.34, dark=105, dep=70):
    for s in ((1, -1) if sym else (1,)):
        q = [P(s*x, v, back) for x, v in pts]
        dh.line(q, fill=128-dep, width=max(2, int(w*K)), joint='curve'); dc.line(q, fill=(dark, dark, dark+4), width=max(2, int(w*K*.75)), joint='curve')
def rivet(x, v, back=0, r=.42, sym=1):
    for s in ((1, -1) if sym else (1,)):
        a, b = P(s*x, v, back); R = r*K; dh.ellipse([a-R*1.5, b-R*1.5, a+R*1.5, b+R*1.5], fill=78); dh.ellipse([a-R, b-R, a+R, b+R], fill=185); dc.ellipse([a-R*1.4, b-R*1.4, a+R*1.4, b+R*1.4], fill=(125, 125, 130)); dc.ellipse([a-R*.9, b-R*.9, a+R*.9, b+R*.9], fill=(185, 185, 190))
def slot(x, v, w, h, back=0, col=(48, 50, 56), sym=0):
    for s in ((1, -1) if sym else (1,)):
        a, b = P(s*x, v, back); q = [a-w*K/2, b-h*K/2, a+w*K/2, b+h*K/2]; dh.rounded_rectangle(q, .25*K, fill=60); dc.rounded_rectangle(q, .25*K, fill=col)
def text(x, v, t, s, back=0, col=(48, 50, 56), mono=0, rot=0):
    f = font(s, mono); w, h = int(f.getlength(t))+20, int(s*K*1.5); m = Image.new('L', (w, h), 0); ImageDraw.Draw(m).text((w/2, h/2), t, fill=235, font=f, anchor='mm')
    if rot: m = m.rotate(rot, expand=True, resample=Image.BICUBIC)
    a, b = P(x, v, back); C.paste(col, (int(a-m.width/2), int(b-m.height/2)), m)

# ---- front: abdomen, codpiece
line([(0, 104.5), (0, 136)], sym=0); line([(0, 146), (0, 172)], sym=0, w=.2, dark=175, dep=30)
line([(0, 117.5), (7.5, 117.5), (8.6, 114.8), (8.8, 109)]); line([(0, 119.3), (8, 119.3), (9.6, 116)], w=.2, dark=170, dep=35); line([(0, 128), (9, 127)], w=.2, dark=180, dep=30)
line([(11.4, 147), (9.4, 156), (5.4, 167.5)], w=.22, dark=165, dep=35); [rivet(10.4, v) for v in (107, 121, 133)]; rivet(10.6, 149)
for v in np.arange(106, 135, 1.6): line([(10.2, v), (10.9, v+.2)], w=.12, dark=150, dep=25)
# ---- chest
line([(8, 83), (8, 96)]); line([(8, 84.5), (22.5, 80)], w=.24, dark=140, dep=45); line([(9, 97.4), (23.5, 102)], w=.24, dark=140); line([(24.6, 84), (23, 95), (25.6, 107)], w=.24, dark=140)
[rivet(x, v) for x, v in ((10.4, 86.4), (22, 83.3), (21.8, 93), (10.4, 95), (25, 112), (24.6, 117.4), (20.4, 72.5), (13, 76.4))]
slot(13.6, 92.6, 3.2, .55, sym=1); slot(21.4, 110, 2.8, .5, sym=1); 
for bx, gold in ((-14.6, 1), (14.8, 0)):                                       # chest badges
    q = [P(bx+a, 73.4+b) for a, b in ((-1.7, -2), (1.7, -2), (1.8, .6), (0, 2.4), (-1.8, .6))]; dc.polygon(q, fill=(58, 48, 34) if gold else (52, 54, 60)); dh.polygon(q, fill=165)
    q = [P(bx+a*.62, 73.3+b*.62) for a, b in ((-1.7, -2), (1.7, -2), (1.8, .6), (0, 2.4), (-1.8, .6))]; dc.polygon(q, fill=(206, 160, 84) if gold else (140, 144, 152)); dh.polygon(q, fill=190)
text(20.6, 88.2, 'EVA-07', 1.5, mono=1); text(-19.6, 88.2, 'MH-A7', 1.5, mono=1); text(-22.6, 113.8, 'P-2', 2.0, rot=58); slot(-20.6, 106, 1.6, 1.6)
# ---- shoulders
for b in (0, 1): line([(29, 80.5), (35, 77.5), (45.2, 79.6)], b, w=.26, dark=135); line([(38, 90), (45.6, 91.4)], b, w=.22, dark=150); [rivet(x, v, b) for x, v in ((31.6, 76.6), (43.6, 94.6), (40.4, 74.6))]; slot(43.6, 92.8, 1.5, .4, b, sym=1)
text(-38.2, 82.8, 'A7', 6.2); text(36.4, 85, '07', 3.2); text(-41.6, 89.6, 'EXP', 1.2, mono=1)
# ---- arms
line([(46, 97), (47.4, 113.5)], w=.24, dark=150); line([(44, 106), (51, 104.8)], w=.2, dark=165, dep=35); line([(51.6, 121), (52.4, 134), (55, 151)], w=.28, dark=125); line([(54.8, 124), (56, 148)], w=.2, dark=160); slot(53.8, 139, .9, 5, sym=1); [rivet(x, v) for x, v in ((50.4, 122), (55, 152))]
line([(41.4, 126), (44, 141)], w=.2, dark=160)
line([(48.8, 118), (50, 136), (52, 151)], 1, w=.26, dark=130); line([(45.4, 138), (51, 137)], 1, w=.22, dark=150); [rivet(x, v, 1) for x, v in ((49.6, 137), (52.4, 149.6))]; line([(43.4, 104), (50, 103)], 1, w=.2, dark=160)
# ---- legs front
line([(24.4, 154), (18.8, 163), (13.8, 179), (15.4, 190), (17, 203)], w=.28, dark=130); line([(22.6, 164), (21.4, 184), (21, 204)], w=.22, dark=155, dep=40); line([(31.4, 172), (30.8, 197)], w=.24, dark=140)
line([(18.6, 236), (19.6, 247), (15, 258), (17.4, 276)], w=.26, dark=140); line([(33.4, 236), (34.6, 250), (32.6, 262), (34, 278)], w=.26, dark=140); line([(13, 251), (24, 253.4), (37.4, 251)], w=.24, dark=150); line([(21, 277.6), (24.6, 273), (28.6, 272.6), (32, 276)], w=.2, dark=150)
[rivet(x, v) for x, v in ((16.6, 181), (17.4, 201), (31.6, 236.4), (20, 238), (35.6, 253))]; slot(25.2, 214, 4.6, .5, sym=1); slot(25.3, 227.6, 3.4, .5, sym=1); line([(22, 217), (29, 217)], w=.2, dark=160); text(-23.6, 193, 'A7-L4', 1.5, mono=1); text(24.4, 180, '//', 2.4); slot(-28.8, 175, 2.2, .7)
# ---- boots
line([(23, 285.6), (34.6, 285.6)], w=.26, dark=130); line([(21, 292), (40, 291.6)], w=.24, dark=140)
# ---- helmet front/back
line([(13, 24.4), (17.6, 33)], w=.24, dark=140); line([(6.4, 21.4), (7.2, 27)], w=.24, dark=140); [rivet(x, v) for x, v in ((14.2, 57.6), (17.2, 53.2), (17.4, 34.4))]
for a in ((10, 27.5), (14.6, 32)): rivet(*a, 1)
line([(0, 39.4), (13.6, 39.4)], 1); line([(8, 39.4), (9.4, 46.6)], 1, w=.24, dark=140); line([(14.8, 28), (17.8, 38)], 1, w=.24, dark=140); slot(12, 43.4, 2.4, .7, 1, sym=1); text(0, 43, 'EXPLORER', 1.7, 1, mono=1)
# ---- pack
line([(10.6, 80), (10.6, 110)], 1, w=.24, dark=130); line([(23, 80), (23, 110)], 1, w=.24, dark=130); line([(11, 98), (23, 98)], 1); [rivet(x, v, 1) for x, v in ((12.4, 74.6), (23.6, 74.6), (12.2, 114), (21.6, 116), (20.4, 105), (13.4, 105))]
text(15.4, 78.6, 'O2', 2.6, 1); text(-15.4, 78.6, 'H2O', 2.4, 1); text(17, 94.6, 'LIFE SUPPORT', 1.25, 1, mono=1); text(-17, 94.6, 'CO2 FILTER', 1.25, 1, mono=1); slot(17, 101.5, 5, .55, 1, sym=1); slot(17, 103.2, 5, .55, 1, sym=1); slot(17, 104.9, 5, .55, 1, sym=1)
line([(5, 53.6), (7.4, 65)], 1, w=.24, dark=140); text(0, 57.4, 'EXPLORER A7', 1.6, 1, mono=1); text(0, 111, 'A7', 3, 1); line([(0, 133.4), (10, 133.4)], 1, w=.22, dark=150); line([(0, 149), (14.6, 149)], 1, w=.22, dark=150)
# ---- legs back
line([(26.4, 160), (25, 186), (26, 204)], 1, w=.26, dark=135); line([(25, 250), (25.4, 275)], 1, w=.3, dark=110); line([(13, 252), (37.4, 252)], 1, w=.26, dark=135); line([(32, 252), (33, 279)], 1, w=.22, dark=150); line([(18.6, 184), (17.6, 205)], 1, w=.24, dark=120)
for v in range(254, 274, 2): line([(24.7, v), (25.9, v)], 1, w=.18, dark=90)

# ---- wear: scratches, paint chips, grime streaks, stains
sc = Image.new('L', (N, N), 0); ds = ImageDraw.Draw(sc)
for _ in range(2600):
    x, y = rng.uniform(0, N, 2); a = rng.normal(1.3, .7); L = rng.exponential(34)+6; ds.line([(x, y), (x+np.cos(a)*L, y+np.sin(a)*L)], fill=int(rng.uniform(50, 200)), width=1)
chip = Image.new('L', (N, N), 0); dp = ImageDraw.Draw(chip)
for _ in range(1500):
    x, y = rng.uniform(0, N, 2); r = rng.exponential(1.5)+.7; dp.polygon([(x+r*rng.uniform(.5, 1.6)*np.cos(t), y+r*rng.uniform(.5, 1.6)*np.sin(t)) for t in np.linspace(0, 6.28, 8)[:-1]], fill=255)
def noise(b, lo, hi, ay=1.):
    f = np.hypot(np.fft.fftfreq(N)[:, None]*ay, np.fft.rfftfreq(N)[None]); f[0, 0] = 1; g = np.where((f > lo) & (f < hi), f**-b, 0); o = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((N, N), dtype=np.float32))*g, s=(N, N), axes=(0, 1)).astype(np.float32); return (o-o.mean())/o.std()
A = lambda im: np.asarray(im, np.float32)/255
stain = np.clip((noise(1.9, .0006, .05)-.35)*.55, 0, 1); streak = np.clip((noise(1.3, .002, .12, 7.)-.9)*.45, 0, 1); fine = noise(.4, .04, .4); s, c = A(sc), A(chip.filter(ImageFilter.GaussianBlur(.6)))
ink = np.asarray(C.convert('L').filter(ImageFilter.GaussianBlur(16)), np.float32)/255; near = np.clip((1-ink)*1.5, 0, 1)      # dirt gathers beside seams
col = A(C)*(1-.26*stain-.24*streak-.07*s-.36*near)[..., None]*(1+.012*fine)[..., None]; col *= 1-(stain*.5+near*.4)[..., None]*np.array([0, .03, .075], np.float32); col = col*(1-c[..., None])+np.array([.36, .36, .38], np.float32)*c[..., None]
Image.fromarray((np.clip(col, 0, 1)*255).astype(np.uint8)).save(f'{OUT}/suit_art.jpg', quality=93, subsampling=0)
h = (A(H.filter(ImageFilter.GaussianBlur(1.3)))-.5)*13-s*.5-c*1.4+fine*.06; dx = (np.roll(h, -1, 1)-np.roll(h, 1, 1))*.5; dy = (np.roll(h, -1, 0)-np.roll(h, 1, 0))*.5; l = np.sqrt(dx*dx+dy*dy+1)
Image.fromarray((np.stack([-dx/l, dy/l, 1/l], -1)*127.5+127.5).astype(np.uint8)).save(f'{OUT}/suit_art_n.jpg', quality=93, subsampling=0)
Image.fromarray((np.clip(.34+.3*stain+.22*streak+.18*s+.3*near+.03*fine-.12*c, 0, 1)*255).astype(np.uint8)).save(f'{OUT}/suit_art_r.jpg', quality=90)
for f in os.listdir(OUT): print(f, Image.open(f'{OUT}/{f}').size, round(os.path.getsize(f'{OUT}/{f}')/1e6, 1), 'MB')
