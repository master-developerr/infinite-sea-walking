"""Explorer A7 sculptor: signed-distance volumes traced from the reference sheet -> GLB.  numpy only.
Units = reference pixels.  x: right (viewer), v: down (sheet row), z: toward viewer.  Mirrored about x=0."""
import numpy as np, json, struct, sys, time, os
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
Q = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0       # cell multiplier (2 = fast draft)
S = 1.85/277.0; FLOOR = 298.0
F = np.float32

# ---------------------------------------------------------------- field kit
def smax(a, b, k=.6):
    h = np.maximum(k-np.abs(a-b), 0)/k; return np.maximum(a, b)+h*h*k*.25
def smin(a, b, k=.6):
    h = np.maximum(k-np.abs(a-b), 0)/k; return np.minimum(a, b)-h*h*k*.25
def mx(*a): return np.maximum.reduce(np.broadcast_arrays(*a))
def mn(*a): return np.minimum.reduce(np.broadcast_arrays(*a))
def poly(P, x, v):
    P = np.asarray(P, F); d = None; s = None
    for i in range(len(P)):
        a, b = P[i], P[i-1]; ex, ev = b-a; wx, wv = x-a[0], v-a[1]
        t = np.clip((wx*ex+wv*ev)/(ex*ex+ev*ev+1e-9), 0, 1)
        q = (wx-ex*t)**2+(wv-ev*t)**2; d = q if d is None else np.minimum(d, q)
        c1, c2, c3 = v >= a[1], v < b[1], ex*wv > ev*wx
        fl = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3); s = fl if s is None else s ^ fl
    return np.where(s, -1, 1)*np.sqrt(d)
def loft(K, x, v, z, n=2.0, sm=5.0, cap=1.5):
    """K rows: v, cx, cz, a, b  (superelliptical sections stacked along v)"""
    K = np.asarray(K, float); t = np.arange(K[0, 0], K[-1, 0]+.01, .25); w = max(1, int(sm/.25))
    ker = np.hanning(2*w+3)[1:-1]; ker /= ker.sum()
    def g(c):
        y = np.interp(t, K[:, 0], K[:, c]); y = np.convolve(np.pad(y, w, 'edge'), ker, 'valid')
        return np.interp(v, t, y).astype(F)
    cx, cz, a, b = g(1), g(2), g(3), g(4); u, q = np.abs(x-cx)/a, np.abs(z-cz)/b
    k = (u**n+q**n+1e-6)**(1/n); m = np.sqrt((u**(n-1)/a)**2+(q**(n-1)/b)**2)*k**(1-n)
    d = (k-1)/np.maximum(m, 1e-3)
    return smax(smax(d, K[0, 0]-v, cap), v-K[-1, 0], cap)
def ell(c, r, x, v, z, n=2.0):
    u = [np.abs(p-q)/s for p, q, s in zip((x, v, z), c, r)]; k = (sum(i**n for i in u)+1e-6)**(1/n)
    return (k-1)/np.maximum(np.sqrt(sum((i**(n-1)/s)**2 for i, s in zip(u, r)))*k**(1-n), 1e-3)
def box(c, h, x, v, z, ch=.6, rz=0.0):
    """chamfered box, rz rotates in the x/v plane"""
    X, V, Z = x-c[0], v-c[1], z-c[2]
    if rz:
        s, co = np.sin(rz), np.cos(rz); X, V = X*co+V*s, -X*s+V*co
    X, V, Z = np.abs(X)-h[0], np.abs(V)-h[1], np.abs(Z)-h[2]; r = .7071
    return mx(X, V, Z, (X+V+ch)*r, (X+Z+ch)*r, (V+Z+ch)*r)
def cone(a, b, ra, rb, x, v, z):
    a, b = np.asarray(a, F), np.asarray(b, F); e = b-a; w = (x-a[0], v-a[1], z-a[2])
    t = np.clip((w[0]*e[0]+w[1]*e[1]+w[2]*e[2])/(e@e), 0, 1)
    return np.sqrt((w[0]-e[0]*t)**2+(w[1]-e[1]*t)**2+(w[2]-e[2]*t)**2)-(ra+(rb-ra)*t)
def chain(P, R, x, v, z, k=.8):
    d = None
    for i in range(len(P)-1):
        c = cone(P[i], P[i+1], R[i], R[i+1], x, v, z); d = c if d is None else smin(d, c, k)
    return d
def cyx(c, r, h, x, v, z, ch=.5):          # cylinder along x
    q = np.sqrt((v-c[1])**2+(z-c[2])**2)-r; w = np.abs(x-c[0])-h
    return mx(q, w, (q+w+ch)*.7071)
def plane(nx, nv, nz, o, x, v, z):
    l = (nx*nx+nv*nv+nz*nz)**.5; return (nx*x+nv*v+nz*z-o)/l
def folds(x, v, z, zones):
    """cloth creases: broad, domain-warped ridges gathered around the joints"""
    w = 1.5*np.sin(.17*x+.11*v+1.)+1.2*np.sin(.21*z-.09*v+.2*x)
    r1 = 1-np.sqrt(np.sin(.23*v+.17*x+.10*z+w)**2+.02); r2 = 1-np.sqrt(np.sin(.17*v-.20*x+.15*z+1.3*w+2.)**2+.02)
    r3 = np.sin(.47*v+.31*x-.27*z+1.7*w)*.10
    g = sum(a*np.exp(-((v-c)/s)**2) for c, s, a in zones)
    return (r1**2*.85+r2**2*.6-.35+r3)*g

# ---------------------------------------------------------------- body sections (traced)
TORSO = [(64, 0, -2, 15, 10), (71, 0, -2, 25, 11.5), (78, 0, -1.5, 27, 13.5), (88, 0, -1, 26, 14.5), (100, 0, -1, 24.5, 14.3), (112, 0, -.5, 23, 13),
         (124, 0, 0, 21.8, 12), (134, 0, 0, 22, 12), (144, 0, -.5, 24.3, 13), (154, 0, -1, 27.5, 14.5), (164, 0, -1.5, 28, 14.5), (172, 0, -1.5, 20, 12), (177, 0, -1, 8, 8)]
LEG = [(150, 15, -.5, 12.5, 13.5), (165, 17, -.5, 14.2, 14.2), (180, 18.8, 0, 13.3, 13.8), (198, 20.2, .5, 12.6, 12.8), (212, 20.8, .8, 11.7, 11.8), (224, 22.3, .2, 11.2, 11.4),
       (238, 23.6, -1.5, 11.6, 12), (250, 24.6, -1.8, 10.8, 11.2), (264, 25.7, -2, 8.6, 9.2), (276, 26.6, -2, 7.4, 8), (287, 27, -2, 7.2, 8)]
PANT = [(150, 15, -.5, 13.6, 14.5), (165, 17, -.5, 15.2, 15.2), (180, 18.8, 0, 14.3, 14.8), (198, 20.2, .5, 13.6, 13.8), (212, 20.8, .8, 12.7, 13), (224, 22.6, .2, 12.5, 12.6),
        (238, 23.8, -1.3, 13, 13.4), (249, 25, -1.6, 13.3, 13.6), (256, 25.3, -1.6, 12.2, 12.8), (265, 25.8, -1.6, 11.2, 12), (274, 26.4, -1.4, 11.8, 12.6), (282, 27, -1.4, 11, 12)]
ARM = [(72, 31, -1, 8, 9), (82, 34.5, -1, 9.3, 10), (95, 37.6, -1, 8.2, 9.2), (110, 40.4, -.6, 7.9, 8.6), (120, 42.4, 0, 8.1, 8.6), (130, 44.6, 1, 8.2, 8.3), (140, 46.4, 2.3, 7.4, 7.6), (150, 48.1, 3.8, 6.2, 6.4), (160, 49.3, 5, 4.9, 5.4)]
JZ = [(170, 9, .45), (212, 13, 1.3), (262, 12, 1.35), (238, 8, .6)]
AZ = [(116, 10, 1.4), (100, 8, .8), (145, 7, .5)]

def undersuit(x, v, z):
    t = loft(TORSO, x, v, z, 2.3); l = loft(LEG, x, v, z); a = loft(ARM, x, v, z)
    d = smin(smin(t, l, 5), a, 3.5)
    d = smin(d, loft([(56, 0, 0, 12.5, 12.5), (66, 0, 0, 13, 13), (74, 0, 0, 16, 14)], x, v, z), 2.5)
    d = d-folds(x, v, z, [(212, 9, 1.3), (118, 8, .8), (128, 7, .5), (172, 8, .6)])*.8
    return d-np.exp(-((v-66)/7)**2)*.7*np.sin(v*2.1)*(x*x+z*z < 330)      # ribbed neck seal

FR = [(23.5, 150), (30, 151), (50, 158), (50, 290), (33.5, 281), (31.5, 274), (28.5, 271.3), (24.5, 271.5), (21.5, 275), (19, 282), (5, 285), (4, 249), (13.5, 247.5), (16.5, 242), (15.5, 235.5), (9, 233), (3, 215), (12.6, 211), (14.2, 201), (12, 189), (10.2, 178.5), (14.5, 168), (19.5, 158)]
BK = [(29, 151), (50, 150), (50, 226), (31.5, 226), (33, 214), (27.5, 210), (21.8, 203), (20.4, 185), (22.3, 168)]
CUFF = [(0, 248.5), (50, 248.5), (50, 283), (36, 282), (32, 278), (27.5, 276), (22.5, 278), (18.5, 282), (0, 283)]
def trousers(x, v, z):
    b = loft(PANT, x, v, z, 2.15, 3.5)-folds(x, v, z, JZ)
    f = np.maximum(poly(FR, x, v), -(z+1.5)); k = np.minimum(poly(BK, x, v), poly(CUFF, x, v))
    return smax(b, np.minimum(f, np.maximum(k, z-.5)), .9)
def kneepad(x, v, z):
    p = poly([(18.2, 211), (21.2, 206.8), (29.8, 206.8), (32.8, 211), (33.2, 222.5), (30, 231.6), (21.4, 231.6), (17.8, 222.5)], x, v)
    f = mx(plane(0, 0, 1, 17.6, x, v, z), plane(.62, 0, 1, 17.6+.62*29.2, x, v, z), plane(-.62, 0, 1, 17.6-.62*21.8, x, v, z),
           plane(0, -.55, 1, 17.6-.55*211.5, x, v, z), plane(0, .42, 1, 17.6+.42*222.5, x, v, z), plane(.4, .4, 1, 17.6+.4*28.5+.4*221.5, x, v, z), plane(-.4, .4, 1, 17.6-.4*22.5+.4*221.5, x, v, z))
    d = smax(p, f, 1.0); return mx(smax(d, -mx(np.abs(v-227.2)-.3, np.abs(x-25.5)-4, -f-.7), .2), 6-z)
def kneebase(x, v, z):
    p = poly([(17, 210.4), (20.6, 205.6), (30.4, 205.6), (34, 210.4), (34.4, 223), (30.8, 233), (20.6, 233), (16.6, 223)], x, v)
    return np.maximum(smax(p, loft(PANT, x, v, z)-1.7, .6), 2-z)

# boots ---------------------------------------------------------------------------
def bl(x, v, z):
    c, s = np.cos(.25), np.sin(.25); X, Z = x-27, z+3; return X*c-Z*s, FLOOR-v, X*s+Z*c
UP = [(-13, 0, 10, 6.5, 8), (-10, 0, 11, 8.6, 10.5), (-3, 0, 11.6, 9.4, 11.6), (4, 0, 10.6, 9.5, 10.4), (11, .2, 8.6, 9.9, 8.2), (18, .3, 7.6, 10.2, 6.9), (24, .3, 6.9, 9.4, 5.9), (29, 0, 6, 6.8, 4.2), (30.5, 0, 5.6, 4.5, 3)]
def upper_(X, y, Z): return loft(UP, X, Z, y, 2.5, 4, 2.2)
def boot(x, v, z):
    X, y, Z = bl(x, v, z); u = upper_(X, y, Z); d = np.maximum(u, 3.2-y)
    d = smax(d, -(np.abs(plane(0, 1, 1, 24.9, X, y, Z))-1.7), .4)
    d = smax(d, -mx(np.abs(Z-19-X*X*.03)-.22, -u-.6), .25)                              # toe cap                     # instep gap
    d = smax(d, -mx(np.abs(np.abs(X)-6.2)-.2, np.abs(Z-15)-8, -u-.5), .2)              # vamp seams
    col = smax(np.sqrt(X**2+(Z+2.5)**2)-7.6, 14-y, .5); return smax(d, -col, .8)
def bootstrap(x, v, z):
    X, y, Z = bl(x, v, z); q = np.abs(plane(0, .75, 1, 20.8, X, y, Z))
    return mx(smax(upper_(X, y, Z)-1.5, q-2.6, .6), 5.5-y, 1-Z)
def bootblack(x, v, z):
    X, y, Z = bl(x, v, z); u = upper_(X, y, Z); d = np.maximum(u+.9, 3-y)
    heel = mx(u-.7, Z+7.5, y-11.5); toe = mx(u-.45, 24.6-Z, y-6.5)
    out = [(-5.5, -14), (5.5, -14), (9.2, -10), (9.6, 2), (10.9, 14), (10.4, 24), (6.5, 31), (-5.5, 31), (-10, 24), (-10.6, 14), (-9.4, 2), (-9, -10)]
    s = poly(out, X, Z); lug = mx(np.abs(((Z+50) % 3.6)-1.8)-.45, y-1.5, np.abs(s)-1.1)
    sole = np.maximum(smax(smax(s, y-4.6, .8), -y, .5), -lug); return mn(d, heel, sole, toe)
def bootglow(x, v, z):
    X, y, Z = bl(x, v, z); return mx(np.abs(np.abs(X)-10.0)-.75, np.abs(y-4.6)-.55, np.abs(Z-7)-4.2)

# arms ----------------------------------------------------------------------------
SLV = [(r[0], r[1], r[2], r[3]+1.0, r[4]+1.0) for r in ARM]
UPF = [(37, 92), (60, 92), (60, 116.5), (47, 118.5), (39.8, 115.5), (34, 101)]
UPB = [(35, 99), (42, 92), (60, 92), (60, 113.5), (42, 114.5), (38.5, 108)]
def sleeve(x, v, z):
    b = loft(SLV, x, v, z, 2.2)-folds(x, v, z, AZ)
    p = np.minimum(np.maximum(poly(UPF, x, v), -(z+1)), np.maximum(poly(UPB, x, v), z-1)); return smax(b, p, .8)
F1 = [(48.7, 117), (62, 117), (62, 155), (53.2, 155.5), (51, 143), (48.4, 131)]
F2 = [(30, 123), (38.3, 122), (42.6, 133), (45.3, 147), (45.6, 155.5), (30, 156)]
FB = [(40, 131), (43, 117), (62, 117), (62, 154), (47.5, 153), (43, 144)]
def forearm(x, v, z):
    b = loft(SLV, x, v, z, 2.5)-.55; o = smax(b-.5, np.maximum(poly(F1, x, v), -(z+3)), .7)
    i = smax(b, np.maximum(poly(F2, x, v), -(z-1)), .7); k = smax(b, np.maximum(poly(FB, x, v), z+.5), .7); return mn(o, i, k)
def elbow(x, v, z):
    P = [(41.5, 118), (47, 115.5), (51, 119), (51.5, 130), (47, 134), (43, 130)]
    return np.maximum(smax(poly(P, x, v), loft(SLV, x, v, z, 2.3)-2.0, 1.2), z+2)
def pauldron(x, v, z):
    P = [(25.5, 67), (33, 66), (60, 66), (60, 97.6), (43.8, 97.6), (36, 91.8), (30, 85.6), (26.4, 80), (25, 73)]
    s = ell((32.8, 86.5, -1), (13.4, 18.6, 13.6), x, v, z, 2.35); s = np.maximum(s, plane(1, -.5, 0, 47.4-.5*88, x, v, z))
    p = poly(P, x, v); sh = np.maximum(smax(s, p, .8), -(s+2.2))
    ridge = np.maximum(smax(s-.75, np.maximum(p+3.2, 78.5-v), .5), -(s+1))
    return np.minimum(smax(sh, -np.maximum(np.abs(p+2.0)-.2, -s-.5), .2), ridge)
def cuff(x, v, z): return smax(smax(loft(SLV, x, v, z)-1.2, 153.2-v, .4), v-157.6, .4)
FZ = [-1.2, 2.2, 5.6, 8.8]; FL = [.86, 1, 1.03, .95]
def glove(x, v, z):
    d = box((49.3, 165.3, 4.2), (2.6, 6, 5.6), x, v, z, 2.2)-.4; d = smin(d, cone((49.2, 156, 4.6), (49.3, 162, 4.3), 5, 4.6, x, v, z), 2)
    for q, l in zip(FZ, FL):
        d = smin(d, chain([(49.6, 170, q), (49.2, 175.6+(l-1)*8, q+.3), (47, 180+(l-1)*14, q+.9), (43.8, 181.6+(l-1)*16, q+1.1)], [1.85, 1.7, 1.55, 1.2], x, v, z, .4), .7)
    return smin(d, chain([(48.2, 161.5, 8.4), (46.6, 167.5, 11.6), (44.8, 172.5, 12.2), (43.4, 175.6, 11.6)], [2.3, 2.1, 1.75, 1.3], x, v, z, .5), 1.2)
def gloveplate(x, v, z):
    d = box((52.4, 164, 4.2), (1.5, 5.4, 5.2), x, v, z, 1.4, .05)-.2
    for q, l in zip(FZ, FL):
        d = mn(d, box((51.3, 171.6, q), (1.0, 1.7, 1.35), x, v, z, .7)-.15, box((50.9, 175.4+(l-1)*8, q+.3), (.7, 1.3, 1.1), x, v, z, .5)-.1)
    return d

# torso ---------------------------------------------------------------------------
ABD = [(-1, 96), (15.5, 96), (15, 108), (12.6, 119), (11.2, 130), (12.8, 142), (12.8, 150), (10.5, 156), (6.2, 168), (4.3, 174.6), (-1, 176)]
def abdomen(x, v, z):
    b = smin(loft(TORSO, x, v, z, 2.5)-.9, ell((0, 160, 5), (13.5, 22, 12.6), x, v, z), 3)
    d = smax(b, np.maximum(poly(ABD, x, v), -z), .9)
    return smax(d, -mx(np.abs(x-8.6-(v-100)*.02)-.2, -b-.5, v-136), .2)
CH = [(-1, 81.2), (5.8, 80.8), (8.6, 77.5), (13, 70.5), (16.5, 64), (24.6, 64), (26.8, 72), (27.4, 84), (25.6, 95), (28.4, 107), (26.2, 121.5), (22.8, 118), (15.8, 106.2), (8, 103), (-1, 104)]
def cf(x, v, z):
    return mx(plane(.24, 0, .97, 18, x, v, z), plane(.78, 0, .63, 23.8, x, v, z), plane(0, -.5, .87, 15.6-42, x, v, z), plane(0, .36, .93, 16.9+.36*96, x, v, z), plane(.55, .3, .78, 21.2+.3*97, x, v, z))
def chest(x, v, z):
    p = poly(CH, x, v); f = cf(x, v, z); d = smax(p, f, .9)
    top = mx(smax(p+2.2, f-.6, .4), 8.2-x, v-99); d = np.minimum(d, top)              # raised pectoral slab
    d = smax(d, -mx(np.abs(v-97.5-.32*(x-8))-.25, 7-x, -f-.9), .2)
    cut = np.minimum(box((0, 91, 18.6), (6.6, 8.4, 2.0), x, v, z, 1.4), box((0, 101.3, 16.4), (4.8, 1.9, 2.0), x, v, z, .8))
    return mx(d, -(z+4), -cut)
def chestdark(x, v, z):
    d = box((0, 90.6, 19.3), (5.0, 6.5, 2.1), x, v, z, 1); d = np.maximum(d, -box((0, 90, 21.6), (3.7, 4.9, .8), x, v, z, .1))
    return mn(d, box((0, 101.6, 17.7), (2.9, 1.0, 1.5), x, v, z, .4), box((18.8, 102.3, 13.9), (2.4, 3.3, 1.5), x, v, z, .5, -.6),
              box((21.4, 98.6, 13.0), (1.0, 2.6, 1.3), x, v, z, .3, -.6), box((15, 79, 12.4), (1.9, 1.35, 1.4), x, v, z, .5))
def screen(x, v, z): return box((0, 90, 20.95), (3.65, 4.85, .3), x, v, z, .05)
def strap_(x, v, z):         # distance to the strap path in the side plane
    P = [(76, 11.5), (69, 10.4), (63, 6.5), (59.8, 0), (59.6, -7), (62, -13)]; d = None
    for a, b in zip(P[:-1], P[1:]):
        ev, ez = b[0]-a[0], b[1]-a[1]; t = np.clip(((v-a[0])*ev+(z-a[1])*ez)/(ev*ev+ez*ez), 0, 1)
        q = np.hypot(v-a[0]-ev*t, z-a[1]-ez*t); d = q if d is None else smin(d, q, 2)
    return d
def harness(x, v, z): return smax(strap_(x, v, z)-2.1, np.abs(x-20.4)-4.0, 1.2)
def strapdark(x, v, z):
    d = strap_(x, v, z); rib = np.abs(((v*1.1-z*.9+60) % 3.0)-1.5)-1.05
    return np.minimum(smax(d-2.5, np.abs(x-20.4)-2.3, .4), mx(d-3.0, np.abs(x-20.4)-1.9, rib))
def collar(x, v, z):
    r = np.sqrt((x/1.12)**2+(z+.5)**2); q = v-67.5+z*.28
    return np.minimum(smax(np.abs(r-13.8)-1.4, np.abs(q)-1.5, .6), smax(np.abs(r-13.0)-1.2, np.abs(q+4.2)-1.0, .5))
def throat(x, v, z): return np.maximum(smax(poly([(-1, 69), (7.6, 70), (9, 77), (6, 81.6), (-1, 82)], x, v), plane(0, -.55, .83, 13.6-.55*78, x, v, z), .5), 2-z)
def wings(x, v, z):           # plates tying the chest rig round to the pack
    P = [(23.5, 100), (31, 104), (30.5, 113), (27, 125), (22, 123), (21, 112)]
    return np.maximum(smax(poly(P, x, v), loft(TORSO, x, v, z, 2.3)-3.0, .8), np.abs(z+3)-9.5)
def belt(x, v, z):
    b = loft(TORSO, x, v, z, 2.3); d = smax(b-2.0, np.abs(v-141)-3.4, .5); return smax(d, -np.maximum(np.abs(np.abs(v-141)-1.7)-.18, -b+1.6), .2)
def beltgear(x, v, z):
    b = loft(TORSO, x, v, z, 2.3); an = smax(np.abs(v-141)-4.1, b-3.4, .6)
    d = mx(mn(np.maximum(an, np.abs(x)-5.2), np.maximum(an-.1, np.abs(x-9.2)-1.5), np.maximum(an, np.abs(x-18.6)-2.5)), -z)
    return mn(d, box((23.5, 141.5, -4), (2.8, 4.3, 5), x, v, z, .9), mx(smax(np.abs(v-141)-3.9, b-4.2, .8), np.abs(x-13)-4.2, z))
def beltgold(x, v, z):
    b = loft(TORSO, x, v, z, 2.3); an = mx(np.abs(v-141)-3.7, b-3.7, -z)
    return np.minimum(np.maximum(an, np.abs(x-15.4)-.55), np.maximum(an, np.abs(x-6.4)-.45))
def rearplates(x, v, z):
    b = loft(TORSO, x, v, z, 2.3); a = [(-1, 130), (9.5, 130), (12.8, 136.6), (-1, 136.6)]; g = [(-1, 145.2), (17.5, 145.2), (13, 156), (-1, 157)]
    return np.maximum(np.minimum(smax(poly(a, x, v), b-2.0, .7), smax(poly(g, x, v), b-1.7, .7)), z+3)
def leggear(x, v, z):         # thigh modules
    return mn(box((35, 182, -1), (1.7, 12, 4.4), x, v, z, 1.1, -.03), box((36.7, 178, -1), (.8, 5.5, 2.8), x, v, z, .5), box((36.5, 189, .6), (.9, 3.2, 2), x, v, z, .5), box((34.2, 169.4, -1), (1.3, 2.2, 2.6), x, v, z, .5))
def legpanel(x, v, z):        # raised light module, front-outer thigh
    P = [(25.6, 172), (31, 168.5), (45, 170), (45, 198), (28.6, 199), (25.8, 195)]; return np.maximum(smax(poly(P, x, v), loft(PANT, x, v, z, 2.15)-1.7, .7), 1.5-z)
def legglow(x, v, z):
    b = loft(PANT, x, v, z, 2.15); return mx(np.abs(b-1.6)-.45, np.abs(x-29.2)-.55, np.abs(np.abs(v-187)-3.2)-2.6, 2-z)

# backpack ------------------------------------------------------------------------
def pack(x, v, z):
    p = poly([(8, 74), (11, 69), (22, 68), (26.3, 73), (26.3, 103), (24, 117), (19.5, 124.4), (13, 123), (9.6, 113), (8, 106)], x, v)
    f = mx(plane(0, 0, -1, 31, x, v, z), plane(.62, 0, -.78, 38.2, x, v, z), plane(-.75, 0, -.66, 11.6, x, v, z), plane(0, -.5, -.87, 25.3-.5*76, x, v, z), plane(0, .42, -.9, 27.6+.42*108, x, v, z))
    d = smax(smax(p, f, .8), -np.maximum(np.abs(p+2.4)-.22, -f-.8), .2)
    d = np.minimum(d, smax(mx(p+3, 78-v, v-112), f-.9, .5)); d = smax(d, -mx(np.abs(x-17.2)-.9, np.abs(v-86)-5.5, -f-.1), .3)
    return np.maximum(d, z+6)
def packtop(x, v, z):
    p = poly([(-1, 52.6), (9.5, 52.6), (14.6, 58), (19.5, 63), (24, 66), (23, 71), (12.5, 71.5), (8, 66.6), (-1, 66.6)], x, v)
    f = mx(plane(0, 0, -1, 28.5, x, v, z), plane(.5, 0, -.87, 31.8, x, v, z), plane(0, -.72, -.7, 21.5-.72*58, x, v, z))
    return np.maximum(smax(smax(p, f, .8), -mx(np.abs(v-61)-.22, np.abs(x)-10, -f-.8), .2), z+14)
def packcore(x, v, z):
    d = mn(box((0, 91, -19), (8.8, 25.5, 8), x, v, z, 1.5), box((0, 74.8, -27), (6, 5.3, 1.6), x, v, z, .8), box((0, 86, -27), (4.4, 3, 1.4), x, v, z, .7), box((0, 121, -13), (11, 7, 4), x, v, z, 1.5))
    for i in range(5): d = np.minimum(d, box((0, 92.4+i*2.5, -27), (4.8-.3*(i % 2), .8, 1.1), x, v, z, .3))
    return np.minimum(d, chain([(6.9, 80, -26.8), (7.3, 90, -27.8), (6.7, 101, -26.6)], [.8, .8, .8], x, v, z))
def packwhite(x, v, z): return np.minimum(box((0, 111, -26), (6, 4.4, 2.2), x, v, z, 1), box((0, 106.3, -26), (4.4, .9, 1.4), x, v, z, .3))
def packglow(x, v, z): return np.minimum(box((0, 74.6, -28.7), (3.7, 2.3, .35), x, v, z, .1), box((0, 85.8, -28.5), (2.5, 1.35, .35), x, v, z, .1))

# helmet --------------------------------------------------------------------------
HC = (0, 42.5, 1.5)
VI = [(-1, 27.6), (7, 27.8), (12.4, 30.4), (15.6, 36.5), (16.3, 42), (15.2, 47.6), (11.4, 53.6), (6.2, 58.8), (-1, 59.2)]
def vip(x, v, z):             # visor outline projected radially, so its cut is square to the shell
    t = 1/np.maximum(z+12, 4); return poly(VI, x*24.3*t, 42.5+(v-42.5)*29.6*t)
def hs(x, v, z, o=0): return ell(HC, (19.4+o, 21.4+o, 22.4+o), x, v, z, 2.25)
def helmet(x, v, z):
    s = hs(x, v, z); jaw = loft([(48, 0, 1.5, 19, 21), (56, 0, 2.6, 18, 21.5), (62, 0, 3.2, 15.4, 19.6), (65, 0, 3.4, 13.4, 17.6)], x, v, z, 2.4, 4, 1)
    d = smin(s, jaw, 1.6); d = np.maximum(d, plane(0, 1, -.16, 64.6, x, v, z)); p = vip(x, v, z)
    fr = mx(smax(d-1.1, np.maximum(p-3.4, 3-z), .7), v-61.5)                          # raised visor frame
    d = smax(np.minimum(d, fr), -np.maximum(p-.9, 1.5-z), .7)
    crest = smax(s-1.0, mx(np.abs(x)-7.5-(z+10)*.05, v-37, z-17), .6)
    bk = smax(s-1.2, mx(np.abs(x)-15.5, np.abs(v-42.6)-4.6, z+4), .6); d = mn(d, crest, bk)
    d = smax(d, -mx(np.abs(v-49.8-.02*x*x)-1.7, np.abs(x)-16, z+5, -s-2), .4)
    chin = np.maximum(smax(jaw-1.5, np.maximum(np.abs(v-61)-2.3, np.abs(x)-7.6), .6), -z)
    ch2 = np.maximum(smax(jaw-1.0, poly([(9, 57.5), (15.5, 51.5), (18.8, 53), (17.5, 59), (11, 63.4)], x, v), .5), -z); d = mn(d, chin, ch2)
    return np.maximum(d, -np.maximum(np.sqrt(x*x+(z-.5)**2)-12.8, 57-v))
def visor(x, v, z): return mx(hs(x, v, z, -.45), vip(x, v, z)+.55, -z)
def gasket(x, v, z):
    p = vip(x, v, z)
    return mn(mx(np.abs(hs(x, v, z, -.5))-.6, np.abs(p-.4)-1.3, 1-z), box((0, 61, 24.9), (4.2, 1.1, .9), x, v, z, .4), box((14.2, 57.4, 16.6), (1.6, .9, 1.2), x, v, z, .3, -.8),
              mx(hs(x, v, z, -.6), z+2, np.abs(v-49.8)-3), mx(hs(x, v, z, 1.5), np.abs(x)-2.2, np.abs(v-34)-2, z))
def ears(x, v, z):
    d = np.maximum(cyx((20.4, 43.6, 0), 7.6, 1.9, x, v, z, 1.2), -cyx((22.6, 43.6, 0), 5.2, 1.0, x, v, z, .1))
    return np.minimum(d, box((19.3, 51.5, -1), (1.6, 3.6, 4), x, v, z, 1))
def earmetal(x, v, z):
    r = np.sqrt((v-43.6)**2+z**2); return mn(np.maximum(np.abs(r-4.0)-.9, np.abs(x-22)-.9), cyx((21.6, 43.6, 0), 5.1, .4, x, v, z, .1), box((20.6, 36.6, -4), (1.2, 1.2, 1.6), x, v, z, .3))
def earlens(x, v, z): return ell((21.6, 43.6, 0), (1.3, 3.0, 3.0), x, v, z)
def headglow(x, v, z):
    r = np.sqrt((v-43.6)**2+z**2); return np.minimum(np.maximum(np.abs(r-5.6)-.42, np.abs(x-22.4)-.35), box((11.2, 57.6, 20.2), (2.3, .8, 2.0), x, v, z, .2, -.65))

C = [  # name, material, fn, bbox(x0,x1,v0,v1,z0,z1), cell, mirrored
 ('undersuit', 'fabric', undersuit, (-60, 60, 54, 290, -19, 20), .52, 0),
 ('trousers', 'white_soft', trousers, (-2, 43, 147, 287, -20, 20), .42, 1),
 ('kneepad', 'white', kneepad, (15, 36, 205, 234, 4, 20), .28, 1),
 ('kneebase', 'rubber', kneebase, (14, 37, 203, 236, 0, 18), .34, 1),
 ('boot', 'white', boot, (10, 50, 270, 298, -19, 31), .34, 1),
 ('bootstrap', 'white', bootstrap, (10, 50, 272, 297, -10, 28), .32, 1),
 ('bootblack', 'rubber', bootblack, (8, 50, 272, 299, -20, 32), .32, 1),
 ('bootglow', 'glow', bootglow, (12, 48, 290, 297, -8, 16), .3, 1),
 ('sleeve', 'white_soft', sleeve, (30, 54, 89, 121, -14, 14), .38, 1),
 ('forearm', 'white', forearm, (31, 60, 114, 159, -13, 16), .36, 1),
 ('elbow', 'copper', elbow, (38, 55, 113, 137, -14, 0), .32, 1),
 ('pauldron', 'white', pauldron, (22, 50, 65, 100, -18, 16), .34, 1),
 ('cuff', 'fabric', cuff, (40, 58, 151, 160, -6, 14), .36, 1),
 ('glove', 'rubber', glove, (40, 57, 150, 186, -6, 17), .3, 1),
 ('gloveplate', 'white', gloveplate, (48, 57, 156, 180, -4, 12), .26, 1),
 ('abdomen', 'white_soft', abdomen, (-18, 18, 94, 178, -1, 20), .36, 0),
 ('chest', 'white', chest, (-31, 31, 62, 124, -5, 22), .36, 0),
 ('chestdark', 'metal', chestdark, (-25, 25, 76, 108, 9, 23), .28, 0),
 ('screen', 'screen', screen, (-5, 5, 84, 96, 20, 22), .2, 0),
 ('harness', 'white', harness, (14, 27, 54, 81, -18, 16), .34, 1),
 ('strapdark', 'rubber', strapdark, (16, 25, 54, 81, -18, 16), .28, 1),
 ('collar', 'metal', collar, (-19, 19, 55, 76, -18, 18), .36, 0),
 ('throat', 'fabric', throat, (-11, 11, 67, 84, 0, 18), .34, 0),
 ('wings', 'white', wings, (18, 34, 97, 128, -15, 9), .36, 1),
 ('belt', 'fabric', belt, (-31, 31, 135, 147, -20, 19), .36, 0),
 ('beltgear', 'metal', beltgear, (-31, 31, 134, 149, -21, 20), .34, 0),
 ('beltgold', 'copper', beltgold, (-18, 18, 136, 146, 0, 20), .26, 0),
 ('rearplates', 'white', rearplates, (-20, 20, 128, 159, -20, -2), .36, 0),
 ('leggear', 'metal', leggear, (31, 40, 164, 197, -8, 6), .28, 1),
 ('legpanel', 'white', legpanel, (23, 38, 166, 201, 0, 19), .32, 1),
 ('legglow', 'glow', legglow, (26, 33, 179, 195, 1, 19), .24, 1),
 ('pack', 'white', pack, (6, 29, 66, 127, -34, -5), .36, 1),
 ('packtop', 'white', packtop, (-26, 26, 50, 74, -31, -12), .34, 0),
 ('packcore', 'metal', packcore, (-13, 13, 64, 130, -31, -7), .3, 0),
 ('packwhite', 'white', packwhite, (-8, 8, 103, 117, -30, -22), .3, 0),
 ('packglow', 'glowpack', packglow, (-5, 5, 71, 89, -30, -27), .22, 0),
 ('helmet', 'white', helmet, (-24, 24, 18, 68, -27, 30), .36, 0),
 ('visor', 'visor', visor, (-19, 19, 24, 63, -1, 25), .36, 0),
 ('gasket', 'rubber', gasket, (-20, 20, 24, 64, -26, 27), .34, 0),
 ('ears', 'white', ears, (16, 25, 34, 57, -9, 9), .28, 1),
 ('earmetal', 'metal', earmetal, (18, 25, 34, 50, -7, 7), .24, 1),
 ('earlens', 'lens', earlens, (19, 24, 40, 47, -4, 4), .2, 1),
 ('headglow', 'glow', headglow, (8, 24, 36, 61, -7, 23), .24, 1),
]

# ---------------------------------------------------------------- surface nets
def mesh(fn, bb, c, mirror):
    ax = [np.arange(bb[2*i]-c, bb[2*i+1]+2*c, c, dtype=F) for i in range(3)]; x, v, z = ax[0][:, None, None], ax[1][None, :, None], ax[2][None, None, :]
    f = np.broadcast_to(fn(x if mirror else np.abs(x), v, z), [len(a) for a in ax]).astype(F).copy(); f[f == 0] = 1e-6
    for i in range(3):
        for e in (0, -1):
            s = [slice(None)]*3; s[i] = e; f[tuple(s)] = np.maximum(f[tuple(s)], .05)
    n = f < 0; w = [n[1:] != n[:-1], n[:, 1:] != n[:, :-1], n[:, :, 1:] != n[:, :, :-1]]
    act = np.zeros([k-1 for k in f.shape], bool); acc = np.zeros(act.shape+(4,), F)
    for i in range(3):
        j, k = [q for q in range(3) if q != i]; I = np.argwhere(w[i]); J = I.copy(); J[:, i] += 1
        a, b = f[tuple(I.T)], f[tuple(J.T)]; P = I.astype(F); P[:, i] += a/(a-b)
        for dj in (0, 1):
            for dk in (0, 1):
                K = I.copy(); K[:, j] -= dj; K[:, k] -= dk; ok = np.all((K >= 0) & (K < act.shape), 1); K = K[ok]; T = tuple(K.T); act[T] = True
                for m in range(3): acc[T+(m,)] += P[ok, m]
                acc[T+(3,)] += 1
    A = np.argwhere(act); idx = np.full(act.shape, -1, np.int64); idx[act] = np.arange(len(A)); q = acc[act]; g = q[:, :3]/q[:, 3:]
    tri = []
    for i in range(3):
        j, k = [q for q in range(3) if q != i]; I = np.argwhere(w[i]); I = I[(I[:, j] > 0) & (I[:, k] > 0) & (I[:, j] < act.shape[j]) & (I[:, k] < act.shape[k])]
        def at(dj, dk):
            K = I.copy(); K[:, j] -= dj; K[:, k] -= dk; return idx[tuple(K.T)]
        a, b, d, e = at(0, 0), at(1, 0), at(1, 1), at(0, 1); tri += [np.stack([a, b, d], 1), np.stack([a, d, e], 1)]
    tri = np.concatenate(tri); G = [np.gradient(f, axis=i) for i in range(3)]
    I0 = np.clip(np.floor(g).astype(int), 0, np.array(f.shape)-2); fr = g-I0; N = np.zeros_like(g)
    for o in np.ndindex(2, 2, 2):
        wt = np.prod(np.where(o, fr, 1-fr), 1); T = tuple((I0+o).T)
        for m in range(3): N[:, m] += wt*G[m][T]
    N /= np.linalg.norm(N, axis=1, keepdims=True)+1e-9; p = g*c+np.array([a[0] for a in ax], F)
    if mirror:
        M = np.array([-1, 1, 1], F); tri = np.concatenate([tri, tri+len(p)]); p = np.concatenate([p, p*M]); N = np.concatenate([N, N*M])
    fc = np.cross(p[tri[:, 1]]-p[tri[:, 0]], p[tri[:, 2]]-p[tri[:, 0]]); fl = np.einsum('ij,ij->i', fc, N[tri].sum(1)) < 0; tri[fl] = tri[fl][:, ::-1]
    return p, N, tri

def cull(name, p, N, t):
    """drop triangles buried inside another solid: never visible, only cost fill-rate and file size"""
    X = np.abs(p[:, 0]); hid = np.zeros(len(p), bool)
    for n2, mat, fn, bb, c, mi in C:
        if n2 == name: continue
        i = np.flatnonzero(~hid & (X >= max(bb[0], 0)) & (X <= bb[1]) & (p[:, 1] >= bb[2]) & (p[:, 1] <= bb[3]) & (p[:, 2] >= bb[4]) & (p[:, 2] <= bb[5]))
        if len(i): hid[i[np.broadcast_to(fn(X[i], p[i, 1], p[i, 2]), i.shape) < -.7]] = True
    t = t[~hid[t].all(1)]; used = np.zeros(len(p), bool); used[t] = True; return p[used], N[used], (np.cumsum(used)-1)[t]

def main():
    t0 = time.time(); gx, gv, gz = np.arange(-66, 67, 1, F), np.arange(12, 306, 1, F), np.arange(-42, 43, 1, F)
    occ = np.zeros((len(gx), len(gv), len(gz)), F); M = []
    for name, mat, fn, bb, c, mi in C:
        p, N, t = mesh(fn, bb, c*Q, mi); print(f'{name:11s}{mat:11s}{len(t):8d} tris {time.time()-t0:5.0f}s', flush=True)
        if len(t) == 0: print('   EMPTY', name); continue
        M.append((name, mat, p, N, t)); x0, x1 = (-bb[1], bb[1]) if mi else bb[:2]
        s = (slice(*np.searchsorted(gx, [x0, x1])), slice(*np.searchsorted(gv, bb[2:4])), slice(*np.searchsorted(gz, bb[4:])))
        X = np.abs(gx[s[0]])[:, None, None]; d = np.broadcast_to(fn(X, gv[s[1]][None, :, None], gz[s[2]][None, None, :]), occ[s].shape)
        occ[s] = np.maximum(occ[s], np.clip(.5-d, 0, 1))
    occ[:, gv > FLOOR, :] = 1; O = np.fft.rfftn(occ)
    r2 = sum(q*q for q in np.meshgrid(np.fft.fftfreq(len(gx)), np.fft.fftfreq(len(gv)), np.fft.rfftfreq(len(gz)), indexing='ij'))
    den = {s: np.fft.irfftn(O*np.exp(-2*np.pi**2*s*s*r2), occ.shape, axes=(0, 1, 2)) for s in (1.6, 5.)}
    def ao(p, N):
        o = 1.
        for s, w in ((1.6, .85), (5., 1.0)):
            q = p+N*s*1.1; i = np.stack([q[:, 0]-gx[0], q[:, 1]-gv[0], q[:, 2]-gz[0]], 1); i = np.clip(i, 0, np.array(occ.shape)-2); a = i.astype(int); f = i-a
            D = sum(np.prod(np.where(k, f, 1-f), 1)*den[s][tuple((a+k).T)] for k in np.ndindex(2, 2, 2)); o = o*np.clip(1-w*(D-.13)*1.9, .12, 1)
        return o
    M = [(n, m, *cull(n, p, N, t)) for n, m, p, N, t in M]; print(f'culled {time.time()-t0:.0f}s')
    blob = bytearray(); views, accs = [], []; nt = 0
    def put(a, target, typ, ct, mm=False):
        a = np.ascontiguousarray(a); blob.extend(b'\0'*(-len(blob) % 4)); views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target)); blob.extend(a.tobytes())
        d = dict(bufferView=len(views)-1, componentType=ct, count=len(a), type=typ)
        if mm: d.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        accs.append(d); return len(accs)-1
    mats, nodes, meshes = [], [], []
    for name, mat, p, N, t in M:
        o = ao(p, N).astype(F); P = np.stack([p[:, 0]*S, (FLOOR-p[:, 1])*S, p[:, 2]*S], 1).astype(F); n = np.stack([N[:, 0], -N[:, 1], N[:, 2]], 1).astype(F); t = t[:, ::-1]; nt += len(t)
        if mat not in mats: mats.append(mat)
        meshes.append(dict(name=name, primitives=[dict(attributes=dict(POSITION=put(P, 34962, 'VEC3', 5126, True), NORMAL=put(n, 34962, 'VEC3', 5126), _AO=put(o, 34962, 'SCALAR', 5126)),
                                                       indices=put(t.astype(np.uint32).ravel(), 34963, 'SCALAR', 5125), material=mats.index(mat))]))
        nodes.append(dict(name=name, mesh=len(meshes)-1))
    blob.extend(b'\0'*(-len(blob) % 4))
    js = json.dumps(dict(asset=dict(version='2.0', generator='Media Hues sculpt.py'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes,
                         materials=[dict(name=m) for m in mats], accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(blob))])).encode(); js += b' '*(-len(js) % 4)
    out = os.path.join(ROOT, 'models', sys.argv[2] if len(sys.argv) > 2 else 'explorer-a7.glb')
    with open(out, 'wb') as fh:
        fh.write(struct.pack('<4sII', b'glTF', 2, 28+len(js)+len(blob))+struct.pack('<I4s', len(js), b'JSON')+js+struct.pack('<I4s', len(blob), b'BIN\0')+bytes(blob))
    print('tris', nt, 'MB', round(os.path.getsize(out)/1e6, 1), 'sec', round(time.time()-t0))

if __name__ == '__main__': main()
