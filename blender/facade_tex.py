"""The site's LED facade (src/scene/tower/materials.ts) as images, for Cycles stills.

The site draws the media mesh in a shader; here the same maths runs once in
numpy (one frame, time T) over the unrolled facade: u = metres round the
perimeter (N, W, S, E faces, as the shader counts them), y = height in metres.
Two images come out:
  led    the media image (no dot grid: the material draws the dots), alpha = mesh cover
  rooms  the glazing behind: lit rooms between mullions and slab bands
The material in render.py maps them with a UV layer written the same way.
"""

import numpy as np

PX = 8.0  # pixels per metre
U0, U_MAX = -6.0, 176.0  # u runs from about -3 (podium overhang) to 167
Y0, Y1 = -9.0, 182.0
TOWER_HALF = (24.7, 16.05)


def _h21(x, y):
    v = np.sin(x * 127.1 + y * 311.7) * 43758.5453
    return v - np.floor(v)


def _noise(x, y):
    ix, iy = np.floor(x), np.floor(y)
    fx, fy = x - ix, y - iy
    fx = fx * fx * (3 - 2 * fx)
    fy = fy * fy * (3 - 2 * fy)
    a, b = _h21(ix, iy), _h21(ix + 1, iy)
    c, d = _h21(ix, iy + 1), _h21(ix + 1, iy + 1)
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy


def _fbm(x, y):
    v, a = 0.0, 0.5
    for _ in range(4):
        v = v + a * _noise(x, y)
        x, y = x * 2.1, y * 2.1
        a *= 0.5
    return v


def _ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def _mix(c, col, k):
    return c + (np.array(col)[None, None, :] - c) * k[..., None]


def led_image(q_x, q_y, T, planet_y, swoosh_y, top):
    hx, hz = TOWER_HALF
    t = T * 0.05
    per = 4.0 * (hx + hz)
    bg = _fbm(q_x * 0.02 + t * 0.5, q_y * 0.015 - t * 0.3)
    c = _mix(np.broadcast_to(np.array([0.10, 0.04, 0.24]), q_x.shape + (3,)).copy(), [0.32, 0.20, 0.56], _ss(0.3, 0.8, bg))
    up = T * 0.35
    f1 = _fbm(q_x * 0.03 - t * 0.4 + 7, (q_y - up) * 0.024 + 7)
    f2 = _fbm(q_x * 0.05 + t * 0.6 + 19, (q_y - up * 1.4) * 0.04 + 19)
    f3 = _fbm(q_x * 0.045 - t * 0.3 + 31, (q_y - up * 0.8) * 0.035 + 31)
    f4 = _fbm(q_x * 0.04 + t * 0.5 + 43, (q_y - up * 1.2) * 0.03 + 43)
    c = _mix(c, [0.85, 0.22, 0.62], _ss(0.45, 0.75, f1) * 0.9)
    c = _mix(c, [0.98, 0.55, 0.80], _ss(0.58, 0.82, f2) * 0.8)
    c = _mix(c, [1.00, 0.45, 0.45], _ss(0.62, 0.86, f3) * 0.65)
    c = _mix(c, [0.30, 0.45, 1.00], _ss(0.62, 0.86, f4) * 0.6)
    g = _noise(q_x * 0.18 + 61, (q_y - T * 0.8) * 0.18 + 61)
    glint = _ss(0.78, 0.95, g) * (0.5 + 0.5 * np.sin(T * 1.7 + g * 30.0))
    c = _mix(c, [0.35, 0.95, 1.0], glint * 0.7)
    sw = q_y - (swoosh_y + 14.0 * np.sin(q_x * 0.035 + t * 1.5))
    c = _mix(c, [0.20, 0.92, 1.0], np.exp(-sw * sw / 26.0) * 0.8)
    # pale planet on the west face
    dx, dy = q_x - (2.0 * hx + hz * 0.9), q_y - planet_y
    r = np.sqrt(dx * dx + dy * dy) / 15.0
    inside = r < 1.0
    shade = 0.55 + 0.45 * np.sqrt(np.clip(1.0 - r * r, 0, 1))
    pf = _fbm(dx * 0.15 + t * 2.0, dy * 0.15)
    planet = (np.array([0.55, 0.38, 0.62]) + (np.array([0.95, 0.82, 0.92]) - np.array([0.55, 0.38, 0.62])) * (pf * shade)[..., None]) * shade[..., None]
    k = np.where(inside, _ss(1.0, 0.95, r), 0.0)
    c = c + (planet - c) * k[..., None]
    return np.clip(c, 0, 4)


def build(levels, T=40.0):
    """levels: spec.json levels. Returns (led RGBA, rooms RGBA) float32 arrays, rows bottom-up."""
    W, H = int((U_MAX - U0) * PX), int((Y1 - Y0) * PX)
    u = U0 + (np.arange(W) + 0.5) / PX
    y = Y0 + (np.arange(H) + 0.5) / PX
    U, Y = np.meshgrid(u, y)
    el = {l["id"]: l["elevation"] for l in levels}
    top = el["29"]
    planet_y = el["7"] + (el["29"] - el["7"]) * 0.55
    swoosh_y = el["7"] + (el["29"] - el["7"]) * 0.3

    # per row: how much of the mesh covers it, and how many rooms are lit (facade.ts facadeFor)
    LED = {"basement": 0, "lobby": 0, "mice": 0, "rooftop": 0}
    WIN = {"basement": 0.0, "lobby": 0.95, "retail": 0.35, "carpark": 0.35, "mice": 0.8, "rooftop": 0.9}
    cover = np.zeros(H)
    windows = np.zeros(H)
    for l in levels:
        rows = (y >= l["elevation"]) & (y < l["elevation"] + l["height"])
        cover[rows] = LED.get(l["zone"], 1) * (1.0 if l["elevation"] < top else 0.0)
        windows[rows] = WIN.get(l["zone"], 0.5)
    cover2 = np.broadcast_to(cover[:, None], (H, W))
    win2 = np.broadcast_to(windows[:, None], (H, W))

    led = led_image(U, Y, T, planet_y, swoosh_y, top) * 1.7

    # rooms behind the glass: 1.5 m module, 4.6 m floors, rooms span two modules
    gx, gy = U / 1.5, Y / 4.6
    fx, fy = gx - np.floor(gx), gy - np.floor(gy)
    cx, cy = np.floor(U / 3.0), np.floor(Y / 4.6)
    mullion = 1 - _ss(0, 0.035, fx) * _ss(1, 0.965, fx)
    slab = 1 - _ss(0, 0.11, fy) * _ss(1, 0.985, fy)
    pane = (1 - mullion) * (1 - slab)
    lit = (_h21(cx, cy) >= 1 - win2).astype(float)
    warm = _h21(cx + 11, cy + 11)
    lamp = np.where((warm >= 0.7)[..., None], np.array([0.95, 0.9, 0.82]), np.array([1.0, 0.72, 0.45]))
    curtain = _h21(cx + 5, cy + 5) >= 0.65
    ceiling = _ss(0.55, 0.88, fy)
    room = (0.18 + 0.3 * _h21(cx + 3, cy + 3)) * np.where(curtain, 0.55, 0.6 + 0.6 * ceiling)
    rooms = lamp * (pane * lit * room)[..., None] * (1 - cover2[..., None] * 0.9)

    led_rgba = np.concatenate([led, cover2[..., None]], axis=2).astype(np.float32)
    frame = np.clip(mullion * (1 - slab) + slab, 0, 1)  # dark aluminium + spandrel, for the material
    rooms_rgba = np.concatenate([rooms, frame[..., None]], axis=2).astype(np.float32)
    return led_rgba, rooms_rgba, W, H


def perimeter_u(x, z, nx, nz, hx, hz):
    """Same perimeter coordinate as the site shader (tower space, three axes)."""
    if abs(nz) > abs(nx):
        return hx - x if nz < 0 else 2 * hx + 2 * hz + (x + hx)
    return 2 * hx + (z + hz) if nx < 0 else 4 * hx + 2 * hz + (hz - z)
