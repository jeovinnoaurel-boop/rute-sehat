"""Memahat karakter pelari, sepeda, dan pohon dari fungsi jarak (SDF), lalu menyimpannya
sebagai satu berkas kecil untuk js/person.js. Jalankan: python tools/build-runner.py

Sumbu: x ke depan, y ke atas, z ke kanan badan. Tinggi karakter sekitar 45 satuan.
"""
import gzip
import json
import sys
from pathlib import Path

import numpy as np
from skimage.measure import marching_cubes

OUT = Path(__file__).resolve().parent.parent / 'data' / 'runner.bin.gz'
BONES = ['hips', 'chest', 'head', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'legR', 'shinR', 'footR', 'legL', 'shinL', 'footL',
         'eyes', 'mouth', 'tuft', 'frame', 'front', 'rear', 'crank', 'pedalR', 'pedalL', 'none']
B = {n: i for i, n in enumerate(BONES)}
# Letak sendi pada pose dasar. js/person.js memakai angka yang sama lewat kepala berkas.
J = {
    'hips': (0, 14.2, 0), 'chest': (0, 18, 0), 'head': (0.2, 27, 0),
    'armR': (-0.2, 24.1, 4.5), 'foreR': (0, 18.9, 6.7), 'handR': (0.3, 14.4, 8.2),
    'legR': (0, 13.4, 2.5), 'shinR': (0.25, 7.9, 2.65), 'footR': (0, 2.6, 2.7),
    'eyes': (8, 34.7, 0), 'mouth': (8, 31.4, 0), 'tuft': (-3.4, 41.4, 0),
    'frame': (0, 0, 0), 'rear': (-10.6, 6.4, 0), 'front': (10.6, 6.4, 0), 'crank': (-0.6, 6.4, 0),
    'pedalR': (2.0, 6.4, 3.1), 'pedalL': (-3.2, 6.4, -3.1), 'none': (0, 0, 0),
}
for n in ('arm', 'fore', 'hand', 'leg', 'shin', 'foot'):
    x, y, z = J[n + 'R']
    J[n + 'L'] = (x, y, -z)


def hexa(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float) / 255


SKIN, BLUSH, LIP, TEETH, TONGUE = map(hexa, ('#d99a6c', '#e8806a', '#7a2a2c', '#fffaf2', '#ef7f7c'))
HAIR, EYE, IRIS, WHITE = map(hexa, ('#3d2620', '#241512', '#7a4a2c', '#ffffff'))
SHIRT, TRIM, NAVY, MINT, CORAL, CREAM = map(hexa, ('#ffba2e', '#fffaf0', '#233463', '#45cfa0', '#fb5a45', '#f6efe2'))
TIRE, STEEL = map(hexa, ('#2b2f3a', '#dfe5ea'))
LEAF, LEAF2, TRUNK = map(hexa, ('#2b8a55', '#5bb05c', '#7a5039'))

v3 = lambda *a: np.array(a, float)
norm = lambda p: np.sqrt((p * p).sum(-1))
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


smax = lambda a, b, k: -smin(-a, -b, k)


def ball(p, c, r):
    """Elipsoid; r boleh satu angka atau tiga."""
    r = np.broadcast_to(np.asarray(r, float), (3,))
    q = p - np.asarray(c, float)
    k0 = norm(q / r)
    k1 = norm(q / (r * r))
    return np.where(k1 > 1e-9, k0 * (k0 - 1) / np.maximum(k1, 1e-9), -r.min())


def cone(p, a, b, ra, rb):
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return norm(p - a - t[..., None] * ab) - (ra + (rb - ra) * t)


def chain(p, pts, radii, k=0.5):
    d = None
    for i in range(len(pts) - 1):
        e = cone(p, pts[i], pts[i + 1], radii[i], radii[i + 1])
        d = e if d is None else smin(d, e, k)
    return d


def bend(pts, n=16):
    """Titik-titik rapat di sepanjang lengkung halus yang melewati pts."""
    from scipy.interpolate import CubicSpline
    pts = np.array(pts, float)
    at = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    return [tuple(q) for q in CubicSpline(at, pts)(np.linspace(0, at[-1], n))]


def box(p, c, half, r):
    q = np.abs(p - np.asarray(c, float)) - (np.asarray(half, float) - r)
    return norm(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r


def torus(p, c, big, small, axis=2):
    q = p - np.asarray(c, float)
    other = [i for i in range(3) if i != axis]
    return np.hypot(np.hypot(q[..., other[0]], q[..., other[1]]) - big, q[..., axis]) - small


def curve(t, keys, vals):
    """Interpolasi halus lewat titik-titik (Hermite monoton sederhana)."""
    from scipy.interpolate import PchipInterpolator
    return PchipInterpolator(keys, vals, extrapolate=False)(np.clip(t, keys[0], keys[-1]))


def side(p, s):
    return p * v3(1, 1, s)


# ---------- kepala ----------
def head_sdf(p):
    d = smin(ball(p, (0.2, 35.9, 0), (7.9, 7.5, 8.2)), ball(p, (1.0, 33.0, 0), (7.4, 5.7, 7.7)), 2.2)
    d = smin(d, ball(p, (8.55, 33.3, 0), (0.62, 0.5, 0.62)), 0.5)
    return d


def skin_head(p):
    d = head_sdf(p)
    for s in (1, -1):
        q = side(p, s)
        ear = ball(q, (-0.6, 34.0, 8.15), (1.35, 1.75, 0.95))
        ear = smax(ear, -ball(q, (-0.1, 34.1, 9.15), (0.75, 1.05, 0.6)), 0.35)
        d = smin(d, ear, 0.5)
    return smin(d, cone(p, (0, 24.6, 0), (0.2, 29, 0), 1.75, 1.9), 0.9)


def decal(profile, lift, round_=0.16):
    """Bentuk 2D (z, y) yang menempel mengikuti lengkung wajah."""
    return lambda p: np.maximum(smax(head_sdf(p) - lift, profile(p[..., 2], p[..., 1]), round_), 3 - p[..., 0])


oval = lambda z0, y0, a, b: (lambda z, y: (np.hypot((z - z0) / a, (y - y0) / b) - 1) * min(a, b))


def smile(z, y):
    top = y - 32.0 + 0.055 * z * z * 0 - 0.10 * z * z
    return smax(np.hypot(z / 1.75, (y - 32.05) / 1.65) * 1.65 - 1.65, top, 0.22)


def brow(s):
    def f(z, y):
        t = np.clip((z * s - 1.9) / 2.5, 0, 1)
        return np.hypot(z * s - (1.9 + 2.5 * t), y - (37.35 + 0.75 * np.sin(np.pi * (0.25 + 0.6 * t)))) - (0.33 - 0.1 * t)
    return f


# ---------- rambut ----------
BAND = lambda p: p[..., 1] - 39.35 - 0.16 * (p[..., 0] - 4)


def hair_cap(p):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    d = smin(ball(p, (0.0, 36.0, 0), (8.75, 8.25, 8.95)), ball(p, (-1.4, 34.6, 0), (7.6, 7.0, 8.55)), 1.2)
    line = 31.2 + 8.7 * smooth(-3.2, 3.6, x) + 0.35 * np.sin(z * 2.1) * smooth(1, -5, x)
    ang = np.arctan2(z, -x - 1)
    d = d + 0.13 * np.cos(ang * 13) * smooth(41.5, 36, y) * smooth(2, -2, x)
    # Berhenti di balik ikat kepala; di atasnya giliran jambul atau helm.
    return smax(smax(d, line - y, 0.55), BAND(p) - 0.2, 0.2)


TUFTS = [
    # jambul depan yang jatuh melewati ikat kepala
    ([(1.5, 42.8, 0.6), (5.6, 43.6, 1.9), (8.6, 41.3, 3.0), (9.3, 38.9, 3.3)], [2.0, 1.9, 1.15, 0.22]),
    ([(1.5, 42.8, -0.4), (5.8, 44.3, -0.4), (9.2, 42.3, 0.2), (10.2, 39.7, 0.7)], [2.0, 2.0, 1.25, 0.22]),
    ([(1.0, 42.6, -1.6), (5.2, 43.6, -3.0), (8.2, 41.6, -3.7), (8.9, 39.6, -3.7)], [2.0, 1.8, 1.1, 0.22]),
    # puncak yang tersapu angin ke belakang
    ([(3.2, 43.0, 0.2), (-0.8, 45.6, 0.4), (-5.2, 46.0, 0.6), (-9.0, 44.6, 0.8)], [2.0, 2.3, 1.6, 0.25]),
    ([(2.6, 42.2, 3.2), (-1.4, 44.0, 4.2), (-5.8, 43.7, 4.6), (-9.6, 42.0, 4.8)], [2.0, 2.2, 1.6, 0.25]),
    ([(2.6, 42.2, -3.2), (-1.4, 44.0, -4.2), (-5.8, 43.7, -4.6), (-9.6, 42.0, -4.8)], [2.0, 2.2, 1.6, 0.25]),
    ([(-2.0, 41.0, 0), (-6.2, 42.6, 0), (-9.6, 41.2, 0.2), (-12.0, 38.9, 0.3)], [2.4, 2.4, 1.6, 0.25]),
    ([(-3.0, 39.6, 4.4), (-6.8, 39.8, 5.0), (-9.8, 38.2, 5.0), (-11.6, 36.0, 4.8)], [2.3, 2.1, 1.4, 0.25]),
    ([(-3.0, 39.6, -4.4), (-6.8, 39.8, -5.0), (-9.8, 38.2, -5.0), (-11.6, 36.0, -4.8)], [2.3, 2.1, 1.4, 0.25]),
    ([(-5.0, 37.4, 1.8), (-8.2, 37.4, 2.2), (-10.4, 35.6, 2.4), (-11.6, 33.4, 2.4)], [2.2, 2.0, 1.3, 0.25]),
    ([(-5.0, 37.4, -1.8), (-8.2, 37.4, -2.2), (-10.4, 35.6, -2.4), (-11.6, 33.4, -2.4)], [2.2, 2.0, 1.3, 0.25]),
]


def hair_tufts(p):
    d = None
    for pts, r in TUFTS:
        e = chain(p, pts, r, 0.9)
        d = e if d is None else smin(d, e, 0.75)
    top = smax(ball(p, (0.0, 36.2, 0), (9.05, 8.95, 9.2)), 39.5 + 0.16 * (p[..., 0] - 4) - p[..., 1], 0.3)
    return smin(d, top, 0.8)


def headband(p):
    shell = np.abs(ball(p, (0.05, 36.0, 0), (8.6, 8.1, 8.85)) - 0.28) - 0.42
    return smax(shell, np.abs(BAND(p)) - 1.08, 0.55)


# ---------- badan ----------
def torso(p, grow=0.0):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    keys = [12.4, 14, 17.5, 21.5, 24, 25.6, 26.6]
    rx = curve(y, keys, [4.95, 4.7, 3.95, 3.7, 3.2, 2.5, 1.9]) + grow
    rz = curve(y, keys, [5.75, 5.5, 4.75, 4.65, 4.5, 3.4, 2.1]) + grow
    xx = x - curve(y, keys, [0, 0, 0.1, 0.25, 0.1, 0, 0])
    r = np.hypot(xx / rx, z / rz)
    return (r - 1) * np.minimum(rx, rz) * 0.92


ARM_DIR = (np.array(J['foreR']) - np.array(J['armR'])) / np.linalg.norm(np.array(J['foreR']) - np.array(J['armR']))
SLEEVE_END = np.array(J['armR']) + ARM_DIR * 3.5


def sleeve(q, grow=0.0):
    return cone(q, np.array(J['armR']) + v3(0, 0.1, -0.9), SLEEVE_END, 1.9 + grow, 2.25 + grow)


def past_sleeve(q):
    return (q - SLEEVE_END) @ ARM_DIR


def shirt_body(p, grow=0.0):
    folds = 0.10 * np.sin(p[..., 1] * 1.9 + 1.4 * np.sin(np.arctan2(p[..., 2], p[..., 0]) * 2 + 0.6)) * smooth(20, 15, p[..., 1])
    return smax(torso(p, grow) + folds, p[..., 1] - 26.0, 0.5)


def shirt_outer(p, grow=0.0):
    d = shirt_body(p, grow)
    for s in (1, -1):
        q = side(p, s)
        d = smin(d, smax(sleeve(q, grow), past_sleeve(q), 0.25), 1.1)
    return d


def shirt_torso(p):
    d = smax(shirt_body(p), 12.9 - p[..., 1], 0.25)
    inner = np.maximum(torso(p, -0.55), p[..., 1] - 15.6)
    inner = np.minimum(inner, np.maximum(ball(p, (0, 26.4, 0), (2.05, 1.6, 2.2)), 25 - p[..., 1]))
    return smax(d, -inner, 0.2)


# Lengan baju utuh sampai ke dalam bahu, supaya tidak sobek saat tangannya diayun atau diangkat.
def shirt_sleeve(q):
    d = smax(sleeve(q), past_sleeve(q), 0.25)
    return smax(d, -np.maximum(sleeve(q, -0.5), -(past_sleeve(q) + 1.1)), 0.2)


def trims(p):
    shell = np.abs(shirt_body(p) + 0.12) - 0.34
    d = smax(shell, np.abs(p[..., 1] - 13.2) - 0.42, 0.3)
    return np.minimum(d, torus(p, (0.1, 25.75, 0), 2.35, 0.48, 1))


def cuff(q):
    return smax(np.abs(sleeve(q) + 0.12) - 0.34, np.abs(past_sleeve(q) + 0.3) - 0.42, 0.3)


def shorts(p):
    y = p[..., 1]
    d = ball(p, (0, 13.4, 0), (3.95, 3.6, 4.7))
    cut = 99.0
    for s in (1, -1):
        q = side(p, s)
        leg = cone(q, (0.05, 13.2, 2.35), (0.2, 9.0, 2.75), 2.75, 2.95)
        d = smin(d, leg, 0.7)
    d = smax(d, 9.4 - y, 0.25)
    d = smax(d, y - 14.6, 0.3)
    for s in (1, -1):
        q = side(p, s)
        d = smax(d, -np.maximum(cone(q, (0.05, 12, 2.4), (0.2, 7.5, 2.75), 2.2, 2.5), y - 11), 0.2)
    return d


def leg_skin(q):
    pts = [(0, 13.4, 2.5), (0.25, 7.9, 2.65), (-0.25, 5.6, 2.68), (0, 2.4, 2.7)]
    d = chain(q, pts, [2.25, 1.62, 1.68, 1.15], 0.8)
    return smin(d, ball(q, (0.75, 7.9, 2.65), (1.25, 1.15, 1.2)), 0.8)


def sock(q):
    d = cone(q, (-0.1, 5.3, 2.69), (0, 2.6, 2.7), 1.82, 1.5)
    d = d + 0.05 * np.cos(np.arctan2(q[..., 2] - 2.7, q[..., 0]) * 12)
    cuff = torus(q, (-0.1, 5.05, 2.69), 1.62, 0.36, 1)
    return smin(smax(d, q[..., 1] - 5.15, 0.2), cuff, 0.15)


def shoe_upper(q):
    d = smin(ball(q, (-0.9, 2.0, 2.7), (2.15, 1.75, 1.6)), ball(q, (2.9, 1.45, 2.78), (2.6, 1.35, 1.75)), 1.6)
    d = smin(d, cone(q, (-0.4, 2.2, 2.7), (-0.2, 3.35, 2.7), 1.75, 1.72), 0.7)
    d = smax(d, -ball(q, (-0.1, 4.1, 2.7), (1.45, 1.1, 1.4)), 0.25)
    return smax(d, 0.75 - q[..., 1], 0.2)


def sole(q):
    x, y = q[..., 0], q[..., 1]
    lift = 0.055 * np.maximum(x - 2.2, 0) ** 2 + 0.05 * np.maximum(-x - 1.5, 0) ** 2
    w = curve(x, [-3.6, -2, 0.5, 3, 5.8], [1.5, 1.72, 1.62, 1.95, 1.7])
    r = np.stack([x - 1.05, (y - 0.72 - lift) * 1.0, (q[..., 2] - 2.74) * (4.6 / w) * 0.4], -1)
    flat = np.hypot(np.maximum(np.abs(x - 1.05) - 2.7, 0), 0)
    plan = np.hypot(flat / 2.0, (q[..., 2] - 2.74) / w) - 1
    return smax(plan * 1.6, np.abs(y - 0.72 - lift) - 0.72, 0.4)


def laces(q):
    d = None
    for i, x in enumerate((1.0, 1.9, 2.8)):
        y = 3.05 - 0.36 * i
        e = chain(q, [(x, y - 0.35, 1.75), (x + 0.15, y, 2.72), (x, y - 0.35, 3.7)], [0.24, 0.24, 0.24], 0.1)
        d = e if d is None else np.minimum(d, e)
    return d


def heel_tab(q):
    return smax(shoe_upper(q) - 0.12, np.maximum(q[..., 0] + 2.0, np.abs(q[..., 1] - 2.5) - 0.75), 0.15)


def arm_skin(q):
    a, e, h = (np.array(J[k]) for k in ('armR', 'foreR', 'handR'))
    d = chain(q, [a, e, e + (h - e) * 0.35, h], [1.5, 1.3, 1.36, 0.98], 0.7)
    d = smax(d, 1.9 - (q - a) @ ARM_DIR, 0.3)
    f = (h - e) / np.linalg.norm(h - e)
    palm = h + f * 1.35
    d = smin(d, ball(q, palm + v3(0.1, 0, 0), (1.5, 1.6, 1.3)), 0.5)
    # empat jari terkepal dan ibu jari
    for i in range(4):
        c = palm + v3(1.05 - 0.72 * i + 0.1, -0.95 - 0.12 * np.cos(i - 1.4), 0.35)
        d = smin(d, ball(q, c, (0.5, 0.75, 0.8)), 0.16)
    d = smin(d, cone(q, palm + v3(1.1, 0.5, -0.2), palm + v3(1.55, -0.55, 0.45), 0.52, 0.44), 0.2)
    return d


def watch(p):
    e, h = np.array(J['foreR']), np.array(J['handR'])
    f = (h - e) / np.linalg.norm(h - e)
    q = p - (e + f * np.linalg.norm(h - e) * 0.86)
    t = q @ f
    r = norm(q - t[..., None] * f)
    strap = smax(np.abs(r - 1.12) - 0.2, np.abs(t) - 0.42, 0.12)
    return strap


def watch_face(p):
    e, h = np.array(J['foreR']), np.array(J['handR'])
    f = (h - e) / np.linalg.norm(h - e)
    q = p - (e + f * np.linalg.norm(h - e) * 0.86)
    out = np.cross(f, v3(1, 0, 0))
    out = out / np.linalg.norm(out) * (1 if out[2] > 0 else -1)
    s = q @ out - 1.3
    r = norm(q - (q @ out)[..., None] * out)
    return smax(r - 0.86, np.abs(s) - 0.24, 0.14)


# ---------- helm ----------
def helmet(p):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    o = ball(p, (-0.5, 37.6, 0), (9.9, 8.6, 9.3))
    d = smax(o, 38.6 + 0.10 * x - 0.6 * smooth(2, -8, x) - y, 0.5)
    d = smax(d, -ball(p, (-0.2, 36.4, 0), (8.9, 7.9, 8.6)), 0.3)
    for zc in (-4.6, 0, 4.6):
        vent = chain(p, bend([(6.4, 43.7 - abs(zc) * 0.25, zc), (0, 46.45 - abs(zc) * 0.42, zc * 0.95), (-6.4, 44.7 - abs(zc) * 0.3, zc * 0.8)], 9), [0.55, 0.8, 0.9, 0.95, 0.95, 0.95, 0.9, 0.8, 0.55], 0.1)
        d = smax(d, -vent, 0.4)
    return d


def strap(p):
    d = None
    for s in (1, -1):
        q = side(p, s)
        e = chain(q, bend([(1.6, 38.6, 8.6), (1.4, 34.2, 8.72), (2.0, 30.0, 6.9), (2.8, 27.6, 3.2), (3.0, 27.25, 0)]), [0.3] * 16, 0.03)
        d = e if d is None else np.minimum(d, e)
    return d


# ---------- sepeda ----------
def wheel_tire(c):
    return lambda p: torus(p, c, 5.55, 0.82)


def wheel_rim(c):
    return lambda p: torus(p, c, 4.72, 0.3)


def spokes(c):
    def f(p):
        q = p - np.asarray(c, float)
        d = cone(q, (0, 0, -0.75), (0, 0, 0.75), 0.62, 0.62)
        for k in range(5):
            a = k * np.pi / 5
            t = v3(np.cos(a), np.sin(a), 0) * 4.7
            d = np.minimum(d, cone(q, -t, t, 0.15, 0.15))
        return d
    return f


SADDLE, HEADTUBE, CRANK = (-4.6, 16.2, 0), (7.4, 17.2, 0), J['crank']


def frame(p):
    r = 0.72
    d = cone(p, CRANK, (-4.0, 13.6, 0), r, r)
    d = smin(d, chain(p, [(7.3, 15.4, 0), (3.2, 9.6, 0), CRANK], [r, r + 0.08, r], 0.6), 0.5)
    d = smin(d, chain(p, [(7.0, 16.6, 0), (2.0, 11.8, 0), (-2.8, 11.3, 0)], [r - 0.1, r - 0.1, r - 0.1], 0.6), 0.5)
    for s in (1, -1):
        q = side(p, s)
        d = smin(d, chain(q, [CRANK, (-3.2, 6.4, 1.25), (-10.6, 6.4, 1.35)], [0.45, 0.42, 0.4], 0.2), 0.3)
        d = smin(d, chain(q, [(-3.7, 12.4, 0.3), (-5.4, 11.0, 1.2), (-10.6, 6.4, 1.35)], [0.42, 0.4, 0.38], 0.2), 0.3)
        d = smin(d, chain(q, [(7.6, 14.6, 0), (7.9, 13.4, 1.25), (10.6, 6.4, 1.35)], [0.6, 0.5, 0.4], 0.3), 0.3)
    d = smin(d, cone(p, (7.7, 14.2, 0), (6.9, 17.6, 0), 0.92, 0.92), 0.3)
    return d


def fender(p):
    d = None
    for c, lo, hi in ((J['rear'], 0.35, 2.75), (J['front'], 0.75, 2.6)):
        q = p - np.asarray(c, float)
        a = np.arctan2(q[..., 1], q[..., 0])
        e = np.maximum(np.abs(np.hypot(q[..., 0], q[..., 1]) - 6.95) - 0.16, np.abs(q[..., 2]) - 1.05)
        e = smax(e, np.maximum(lo - a, a - hi) * 6.9, 0.2)
        d = e if d is None else np.minimum(d, e)
    return d


def metal(p):
    d = cone(p, (-4.0, 13.4, 0), (-4.6, 15.8, 0), 0.42, 0.42)
    d = np.minimum(d, cone(p, (6.9, 17.4, 0), (6.4, 20.2, 0), 0.45, 0.45))
    for s in (1, -1):
        d = np.minimum(d, chain(side(p, s), [(6.4, 20.2, 0), (6.9, 20.6, 2.2), (5.6, 20.9, 4.4), (4.4, 21.0, 5.2)], [0.4, 0.38, 0.38, 0.38], 0.3))
    return d


def grips(p):
    d = None
    for s in (1, -1):
        e = cone(side(p, s), (5.6, 20.9, 4.35), (3.9, 21.05, 5.6), 0.62, 0.62)
        d = e if d is None else np.minimum(d, e)
    return d


def saddle(p):
    d = smin(ball(p, (-5.9, 16.5, 0), (1.9, 0.8, 2.1)), ball(p, (-3.6, 16.6, 0), (2.4, 0.6, 0.95)), 0.8)
    return d


def basket(p):
    d = box(p, (10.5, 18.0, 0), (2.4, 1.9, 2.9), 0.7)
    d = smax(d, -box(p, (10.5, 19.0, 0), (2.0, 2.5, 2.5), 0.5), 0.12)
    ribs = 0.12 * np.sign(np.sin(p[..., 1] * 5.2))
    return d + ribs * 0.5


def flower(p):
    d = None
    for x, y, z, r in ((10.1, 20.7, 1.0, 0.8), (11.1, 21.0, -0.7, 0.9), (9.5, 20.6, -1.4, 0.7), (11.6, 20.5, 1.3, 0.65)):
        a = np.arctan2(p[..., 2] - z, p[..., 0] - x)
        e = ball(p, (x, y, z), (r * 1.15, r * 0.7, r * 1.15)) - 0.13 * np.cos(a * 5)
        d = e if d is None else np.minimum(d, e)
    return d


def crank_arm(p):
    c = np.array(CRANK, float)
    d = cone(p, c + v3(0, 0, -1.7), c + v3(0, 0, 1.7), 0.5, 0.5)
    ring = np.maximum(np.abs(np.hypot(p[..., 0] - c[0], p[..., 1] - c[1]) - 1.5) - 0.35, np.abs(p[..., 2] - 1.0) - 0.22)
    d = np.minimum(d, ring)
    d = np.minimum(d, cone(p, c + v3(0, 0, 1.7), c + v3(2.6, 0, 1.9), 0.42, 0.38))
    return np.minimum(d, cone(p, c + v3(0, 0, -1.7), c + v3(-2.6, 0, -1.9), 0.42, 0.38))


def pedal(n):
    c = np.array(J[n], float)
    return lambda p: box(p, c, (1.25, 0.32, 1.25), 0.24)


# ---------- pohon dan semak, berdiri di titik nol ----------
def crown(blobs, seed):
    rng = np.random.default_rng(seed)
    f = rng.uniform(0.32, 0.5, 6)

    def g(p):
        d = None
        for c, r in blobs:
            e = ball(p, c, r)
            d = e if d is None else smin(d, e, 2.2)
        n = np.sin(p[..., 0] * f[0] * 2.1 + 1) * np.sin(p[..., 1] * f[1] * 2.3 + 2) * np.sin(p[..., 2] * f[2] * 2.2)
        return d + 0.55 * n
    return g


TREE_A = [((0, 25, 0), (9.5, 9, 9.5)), ((-6.5, 20, 3), (6, 5.4, 6)), ((6.5, 21, -1), (6.4, 5.6, 6.4)), ((1, 32.5, 0), (6.4, 6, 6.4)), ((1.5, 19.5, 6), (5.5, 4.8, 5))]
TREE_B = [((0, 19, 0), (7, 6.4, 7)), ((0, 27, 0), (5.6, 6, 5.6)), ((0, 34, 0), (3.8, 5, 3.8))]
BUSH = [((0, 2.6, 0), (4.4, 3.6, 4)), ((4.2, 2, 0.6), (3.2, 2.7, 3)), ((-4, 1.9, -0.4), (3.2, 2.6, 3))]


def trunk(h, r, branch):
    def g(p):
        d = chain(p, [(0, -0.5, 0), (0.3, h * 0.45, 0), (0, h, 0)], [r * 1.35, r * 0.85, r * 0.7], 0.6)
        if branch:
            d = smin(d, cone(p, (0.2, h * 0.62, 0), (5, h + 2, -0.6), r * 0.55, r * 0.35), 0.6)
            d = smin(d, cone(p, (0.2, h * 0.55, 0), (-4.6, h + 1, 2), r * 0.55, r * 0.35), 0.6)
        return d
    return g


# ---------- rangka kulit ----------
def solid(bone):
    return lambda p: (np.full(len(p), B[bone]), np.full(len(p), B[bone]), np.zeros(len(p)))


def blend(a, b, joint, axis, width):
    """Beralih dari tulang a ke b di sekitar sendi, searah sumbu."""
    j, ax = np.array(J[joint], float), np.asarray(axis, float)
    ax = ax / np.linalg.norm(ax)
    return lambda p: (np.full(len(p), B[a]), np.full(len(p), B[b]), smooth(-width, width, (p - j) @ ax))


def leg_weights(s):
    def f(p):
        y = p[:, 1]
        low = y < 5.0
        a = np.where(low, B['shin' + s], B['leg' + s])
        b = np.where(low, B['foot' + s], B['shin' + s])
        w = np.where(low, smooth(3.6, 2.0, y), smooth(9.5, 6.5, y))
        return a, b, w
    return f


def arm_weights(s):
    j = {k: np.array(J[k + s]) for k in ('arm', 'fore', 'hand')}
    f1 = (j['hand'] - j['fore']) / np.linalg.norm(j['hand'] - j['fore'])
    u1 = (j['fore'] - j['arm']) / np.linalg.norm(j['fore'] - j['arm'])

    def f(p):
        t = (p - j['fore']) @ (f1 + u1) / 2
        far = (p - j['fore']) @ f1 > 2.4
        a = np.where(far, B['fore' + s], B['arm' + s])
        b = np.where(far, B['hand' + s], B['fore' + s])
        w = np.where(far, smooth(-0.8, 0.9, (p - j['hand']) @ f1), smooth(-1.5, 1.5, t))
        return a, b, w
    return f


def shirt_weights(p):
    return np.full(len(p), B['chest']), np.full(len(p), B['hips']), smooth(20.5, 13.6, p[:, 1]) * 0.9


def sleeve_weights(s):
    way = ARM_DIR * v3(1, 1, 1 if s == 'R' else -1)
    return lambda p: (np.full(len(p), B['chest']), np.full(len(p), B['arm' + s]), smooth(-1.4, 1.2, (p - np.array(J['arm' + s])) @ way))


# Bahan yang coraknya dilukis perender per piksel: baju, celana, rambut, daun.
MARK = {'shirt': 1.0, 'shorts': 0.8, 'hair': 0.6, 'leaf': 0.4}


def shorts_weights(p):
    y = p[:, 1]
    w = smooth(13.4, 10.4, y) * smooth(0.0, 1.5, np.abs(p[:, 2]))
    return np.full(len(p), B['hips']), np.where(p[:, 2] > 0, B['legR'], B['legL']), w * 0.96


def tuft_weights(p):
    return np.full(len(p), B['head']), np.full(len(p), B['tuft']), smooth(-1.5, -9.5, p[:, 0]) * 0.9


mirror = lambda f: (lambda p: f(side(p, -1)))
keep = lambda f, s: (lambda p: np.maximum(f(p * v3(1, 1, s)), -p[..., 2] * s))

GROUPS = {}
# Kerapatan kisi dan galat yang boleh hilang saat disederhanakan. Lebih kecil berarti lebih halus dan berkasnya lebih besar.
FINE = {'body': 0.74, 'free': 0.66, 'bike': 0.8, 'treeA': 0.72, 'treeB': 0.72, 'bush': 0.72}
ERROR = {'body': 0.013, 'free': 0.014, 'bike': 0.018, 'treeA': 0.04, 'treeB': 0.04, 'bush': 0.035}
ALL = {'body': [], 'bike': []}


def mesh(f, lo, hi, step, look=None):
    lo, hi = np.array(lo, float), np.array(hi, float)
    n = np.ceil((hi - lo) / step).astype(int) + 1
    grid = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * step for i in range(3)], indexing='ij'), -1)
    d = f(grid)
    v, t, _, _ = marching_cubes(d, 0, spacing=(step,) * 3)
    v = v + lo
    e = step * 0.05
    grad = lambda q: np.stack([(f(q + e * np.eye(3)[i]) - f(q - e * np.eye(3)[i])) / (2 * e) for i in range(3)], -1)
    for _ in range(2):
        g = grad(v)
        v = v - np.clip(f(v)[:, None] / np.maximum((g * g).sum(-1, keepdims=True), 0.25), -step * 0.4, step * 0.4) * g
    # Satukan titik yang nyaris berimpit supaya segitiga tipis hilang.
    key = np.round(v / (step * 0.42)).astype(int)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(-1)
    v = v[first]
    t = inv[t]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    e = step * 0.25
    g = grad(v)
    if look:
        # Di dekat sambungan, arah permukaannya diambil dari bentuk gabungan yang halus.
        near = smooth(1.3, 0.25, np.abs(look(v)))[:, None]
        h = np.stack([(look(v + 0.1 * np.eye(3)[i]) - look(v - 0.1 * np.eye(3)[i])) / 0.2 for i in range(3)], -1)
        same = smooth(-0.1, 0.5, (g * h).sum(-1))[:, None]
        g = g * (1 - near * same) + h * near * same
    n = g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-6)
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    face = np.cross(b - a, c - a)
    flip = (face * (n[t[:, 0]] + n[t[:, 1]] + n[t[:, 2]])).sum(-1) < 0
    t[flip] = t[flip][:, ::-1]
    return v, n, t


def simplify(v, n, a, t, limit):
    """Buang titik yang tidak mengubah bentuk (galat kuadrat), titik yang tersisa tidak digeser."""
    from scipy.sparse import coo_matrix
    p = [v[t[:, i]] for i in range(3)]
    f = np.cross(p[1] - p[0], p[2] - p[0])
    area = np.linalg.norm(f, axis=1)
    f = f / np.maximum(area, 1e-12)[:, None]
    plane = np.concatenate([f, -(f * p[0]).sum(-1, keepdims=True)], 1)
    q = np.zeros((len(v), 4, 4))
    w = np.zeros(len(v))
    for i in range(3):
        np.add.at(q, t[:, i], plane[:, :, None] * plane[:, None, :] * area[:, None, None])
        np.add.at(w, t[:, i], area)
    rng = np.random.default_rng(1)
    for _ in range(60):
        e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
        e = np.unique(np.concatenate([e, e[:, ::-1]]), axis=0)
        u, k = e[:, 0], e[:, 1]
        h = np.concatenate([v[k], np.ones((len(k), 1))], 1)
        cost = np.einsum('ei,eij,ej->e', h, q[u] + q[k], h) / np.maximum(w[u] + w[k], 1e-9)
        long = ((v[u] - v[k]) ** 2).sum(-1)
        cost = np.abs(cost) + long * (0.0022 * (1 - (n[u] * n[k]).sum(-1)) + 0.012 * ((a[u] - a[k]) ** 2).sum(-1)) + (long > 9) * 1e3
        m = coo_matrix((np.ones(len(u)), (u, k)), shape=(len(v),) * 2).tocsr()
        shared = np.asarray(m.multiply(m @ m)[u, k]).reshape(-1)
        cost = np.where(shared > 2.5, 1e6, cost) * (1 + 1e-6 * rng.random(len(cost)))
        # Segitiga di sekitar titik yang dibuang tidak boleh terbalik.
        corner = np.concatenate([np.stack([t[:, i], t[:, (i + 1) % 3], t[:, (i + 2) % 3]], 1) for i in range(3)])
        corner = corner[np.argsort(corner[:, 0], kind='stable')]
        begin = np.searchsorted(corner[:, 0], np.arange(len(v) + 1))
        ok = np.flatnonzero(cost < limit)
        if not len(ok):
            break
        num = begin[u[ok] + 1] - begin[u[ok]]
        who = np.repeat(ok, num)
        at = np.repeat(begin[u[ok]], num) + np.arange(num.sum()) - np.repeat(np.cumsum(num) - num, num)
        x, y = corner[at, 1], corner[at, 2]
        use = (x != k[who]) & (y != k[who])
        who, x, y = who[use], x[use], y[use]
        old = np.cross(v[x] - v[u[who]], v[y] - v[u[who]])
        new = np.cross(v[x] - v[k[who]], v[y] - v[k[who]])
        nl = np.linalg.norm(new, axis=1)
        edge = np.maximum(((v[x] - v[k[who]]) ** 2).sum(-1), ((v[y] - v[k[who]]) ** 2).sum(-1))
        bad = ((old * new).sum(-1) < 0.35 * np.linalg.norm(old, axis=1) * nl) | ((new * n[k[who]]).sum(-1) < 0.3 * nl) | (nl < 0.09 * edge)
        cost[np.unique(who[bad])] = 1e6
        best = np.full(len(v), 1e6)
        np.minimum.at(best, u, cost)
        ring = best.copy()
        np.minimum.at(ring, u, best[k])
        pick = np.flatnonzero((cost < limit) & (cost == best[u]) & (best[u] <= ring[u]))
        if len(pick) < max(4, len(v) * 0.002):
            break
        to = np.arange(len(v))
        to[u[pick]] = k[pick]
        np.add.at(q, k[pick], q[u[pick]])
        np.add.at(w, k[pick], w[u[pick]])
        t = to[t]
        t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    used, back = np.unique(t, return_inverse=True)
    return used, back.reshape(-1, 3)


def part(group, f, lo, hi, step, color, weights, gloss=0.25, soft=0.0, tint=None, both=False, shade=None, mark=0, look=None, least=0.25):
    for s in ((1, -1) if both else (1,)):
        v, n, t = mesh(f, lo, hi, step * FINE[group], look)
        c = np.repeat(np.asarray(color, float)[None], len(v), 0)
        if tint:
            c = tint(v, c)
        k = np.stack(weights('R')(v) if both else weights(v), -1)
        use, t = simplify(v, n, np.concatenate([c * 1.5, k[:, 2:]], 1), t, ERROR[group] ** 2)
        v, n, c = v[use], n[use], c[use]
        w = weights(('R', 'L')[s < 0]) if both else weights
        if s < 0:
            v, n = v * v3(1, 1, -1), n * v3(1, 1, -1)
            t = t[:, ::-1]
        a, b, k = w(v)
        GROUPS.setdefault(group, []).append(dict(v=v, n=n, t=t, c=c, a=a, b=b, w=k, gloss=gloss, soft=soft, mark=np.full(len(v), MARK.get(mark, 0)), least=least))
    if shade:
        ALL[shade].append(f if not both else (lambda p: np.minimum(f(p), f(side(p, -1)))))


def blush(v, c):
    for s in (1, -1):
        d = np.hypot((v[:, 2] * s - 5.0) / 1.9, (v[:, 1] - 32.3) / 1.25)
        k = (0.75 * smooth(1.25, 0.25, d) * (v[:, 0] > 2))[:, None]
        c = c * (1 - k) + BLUSH * k
    ear = (0.35 * smooth(8.0, 9.2, np.abs(v[:, 2])))[:, None]
    nose = (0.35 * smooth(1.0, 0.2, norm(v - v3(9.0, 33.3, 0))))[:, None]
    k = np.maximum(ear, nose)
    return c * (1 - k) + BLUSH * k


def knees(v, c):
    k = (0.22 * smooth(1.6, 0.3, np.abs(v[:, 1] - 7.9)) * smooth(0.6, 1.8, v[:, 0]))[:, None]
    return c * (1 - k) + BLUSH * k


def leaves(v, c):
    lo, hi = v[:, 1].min(), v[:, 1].max()
    k = smooth(lo, hi, v[:, 1])[:, None]
    return LEAF * 0.86 * (1 - k) + LEAF2 * k


def build():
    foot = lambda s: solid('foot' + s)
    P = part
    P('body', skin_head, (-8.6, 24, -10), (9.8, 44.2, 10), 0.62, SKIN, lambda p: (np.full(len(p), B['chest']), np.full(len(p), B['head']), smooth(24.8, 27.6, p[:, 1])), 0.22, 1, blush, shade='body')
    P('body', decal(lambda z, y: np.minimum(oval(3.05, 34.75, 1.22, 1.72)(z, y), oval(-3.05, 34.75, 1.22, 1.72)(z, y)), 0.3), (4, 32.6, -5), (10, 36.9, 5), 0.24, EYE, solid('eyes'), 1)
    P('body', decal(lambda z, y: np.minimum(oval(3.05, 34.0, 0.78, 0.78)(z, y), oval(-3.05, 34.0, 0.78, 0.78)(z, y)), 0.36), (4, 32.8, -4.4), (10, 35.2, 4.4), 0.24, IRIS, solid('eyes'), 1)
    P('body', decal(lambda z, y: np.minimum.reduce([oval(3.42, 35.5, 0.46, 0.52)(z, y), oval(-2.68, 35.5, 0.46, 0.52)(z, y), oval(2.62, 34.05, 0.2, 0.22)(z, y), oval(-3.48, 34.05, 0.2, 0.22)(z, y)]), 0.44, 0.08), (4, 33.6, -4.2), (10.2, 36.3, 4.2), 0.15, WHITE, solid('eyes'), 1)
    P('body', decal(lambda z, y: np.minimum(brow(1)(z, y), brow(-1)(z, y)), 0.2), (3, 36.6, -5.4), (9.6, 39, 5.4), 0.2, HAIR, solid('head'))
    P('body', decal(smile, 0.1, 0.1), (5, 30, -2.4), (10, 32.9, 2.4), 0.18, LIP, solid('mouth'), 0.5)
    P('body', decal(lambda z, y: np.maximum(smile(z, y) + 0.17, 31.38 + 0.10 * z * z - y), 0.17, 0.06), (5, 31.2, -2), (10, 32.9, 2), 0.15, TEETH, solid('mouth'), 0.6)
    P('body', decal(lambda z, y: np.maximum(smile(z, y) + 0.2, np.hypot(z / 1.25, (y - 30.55) / 0.72) * 0.72 - 0.72), 0.17, 0.06), (5, 30, -1.6), (10, 31.6, 1.6), 0.15, TONGUE, solid('mouth'), 0.5)
    P('body', hair_cap, (-10.4, 30, -10), (9.6, 45, 10), 0.55, HAIR, solid('head'), 0.4, shade='body', mark='hair')
    P('body', shirt_torso, (-5.4, 12, -6.4), (5.4, 27, 6.4), 0.42, SHIRT, shirt_weights, 0.12, shade='body', mark='shirt', look=shirt_outer)
    P('body', shirt_sleeve, (-3.2, 17.6, 0.6), (3.2, 27, 9.2), 0.36, SHIRT, sleeve_weights, 0.12, both=True, shade='body', mark='shirt', look=shirt_outer, least=0.6)
    P('body', trims, (-5.6, 12.2, -6.4), (5.6, 27, 6.4), 0.3, TRIM, shirt_weights, 0.12)
    P('body', cuff, (-3.4, 17.4, 1.4), (3.2, 24, 9.4), 0.27, TRIM, sleeve_weights, 0.12, both=True, least=0.6)
    P('body', shorts, (-4.6, 8.8, -6.2), (4.6, 16.8, 6.2), 0.42, NAVY, shorts_weights, 0.14, shade='body', mark='shorts')
    P('body', leg_skin, (-3, 1.6, 0), (3, 15, 5.4), 0.46, SKIN, leg_weights, 0.2, 1, knees, True, 'body')
    P('body', sock, (-2.4, 1.6, 0.4), (2.2, 5.8, 5), 0.34, TRIM, lambda s: (lambda p: (np.full(len(p), B['shin' + s]), np.full(len(p), B['foot' + s]), smooth(4.4, 2.6, p[:, 1]))), 0.1, both=True)
    P('body', shoe_upper, (-3.6, 0.4, 0.6), (6, 4.4, 5), 0.32, CORAL, foot, 0.4, both=True, shade='body')
    P('body', sole, (-4, -0.3, 0.4), (6.4, 2.6, 5), 0.32, CREAM, foot, 0.3, both=True, shade='body')
    P('body', laces, (0.4, 1.8, 1.2), (3.6, 3.6, 4.2), 0.18, TRIM, foot, 0.2, both=True)
    P('body', heel_tab, (-3.6, 1.4, 0.8), (-1.6, 3.6, 4.6), 0.24, MINT, foot, 0.3, both=True)
    P('body', arm_skin, (-2.4, 11, 2.6), (3, 26, 10.8), 0.36, SKIN, arm_weights, 0.2, 1, None, True, 'body')
    P('body', watch, (-2, 13, 6), (2.6, 17.6, 10), 0.2, MINT, solid('foreR'), 0.4)
    P('body', watch_face, (-2, 13, 6), (2.6, 17.6, 11), 0.2, NAVY, solid('foreR'), 1)
    P('free', hair_tufts, (-13, 32, -10.2), (11.4, 49, 10.2), 0.5, HAIR, tuft_weights, 0.42, shade='body', mark='hair')
    P('free', headband, (-9.8, 36, -10), (9.9, 42, 10), 0.34, MINT, solid('head'), 0.15)
    P('bike', helmet, (-11, 36, -10), (10, 47, 10), 0.32, MINT, solid('head'), 0.7, shade='bike')
    P('bike', strap, (0, 26.6, -9.4), (4, 39.4, 9.4), 0.2, NAVY, solid('head'), 0.1)
    for n in ('rear', 'front'):
        c = J[n]
        lo, hi = (c[0] - 7, -0.4, -1.4), (c[0] + 7, 13.2, 1.4)
        P('bike', wheel_tire(c), lo, hi, 0.46, TIRE, solid(n), 0.15, shade='bike')
        P('bike', wheel_rim(c), lo, hi, 0.24, CREAM, solid(n), 0.5)
        P('bike', spokes(c), lo, hi, 0.2, STEEL, solid(n), 0.6)
    P('bike', frame, (-11.6, 5, -2.4), (11.6, 19, 2.4), 0.32, CORAL, solid('frame'), 0.75, shade='bike')
    P('bike', fender, (-18, 4, -1.5), (18, 14, 1.5), 0.26, CORAL, solid('frame'), 0.75)
    P('bike', metal, (-6, 12, -6), (8, 22, 6), 0.26, STEEL, solid('frame'), 0.9)
    P('bike', grips, (3, 20, -6.6), (6.4, 22, 6.6), 0.26, TRUNK, solid('frame'), 0.2)
    P('bike', saddle, (-8.4, 15.2, -2.6), (-0.8, 17.8, 2.6), 0.3, TRUNK, solid('frame'), 0.35)
    P('bike', basket, (7.6, 15.6, -3.4), (13.4, 20.4, 3.4), 0.26, hexa('#c98f55'), solid('frame'), 0.1)
    P('bike', flower, (8, 19.2, -3), (13, 22.2, 2.6), 0.24, hexa('#ffd75e'), solid('frame'), 0.1)
    P('bike', crank_arm, (-4, 3.8, -2.6), (2.8, 9, 2.6), 0.24, STEEL, solid('crank'), 0.8)
    for n in ('pedalR', 'pedalL'):
        c = J[n]
        P('bike', pedal(n), (c[0] - 1.6, 5.7, c[2] - 1.6), (c[0] + 1.6, 7.1, c[2] + 1.6), 0.3, NAVY, solid(n), 0.3)
    st = solid('none')
    P('treeA', crown(TREE_A, 1), (-15, 11, -12), (15, 41, 13), 1.35, LEAF, st, 0.08, 0.6, leaves, mark='leaf')
    P('treeA', trunk(20, 1.7, True), (-7, -1, -4), (7, 24, 5), 0.75, TRUNK, st, 0.05)
    P('treeB', crown(TREE_B, 5), (-10, 10, -10), (10, 42, 10), 1.25, LEAF, st, 0.08, 0.6, leaves, mark='leaf')
    P('treeB', trunk(15, 1.3, False), (-3, -1, -3), (3, 17, 3), 0.7, TRUNK, st, 0.05)
    P('bush', crown(BUSH, 9), (-9, -0.6, -6), (9, 8, 6), 0.95, LEAF, st, 0.08, 0.6, leaves, mark='leaf')


def occlusion(v, n, fields):
    if not fields:
        return np.ones(len(v))
    dark = np.zeros(len(v))
    for i, h in enumerate((0.35, 0.8, 1.6, 2.8)):
        q = v + n * h
        d = np.min([f(q) for f in fields], 0)
        dark += np.maximum(h - np.maximum(d, 0), 0) / h * (0.34, 0.27, 0.2, 0.15)[i]
    return np.clip(1 - dark * 1.05, 0.25, 1)


def spatial_order(v, t):
    """Urutan segitiga dan titik yang berdekatan, supaya berkas mudah dimampatkan."""
    c = v[t].mean(1)
    order = np.lexsort((c[:, 0], np.round(c[:, 2] / 1.2), np.round(c[:, 1] / 1.2)))
    t = t[order]
    seen, first = np.unique(t.reshape(-1), return_index=True)
    rank = seen[np.argsort(first)]
    back = np.zeros(len(v), int)
    back[rank] = np.arange(len(rank))
    return rank, back[t]


def save():
    verts, index, ranges, base = [], [], {}, 0
    for g, parts in GROUPS.items():
        fields = ALL['body'] if g in ('body', 'free') else []
        start = sum(len(i) for i in index)
        for q in parts:
            rank, t = spatial_order(q['v'], q['t'])
            v, n = q['v'][rank], q['n'][rank]
            ao = np.maximum(occlusion(v, n, fields), q['least']) if fields else (0.72 + 0.28 * smooth(v[:, 1].min(), v[:, 1].max(), v[:, 1]) if g[0] in 'tb' and g != 'bike' else np.ones(len(v)))
            row = np.zeros(len(v), dtype=[('p', '<i2', 3), ('j', 'u1', 2), ('n', 'i1', 4), ('c', 'u1', 4), ('k', 'u1', 4)])
            row['p'] = np.round(v * 256) * 2
            row['j'][:, 0], row['j'][:, 1] = q['a'][rank], q['b'][rank]
            row['n'][:, :3] = np.round(n * 127)
            row['c'][:, :3] = np.round(np.clip(q['c'][rank], 0, 1) * 255)
            row['c'][:, 3] = np.round(ao * 127) * 2
            row['k'][:, 0] = np.round(q['w'][rank] * 51) * 5
            row['k'][:, 1], row['k'][:, 2] = round(q['gloss'] * 255), round(q['soft'] * 255)
            row['k'][:, 3] = np.round(q['mark'][rank] * 51) * 5
            verts.append(row)
            index.append((t + base).reshape(-1))
            base += len(v)
        ranges[g] = [int(start), int(sum(len(i) for i in index) - start)]
    for g in GROUPS:
        print(g, [len(q['v']) for q in GROUPS[g]])
    v, i = np.concatenate(verts), np.concatenate(index)
    assert len(v) < 65536, len(v)
    # Disimpan per kolom dan sebagai selisih, supaya gzip bekerja lebih baik.
    raw = v.view('u1').reshape(len(v), 20)
    delta = np.diff(raw.astype('i2'), axis=0, prepend=np.zeros((1, 20), 'i2')).astype('u1')
    wide = v['p'].astype('i4')
    dp = np.diff(wide, axis=0, prepend=np.zeros((1, 3), 'i4')).astype('<i2')
    di = np.diff(i.astype('i4'), prepend=0).astype('<i2')
    head = json.dumps(dict(verts=len(v), index=len(i), ranges=ranges, bones=BONES, joints=[J[b] for b in BONES])).encode()
    head += b' ' * (-(len(head) + 4) % 4)
    body = np.uint32(len(head)).tobytes() + head + np.ascontiguousarray(dp.T).tobytes() + np.ascontiguousarray(delta[:, 6:].T).tobytes()
    body += b'\0' * (len(body) % 2) + di.tobytes()
    OUT.write_bytes(gzip.compress(body, 9, mtime=0))
    print('titik', len(v), 'segitiga', len(i) // 3, 'KB', round(OUT.stat().st_size / 1024), {k: r[1] // 3 for k, r in ranges.items()})


if __name__ == '__main__':
    build()
    save()
