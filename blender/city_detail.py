"""The city round the tower in full geometry, for path-traced renders (Cycles only).

city_osm.build() gives every building as a plain extruded block. build() here
replaces the blocks near the tower with real facades: each wall is filled, bay by
bay and floor by floor, with modelled pieces (recessed windows, balconies with
railings, curtain wall, shopfronts with awnings), roofs get parapets, tanks, stair
heads and air-conditioning, small houses get pitched tile roofs, and the streets get
pavements, markings, cars, lamps and leafy trees. Everything is instanced, so the
whole thing fits on the graphics card.

Blender axes throughout (x east, y north = -z of the site data, z up), in the
space of the "City" empty that city_osm.build() returns.
"""

import json
import math
import os
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import city_osm as C

BAY, STOREY = 3.2, 3.4


# ---------------------------------------------------------------- materials

def _mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree.nodes.new, m.node_tree.links.new


def _attr(N, name, kind="INSTANCER"):
    a = N("ShaderNodeAttribute")
    a.attribute_type, a.attribute_name = kind, name
    return a


def _math(N, L, op, *vals):
    m = N("ShaderNodeMath")
    m.operation = op
    for i, v in enumerate(vals):
        if isinstance(v, (int, float)):
            m.inputs[i].default_value = v
        else:
            L(v, m.inputs[i])
    return m.outputs[0]


def _noise(N, L, scale, stretch=(1, 1, 1), detail=6.0):
    geo = N("ShaderNodeNewGeometry")
    v = N("ShaderNodeVectorMath")
    v.operation = "MULTIPLY"
    v.inputs[1].default_value = stretch
    L(geo.outputs["Position"], v.inputs[0])
    n = N("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
    L(v.outputs[0], n.inputs["Vector"])
    return n.outputs["Fac"]


def _range(N, L, v, a, b, c, d):
    r = N("ShaderNodeMapRange")
    L(v, r.inputs["Value"])
    for k, x in zip(("From Min", "From Max", "To Min", "To Max"), (a, b, c, d)):
        r.inputs[k].default_value = x
    return r.outputs["Result"]


def _scale(N, L, col, k):
    s = N("ShaderNodeVectorMath")
    s.operation = "SCALE"
    L(col, s.inputs[0])
    L(k, s.inputs["Scale"])
    return s.outputs[0]


def _finish(N, L, bsdf):
    L(bsdf.outputs[0], N("ShaderNodeOutputMaterial").inputs["Surface"])


def paint(name, attr="INSTANCER"):
    """Painted render in the building's own colour, streaked by years of rain."""
    m, N, L = _mat(name)
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Roughness"].default_value = 0.85
    streak = _range(N, L, _noise(N, L, 0.9, (1, 1, 0.07)), 0.4, 0.75, 1.0, 0.66)
    patch = _range(N, L, _noise(N, L, 0.12), 0.3, 0.7, 0.88, 1.06)
    L(_scale(N, L, _attr(N, "col", attr).outputs["Vector"], _math(N, L, "MULTIPLY", streak, patch)), b.inputs["Base Color"])
    _finish(N, L, b)
    return m


def plain(name, colour, rough=0.7, metal=0.0, grime=0.25, scale=0.6):
    m, N, L = _mat(name)
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Roughness"].default_value, b.inputs["Metallic"].default_value = rough, metal
    rgb = N("ShaderNodeRGB")
    rgb.outputs[0].default_value = C.hexc(colour)
    L(_scale(N, L, rgb.outputs[0], _range(N, L, _noise(N, L, scale), 0.3, 0.7, 1.0 - grime, 1.0 + grime * 0.4)), b.inputs["Base Color"])
    _finish(N, L, b)
    return m


def glass(name, tint, mirror=0.0):
    """Window glass: reflects the sky at a glance, shows the room straight on."""
    m, N, L = _mat(name)
    lw = N("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.25
    k = _math(N, L, "MINIMUM", _math(N, L, "ADD", _math(N, L, "MULTIPLY", lw.outputs["Fresnel"], 1.3), 0.06 + mirror), 1.0)
    t, g = N("ShaderNodeBsdfTransparent"), N("ShaderNodeBsdfGlossy")
    t.inputs["Color"].default_value = C.hexc(tint)
    g.inputs["Roughness"].default_value = 0.015
    g.inputs["Color"].default_value = (0.9, 0.95, 1.0, 1)
    # no two panes are set quite flat
    geo, rnd = N("ShaderNodeNewGeometry"), _attr(N, "rnd")
    wn = N("ShaderNodeTexWhiteNoise")
    wn.noise_dimensions = "1D"
    L(rnd.outputs["Fac"], wn.inputs["W"])
    s = N("ShaderNodeVectorMath")
    s.operation = "MULTIPLY_ADD"
    L(wn.outputs["Color"], s.inputs[0])
    s.inputs[1].default_value, s.inputs[2].default_value = (0.05,) * 3, (-0.025,) * 3
    add = N("ShaderNodeVectorMath")
    L(geo.outputs["Normal"], add.inputs[0])
    L(s.outputs[0], add.inputs[1])
    L(add.outputs[0], g.inputs["Normal"])
    mix = N("ShaderNodeMixShader")
    L(k, mix.inputs[0])
    L(t.outputs[0], mix.inputs[1])
    L(g.outputs[0], mix.inputs[2])
    _finish(N, L, mix)
    return m


def room(name, share, strength):
    """The room behind the glass: a share of them have the lights on."""
    m, N, L = _mat(name)
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Roughness"].default_value = 0.9
    rnd = _attr(N, "rnd").outputs["Fac"]
    wn = N("ShaderNodeTexWhiteNoise")
    wn.noise_dimensions = "1D"
    L(rnd, wn.inputs["W"])
    ramp = N("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = C.hexc("#8d857a"), C.hexc("#d8cfc0")
    L(wn.outputs["Value"], ramp.inputs["Fac"])
    L(ramp.outputs["Color"], b.inputs["Base Color"])
    on = _math(N, L, "LESS_THAN", rnd, share)
    tone = N("ShaderNodeValToRGB")
    tone.color_ramp.interpolation = "CONSTANT"
    tone.color_ramp.elements[0].color, tone.color_ramp.elements[1].color = C.hexc("#ffb566"), C.hexc("#ffe9cf")
    tone.color_ramp.elements[1].position = 0.65
    L(wn.outputs["Value"], tone.inputs["Fac"])
    L(tone.outputs["Color"], b.inputs["Emission Color"])
    L(_math(N, L, "MULTIPLY", on, _range(N, L, wn.outputs["Value"], 0, 1, strength * 0.3, strength)), b.inputs["Emission Strength"])
    _finish(N, L, b)
    return m


def leaves(name, dark, light):
    m, N, L = _mat(name)
    info = _attr(N, "rnd").outputs["Fac"]
    ramp = N("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = C.hexc(dark), C.hexc(light)
    geo = N("ShaderNodeNewGeometry")
    mixk = _math(N, L, "ADD", _math(N, L, "MULTIPLY", info, 0.6), _math(N, L, "MULTIPLY", geo.outputs["Random Per Island"], 0.4))
    L(mixk, ramp.inputs["Fac"])
    d, t = N("ShaderNodeBsdfPrincipled"), N("ShaderNodeBsdfTranslucent")
    d.inputs["Roughness"].default_value = 0.5
    L(ramp.outputs["Color"], d.inputs["Base Color"])
    L(ramp.outputs["Color"], t.inputs["Color"])
    mix = N("ShaderNodeMixShader")
    mix.inputs[0].default_value = 0.35
    L(d.outputs[0], mix.inputs[1])
    L(t.outputs[0], mix.inputs[2])
    _finish(N, L, mix)
    return m


def emit(name, colour, k):
    m, N, L = _mat(name)
    e = N("ShaderNodeEmission")
    e.inputs[0].default_value, e.inputs[1].default_value = C.hexc(colour), k
    _finish(N, L, e)
    return m


def bare_mat():
    """Reclaimed land by the strait: sand and laterite, half grown over with grass."""
    m, N, L = _mat("BareGround")
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Roughness"].default_value = 0.95
    ramp = N("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position, cr.elements[0].color = 0.36, C.hexc("#4f6630")
    cr.elements[1].position, cr.elements[1].color = 0.66, C.hexc("#a58a64")
    cr.elements.new(0.46).color = C.hexc("#6d7440")
    cr.elements.new(0.52).color = C.hexc("#8f7c55")
    L(_noise(N, L, 0.012, detail=11.0), ramp.inputs["Fac"])
    L(_scale(N, L, ramp.outputs["Color"], _range(N, L, _noise(N, L, 0.25, detail=10.0), 0.3, 0.7, 0.7, 1.15)), b.inputs["Base Color"])
    _finish(N, L, b)
    return m


def ground_mat():
    """Town ground: worn concrete and tar yards, lawns and bare earth between them."""
    m, N, L = _mat("TownGround")
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Roughness"].default_value = 0.95
    ramp = N("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    stops = [(0.0, "#3b5224"), (0.42, "#4c6130"), (0.47, "#7d7358"), (0.52, "#8f8b82"), (0.62, "#77756f"), (1.0, "#55544f")]
    cr.elements[0].position, cr.elements[0].color = stops[0][0], C.hexc(stops[0][1])
    cr.elements[1].position, cr.elements[1].color = stops[-1][0], C.hexc(stops[-1][1])
    for p, c in stops[1:-1]:
        cr.elements.new(p).color = C.hexc(c)
    L(_noise(N, L, 0.022, detail=9.0), ramp.inputs["Fac"])
    L(_scale(N, L, ramp.outputs["Color"], _range(N, L, _noise(N, L, 0.7, detail=8.0), 0.3, 0.7, 0.72, 1.15)), b.inputs["Base Color"])
    _finish(N, L, b)
    return m


# ---------------------------------------------------------------- pieces

class Piece:
    """One mesh of boxes and quads in several materials."""

    def __init__(self, name, coll):
        self.name, self.coll, self.v, self.f, self.mi, self.mats = name, coll, [], [], [], []

    def _m(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def quad(self, pts, mat):
        i = len(self.v)
        self.v += pts
        self.f.append(tuple(range(i, i + len(pts))))
        self.mi.append(self._m(mat))

    def box(self, a, b, mat):
        (x0, y0, z0), (x1, y1, z1) = a, b
        p = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        for q in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)):
            self.quad([p[k] for k in q], mat)

    def cyl(self, x, y, z0, z1, r0, r1, mat, n=10):
        ring = lambda z, r: [(x + r * math.cos(2 * math.pi * k / n), y + r * math.sin(2 * math.pi * k / n), z) for k in range(n)]
        a, b = ring(z0, r0), ring(z1, r1)
        for k in range(n):
            j = (k + 1) % n
            self.quad([a[k], a[j], b[j], b[k]], mat)
        self.quad(b, mat)

    def done(self):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.v, [], self.f)
        for m in self.mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.mi)
        me.update()
        o = bpy.data.objects.new(self.name, me)
        self.coll.objects.link(o)
        return o


def _opening(p, M, x0, x1, z0, z1, depth, wall="paint", pane="glass", mullions=1, transom=None, deep=1.6, curtain=0.0):
    """A wall panel (BAY x STOREY, outside = -y) with one glazed opening: reveal, frame, pane, lit room."""
    w, h, W = BAY, STOREY, M[wall]
    p.quad([(0, 0, 0), (x0, 0, 0), (x0, 0, h), (0, 0, h)], W)
    p.quad([(x1, 0, 0), (w, 0, 0), (w, 0, h), (x1, 0, h)], W)
    p.quad([(x0, 0, 0), (x1, 0, 0), (x1, 0, z0), (x0, 0, z0)], W)
    p.quad([(x0, 0, z1), (x1, 0, z1), (x1, 0, h), (x0, 0, h)], W)
    d = depth
    p.quad([(x0, 0, z0), (x1, 0, z0), (x1, d, z0), (x0, d, z0)], W)
    p.quad([(x0, d, z1), (x1, d, z1), (x1, 0, z1), (x0, 0, z1)], W)
    p.quad([(x0, 0, z0), (x0, d, z0), (x0, d, z1), (x0, 0, z1)], W)
    p.quad([(x1, d, z0), (x1, 0, z0), (x1, 0, z1), (x1, d, z1)], W)
    p.quad([(x0, d, z0), (x1, d, z0), (x1, d, z1), (x0, d, z1)], M[pane])
    F, t = M["frame"], 0.05
    for a, b in (((x0, z0), (x1, z0 + t)), ((x0, z1 - t), (x1, z1)), ((x0, z0), (x0 + t, z1)), ((x1 - t, z0), (x1, z1))):
        p.box((a[0], d - 0.05, a[1]), (b[0], d, b[1]), F)
    for k in range(1, mullions + 1):
        x = x0 + (x1 - x0) * k / (mullions + 1)
        p.box((x - t / 2, d - 0.05, z0), (x + t / 2, d, z1), F)
    if transom:
        p.box((x0, d - 0.05, transom), (x1, d, transom + t), F)
    e, R = d + deep, M["room"]
    p.quad([(x0, e, z0), (x1, e, z0), (x1, e, z1), (x0, e, z1)], R)
    p.quad([(x0, d, z0), (x1, d, z0), (x1, e, z0), (x0, e, z0)], M["floor"])
    p.quad([(x0, e, z1), (x1, e, z1), (x1, d, z1), (x0, d, z1)], R)
    p.quad([(x0, d, z0), (x0, e, z0), (x0, e, z1), (x0, d, z1)], R)
    p.quad([(x1, e, z0), (x1, d, z0), (x1, d, z1), (x1, e, z1)], R)
    if curtain:
        c = d + 0.12
        wd = (x1 - x0) * curtain / 2
        for a, b in ((x0, x0 + wd), (x1 - wd, x1)):
            n = max(3, int((b - a) / 0.12))
            for k in range(n):
                xa, xb = a + (b - a) * k / n, a + (b - a) * (k + 1) / n
                p.quad([(xa, c + 0.05 * (k % 2), z0), (xb, c + 0.05 * ((k + 1) % 2), z0), (xb, c + 0.05 * ((k + 1) % 2), z1), (xa, c + 0.05 * (k % 2), z1)], M["curtain"])


def _ac(p, M, x, z, y=0.0):
    p.box((x, y - 0.42, z), (x + 0.85, y - 0.08, z + 0.62), M["ac"])
    p.box((x + 0.08, y - 0.43, z + 0.06), (x + 0.62, y - 0.42, z + 0.56), M["dark"])


def wall_pieces(coll, M):
    """name -> index of the facade pieces."""
    idx = {}

    def piece(name):
        idx[name] = len(idx)
        return Piece(f"w{idx[name]:02d}_{name}", coll)

    # plain punched windows, with and without an air-conditioner under them
    for k, cur in (("", 0.0), ("_c", 0.6), ("_c2", 0.95)):
        p = piece("punched" + k)
        _opening(p, M, 0.65, 2.55, 0.95, 2.6, 0.16, curtain=cur, mullions=1, transom=2.1)
        p.box((0.55, -0.14, 2.62), (2.65, 0, 2.74), M["paint"])
        p.box((0.6, -0.06, 0.88), (2.6, 0.02, 0.95), M["trim"])
        p.done()
    p = piece("punched_ac")
    _opening(p, M, 0.65, 2.0, 0.95, 2.6, 0.16, curtain=0.5)
    p.box((0.55, -0.45, 2.62), (2.1, 0, 2.72), M["paint"])
    _ac(p, M, 2.15, 1.1)
    p.box((2.1, -0.5, 1.02), (3.05, 0, 1.09), M["paint"])
    p.done()
    # flats with a balcony: slab, railing, sliding doors, sometimes washing or a plant
    for k in range(4):
        p = piece(f"balcony{k}")
        _opening(p, M, 0.35, 2.85, 0.06, 2.45, 0.1, curtain=(0.0, 0.5, 0.8, 0.3)[k], mullions=2)
        out = -1.35
        p.box((0.05, out, -0.14), (3.15, 0, 0.04), M["trim"])
        if k < 2:  # bars
            for i in range(26):
                x = 0.1 + 3.0 * i / 25
                p.box((x - 0.012, out + 0.04, 0.04), (x + 0.012, out + 0.065, 1.05), M["frame"])
            p.box((0.05, out + 0.02, 1.05), (3.15, out + 0.09, 1.1), M["frame"])
        else:  # solid upstand or glass
            p.box((0.05, out, 0.04), (3.15, out + 0.1, 1.0), M["paint"]) if k == 2 else p.box((0.08, out + 0.03, 0.08), (3.12, out + 0.05, 1.05), M["glass"])
        p.box((0.0, out, 0.0), (0.08, 0, STOREY - 0.14), M["paint"])
        if k == 1:
            for i in range(4):
                p.box((0.6 + i * 0.5, out + 0.35, 1.2), (0.95 + i * 0.5, out + 0.37, 1.95), M[("cloth1", "cloth2", "curtain", "cloth1")[i]])
        if k in (0, 3):
            _ac(p, M, 2.2, 0.04, -0.1)
        p.done()
    # offices: ribbon glazing over a spandrel, sun-shade on top
    p = piece("ribbon")
    _opening(p, M, 0.0, BAY, 1.0, 2.75, 0.22, pane="tinted", mullions=1, deep=2.5)
    p.box((0, -0.45, 2.78), (BAY, 0, 2.88), M["trim"])
    p.done()
    p = piece("ribbon_b")
    _opening(p, M, 0.0, BAY, 1.0, 2.75, 0.22, pane="tinted", mullions=1, deep=2.5, curtain=0.4)
    p.box((0, -0.45, 2.78), (BAY, 0, 2.88), M["trim"])
    p.done()
    # curtain wall: glass floor to floor, mullion caps, spandrel
    for k in range(2):
        p = piece(f"curtain{k}")
        _opening(p, M, 0.0, BAY, 0.62, STOREY, 0.03, wall="spandrel", pane="mirror", mullions=1, deep=3.0, curtain=0.5 * k)
        for x in (0.0, BAY / 2):
            p.box((x - 0.035, -0.14, 0), (x + 0.035, 0.02, STOREY), M["frame"])
        p.box((0, -0.05, 0.56), (BAY, 0.02, 0.64), M["frame"])
        p.done()
    # fins: full-height piers with the window set back between
    p = piece("finned")
    _opening(p, M, 0.5, 2.7, 0.5, 2.9, 0.35, pane="tinted", mullions=1, deep=2.2)
    for x in (0.0, 2.9):
        p.box((x, -0.5, 0), (x + 0.3, 0, STOREY), M["trim"])
    p.done()
    # old shophouse upper floor: three tall shutters under a moulded head
    for k in range(2):
        p = piece(f"shutters{k}")
        _opening(p, M, 0.45, 2.75, 0.7, 2.6, 0.14, mullions=2, transom=2.1, curtain=0.4 * k)
        for i in range(2):
            x = (0.0 + 0.02, 2.75)[i]
            p.box((x, -0.06, 0.7), (x + 0.43, -0.01, 2.6), M["shutter"])
        p.box((0.3, -0.16, 2.62), (2.9, 0, 2.78), M["trim"])
        p.box((0, -0.12, 0.02), (BAY, 0, 0.2), M["trim"])
        p.done()
    # shops
    for k in range(3):
        p = piece(f"shop{k}")
        _opening(p, M, 0.2, 3.0, 0.1, 2.55, 0.25, pane="glass", mullions=(1, 2, 0)[k], deep=3.0)
        p.box((0.1, -0.16, 2.62), (3.1, 0, 3.3), M[("sign1", "sign2", "sign3")[k]])
        if k != 2:
            p.quad([(0.1, 0, 2.62), (0.1, -1.5, 2.3), (3.1, -1.5, 2.3), (3.1, 0, 2.62)], M[("cloth1", "cloth2")[k]])
        p.done()
    p = piece("blank")
    p.quad([(0, 0, 0), (BAY, 0, 0), (BAY, 0, STOREY), (0, 0, STOREY)], M["paint"])
    p.box((0, -0.03, STOREY - 0.12), (BAY, 0, STOREY), M["trim"])
    p.done()
    # car park deck: open between upstands
    p = piece("deck")
    p.quad([(0, 0, 0), (BAY, 0, 0), (BAY, 0, 1.1), (0, 0, 1.1)], M["paint"])
    p.box((0, -0.05, STOREY - 0.5), (BAY, 0.3, STOREY), M["paint"])
    p.quad([(0, 4, 0), (BAY, 4, 0), (BAY, 4, STOREY), (0, 4, STOREY)], M["dark"])
    p.quad([(0, 0, 0), (BAY, 0, 0), (BAY, 4, 0), (0, 4, 0)], M["dark"])
    p.box((0, 0.1, 0), (0.35, 0.5, STOREY), M["paint"])
    p.done()
    return idx


def prop_pieces(coll, M):
    """Roof plant, cars, lamps. name -> index."""
    idx = {}

    def piece(name):
        idx[name] = len(idx)
        return Piece(f"p{idx[name]:02d}_{name}", coll)

    p = piece("condenser")
    p.box((-0.9, -0.55, 0.15), (0.9, 0.55, 1.6), M["ac"])
    p.cyl(-0.42, 0, 1.6, 1.68, 0.36, 0.36, M["dark"], 12)
    p.cyl(0.42, 0, 1.6, 1.68, 0.36, 0.36, M["dark"], 12)
    p.box((-0.85, -0.57, 0.3), (0.85, -0.55, 1.4), M["dark"])
    p.done()
    p = piece("tank")
    p.box((-1.3, -1.3, 0), (1.3, 1.3, 0.5), M["trim"])
    p.cyl(0, 0, 0.5, 2.5, 1.1, 1.1, M["steel"], 18)
    p.cyl(0, 0, 2.5, 2.85, 1.1, 0.3, M["steel"], 18)
    p.done()
    p = piece("tanksquare")
    p.box((-2.2, -1.5, 0.3), (2.2, 1.5, 2.3), M["ac"])
    for x in (-2.2, -0.75, 0.7, 2.15):
        p.box((x, -1.53, 0.3), (x + 0.06, 1.53, 2.33), M["frame"])
    p.done()
    p = piece("stairhead")
    p.box((-2.6, -1.9, 0), (2.6, 1.9, 2.9), M["paintp"])
    p.box((-2.9, -2.2, 2.9), (2.9, 2.2, 3.08), M["trim"])
    p.box((-0.5, -1.94, 0), (0.5, -1.9, 2.1), M["dark"])
    p.done()
    p = piece("duct")
    p.box((-4.0, -0.35, 0.4), (4.0, 0.35, 1.0), M["steel"])
    p.box((3.3, -0.35, 1.0), (4.0, 0.35, 1.7), M["steel"])
    for x in (-3.2, 0, 3.0):
        p.box((x, -0.4, 0), (x + 0.1, 0.4, 0.4), M["frame"])
    p.done()
    p = piece("pipes")
    for y in (-0.25, 0, 0.25):
        p.box((-5, y - 0.05, 0.2), (5, y + 0.05, 0.3), M["frame"])
    p.done()
    for k, (ln, hh) in enumerate(((4.3, 1.45), (4.6, 1.75), (3.7, 1.5))):
        p = piece(f"car{k}")
        w, l = 0.88, ln / 2
        # side profile lofted across the width, the cabin narrower than the body
        body = [(-l, 0.35), (-l, 0.85), (-l + 0.1, 0.98), (l - 1.1, 0.95), (l - 0.05, 0.75), (l, 0.35)]
        cab = [(-l + (0.25 if k else 0.55), 0.96), (-l + (0.4 if k else 1.0), hh), (l - 1.95, hh), (l - 1.05, 0.95)]
        for prof, wd, wt, mt in ((body, w, w, "carpaint"), (cab, w * 0.95, w * 0.78, "carglass")):
            top = max(z for _, z in prof)
            ww = lambda z: wd if z < top - 0.2 else wt
            for a, b in zip(prof, prof[1:]):
                p.quad([(a[0], ww(a[1]), a[1]), (a[0], -ww(a[1]), a[1]), (b[0], -ww(b[1]), b[1]), (b[0], ww(b[1]), b[1])], M[mt])
            for s in (1, -1):
                q = [(x, s * ww(z), z) for x, z in prof]
                p.quad(q if s < 0 else q[::-1], M[mt])
        c = [(x * 0.96, z) for x, z in cab[1:3]]
        p.box((c[0][0], -w * 0.79, hh - 0.01), (c[1][0], w * 0.79, hh + 0.04), M["carpaint"])
        for x in (-l + 0.75, l - 0.8):
            for s in (-w, w - 0.2):
                n = 12
                ring = [(x + 0.32 * math.cos(2 * math.pi * i / n), 0.32 + 0.32 * math.sin(2 * math.pi * i / n)) for i in range(n)]
                p.quad([(a, s - 0.01, b) for a, b in ring], M["tyre"])
                p.quad([(a, s + 0.21, b) for a, b in ring][::-1], M["tyre"])
                for i in range(n):
                    a, b = ring[i], ring[(i + 1) % n]
                    p.quad([(a[0], s, a[1]), (b[0], s, b[1]), (b[0], s + 0.2, b[1]), (a[0], s + 0.2, a[1])], M["tyre"])
        for s in (-1, 1):
            p.box((l - 0.1, s * 0.62 - 0.16, 0.62), (l + 0.01, s * 0.62 + 0.16, 0.74), M["headlight"])
            p.box((-l - 0.01, s * 0.66 - 0.14, 0.72), (-l + 0.05, s * 0.66 + 0.14, 0.84), M["taillight"])
        p.done()
    p = piece("lamp")
    p.cyl(0, 0, 0, 8.5, 0.09, 0.06, M["steel"], 8)
    p.box((-0.04, 0, 8.4), (0.04, 1.9, 8.5), M["steel"])
    p.box((-0.12, 1.4, 8.34), (0.12, 2.0, 8.42), M["lampglow"])
    p.done()
    return idx


def tree_pieces(coll, M, seed=4):
    """Trees with every leaf modelled. Each is about 10 m high; name -> index."""
    rng = np.random.default_rng(seed)
    out = []

    def blobs(name, trunk_h, cens, leaf, per, mat):
        p = Piece(f"t{len(out):02d}_{name}", coll)
        out.append(name)
        p.cyl(0, 0, 0, trunk_h, 0.28, 0.17, M["bark"], 8)
        for c, r in cens:
            # a limb from the trunk into each clump of leaves
            a, b = Vector((0, 0, trunk_h * 0.85)), Vector(c)
            d = b - a
            side = d.cross(Vector((0, 0, 1)))
            side = side.normalized() * 0.06 if side.length > 1e-3 else Vector((0.06, 0, 0))
            up = side.cross(d).normalized() * 0.06
            for s in (side, up):
                p.quad([tuple(a - s * 2), tuple(a + s * 2), tuple(b + s), tuple(b - s)], M["bark"])
            n = per
            v = rng.normal(size=(n, 3))
            v /= np.linalg.norm(v, axis=1)[:, None]
            pos = np.array(c) + v * np.array(r) * (rng.random((n, 1)) ** 0.35)
            nrm = v + rng.normal(size=(n, 3)) * 0.7
            nrm /= np.linalg.norm(nrm, axis=1)[:, None]
            t = np.cross(nrm, rng.normal(size=(n, 3)))
            t /= np.linalg.norm(t, axis=1)[:, None]
            bt = np.cross(nrm, t)
            s1 = leaf * rng.uniform(0.7, 1.3, (n, 1))
            for q in zip(pos - t * s1, pos - bt * s1 * 0.45, pos + t * s1, pos + bt * s1 * 0.45):
                p.quad([tuple(x) for x in q], mat)
        p.done()

    def ball(n, rad, z, flat, rr):
        cs = []
        for i in range(n):
            a, h = i * 2.39996, 1 - 1.35 * (i + 0.5) / n
            r = math.sqrt(max(0.0, 1 - h * h))
            j = rng.uniform(0.8, 1.1)
            cs.append(((r * math.cos(a) * rad * j, r * math.sin(a) * rad * j, z + h * rad * flat * j), (rr * rng.uniform(0.8, 1.2), rr * rng.uniform(0.8, 1.2), rr * 0.7)))
        return cs

    blobs("rain", 4.5, ball(34, 6.0, 6.3, 0.45, 1.9), 0.2, 420, M["leaf_a"])
    blobs("rain2", 5.0, ball(26, 5.0, 6.6, 0.55, 1.9), 0.2, 450, M["leaf_b"])
    blobs("round", 3.2, ball(22, 2.9, 6.0, 1.05, 1.4), 0.17, 480, M["leaf_c"])
    blobs("tall", 3.0, ball(24, 2.3, 6.4, 1.55, 1.3), 0.17, 420, M["leaf_b"])
    # royal palm: fronds with separate leaflets
    p = Piece(f"t{len(out):02d}_palm", coll)
    out.append("palm")
    p.cyl(0, 0, 0, 8.0, 0.24, 0.15, M["palmbark"], 10)
    p.cyl(0, 0, 8.0, 9.0, 0.15, 0.08, M["leaf_c"], 8)
    for i in range(18):
        a, lift = i * 2.39996, 0.95 - 1.3 * i / 18
        ln, prev = 3.3, Vector((0, 0, 8.8))
        d = Vector((math.cos(a), math.sin(a), 0))
        s = Vector((-d.y, d.x, 0))
        for k in range(1, 17):
            t = k / 16
            q = Vector((0, 0, 8.8)) + d * ln * t * (1 - 0.12 * t) + Vector((0, 0, ln * (lift * t - 1.05 * t * t)))
            p.quad([tuple(prev - s * 0.03), tuple(prev + s * 0.03), tuple(q + s * 0.02), tuple(q - s * 0.02)], M["leaf_c"])
            w = 0.75 * math.sin(math.pi * min(1.0, 0.18 + t * 0.85)) + 0.08
            for sg in (-1, 1):
                for off in (0.0, 0.5):
                    b = prev.lerp(q, off)
                    tip = b + s * sg * w + d * 0.35 + Vector((0, 0, -0.3 * w))
                    p.quad([tuple(b - d * 0.05), tuple(b + d * 0.06), tuple(tip)], M["leaf_c"])
            prev = q
    p.done()
    return {n: i for i, n in enumerate(out)}


# ---------------------------------------------------------------- instancing

def scatter(name, coll, rows, parent):
    """One object that puts piece `idx` of `coll` at each row:
    (x, y, z, turn, sx, sy, sz, idx, (r, g, b), random)."""
    n = len(rows)
    me = bpy.data.meshes.new(name)
    me.from_pydata([r[:3] for r in rows], [], [])
    for key, kind, vals in (
        ("turn", "FLOAT", [r[3] for r in rows]),
        ("size", "FLOAT_VECTOR", [c for r in rows for c in r[4:7]]),
        ("idx", "INT", [r[7] for r in rows]),
        ("col", "FLOAT_VECTOR", [c for r in rows for c in r[8]]),
        ("rnd", "FLOAT", [r[9] for r in rows]),
    ):
        at = me.attributes.new(key, kind, "POINT")
        at.data.foreach_set("vector" if kind == "FLOAT_VECTOR" else "value", vals)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    ng = bpy.data.node_groups.new(name, "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    N, L = ng.nodes.new, ng.links.new

    def named(key, dt):
        a = N("GeometryNodeInputNamedAttribute")
        a.data_type = dt
        a.inputs["Name"].default_value = key
        return a.outputs["Attribute"]

    ci = N("GeometryNodeCollectionInfo")
    ci.inputs["Collection"].default_value = coll
    ci.inputs["Separate Children"].default_value = True
    ci.inputs["Reset Children"].default_value = True
    iop = N("GeometryNodeInstanceOnPoints")
    iop.inputs["Pick Instance"].default_value = True
    L(N("NodeGroupInput").outputs[0], iop.inputs["Points"])
    L(ci.outputs[0], iop.inputs["Instance"])
    L(named("idx", "INT"), iop.inputs["Instance Index"])
    rot = N("ShaderNodeCombineXYZ")
    L(named("turn", "FLOAT"), rot.inputs["Z"])
    L(rot.outputs[0], iop.inputs["Rotation"])
    L(named("size", "FLOAT_VECTOR"), iop.inputs["Scale"])
    L(iop.outputs[0], N("NodeGroupOutput").inputs[0])
    o.modifiers.new("Scatter", "NODES").node_group = ng
    print(f"{name}: {n} instances", flush=True)
    return o


def library(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    # in the scene so its meshes are evaluated, but never drawn itself
    bpy.context.view_layer.layer_collection.children[name].exclude = True
    return c


# ---------------------------------------------------------------- placing

class Mask:
    """What covers each metre of ground."""

    def __init__(self, reach, cell=1.0):
        self.r, self.c = reach, cell
        self.n = int(2 * reach / cell)
        self.a = np.zeros((self.n, self.n), bool)

    def fill(self, pts):
        p = (np.array(pts) + self.r) / self.c
        y0, y1 = max(0, int(p[:, 1].min())), min(self.n - 1, int(p[:, 1].max()) + 1)
        q = np.roll(p, -1, 0)
        for y in range(y0, y1 + 1):
            yc = y + 0.5
            hit = (p[:, 1] > yc) != (q[:, 1] > yc)
            xs = np.sort(p[hit, 0] + (yc - p[hit, 1]) * (q[hit, 0] - p[hit, 0]) / (q[hit, 1] - p[hit, 1]))
            for a, b in zip(xs[::2], xs[1::2]):
                self.a[y, max(0, int(a)) : max(0, int(b) + 1)] = True

    def line(self, pts, w):
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            d = math.hypot(bx - ax, by - ay)
            if d < 1e-3:
                continue
            nx, ny = -(by - ay) / d * w / 2, (bx - ax) / d * w / 2
            ex, ey = (bx - ax) / d * w / 4, (by - ay) / d * w / 4
            self.fill([(ax + nx - ex, ay + ny - ey), (bx + nx + ex, by + ny + ey), (bx - nx + ex, by - ny + ey), (ax - nx - ex, ay - ny - ey)])

    def at(self, x, y):
        i, j = int((y + self.r) / self.c), int((x + self.r) / self.c)
        return 0 <= i < self.n and 0 <= j < self.n and bool(self.a[i, j])


WALLS = ["#e9e3d6", "#dcd3c2", "#f1eee6", "#cfc8bb", "#d9c7a8", "#c9b79c", "#e6d5b8", "#b9b4ab", "#d8dcdb", "#c4ccd0", "#e2c9b0", "#a79f94", "#efe6cf", "#b5c2c4"]
TRIMS = ["#f3efe7"]
ROOFS = ["#8d8a83", "#9b978e", "#77756f", "#6a6b6a", "#a59f92", "#7c8a86", "#8a6a58", "#b3aea2"]
CARS = ["#e8e8e6", "#e8e8e6", "#c9ccd0", "#8f9499", "#1c1d20", "#1c1d20", "#5a1417", "#1e3350", "#6d6f72"]


def _lin(h):
    return C.hexc(h)[:3]


def build(root, reach=1300.0, seed=7, trees=True):
    site = json.load(open(os.path.join(C.ROOT, "public", "assets", "site", "jbcc-site.json"), encoding="utf8"))
    rnd = random.Random(seed)
    M = {
        "paint": paint("Paint"), "paintp": paint("PaintProp"), "trim": plain("Trim", "#d9d5cc", 0.8),
        "glass": glass("WindowGlass", "#b9c8c6"), "tinted": glass("TintedGlass", "#5f7478", 0.1), "mirror": glass("MirrorGlass", "#3f5a66", 0.28),
        "spandrel": plain("Spandrel", "#2b3840", 0.25, 0.3), "frame": plain("Frame", "#3b3f42", 0.45, 0.6, 0.1),
        "room": room("Room", 0.3, 5.0), "floor": plain("RoomFloor", "#6e5a44", 0.6), "curtain": plain("Curtain", "#d6cdbd", 0.95),
        "ac": plain("AC", "#d5d5cf", 0.6), "dark": plain("Dark", "#17181a", 0.8), "steel": plain("Steel", "#a9adb0", 0.35, 0.9),
        "shutter": plain("Shutter", "#3f5d55", 0.7), "cloth1": plain("Cloth1", "#a4432f", 0.9), "cloth2": plain("Cloth2", "#2f5c6e", 0.9),
        "sign1": emit("Sign1", "#ffd9a0", 1.1), "sign2": emit("Sign2", "#d8452e", 0.9), "sign3": emit("Sign3", "#e9f0ff", 0.8),
        "carpaint": None, "carglass": glass("CarGlass", "#1a1f22", 0.2), "tyre": plain("Tyre", "#141414", 0.8),
        "headlight": emit("Headlight", "#fff2d8", 9.0), "taillight": emit("Taillight", "#ff2a18", 5.0), "lampglow": emit("LampGlow", "#ffc98a", 18.0),
        "bark": plain("Bark", "#4b3d30", 0.95), "palmbark": plain("PalmBark", "#8d8473", 0.9),
        "leaf_a": leaves("LeafRain", "#3a5a1c", "#86a044"), "leaf_b": leaves("LeafFig", "#2f5420", "#6f8f3c"), "leaf_c": leaves("LeafLight", "#46702a", "#9db552"),
        "roof": paint("RoofDeck", "GEOMETRY"), "tile": None,
    }
    cp, N, L = _mat("CarPaint")
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Roughness"].default_value, b.inputs["Coat Weight"].default_value = 0.35, 1.0
    L(_attr(N, "col").outputs["Vector"], b.inputs["Base Color"])
    _finish(N, L, b)
    M["carpaint"] = cp
    # clay tiles: rows of pans across the slope
    tl, N, L = _mat("ClayTile")
    b = N("ShaderNodeBsdfPrincipled")
    b.inputs["Roughness"].default_value = 0.85
    ramp = N("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = C.hexc("#5e2f20"), C.hexc("#b4623d")
    L(_math(N, L, "ADD", _math(N, L, "MULTIPLY", _noise(N, L, 0.5, detail=9.0), 0.7), _math(N, L, "MULTIPLY", _attr(N, "tone", "GEOMETRY").outputs["Fac"], 0.35)), ramp.inputs["Fac"])
    uv = N("ShaderNodeUVMap")
    wave = N("ShaderNodeTexBrick")
    wave.inputs["Scale"].default_value = 1.0
    wave.inputs["Brick Width"].default_value, wave.inputs["Row Height"].default_value = 0.25, 0.33
    wave.inputs["Mortar Size"].default_value = 0.035
    L(uv.outputs[0], wave.inputs["Vector"])
    dark = _range(N, L, wave.outputs["Fac"], 0, 1, 1.0, 0.45)
    L(_scale(N, L, ramp.outputs["Color"], dark), b.inputs["Base Color"])
    _finish(N, L, b)
    M["tile"] = tl

    walls, props = library("WallPieces"), library("PropPieces")
    W, P = wall_pieces(walls, M), prop_pieces(props, M)

    used, streets_m = Mask(reach), Mask(reach)
    rows, prows, roofs, tiles, paras, blocks = [], [], [], [], [], []
    old = bpy.data.objects.get("Buildings")
    if old:  # the plain blocks stay beyond the detailed ring
        bm = bmesh.new()
        bm.from_mesh(old.data)
        lo = []
        seen = set()
        for f in bm.faces:
            if f in seen:
                continue
            isl, todo = [], [f]
            seen.add(f)
            while todo:
                g = todo.pop()
                isl.append(g)
                for e in g.edges:
                    for h in e.link_faces:
                        if h not in seen:
                            seen.add(h)
                            todo.append(h)
            vs = {v for g in isl for v in g.verts}
            if math.hypot(sum(v.co.x for v in vs) / len(vs), sum(v.co.y for v in vs) / len(vs)) < reach:
                lo += list(vs)
        bmesh.ops.delete(bm, geom=list(set(lo)), context="VERTS")
        bm.to_mesh(old.data)
        bm.free()

    for i, bd in enumerate(site["buildings"]):
        pts = C._pts(bd["p"])
        if len(pts) < 3:
            continue
        ring = [(x, -z) for x, z in pts]
        cx, cy = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
        if math.hypot(cx, cy) >= reach:
            continue
        used.fill([(x, y) for x, y in ring])
        if C._on_plot(pts):
            continue
        area = sum(a[0] * c[1] - c[0] * a[1] for a, c in zip(ring, ring[1:] + ring[:1])) / 2
        if area < 0:
            ring.reverse()
            area = -area
        if area < 6:
            continue
        R = random.Random(i * 7919 + 13)
        y0, h = bd.get("m", 0.0), max(bd["h"], bd.get("m", 0.0) + 2.5)
        tall = h - y0
        n = max(1, round(tall / STOREY))
        fh = tall / n
        col = _lin(R.choice(WALLS))
        col = tuple(c * R.uniform(0.82, 1.0) for c in col)
        # what kind of building it is, from its height and footprint
        if h > 60:
            kind = R.choice(["flats", "flats", "curtain", "finned", "flats2"])
        elif h > 24:
            kind = R.choice(["ribbon", "flats", "finned", "punched", "flats2", "curtain"])
        elif area > 1800:
            kind = R.choice(["ribbon", "deck", "punched", "curtain"])
        else:
            kind = R.choice(["shop", "shop", "punched", "shop"])
        if kind == "curtain":
            col = _lin("#5d676b")
        period, phase = R.choice([2, 3, 4]), R.randrange(4)

        def pick(f, k, bays):
            r = R.random()
            if f == 0 and y0 < 1 and kind != "deck":
                return f"shop{R.randrange(3)}" if r < 0.75 else "blank"
            if kind == "flats":
                return f"balcony{R.choice((0, 1, 3))}" if (k + phase) % period == 0 else ("punched_ac" if r < 0.2 else R.choice(("punched", "punched_c", "punched_c2")))
            if kind == "flats2":
                return f"balcony{R.choice((2, 2, 3))}" if (k + phase) % 2 else R.choice(("punched", "punched_c"))
            if kind == "ribbon":
                return R.choice(("ribbon", "ribbon_b"))
            if kind == "curtain":
                return f"curtain{R.randrange(2)}"
            if kind in ("finned", "deck"):
                return kind
            if kind == "shop":
                return f"shutters{R.randrange(2)}" if r < 0.85 else "punched_ac"
            return "punched_ac" if r < 0.25 else R.choice(("punched", "punched_c", "punched_c2"))

        edges = list(zip(ring, ring[1:] + ring[:1]))
        for a, c in edges:
            ln = math.hypot(c[0] - a[0], c[1] - a[1])
            if ln < 0.3:
                continue
            turn = math.atan2(c[1] - a[1], c[0] - a[0])
            ux, uy = (c[0] - a[0]) / ln, (c[1] - a[1]) / ln
            bays = max(1, round(ln / BAY))
            bw = ln / bays
            plain_wall = ln < 2.0 or (kind not in ("curtain", "ribbon", "deck") and ln < 7 and R.random() < 0.5)
            for k in range(bays):
                for f in range(n):
                    nm = "blank" if plain_wall else pick(f, k, bays)
                    rows.append((a[0] + ux * bw * k, a[1] + uy * bw * k, y0 + f * fh, turn, bw / BAY, 1.0, fh / STOREY, W[nm], col, R.random()))
        # roof
        sides = [math.hypot(c[0] - a[0], c[1] - a[1]) for a, c in edges]
        if len(ring) == 4 and h < 17 and min(sides) < 13 and R.random() < 0.8:
            tiles.append((ring, sides, h, R.random(), col))
            blocks.append((ring, y0, h))
        else:
            roofs.append((ring, h, tuple(c * R.uniform(0.85, 1.1) for c in _lin(R.choice(ROOFS)))))
            paras.append((ring, h, col))
            blocks.append((ring, y0, h + 1.1))
            xs, ys = [p[0] for p in ring], [p[1] for p in ring]
            turn = math.atan2(ring[1][1] - ring[0][1], ring[1][0] - ring[0][0])
            want = [("stairhead", 1 if area > 140 else 0), ("tank", 1 if area > 90 else 0), ("tanksquare", int(area > 500)), ("duct", min(5, int(area / 350))), ("condenser", min(26, int(area / 55))), ("pipes", min(6, int(area / 220)))]
            put = []
            inside = lambda x, y: sum(((a[1] > y) != (c[1] > y)) and x < (c[0] - a[0]) * (y - a[1]) / (c[1] - a[1]) + a[0] for a, c in edges) % 2
            for nm, cnt in want:
                rad = {"stairhead": 3.4, "duct": 4.2, "pipes": 5.0, "tanksquare": 2.7, "tank": 1.8, "condenser": 1.2}[nm]
                for _ in range(cnt):
                    for _try in range(12):
                        x, y = R.uniform(min(xs), max(xs)), R.uniform(min(ys), max(ys))
                        if all(inside(x + rad * dx, y + rad * dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))) and all(math.hypot(x - q[0], y - q[1]) > rad + q[2] for q in put):
                            put.append((x, y, rad))
                            prows.append((x, y, h, turn + R.choice((0, math.pi / 2)), 1, 1, 1, P[nm], col, R.random()))
                            break
    build.blocks = [(r, y0, h) for r, y0, h in blocks]
    scatter("Facades", walls, rows, root)

    from mathutils.geometry import tessellate_polygon

    bm = bmesh.new()
    tint = bm.verts.layers.float_vector.new("col")
    for ring, h, shade in roofs:
        vs = [bm.verts.new((x, y, h)) for x, y in ring]
        for v in vs:
            v[tint] = shade
        for t in tessellate_polygon([[Vector((x, y, 0)) for x, y in ring]]):
            try:
                f = bm.faces.new([vs[k] for k in t])
                if f.normal.z < 0:
                    f.normal_flip()
            except ValueError:
                pass
    C._obj("RoofDecks", bm, M["roof"], root)

    def coloured(name, quads, mat):
        me = bpy.data.meshes.new(name)
        me.from_pydata([v for q, _ in quads for v in q], [], [tuple(range(4 * k, 4 * k + 4)) for k in range(len(quads))])
        at = me.attributes.new("col", "FLOAT_VECTOR", "POINT")
        at.data.foreach_set("vector", [c for _, col in quads for _ in range(4) for c in col])
        me.materials.append(mat)
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        o.parent = root

    quads = []
    for ring, h, col in paras:
        m = len(ring)
        inn = []
        for k in range(m):
            a, b_, c = Vector(ring[k - 1]), Vector(ring[k]), Vector(ring[(k + 1) % m])
            d0, d1 = (b_ - a).normalized(), (c - b_).normalized()
            n0, n1 = Vector((-d0.y, d0.x)), Vector((-d1.y, d1.x))
            s = n0 + n1
            s = s / max(0.5, s.dot(n0)) if s.length > 1e-3 else n0
            inn.append(b_ + s * 0.25)
        top = h + 1.1
        for k in range(m):
            j = (k + 1) % m
            a, c, ia, ic = ring[k], ring[j], inn[k], inn[j]
            quads.append(([(*a, h - 0.05), (*c, h - 0.05), (*c, top), (*a, top)], col))
            quads.append(([(*ic, h - 0.05), (*ia, h - 0.05), (*ia, top), (*ic, top)], col))
            quads.append(([(*a, top), (*c, top), (*ic, top), (*ia, top)], tuple(x * 0.75 for x in col)))
    coloured("Parapets", quads, paint("PaintParapet", "GEOMETRY"))

    # pitched roofs: the ridge runs along the longer side
    verts, faces, uvs, tone, gables = [], [], [], [], []
    for ring, sides, h, r, col in tiles:
        k = 0 if sides[0] + sides[2] >= sides[1] + sides[3] else 1
        a, b_, c, d = (Vector((*ring[(k + j) % 4], h)) for j in range(4))
        depth = ((d - a).length + (c - b_).length) / 2
        up = Vector((0, 0, depth * 0.5 * 0.52))
        m0, m1 = (a + d) / 2 + up, (b_ + c) / 2 + up
        along = (b_ - a).normalized()
        o0, o1 = m0 - along * 0.4, m1 + along * 0.4
        for e0, e1, r0, r1 in ((a, b_, o0, o1), (c, d, o1, o0)):
            down0 = (e0 - (m0 if e0 is a else m1)).normalized() * 0.6
            down1 = (e1 - (m1 if e1 is b_ else m0)).normalized() * 0.6
            s0, s1 = (-0.4, 0.4) if e0 is a else (0.4, -0.4)
            q = [e0 + down0 + along * s0, e1 + down1 + along * s1, r1, r0]
            i0 = len(verts)
            verts += [tuple(v) for v in q]
            faces.append((i0, i0 + 1, i0 + 2, i0 + 3))
            w, s = (q[1] - q[0]).length, (q[3] - q[0]).length
            uvs += [(0, 0), (w, 0), (w, s), (0, s)]
            tone += [r] * 4
        gables.append(([tuple(d), tuple(a), tuple(m0), tuple(m0)], col))
        gables.append(([tuple(b_), tuple(c), tuple(m1), tuple(m1)], col))
    me = bpy.data.meshes.new("TileRoofs")
    me.from_pydata(verts, [], faces)
    uvl = me.uv_layers.new(name="UVMap")
    uvl.data.foreach_set("uv", [c for t in uvs for c in t])
    me.attributes.new("tone", "FLOAT", "POINT").data.foreach_set("value", tone)
    me.materials.append(tl)
    o = bpy.data.objects.new("TileRoofs", me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = root
    coloured("Gables", gables, bpy.data.materials["PaintParapet"])

    # ------------------------------------------------ streets
    road_w = lambda r: (lambda base: min(base, 8) if r.get("l") else max(5, min(r["w"] * 3.4, base * 1.3)) if r.get("w") else base)(max(6, C.ROAD_W.get(r["c"], 6) * 0.55) if r.get("o") and not r.get("l") else C.ROAD_W.get(r["c"], 6))
    near = lambda p: any(math.hypot(p[k], p[k + 1]) < reach for k in range(0, len(p), 2))
    streets, marks_l, marks_d = [], [], []
    raised = lambda r: r.get("b") or r.get("y", 0) > 0
    for r in site["roads"]:
        if r.get("y", 0) < 0 or not near(r["p"]):
            continue
        pts, w = C._pts(r["p"]), road_w(r)
        if len(pts) < 2:
            continue
        used.line([(x, -z) for x, z in pts], w + 3.5)
        streets_m.line([(x, -z) for x, z in pts], w + 3.5)
        if raised(r):
            continue
        streets.append((pts, w, r))
    C._ribbons("Pavements", [(p, w + 4.4, 0, False, False) for p, w, r in streets if not r.get("l")], plain("Pavement", "#a39c90", 0.9, 0, 0.3, 0.5), root, y=0.12)
    C._ribbons("EdgeLines", [(p, w - 0.5, 0, False, False) for p, w, r in streets if w > 8], plain("RoadPaint", "#d9d8d0", 0.7, 0, 0.35, 2.0), root, y=0.165, edge=0.12)
    dashes = []
    for p, w, r in streets:
        lanes = max(1, round(w / 3.4))
        for ln in range(1, lanes):
            off = -w / 2 + w * ln / lanes
            carry = 0.0
            for (ax, az), (bx, bz) in zip(p, p[1:]):
                d = math.hypot(bx - ax, bz - az)
                if d < 0.1:
                    continue
                ux, uz = (bx - ax) / d, (bz - az) / d
                t = carry
                while t + 2.5 < d:
                    q = [(ax + ux * s - uz * (off + o_), az + uz * s + ux * (off + o_)) for s, o_ in ((t, -0.07), (t + 2.5, -0.07), (t + 2.5, 0.07), (t, 0.07))]
                    dashes.append([(x, -z, 0.17) for x, z in q])
                    t += 7.0
                carry = max(0.0, t - d)
    me = bpy.data.meshes.new("Dashes")
    me.from_pydata([v for q in dashes for v in q], [], [tuple(range(4 * k, 4 * k + 4)) for k in range(len(dashes))])
    me.materials.append(bpy.data.materials["RoadPaint"])
    o = bpy.data.objects.new("Dashes", me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = root

    tall_trees = []
    for p, w, r in streets:
        busy = {"motorway": 16, "trunk": 15, "primary": 16, "secondary": 22}.get(r["c"], 42)
        for (ax, az), (bx, bz) in zip(p, p[1:]):
            d = math.hypot(bx - ax, bz - az)
            if d < 4:
                continue
            ux, uz = (bx - ax) / d, (bz - az) / d
            lanes = max(1, round(w / 3.4))
            for ln in range(lanes):
                off = -w / 2 + w * (ln + 0.5) / lanes
                t = rnd.uniform(0, busy)
                while t < d - 3:
                    way = 1 if r.get("o") or off < 0 else -1  # drives on the left
                    x, z = ax + ux * t - uz * off, az + uz * t + ux * off
                    prows.append((x, -z, 0.16, math.atan2(-uz * way, ux * way), 1, 1, 1, P[f"car{rnd.randrange(3)}"], _lin(rnd.choice(CARS)), rnd.random()))
                    t += 6 + rnd.expovariate(1 / busy)
            if r["c"] in C.LIT_ROADS or r["c"] == "tertiary":
                t = 12.0
                while t < d:
                    sd = rnd.choice((-1, 1))
                    off = sd * (w / 2 + 0.7)
                    prows.append((ax + ux * t - uz * off, -(az + uz * t + ux * off), 0.1, math.atan2(-uz, ux) + (0 if sd > 0 else math.pi), 1, 1, 1, P["lamp"], (1, 1, 1), 0.5))
                    t += 32
            t = rnd.uniform(0, 9)
            while t < d:
                for sd in (-1, 1):
                    if rnd.random() < 0.62:
                        off = sd * (w / 2 + 2.6)
                        tall_trees.append((ax + ux * t - uz * off, -(az + uz * t + ux * off), "street"))
                t += rnd.uniform(8, 13)
    for g in site["water"]:
        q = [(x, -z) for x, z in C._pts(g["p"])]
        if len(q) > 1 and near(g["p"]):
            for m in (used, streets_m):
                m.line(q, g.get("w", 10) + 2) if g.get("line") else m.fill(q)
    land, green, bare = Mask(reach), Mask(reach), Mask(reach)
    for q in site["land"]:
        land.fill([(x, -z) for x, z in C._pts(q)])
    for key, m in (("green", green), ("bare", bare)):
        for q in site[key]:
            if near(q["p"]):
                m.fill([(x, -z) for x, z in C._pts(q["p"])])
    # cars parked in rows on the open yards
    for _ in range(9000):
        x, y = rnd.uniform(-reach, reach), rnd.uniform(-reach, reach)
        if math.hypot(x, y) < 70:
            continue
        a = C.SITE_YAW + rnd.choice((0, math.pi / 2))
        ca, sa = math.cos(a), math.sin(a)
        at = lambda u, v: (x + ca * u - sa * v, y + sa * u + ca * v)
        spots = [at(u, v) for u in (-12, -6, 0, 6, 12) for v in (-8, -4, 0, 4, 8)]
        if any(used.at(*p) or green.at(*p) or bare.at(*p) or not land.at(*p) for p in spots):
            continue
        used.fill([at(-13, -9), at(13, -9), at(13, 9), at(-13, 9)])
        for v, turn in ((-5.2, math.pi / 2), (5.2, -math.pi / 2)):
            for k in range(9):
                if rnd.random() < 0.72:
                    px, py = at(-11 + k * 2.75, v + rnd.uniform(-0.3, 0.3))
                    prows.append((px, py, 0.05, a + turn + rnd.choice((0, math.pi)), 1, 1, 1, P[f"car{rnd.randrange(3)}"], _lin(rnd.choice(CARS)), rnd.random()))
    scatter("Props", props, prows, root)

    # ------------------------------------------------ planting
    if trees:
        lib = library("TreePieces")
        T = tree_pieces(lib, M)
        trows = []

        def plant(x, y, kinds, lo, hi):
            s = rnd.uniform(lo, hi) / 9.0
            trows.append((x, y, 0.05, rnd.uniform(0, 6.28), s * rnd.uniform(0.9, 1.15), s * rnd.uniform(0.9, 1.15), s, T[rnd.choice(kinds)], (1, 1, 1), rnd.random()))

        block = used.a
        for x, y, _ in tall_trees:
            if math.hypot(x, y) < reach and land.at(x, y):
                i, j = int(y + reach), int(x + reach)
                # the strip by the kerb is marked as road: only look for houses a little further on
                plant(x, y, ("rain", "rain2", "round", "round", "palm", "tall"), 5.5, 10.5) if not houses_at(site, x, y) else None
        step = 5.0
        m = int(2 * reach / step)
        for a in range(m):
            for b_ in range(m):
                x, y = -reach + (a + rnd.random()) * step, -reach + (b_ + rnd.random()) * step
                if math.hypot(x, y) > reach or not land.at(x, y) or used.at(x, y):
                    continue
                if any(used.at(x + dx, y + dy) for dx, dy in ((2.5, 0), (-2.5, 0), (0, 2.5), (0, -2.5))):
                    continue
                clump = math.sin(x * 0.021 + 1.3) * math.sin(y * 0.026 + 0.4) + 0.5 * math.sin(x * 0.06 + y * 0.05)
                if green.at(x, y):
                    if rnd.random() < 0.28 + 0.25 * clump:
                        plant(x, y, ("rain", "rain2", "round", "tall", "rain"), 7, 13)
                elif bare.at(x, y):
                    if rnd.random() < 0.09:
                        plant(x, y, ("round", "rain2", "tall"), 1.5, 6.5)
                elif rnd.random() < 0.16 + 0.22 * clump:
                    plant(x, y, ("rain", "rain2", "round", "tall", "palm"), 5, 11)
        # the plaza's own trees (blender/tower.py leaves an empty for each)
        inv = root.matrix_world.inverted()
        for e in bpy.context.scene.objects:
            if e.get("tree"):
                p = inv @ e.matrix_world.translation
                s = e["tree_h"] / 9.0
                trows.append((p.x, p.y, p.z, rnd.uniform(0, 6.28), s, s, s, T["palm" if e["tree"] == "palm" else "round"], (1, 1, 1), rnd.random()))
        scatter("Trees", lib, trows, root)
    build.trees = [(r[0], r[1], r[2], r[6], r[7]) for r in trows] if trees else []  # for the stand-ins (photo_city.py)
    g = bpy.data.objects.get("Land")
    if g:
        g.data.materials[0] = ground_mat()
    g = bpy.data.objects.get("Bare")
    if g:
        g.data.materials[0] = bare_mat()


_grid = {}


def houses_at(site, x, y):
    """Whether (x, y) is within a metre or two of a building."""
    if not _grid:
        m = Mask(1600.0)
        for b in site["buildings"]:
            p = [(px, -pz) for px, pz in C._pts(b["p"])]
            if len(p) > 2 and math.hypot(*p[0]) < 1600:
                m.fill(p)
        _grid["m"] = m
    m = _grid["m"]
    return any(m.at(x + dx, y + dy) for dx, dy in ((0, 0), (1.8, 0), (-1.8, 0), (0, 1.8), (0, -1.8)))
