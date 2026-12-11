"""Furniture and fit-out pieces for the unit interiors, in three.js space
(x, y up, z), metres. Each function builds its parts under a new empty so the
piece can be placed and turned as one; rot is a turn about +y (radians), and
with rot = 0 a seat faces -z (its back on the +z side)."""

import math

from common import box, cyl, empty, sphere


def group(name, pos, parent, rot=0.0):
    g = empty(name, pos, parent)
    g.rotation_euler = (0, 0, rot)
    return g


def sofa(name, pos, parent, m_fabric, m_leg=None, w=2.2, d=0.95, rot=0.0, seat_h=0.42, back_h=0.42, arms=True):
    g = group(name, pos, parent, rot)
    box(name + "_Seat", (w, seat_h, d), (0, seat_h / 2, 0), m_fabric, g, bevel=0.06)
    box(name + "_Back", (w, back_h, 0.24), (0, seat_h + back_h / 2, d / 2 - 0.12), m_fabric, g, bevel=0.07)
    if arms:
        for s in (-1, 1):
            box(f"{name}_Arm{s}", (0.2, seat_h + 0.2, d), (s * (w / 2 - 0.1), (seat_h + 0.2) / 2, 0), m_fabric, g, bevel=0.06)
    n = max(1, round(w / 0.75))
    for i in range(n):
        x = -w / 2 + (i + 0.5) * w / n
        box(f"{name}_Cushion{i}", (w / n - 0.06, 0.4, 0.14), (x, seat_h + 0.2, d / 2 - 0.3), m_fabric, g, bevel=0.06)
    return g


def l_sofa(name, pos, parent, m_fabric, w=2.8, chaise=1.7, d=0.95, rot=0.0):
    g = group(name, pos, parent, rot)
    sofa(name + "_Main", (0, 0, 0), g, m_fabric, w=w, d=d)
    # chaise returning towards -z on the -x end
    box(name + "_Chaise", (d, 0.42, chaise), (-w / 2 + d / 2, 0.21, -d / 2 - chaise / 2 + 0.05), m_fabric, g, bevel=0.06)
    return g


def armchair(name, pos, parent, m_fabric, m_leg=None, rot=0.0, w=0.8):
    g = group(name, pos, parent, rot)
    box(name + "_Seat", (w, 0.4, 0.75), (0, 0.32, 0), m_fabric, g, bevel=0.08)
    box(name + "_Back", (w, 0.5, 0.18), (0, 0.72, 0.3), m_fabric, g, bevel=0.08)
    for s in (-1, 1):
        box(f"{name}_Arm{s}", (0.14, 0.32, 0.7), (s * (w / 2 - 0.07), 0.6, 0.02), m_fabric, g, bevel=0.06)
    if m_leg:
        for i, (x, z) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
            cyl(f"{name}_Leg{i}", 0.02, 0.14, (x * (w / 2 - 0.08), 0.07, z * 0.3), m_leg, g, segs=6)
    return g


def dining_chair(name, pos, parent, m_seat, m_leg, rot=0.0):
    g = group(name, pos, parent, rot)
    box(name + "_Seat", (0.46, 0.08, 0.46), (0, 0.47, 0), m_seat, g, bevel=0.03)
    box(name + "_Back", (0.44, 0.42, 0.07), (0, 0.72, 0.21), m_seat, g, bevel=0.03)
    for i, (x, z) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
        cyl(f"{name}_Leg{i}", 0.018, 0.45, (x * 0.19, 0.225, z * 0.19), m_leg, g, segs=6)
    return g


def table(name, pos, parent, m_top, m_leg, w=1.6, d=0.9, h=0.75, rot=0.0, legs="four", top=0.05):
    g = group(name, pos, parent, rot)
    box(name + "_Top", (w, top, d), (0, h - top / 2, 0), m_top, g, bevel=0.01)
    if legs == "four":
        for i, (x, z) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
            box(f"{name}_Leg{i}", (0.05, h - top, 0.05), (x * (w / 2 - 0.08), (h - top) / 2, z * (d / 2 - 0.08)), m_leg, g)
    elif legs == "frame":  # sled legs at the two ends (A1 dining)
        for s in (-1, 1):
            box(f"{name}_Frame{s}", (0.06, h - top, d - 0.15), (s * (w / 2 - 0.25), (h - top) / 2, 0), m_leg, g)
    return g


def round_table(name, pos, parent, m_top, m_leg, r=0.5, h=0.45, top=0.04):
    g = group(name, pos, parent)
    cyl(name + "_Top", r, top, (0, h - top / 2, 0), m_top, g, segs=32)
    cyl(name + "_Stem", 0.05, h - top, (0, (h - top) / 2, 0), m_leg, g, segs=10)
    cyl(name + "_Foot", r * 0.5, 0.03, (0, 0.015, 0), m_leg, g, segs=24)
    return g


def bed(name, pos, parent, m_linen, m_throw, m_head, w=1.8, l=2.1, rot=0.0, head_h=1.2, pillows="#ffffff"):
    """Headboard on the +z side; the bed extends towards -z."""
    g = group(name, pos, parent, rot)
    box(name + "_Base", (w, 0.32, l), (0, 0.16, 0), m_head, g, bevel=0.02)
    box(name + "_Mattress", (w - 0.04, 0.26, l - 0.06), (0, 0.45, -0.02), m_linen, g, bevel=0.06)
    box(name + "_Throw", (w + 0.02, 0.27, 0.55), (0, 0.46, -l / 2 + 0.45), m_throw, g, bevel=0.04)
    box(name + "_Headboard", (w + 0.5, head_h, 0.1), (0, head_h / 2, l / 2 + 0.05), m_head, g, bevel=0.03)
    for i, x in enumerate((-w / 4, w / 4)):
        box(f"{name}_Pillow{i}", (w / 2 - 0.12, 0.16, 0.45), (x, 0.66, l / 2 - 0.35), m_linen, g, bevel=0.07)
    return g


def nightstand(name, pos, parent, m_body, round_=True):
    g = group(name, pos, parent)
    if round_:
        cyl(name + "_Body", 0.24, 0.55, (0, 0.275, 0), m_body, g, segs=24)
    else:
        box(name + "_Body", (0.5, 0.55, 0.42), (0, 0.275, 0), m_body, g, bevel=0.02)
    return g


def floor_lamp_arc(name, pos, parent, m_metal, m_shade, rot=0.0, reach=1.4):
    g = group(name, pos, parent, rot)
    cyl(name + "_Base", 0.18, 0.05, (0, 0.025, 0), m_metal, g, segs=20)
    cyl(name + "_Pole", 0.02, 1.9, (0, 0.95, 0), m_metal, g, segs=8)
    box(name + "_Arm", (reach, 0.03, 0.03), (-reach / 2, 1.95, 0), m_metal, g)
    sphere(name + "_Shade", 0.24, (-reach, 1.82, 0), m_shade, g, scale=(1, 0.55, 1), segs=32)
    return g


def pendant(name, pos, parent, m_cord, m_globe, drop=0.9, r=0.16):
    x, y, z = pos  # pos = ceiling point
    g = group(name, pos, parent)
    cyl(name + "_Cord", 0.005, drop, (0, -drop / 2, 0), m_cord, g, segs=4)
    sphere(name + "_Globe", r, (0, -drop - r * 0.8, 0), m_globe, g, segs=32)
    return g


def plant(name, pos, parent, m_pot, m_leaf, h=1.4, pot=0.25):
    g = group(name, pos, parent)
    cyl(name + "_Pot", pot, pot * 1.6, (0, pot * 0.8, 0), m_pot, g, segs=16, radius2=pot * 0.8)
    for i in range(7):
        a = i * 2.4
        rr = 0.12 + 0.05 * (i % 3)
        sphere(f"{name}_Leaf{i}", 0.22, (math.cos(a) * rr, pot * 1.6 + h * (0.35 + 0.09 * i), math.sin(a) * rr), m_leaf, g, scale=(0.6, 1.4, 0.35), segs=8)
    return g


def rug(name, pos, parent, m, w, d, rot=0.0):
    g = group(name, pos, parent, rot)
    box(name + "_Rug", (w, 0.015, d), (0, 0.008, 0), m, g)
    return g


def tv(name, pos, parent, m_screen, m_frame, w=1.5, rot=0.0):
    """Screen facing -z."""
    g = group(name, pos, parent, rot)
    box(name + "_Frame", (w, w * 0.57, 0.04), (0, 0, 0), m_frame, g)
    box(name + "_Screen", (w - 0.03, w * 0.57 - 0.03, 0.005), (0, 0, -0.022), m_screen, g)
    return g


def stool(name, pos, parent, m_seat, m_leg, h=0.45, r=0.2):
    g = group(name, pos, parent)
    cyl(name + "_Seat", r, 0.08, (0, h, 0), m_seat, g, segs=20)
    cyl(name + "_Stem", 0.03, h, (0, h / 2, 0), m_leg, g, segs=8)
    return g
