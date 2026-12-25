"""Explorer A7 rig: sculpted suit + 23-bone skeleton + skin weights + baked 'walk' loop -> skinned GLB.
usage: python tools/rig.py <cell multiplier> <output name>"""
import numpy as np, json, struct, time, os, sys
import sculpt as sc
from sculpt import C, mesh, S, FLOOR, ROOT, F, Q

# ---------------------------------------------------------------- skeleton (sheet units: x, v, z)
B = [('Hips', None, (0, 150, -1)), ('Spine', 'Hips', (0, 136, -1)), ('Chest', 'Spine', (0, 114, -1)), ('Neck', 'Chest', (0, 72, -1)), ('Head', 'Neck', (0, 62, 0))]
for s, k in (('L', 1), ('R', -1)):          # L = the astronaut's left (+x, facing the camera)
    B += [('UpperArm'+s, 'Chest', (33*k, 80, -1)), ('ForeArm'+s, 'UpperArm'+s, (44*k, 126, .6)), ('Hand'+s, 'ForeArm'+s, (49.2*k, 156, 4.6)), ('Fingers'+s, 'Hand'+s, (49.5*k, 171, 4.2)),
          ('Thigh'+s, 'Hips', (15.5*k, 160, -.5)), ('Knee'+s, 'Thigh'+s, (22*k, 219, .5)), ('Shin'+s, 'Thigh'+s, (22*k, 219, .5)), ('Foot'+s, 'Shin'+s, (27*k, 281, -2)), ('Toe'+s, 'Foot'+s, (30.5*k, 293, 10.6))]
IX = {b[0]: i for i, b in enumerate(B)}; PAR = [IX.get(b[1], -1) for b in B]
J = np.array([[b[2][0]*S, (FLOOR-b[2][1])*S, b[2][2]*S] for b in B])

def ss(a, b, x): t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
RIGID = {**{n: 'Head' for n in 'helmet visor gasket ears earmetal earlens headglow'.split()},
         **{n: 'Chest' for n in 'chest chestdark screen harness strapdark collar throat wings pack packtop packcore packwhite packglow'.split()},
         **{n: 'Hips' for n in 'belt beltgear beltgold'.split()}, **{n: 'Thigh' for n in 'leggear legpanel legglow'.split()},
         **{n: 'Knee' for n in 'kneepad kneebase'.split()}, 'forearm': 'ForeArm', 'boot': 'Foot', 'bootstrap': 'Foot', 'bootblack': 'Foot', 'bootglow': 'Foot'}
def weights(name, p):
    x, v, z = p[:, 0], p[:, 1], p[:, 2]; X = np.abs(x); W = np.zeros((len(p), len(B)), F); left = x > 0
    def add(bone, w):                        # w is split to the correct side for limb bones
        w = np.broadcast_to(w, x.shape)
        if bone in IX: W[:, IX[bone]] += w
        else: W[:, IX[bone+'L']] += w*left; W[:, IX[bone+'R']] += w*~left
    def torso(m):
        h, c = ss(126, 143, v), 1-ss(104, 124, v); n, hd = 1-ss(62, 74, v), 1-ss(55, 62, v)
        add('Hips', m*h); add('Spine', m*(1-h-c)); add('Chest', m*c*(1-n)); add('Neck', m*n*(1-hd)); add('Head', m*n*hd)
    def leg(m, foot=1):
        t, s, f = ss(150, 171, v), ss(208, 230, v), ss(272, 284, v)*foot; k = 4*s*(1-s)*.6
        a = m*t*(1-f); add('Thigh', a*(1-s)*(1-k)); add('Knee', a*k); add('Shin', a*s*(1-k)); add('Foot', m*t*f); return m*(1-t)
    def arm(m):
        e, h = ss(116, 136, v), ss(152, 160, v); add('UpperArm', m*(1-e)); add('ForeArm', m*e*(1-h)); add('Hand', m*e*h)
    if name in RIGID:
        add(RIGID[name], 1.)
        if name.startswith('boot'):          # sole flexes at the ball of the foot
            _, y, Z = sc.bl(X, v, z); t = ss(10, 19, Z); add('Toe', t); W[:, IX['FootL']] -= t*left; W[:, IX['FootR']] -= t*~left
    elif name == 'undersuit':
        a = np.where(v < 150, ss(26, 35, X), (X > 40)*1.); arm(a); l = (v >= 150)*(X <= 40)*1.
        torso((1-a)*(1-l)+leg(l))
    elif name == 'trousers': torso(leg(1., 0))
    elif name == 'sleeve': arm(1.)
    elif name == 'elbow': add('UpperArm', .5); add('ForeArm', .5)
    elif name == 'pauldron': add('Chest', .42); add('UpperArm', .58)
    elif name == 'cuff': t = ss(153, 159, v); add('ForeArm', 1-t); add('Hand', t)
    elif name == 'glove': t = ss(167.5, 174, v)*(1-ss(10, 11, z)*(v < 178)); add('Hand', 1-t); add('Fingers', t)
    elif name == 'gloveplate': t = (v > 169.6)*1.; add('Hand', 1-t); add('Fingers', t)
    else: torso(np.ones_like(x))             # abdomen, rear plates
    return W/W.sum(1, keepdims=True)

def cull(name, p, N, t, W):
    """drop surfaces buried in a neighbour, but only where both move with the same bones"""
    X = np.abs(p[:, 0]); hid = np.zeros(len(p), bool)
    for n2, mat, fn, bb, c, mi in C:
        if n2 == name: continue
        i = np.flatnonzero(~hid & (X >= max(bb[0], 0)) & (X <= bb[1]) & (p[:, 1] >= bb[2]) & (p[:, 1] <= bb[3]) & (p[:, 2] >= bb[4]) & (p[:, 2] <= bb[5]))
        if not len(i): continue
        i = i[np.broadcast_to(fn(X[i], p[i, 1], p[i, 2]), i.shape) < -.8]
        if len(i): hid[i[np.abs(weights(n2, p[i])-W[i]).sum(1) < .12]] = True
    t = t[~hid[t].all(1)]; u = np.zeros(len(p), bool); u[t] = True; return p[u], N[u], (np.cumsum(u)-1)[t], W[u]

def cluster(p, N, W, o, t):
    """order vertices and triangles along a Z-curve so the GPU reuses skinned vertices instead of recomputing them"""
    def key(q):
        q = np.clip((q-p.min(0))/(np.ptp(p, 0).max()+1e-6)*1023, 0, 1023).astype(np.uint64); k = np.zeros(len(q), np.uint64)
        for b in range(10):
            for a in range(3): k |= ((q[:, a] >> np.uint64(b)) & np.uint64(1)) << np.uint64(3*b+a)
        return k
    i = np.argsort(key(p), kind='stable'); inv = np.empty(len(i), np.int64); inv[i] = np.arange(len(i)); t = inv[t[np.argsort(key(p[t].mean(1)), kind='stable')]]; return p[i], N[i], W[i], o[i], t

# ---------------------------------------------------------------- walk: 6 strides of wading built from individual footfalls, none identical
NC, T, SPEED, PER = 6, 1.52, .66, 40; CYCLE = NC*T; KEYS = NC*PER; HI = 4; ND = KEYS*HI; TT = np.arange(ND)*CYCLE/ND
def rx(a): c, s = np.cos(a), np.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def ry(a): c, s = np.cos(a), np.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rz(a): c, s = np.cos(a), np.sin(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
def frame(d, pole): d = d/np.linalg.norm(d); h = np.cross(pole, d); h /= np.linalg.norm(h); return np.stack([h, d, np.cross(h, d)], 1)
def quat(R):
    w = np.sqrt(max(0, 1+R[0, 0]+R[1, 1]+R[2, 2]))/2; return np.array([(R[2, 1]-R[1, 2])/(4*w), (R[0, 2]-R[2, 0])/(4*w), (R[1, 0]-R[0, 1])/(4*w), w])
def spline(K, x):
    """Catmull-Rom through (x, y) keys"""
    X, Y = np.array(K, float).T; m = np.gradient(Y, X); m[0] = m[-1] = 0; i = int(np.clip(np.searchsorted(X, x)-1, 0, len(X)-2)); h = X[i+1]-X[i]; t = np.clip((x-X[i])/h, 0, 1)
    return (2*t**3-3*t*t+1)*Y[i]+(t**3-2*t*t+t)*h*m[i]+(3*t*t-2*t**3)*Y[i+1]+(t**3-t*t)*h*m[i+1]
def soft(y, sec, delay=0.):                 # periodic gaussian blur + delay (follow-through)
    f = np.fft.rfftfreq(ND, CYCLE/ND); return np.fft.irfft(np.fft.rfft(y)*np.exp(-2*(np.pi*f*sec)**2-2j*np.pi*f*delay), ND)
def spring(y, hz, damp):                    # periodic response of a damped spring: limbs lag, overshoot and settle
    r = np.fft.rfftfreq(ND, CYCLE/ND)/hz; return np.fft.irfft(np.fft.rfft(y)*(1+2j*damp*r)/(1-r*r+2j*damp*r), ND)
_r = np.random.default_rng(11)
def drift(amp, n=5):                        # slow wandering that still loops
    y = sum(_r.normal()/(k**.7)*np.sin(2*np.pi*(k*TT/CYCLE+_r.random())) for k in range(1, n+1)); return amp*y/np.abs(y).max()
def tremor(amp):                            # small quick corrections a living body never stops making
    y = sum(_r.normal()/(k/9)*np.sin(2*np.pi*(k*TT/CYCLE+_r.random())) for k in range(9, 27)); return amp*y/np.abs(y).max()
def moment(at, wide):                       # one-off gesture somewhere in the loop
    d = (TT/CYCLE-at+.5) % 1-.5; return np.exp(-(d*CYCLE/wide)**2)
FALL = {s: [dict(t=(n+o)*T+np.clip(_r.normal(0, .026), -.05, .05), ahead=.300+np.clip(_r.normal(0, .022), -.045, .03), x=k*(.122+_r.normal(0, .009)), lift=.165*(1+np.clip(_r.normal(0, .20), -.3, .35)), duty=.635+_r.normal(0, .010), toe=.70*(1+_r.normal(0, .09)), yaw=_r.normal(0, .025)) for n in range(NC)] for s, k, o in (('L', 1, 0.), ('R', -1, .5))}
def foot(s, t):
    """footfalls are fixed points in the water's frame; the body moves past them"""
    F_ = FALL[s]; n = max(i for i in range(-1, 2*NC) if F_[i % NC]['t']+(i//NC)*CYCLE <= t); g = lambda i: (F_[i % NC], F_[i % NC]['t']+(i//NC)*CYCLE)
    (a, ta), (b, tb) = g(n), g(n+1); Xa, Xb = SPEED*ta+a['ahead'], SPEED*tb+b['ahead']; off = ta+a['duty']*T
    if t < off:
        u = (t-ta)/(off-ta); q = spline([(0, -.30), (.10, -.06), (.17, 0), (.50, .0), (.66, .07), (.85, .32), (1, a['toe'])], u) if u > .0 else -.30
        if .17 < u < .5: q = 0.
        load = np.clip(u/.21, 0, 1)*np.clip((1-u)/.22, 0, 1); load = load*load*(3-2*load); kf = spline([(0, .16), (.17, .34), (.45, .17), (.66, .14), (.85, .42), (1, .80)], u)
        return np.array([a['x'], 0, Xa-SPEED*t]), q, max(q, 0)*.8, load, kf, a['yaw'], u, 0.
    u = (t-off)/(tb-off); w = u**1.10;                      # water holds the leg back at first, then it comes through
    s_ = w**3*(10-15*w+6*w*w); k = np.sign(a['x']); lift = b['lift']*np.sin(np.pi*u**.80)**1.25
    q = spline([(0, a['toe']), (.13, a['toe']*1.22), (.35, .66), (.60, .24), (.82, -.16), (1, -.30)], u)
    return np.array([a['x']+(b['x']-a['x'])*s_+k*.016*np.sin(np.pi*u), lift, Xa+(Xb-Xa)*s_-SPEED*t]), q, a['toe']*.8*max(0, 1-u/.35)**2, 0., 0., a['yaw']+(b['yaw']-a['yaw'])*s_, 0., u
def walk():
    fs = {s: [foot(s, t) for t in TT] for s in 'LR'}; col = lambda s, i: np.array([f[i] for f in fs[s]]); an = {}; Rf = {}
    for s, k in (('L', 1), ('R', -1)):
        a = IX['Foot'+s]; out = []; Rf[s] = []
        for base, q, toe, load, kf, yw, *_ in fs[s]:
            yaw = ry(-.05*k+yw); R = yaw@rx(q); piv = yaw@np.array([0, -J[a][1], .11 if q > 0 else -.075]); out.append(base+[0, J[a][1], 0]+piv-R@(yaw.T@piv)); Rf[s].append(R)
        an[s] = np.array(out)
    lo = {s: col(s, 3) for s in 'LR'}; tot = lo['L']+lo['R']; bal = (lo['L']-lo['R'])/tot; zz = (col('L', 0)[:, 2]-col('R', 0)[:, 2])/.55
    hit = np.zeros(ND)
    for s in 'LR':
        for f in FALL[s]: hit[int(round(f['t']/CYCLE*ND)) % ND] += 1
    hit = spring(soft(hit, .035, .05), 2.0, .34)*ND/CYCLE*.06; push = soft(np.maximum(1-lo['L'], 1-lo['R']), .09)      # push: a leg is being dragged through the water
    # pelvis: carried over whichever leg holds the weight, like an inverted pendulum
    px = soft((lo['L']*an['L'][:, 0]+lo['R']*an['R'][:, 0])/tot*.30, .085)+drift(.006); pz = soft((lo['L']*an['L'][:, 2]+lo['R']*an['R'][:, 2])/tot, .07)*.085+.018*push+drift(.010)
    yaw_p, list_p = soft(-.060*zz, .06)+drift(.008), soft(.016*bal, .06, .02)+drift(.004); pit_p = -.015+drift(.008)      # hips level and square; the shoulders do the work
    RP = [ry(a)@rz(b)@rx(c) for a, b, c in zip(yaw_p, list_p, pit_p)]; hs, cap = {}, {}
    for s in 'LR':
        i, m, a = IX['Thigh'+s], IX['Shin'+s], IX['Foot'+s]; l1, l2 = np.linalg.norm(J[m]-J[i]), np.linalg.norm(J[a]-J[m]); o = np.array([R@(J[i]-J[0]) for R in RP]); dx = px+o[:, 0]-an[s][:, 0]; dz = pz+J[0][2]+o[:, 2]-an[s][:, 2]; rad = lambda kf: np.sqrt(np.maximum(l1*l1+l2*l2+2*l1*l2*np.cos(kf)-dx*dx-dz*dz, .2))
        hs[s] = an[s][:, 1]+rad(col(s, 4))-o[:, 1]; cap[s] = np.where(lo[s] > 0, an[s][:, 1]+rad(.09)-o[:, 1], 9)
    py = soft((lo['L']*hs['L']+lo['R']*hs['R'])/tot, .035); lim = np.minimum(cap['L'], cap['R'])
    for _ in range(12): py = soft(np.minimum(py, lim), .012)
    py = np.minimum(py, lim+.002)
    # trunk follows late and counter-rotates; head stays calm and looks around
    yaw_c = spring(soft(.190*zz, .06, .03), 1.8, .7)+drift(.026)+tremor(.005); roll_c = soft(.034*bal, .08, .03)+drift(.010)+tremor(.004); breath = np.sin(2*np.pi*3*TT/CYCLE); glance = moment(.36, .85); pit_c = .070+.040*hit+.040*push+.014*breath+.03*glance+drift(.016)+tremor(.005)
    yaw_h, pit_h, roll_h = .18*soft(yaw_c, .1, .06)+drift(.09, 3)+.22*glance, .040+.40*soft(pit_c-.070, .05, .07)+drift(.030, 4)+.16*glance+.010*hit, .30*soft(roll_c, .08, .05)+drift(.010)
    arms = {}
    for s, k, A in (('L', 1, .33), ('R', -1, .29)):
        sw = spring(soft(k*A*zz, .05, .02), 1.15, .42)*.80*(1+drift(.16, 4)); fwd = np.clip(-sw/A, -.7, 1.4); el = spring(soft((.30 if s == 'L' else .34)+.20*np.maximum(fwd, 0)+.07*fwd, .05, .12), 1.6, .5)+drift(.05)
        arms[s] = dict(sw=sw+.05+drift(.035)+tremor(.012), out=k*(.170+.018*np.abs(soft(zz, .08)))+.8*roll_c+drift(.016), tw=-k*(.20+.06*np.maximum(fwd, 0))+drift(.02), el=el, ha=soft(-.06+.05*(sw/A), .06, .10)+drift(.02), fi=.52+.05*soft(fwd, .06, .12)+drift(.03))
    PQ = []; worst = 0; flex = []
    for n in range(0, ND, HI):
        G = {}; P = np.array([px[n], J[0][1]+0, J[0][2]+pz[n]]); P[1] = py[n]; G['Hips'] = RP[n]; Rc = ry(yaw_c[n])@rz(roll_c[n])@rx(pit_c[n]); G['Chest'] = Rc
        G['Spine'] = ry(.45*(yaw_c[n]+yaw_p[n]))@rz(.5*(roll_c[n]+list_p[n]))@rx(.5*(pit_c[n]+pit_p[n])); G['Head'] = ry(yaw_h[n])@rz(roll_h[n])@rx(pit_h[n]); G['Neck'] = ry(.5*(yaw_h[n]+yaw_c[n]))@rz(.5*(roll_h[n]+roll_c[n]))@rx(.5*(pit_h[n]+pit_c[n]))
        for s, k in (('L', 1), ('R', -1)):
            v = {q: w[n] for q, w in arms[s].items()}; ua = Rc@rz(v['out'])@rx(v['sw']-pit_c[n]*.7)@ry(v['tw']); fa = ua@rx(-v['el']); ha = fa@rx(v['ha'])@rz(-.06*k); G['UpperArm'+s], G['ForeArm'+s], G['Hand'+s], G['Fingers'+s] = ua, fa, ha, ha@rz(-k*v['fi'])
            i, m, a = IX['Thigh'+s], IX['Shin'+s], IX['Foot'+s]; H = P+RP[n]@(J[i]-J[0]); A = an[s][n]; R = Rf[s][n]; toe = fs[s][n][2]; l1, l2 = np.linalg.norm(J[m]-J[i]), np.linalg.norm(J[a]-J[m]); d = A-H; L = np.linalg.norm(d); D = min(L, (l1+l2)*.9992); worst = max(worst, L-D); u = d/L
            pole = np.array([.20*k+.5*np.sin(yaw_p[n]), 0, 1.]); pole -= u*(pole@u); pole /= np.linalg.norm(pole); e = (l1*l1-l2*l2+D*D)/(2*D); K = H+u*e+pole*np.sqrt(max(l1*l1-e*e, 0)); A = H+u*D; r = np.array([.12*k, 0, 1.])
            Th = frame(K-H, pole)@frame(J[m]-J[i], r).T; N = frame(A-K, pole)@frame(J[a]-J[m], r).T; G['Thigh'+s], G['Shin'+s], G['Foot'+s], G['Toe'+s] = Th, N, R, R@rx(-toe); flex.append((s, n, np.degrees(np.arccos(np.clip((K-H)@(A-K)/l1/l2, -1, 1)))))
            h = quat(Th.T@N)+np.array([0, 0, 0, 1]); h /= np.linalg.norm(h); x, y, z, w = h; G['Knee'+s] = Th@np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
        PQ.append((P, np.array([quat(G[b[0]] if PAR[i] < 0 else G[b[1]].T@G[b[0]]) for i, b in enumerate(B)])))
    kn = [f for s, _, f in flex if s == 'L'][:PER]; print('pelvis rise %.1f cm, sway %.1f cm, knee %.0f..%.0f deg, worst reach gap %.1f mm' % (np.ptp(py)*100, np.ptp(px)*100, min(kn), max(kn), worst*1000)); print('left knee by phase', np.round(kn[::4]).astype(int).tolist()); return PQ

def main():
    t0 = time.time(); gx, gv, gz = np.arange(-66, 67, 1, F), np.arange(12, 306, 1, F), np.arange(-42, 43, 1, F); occ = np.zeros((len(gx), len(gv), len(gz)), F); M = []
    for name, mat, fn, bb, c, mi in C:
        small = name in ('screen', 'beltgold', 'beltgear', 'legglow', 'headglow', 'bootglow', 'packglow', 'earlens', 'strapdark', 'glove', 'gloveplate')      # thin parts vanish on a coarse grid
        p, N, t = mesh(fn, bb, c*(min(Q, 2.6) if small else Q), mi)
        if not len(p): p, N, t = mesh(fn, bb, c*2.6, mi)
        M.append((name, mat, p, N, t)); x0, x1 = (-bb[1], bb[1]) if mi else bb[:2]
        s = (slice(*np.searchsorted(gx, [x0, x1])), slice(*np.searchsorted(gv, bb[2:4])), slice(*np.searchsorted(gz, bb[4:])))
        d = np.broadcast_to(fn(np.abs(gx[s[0]])[:, None, None], gv[s[1]][None, :, None], gz[s[2]][None, None, :]), occ[s].shape); occ[s] = np.maximum(occ[s], np.clip(.5-d, 0, 1))
    O = np.fft.rfftn(occ); r2 = sum(q*q for q in np.meshgrid(np.fft.fftfreq(len(gx)), np.fft.fftfreq(len(gv)), np.fft.rfftfreq(len(gz)), indexing='ij'))
    den = {s: np.fft.irfftn(O*np.exp(-2*np.pi**2*s*s*r2), occ.shape, axes=(0, 1, 2)) for s in (1.6, 5.)}
    def ao(p, N):
        o = 1.
        for s, w in ((1.6, .85), (5., 1.0)):
            q = p+N*s*1.1; i = np.clip(np.stack([q[:, 0]-gx[0], q[:, 1]-gv[0], q[:, 2]-gz[0]], 1), 0, np.array(occ.shape)-2); a = i.astype(int); f = i-a
            D = sum(np.prod(np.where(k, f, 1-f), 1)*den[s][tuple((a+k).T)] for k in np.ndindex(2, 2, 2)); o = o*np.clip(1-w*(D-.13)*1.9, .12, 1)
        return o
    G = {}
    for name, mat, p, N, t in M:
        p, N, t, W = cull(name, p, N, t, weights(name, p)); G.setdefault(mat, []).append((p, N, t, W, ao(p, N)))
    print(f'weighted {time.time()-t0:.0f}s', flush=True)
    blob = bytearray(); views, accs = [], []; nt = 0
    def put(a, typ, ct, target=None, stride=None, norm=False, mm=False):
        a = np.ascontiguousarray(a); blob.extend(b'\0'*(-len(blob) % 4)); v = dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes)
        if target: v['target'] = target
        if stride: v['byteStride'] = stride
        views.append(v); blob.extend(a.tobytes()); d = dict(bufferView=len(views)-1, componentType=ct, count=len(a), type=typ)
        if norm: d['normalized'] = True
        if mm: d.update(min=np.atleast_1d(a.min(0)).tolist(), max=np.atleast_1d(a.max(0)).tolist())
        accs.append(d); return len(accs)-1
    nodes = [dict(name=b[0], translation=(J[i]-(J[PAR[i]] if PAR[i] >= 0 else 0)).tolist()) for i, b in enumerate(B)]
    for i, q in enumerate(PAR):
        if q >= 0: nodes[q].setdefault('children', []).append(i)
    mats, meshes = [], []
    for mat, parts in G.items():
        off = np.cumsum([0]+[len(a[0]) for a in parts]); p, N, W, o = (np.concatenate([a[k] for a in parts]) for k in (0, 1, 3, 4)); t = np.concatenate([a[2]+k for a, k in zip(parts, off)])[:, ::-1]; nt += len(t); p, N, W, o, t = cluster(p, N, W, o, t)
        P = np.stack([p[:, 0]*S, (FLOOR-p[:, 1])*S, p[:, 2]*S], 1).astype(F); n = np.zeros((len(p), 4), np.int16); n[:, :3] = np.round(np.stack([N[:, 0], -N[:, 1], N[:, 2]], 1)*32767)
        ji = np.argsort(-W, 1)[:, :4]; jw = np.take_along_axis(W, ji, 1); jw /= jw.sum(1, keepdims=True); w8 = np.round(jw*255).astype(int); w8[:, 0] += 255-w8.sum(1); ji = np.where(w8 > 0, ji, 0); a8 = np.zeros((len(p), 4), np.uint8); a8[:, 0] = np.round(o*255)
        at = dict(POSITION=put(P, 'VEC3', 5126, 34962, mm=True), NORMAL=put(n, 'VEC3', 5122, 34962, 8, True), _AO=put(a8, 'SCALAR', 5121, 34962, 4, True), JOINTS_0=put(ji.astype(np.uint8), 'VEC4', 5121, 34962), WEIGHTS_0=put(w8.astype(np.uint8), 'VEC4', 5121, 34962, norm=True))
        mats.append(dict(name=mat)); meshes.append(dict(name=mat, primitives=[dict(attributes=at, indices=put(t.astype(np.uint32).ravel(), 'SCALAR', 5125, 34963), material=len(mats)-1)]))
    ibm = np.tile(np.eye(4, dtype=F), (len(B), 1, 1)); ibm[:, 3, :3] = -J                     # column-major
    skin = dict(joints=list(range(len(B))), skeleton=0, inverseBindMatrices=put(ibm.reshape(-1, 16), 'MAT4', 5126)); kids = [0]
    for i, m in enumerate(meshes): kids.append(len(nodes)); nodes.append(dict(name=m['name'], mesh=i, skin=0))
    nodes.append(dict(name='ExplorerA7', children=kids))
    tk = np.linspace(0, CYCLE, KEYS+1); PQ = walk(); PQ.append(PQ[0]); pos = np.array([a for a, _ in PQ], F); qs = np.array([b for _, b in PQ])
    for k in range(1, len(qs)): qs[k] *= np.where((qs[k]*qs[k-1]).sum(1, keepdims=True) < 0, -1, 1)
    ti = put(tk.astype(F), 'SCALAR', 5126, mm=True); samp = [dict(input=ti, output=put(pos, 'VEC3', 5126), interpolation='LINEAR')]; ch = [dict(sampler=0, target=dict(node=0, path='translation'))]
    for i in range(len(B)): samp.append(dict(input=ti, output=put(qs[:, i].astype(F), 'VEC4', 5126), interpolation='LINEAR')); ch.append(dict(sampler=len(samp)-1, target=dict(node=i, path='rotation')))
    blob.extend(b'\0'*(-len(blob) % 4))
    js = json.dumps(dict(asset=dict(version='2.0', generator='Media Hues rig.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=[len(nodes)-1], extras=dict(walkSpeed=SPEED, steps=sorted([round((f['t'] % CYCLE), 4), k] for k, s in enumerate('LR') for f in FALL[s])))], nodes=nodes, meshes=meshes, skins=[skin],
                         animations=[dict(name='walk', samplers=samp, channels=ch)], materials=mats, accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(blob))])).encode(); js += b' '*(-len(js) % 4)
    out = os.path.join(ROOT, 'models', sys.argv[2] if len(sys.argv) > 2 else 'explorer-a7-rigged.glb')
    with open(out, 'wb') as fh: fh.write(struct.pack('<4sII', b'glTF', 2, 28+len(js)+len(blob))+struct.pack('<I4s', len(js), b'JSON')+js+struct.pack('<I4s', len(blob), b'BIN\0')+bytes(blob))
    print('tris', nt, 'MB', round(os.path.getsize(out)/1e6, 1), 'sec', round(time.time()-t0), 'walk speed', round(SPEED, 3), 'm/s')

def patch(name):
    """swap only the walk inside an existing GLB: python tools/rig.py 1 walk <file> [<file> ...]"""
    f = os.path.join(ROOT, 'models', name); d = open(f, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; g = json.loads(d[20:20+n]); a0 = g['animations'][0]['samplers'][0]['input']; v0 = g['accessors'][a0]['bufferView']
    blob = bytearray(d[28+n:28+n+g['bufferViews'][v0]['byteOffset']]); g['accessors'], g['bufferViews'] = g['accessors'][:a0], g['bufferViews'][:v0]
    PQ = WALK[0]; pos = np.array([a for a, _ in PQ], F); qs = np.array([b for _, b in PQ])
    for k in range(1, len(qs)): qs[k] *= np.where((qs[k]*qs[k-1]).sum(1, keepdims=True) < 0, -1, 1)
    def put(a, typ, **mm):
        a = np.ascontiguousarray(a.astype(F)); g['bufferViews'].append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes)); blob.extend(a.tobytes()); g['accessors'].append(dict(bufferView=len(g['bufferViews'])-1, componentType=5126, count=len(a), type=typ, **mm)); return len(g['accessors'])-1
    ti = put(np.linspace(0, CYCLE, KEYS+1), 'SCALAR', min=[0.], max=[float(F(CYCLE))]); sm = [dict(input=ti, output=put(pos, 'VEC3'), interpolation='LINEAR')]+[dict(input=ti, output=put(qs[:, i], 'VEC4'), interpolation='LINEAR') for i in range(len(B))]
    g['animations'][0]['samplers'] = sm; g['buffers'][0]['byteLength'] = len(blob); g['scenes'][0]['extras'] = dict(walkSpeed=SPEED, steps=sorted([round(q['t'] % CYCLE, 4), k] for k, s in enumerate('LR') for q in FALL[s]))
    js = json.dumps(g).encode(); js += b' '*(-len(js) % 4); open(f, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28+len(js)+len(blob))+struct.pack('<I4s', len(js), b'JSON')+js+struct.pack('<I4s', len(blob), b'BIN\0')+bytes(blob)); print('new walk in', name)

if __name__ == '__main__':
    if sys.argv[2:3] == ['walk']:
        WALK = [walk()]; WALK[0].append(WALK[0][0])
        for n in sys.argv[3:]: patch(n)
    else: main()
