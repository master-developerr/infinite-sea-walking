"""Paints the night sky (Milky Way, dust lanes, nebulae, stars) and the shared fog/foam noise. Pure numpy.
Usage: python tools/make_sky.py
The sky covers 120 x 60 degrees above the horizon, straight behind the astronaut: about 68 px per degree, enough for a 4K screen."""
import os
import numpy as np
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'textures', 'sky'); os.makedirs(OUT, exist_ok=True)
F = np.float32; r = np.random.default_rng(7); W, H = 4096, 2048

def cloud(w, h, slope, lo=1., seed=0):
    """periodic power-law noise, unit variance"""
    g = np.random.default_rng(seed); fy, fx = np.fft.fftfreq(h)[:, None]*h, np.fft.rfftfreq(w)[None]*w*(h/w if w > h else 1); k = np.hypot(fx, fy); a = np.where(k >= lo, np.maximum(k, .5)**-slope, 0)
    y = np.fft.irfft2(a*np.exp(2j*np.pi*g.random(a.shape)), (h, w)); return (y/y.std()).astype(F)
def warp(im, dx, dy):
    h, w = im.shape; y, x = np.mgrid[0:h, 0:w].astype(F); x = (x+dx) % w; y = (y+dy) % h; i, j = y.astype(int), x.astype(int); u, v = x-j, y-i; i1, j1 = (i+1) % h, (j+1) % w; i %= h; j %= w
    return (im[i, j]*(1-u)+im[i, j1]*u)*(1-v)+(im[i1, j]*(1-u)+im[i1, j1]*u)*v
smooth = lambda x, a, b: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))

def sky():
    el, az = np.mgrid[0:H, 0:W].astype(F); az = (az+.5)/W*120-60; el = 60-(el+.5)/H*60
    n = [cloud(W, H, s, 1, 20+i) for i, s in enumerate((1.7, 1.7, 1.55, 1.45, 1.9, 1.75, 1.35))]
    th = np.radians(118); dx, dy = az-4.5, el-8.5; s = dx*np.cos(th)+dy*np.sin(th); d = -dx*np.sin(th)+dy*np.cos(th); d = d+n[0]*.9+.0022*s*s        # along / across the galactic plane
    core = np.exp(-(s/13)**2-(d/4.6)**2); band = np.exp(-(np.abs(d)/4.4)**1.6)*(.30+.70*np.exp(-(s/30)**2)); veil = np.exp(-(d/13)**2)*np.exp(-(s/60)**2)
    lum = (1.25*core+.62*band)*np.exp(.42*n[2]+.20*n[6])+.085*veil*np.exp(.5*n[1])
    ridge = 1-np.abs(warp(n[3], n[0]*90, n[1]*90))*.95; ridge2 = 1-np.abs(warp(n[6], n[1]*50, n[0]*50))*.8
    tau = 2.9*np.exp(-((d-.35-.5*n[4])/1.75)**2)*smooth(ridge, -.35, .85)*(.55+.45*np.exp(-(s/34)**2)); tau += 1.25*np.exp(-(d/5.2)**2)*smooth(ridge2+.35*n[5], .55, 1.35)
    warm = np.clip(core*1.25+.25*band, 0, 1)[..., None]; col = (1-warm)*np.array([.52, .66, 1.], F)+warm*np.array([1., .77, .53], F)
    img = lum[..., None]*col*np.exp(-tau[..., None]*np.array([.62, .92, 1.32], F))
    for hue, k, seed, wd in (([1., .22, .38], 1.15, 40, 3.6), ([.62, .28, 1.], .62, 41, 6.5), ([.12, .72, .80], .42, 42, 6.)):                    # emission nebulae
        m = cloud(W, H, 1.9, 3, seed); m = smooth(m, 1.15, 2.6)*np.exp(-(d/wd)**2)*np.exp(-(s/36)**2)*np.exp(.45*n[2]); img += (k*m*np.exp(-.55*tau))[..., None]*np.array(hue, F)
    img += np.array([.010, .014, .026], F)*(1+.25*n[1][..., None]); return np.maximum(img, 0), lum*np.exp(-.9*tau)

def stars(img, dens):
    """full resolution: unresolved star dust, then individual stars from a power-law brightness distribution"""
    h, w, _ = img.shape; p = np.clip(.012+.17*dens, 0, .35); hit = r.random((h, w), F) < p; q = np.minimum(r.pareto(1.7, (h, w)).astype(F), 14)*hit*.035
    t = r.random((h, w), F)[..., None]; img += q[..., None]*(t*np.array([1., .80, .62], F)+(1-t)*np.array([.70, .84, 1.], F)); del q, t, hit
    cum = np.cumsum((.05+dens[::8, ::8]).ravel()); N = 15000; i = np.searchsorted(cum, r.random(N)*cum[-1]); y = (i//(w//8))*8+r.random(N)*8; x = (i % (w//8))*8+r.random(N)*8
    b = np.minimum(.10*(1-r.random(N))**(-1/1.25), 16); T = r.random(N)
    for X, Y, B, c in zip(x, y, b, T):
        R = 3 if B < .7 else int(min(6+B*5, 60)); x0, y0 = int(X), int(Y)
        if x0-R < 0 or y0-R < 0 or x0+R+1 >= w or y0+R+1 >= h: continue
        yy, xx = np.mgrid[y0-R:y0+R+1, x0-R:x0+R+1]; e = (xx-X)**2+(yy-Y)**2; sg = .62+.13*min(B, 5); k = B*np.exp(-e/(2*sg*sg))
        if B >= .7: k = k+B*.012/(1+e/5)*np.clip(1-np.sqrt(e)/R, 0, 1)**2*4
        img[y0-R:y0+R+1, x0-R:x0+R+1] += k[..., None]*np.array([1., .74, .50] if c < .22 else [.66, .80, 1.] if c > .55 else [1., .95, .88], F)
    return img

def noise():
    """R, G: tileable cloud; B: bubbly web for foam"""
    n = 512; g = np.random.default_rng(3); eq = lambda a: (np.argsort(np.argsort(a.ravel())).reshape(a.shape)/a.size).astype(F); web = np.zeros((n, n), F); y, x = np.mgrid[0:n, 0:n].astype(F)
    for c, k in ((14, .5), (31, .32), (62, .18)):
        J = g.random((c, c, 2)); cx, cy = x/n*c, y/n*c; ix, iy = cx.astype(int), cy.astype(int); D = np.stack([np.hypot(ix+i+J[(iy+j) % c, (ix+i) % c, 0]-cx, iy+j+J[(iy+j) % c, (ix+i) % c, 1]-cy) for i in (-1, 0, 1) for j in (-1, 0, 1)]); D.sort(0); web += k*(1-np.clip((D[1]-D[0])*1.9, 0, 1))
    soft = lambda a: .5+.5*np.clip(a/2.6, -1, 1); Image.fromarray((np.stack([soft(cloud(n, n, 1.75, 1, 1)), soft(cloud(n, n, 1.6, 2, 2)), web/web.max()], 2)*255).round().astype(np.uint8)).save(os.path.join(OUT, 'noise.png'))

noise(); base, dens = sky(); up = lambda a: np.asarray(Image.fromarray(a.astype(F)).resize((W*2, H*2), Image.BICUBIC), F)
img = np.stack([up(base[..., i]) for i in range(3)], 2); img = stars(np.maximum(img, 0), up(dens)); img = 1-np.exp(-img*.95); s = np.where(img <= .0031308, img*12.92, 1.055*np.maximum(img, 1e-9)**(1/2.4)-.055)
im = Image.fromarray(np.clip(s*255+r.random(s.shape, F), 0, 255).astype(np.uint8)); im.save(os.path.join(OUT, 'milky_way_8k.jpg'), quality=88, subsampling=0); im.resize((W, H), Image.LANCZOS).save(os.path.join(OUT, 'milky_way_4k.jpg'), quality=88, subsampling=0)
im.crop((2300, 2000, 6100, 4096)).resize((1520, 838), Image.LANCZOS).save(os.path.join(os.environ.get('PREVIEW', OUT), 'preview.jpg')) if 'PREVIEW' in os.environ else None
print({f: round(os.path.getsize(os.path.join(OUT, f))/1e6, 1) for f in os.listdir(OUT)})
