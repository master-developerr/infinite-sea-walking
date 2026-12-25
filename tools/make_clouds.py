# Paints the overcast layer seen over the sea: textures/sky/clouds.jpg, 120 degrees wide, horizon (bottom) to 32 degrees up.
# R how dense the cloud is, G how much light reaches it. js/light.js decides where it covers the galaxy and what colour it has.
import numpy as np, os
from PIL import Image
W, H, N = 2048, 1024, 1024; rng = np.random.default_rng(7)
fx = np.fft.fftfreq(N)[:, None] * N; fy = np.fft.fftfreq(N)[None, :] * N; F = np.hypot(fx, fy); F[0, 0] = 1
def band(lo, hi, slope=1.75):          # seamless noise tile holding only detail between lo and hi cycles
    s = np.fft.fft2(rng.normal(size=(N, N))) * F ** -slope * ((F >= lo) & (F < hi)); return np.fft.ifft2(s).real
def take(t, x, y):                     # bilinear, wrapping; x, y in tiles
    x = x * N; y = y * N; i = np.floor(x).astype(int); j = np.floor(y).astype(int); a = x - i; b = y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); g = lambda p, q: t[p % N, q % N]
    return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b
edges = [1, 3, 6, 12, 24, 48, 96, 200, 420]; seed = rng.bit_generator.state
def tiles():
    base = np.fft.fft2(rng.normal(size=(N, N))) * F ** -1.9; full = np.fft.ifft2(base).real; k = 1 / full.std()
    return [np.fft.ifft2(base * ((F >= a) & (F < b))).real * k for a, b in zip(edges, edges[1:])]
A, B, C = tiles(), tiles(), tiles()
def fbm(T, x, y, px):                  # px: size of a pixel in tiles; detail finer than that fades out instead of shimmering
    return sum(take(t, x, y) * np.clip(1.6 - px * b * 1.3, 0, 1) for t, b in zip(T, edges[1:]))
az = (np.arange(W) + .5) / W * 2.0944 - 1.0472; el = (1 - (np.arange(H) + .5) / H) * 0.5585; az, el = np.meshgrid(az, el)
def layer(el):
    D = 1 / (np.tan(el) + .055); px = D * D * .5585 / H * .055; X = np.sin(az) * D * .055; Z = np.cos(az) * D * .055       # flat cloud deck in true perspective: streaks near the horizon, billows overhead
    wx = fbm(B, X * .8 + .3, Z * .8, px) * .030; wz = fbm(C, X * .8, Z * .8 + .6, px) * .030; deck = fbm(A, X + wx, Z + wz, px)
    u, v = az * .16, el * .42; w = fbm(C, u, v, 3e-4) * .012; heap = fbm(B, u + w + .5, v + w * .7, 3e-4)                    # soft heaps standing on the horizon
    k = np.clip(1 - el / .20, 0, 1) ** 1.2; return deck * (1 - .62 * k) + heap * (.35 + .75 * k)
d = layer(el); up = layer(np.clip(el + .010, 0, 1)); far = layer(np.clip(el + .035, 0, 1))
n = lambda a: (a - a.mean()) / a.std()
light = n(d - up) * .55 + n(d - far) * .55 - n(d) * .42            # tops catch the light, thick bellies stay grey
g = lambda a, s: np.clip(.5 + a * s, 0, 1)
out = np.stack([g(n(d), .20), g(light, .17), g(n(d - up), .15)], -1) * 255 + rng.uniform(-.5, .5, (H, W, 1))
Image.fromarray(np.clip(out + .5, 0, 255).astype('uint8')).save(os.path.join(os.path.dirname(__file__), '../textures/sky/clouds.jpg'), quality=93, subsampling=0)
