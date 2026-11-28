#!/usr/bin/env python3
"""Generate cartoon explainer SVGs for the six bridge patterns.

These are drawings of the claim, not measurements: every dot is made up.
Run: python3 generate.py   (writes *.svg next to this script)
"""
import math
import random
from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(__file__).parent
W, H = 960, 560

# Deliberately not red/blue: the point is to get past the team colors.
A = "#2a9d8f"      # side A (left-leaning)
A_L = "#cfeae6"
B = "#e07a3f"      # side B (right-leaning)
B_L = "#f8dcc9"
COMMON = "#6a4c93"  # common ground
COMMON_L = "#e6dcf2"
INK = "#1f2430"
MUTED = "#6b7280"
FAINT = "#e5e7eb"
BG = "#fbfaf7"


def t(x, y, s, size=16, weight=400, fill=INK, anchor="start", italic=False):
    style = ' font-style="italic"' if italic else ""
    return (f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" '
            f'fill="{fill}" text-anchor="{anchor}"{style}>{escape(s)}</text>')


def lines(x, y, rows, size=15, lh=None, **kw):
    lh = lh or size * 1.35
    return "".join(t(x, y + i * lh, r, size, **kw) for i, r in enumerate(rows))


def frame(title, subtitle, body, caption, h=None):
    h = H if h is None else h
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h}" width="{W}" height="{h}" font-family="Inter, 'Helvetica Neue', Arial, sans-serif">
<rect width="{W}" height="{h}" fill="{BG}"/>
{t(40, 52, title, 28, 700)}
{t(40, 82, subtitle, 16, 400, MUTED)}
{body}
<line x1="40" y1="{h-58}" x2="{W-40}" y2="{h-58}" stroke="{FAINT}"/>
{t(40, h-30, caption, 15, 600, COMMON)}
{t(W-40, h-30, "Cartoon — illustrative, not data", 12, 400, MUTED, "end", True)}
</svg>
"""


def dot(x, y, c, r=5, op=1.0):
    return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="{c}" fill-opacity="{op}"/>'


def side_color(x01):
    """Dots left of center lean A, right lean B, with some mixing."""
    return A if x01 < 0.5 else B


def pill(x, y, w, h, fill, stroke=None, r=None):
    r = h / 2 if r is None else r
    s = f' stroke="{stroke}" stroke-width="2"' if stroke else ""
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"{s}/>'


def arrow(x1, y1, x2, y2, c=MUTED, w=2):
    ang = math.atan2(y2 - y1, x2 - x1)
    hx1 = x2 - 10 * math.cos(ang - 0.4)
    hy1 = y2 - 10 * math.sin(ang - 0.4)
    hx2 = x2 - 10 * math.cos(ang + 0.4)
    hy2 = y2 - 10 * math.sin(ang + 0.4)
    return (f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{c}" stroke-width="{w}"/>'
            f'<polygon points="{x2},{y2} {hx1:.1f},{hy1:.1f} {hx2:.1f},{hy2:.1f}" fill="{c}"/>')


# ---------------------------------------------------------------- 1
def compromise():
    """Same bell curve twice. Binary labels invent a 50/50; three labels show 10/80/10."""
    rnd = random.Random(1)
    x0, x1 = 70, 890
    bins = 40
    counts = [round(16 * math.exp(-((i - bins / 2 + 0.5) / 9.5) ** 2)) + 1 for i in range(bins)]
    bw = (x1 - x0) / bins
    people = []  # (x, stack, bin) — jitter stays inside the column
    for i, n in enumerate(counts):
        cx = x0 + (i + 0.5) * bw
        for k in range(n):
            people.append((cx + rnd.uniform(-1.5, 1.5), k, i))

    # Dividers sit in the gap between columns, so a column is never split.
    # 0–19 / 20–39 is exactly half the people. 0–9 / 10–29 / 30–39 is 9/81/9,
    # the nearest whole-column cut to 10/80/10.
    def gap_after(bin_index):
        return x0 + (bin_index + 1) * bw

    half, lo, hi = gap_after(19), gap_after(9), gap_after(29)

    def color_binary(bin_index):
        return A if bin_index <= 19 else B

    def color_tri(bin_index):
        if bin_index <= 9:
            return A
        if bin_index >= 30:
            return B
        return COMMON

    body = []

    def labeled_panel(header, ratio, base, color_fn, cuts_and_labels):
        """cuts_and_labels: list of (x_end, fill, stroke, text, text_color) covering [x0, x1]."""
        body.append(t(x0, base - 214, header, 16, 700))
        body.append(t(x1, base - 214, ratio, 16, 700, MUTED, "end"))
        top = base - 8 - (max(counts) - 1) * 11
        for xa, xb, fill, stroke, text, tc in cuts_and_labels:
            if xa > x0 + 1:
                body.append(
                    f'<line x1="{xa:.1f}" y1="{top - 6}" x2="{xa:.1f}" y2="{base + 4}" '
                    f'stroke="{INK}" stroke-dasharray="4 4" stroke-opacity="0.45"/>')
        for x, k, b in people:
            body.append(dot(x, base - 8 - k * 11, color_fn(b)))
        body.append(f'<line x1="{x0}" y1="{base+4}" x2="{x1}" y2="{base+4}" stroke="{INK}" stroke-width="2"/>')
        y = base + 18
        for xa, xb, fill, stroke, text, tc in cuts_and_labels:
            body.append(pill(xa + 3, y, xb - xa - 6, 28, fill, stroke, 6))
            body.append(t((xa + xb) / 2, y + 19, text, 13, 600, tc, "middle"))

    labeled_panel(
        "Same people, asked as a binary",
        "50 / 50",
        330,
        color_binary,
        [
            (x0, half, A_L, A, "pro-choice", A),
            (half, x1, B_L, B, "pro-life", B),
        ],
    )
    body.append(t((x0 + x1) / 2, 392, "same dots, same positions", 13, 600, MUTED, "middle", True))
    labeled_panel(
        "Same people, offered a middle",
        "10 / 80 / 10",
        640,
        color_tri,
        [
            (x0, lo, A_L, A, "extremely pro-choice", A),
            (lo, hi, COMMON_L, COMMON, "I'd be okay with ~14 weeks", COMMON),
            (hi, x1, B_L, B, "extremely pro-life", B),
        ],
    )
    return frame(
        "1 · Compromise in the middle",
        "Abortion. The shape doesn't move — the question does.",
        "".join(body),
        "Shape: “I'd be okay with X” — most people already live there; the binary hides them.",
        h=780,
    )


# ---------------------------------------------------------------- 2
def no_controversy():
    body = []
    x0, x1 = 230, 900
    span = x1 - x0

    def bar(y, parts, label, sub):
        body.append(t(40, y + 22, label, 17, 700))
        body.append(t(40, y + 42, sub, 13, 400, MUTED))
        x = x0
        for frac, fill, txt, tc in parts:
            w = span * frac
            body.append(f'<rect x="{x:.1f}" y="{y}" width="{w:.1f}" height="54" fill="{fill}"/>')
            if txt:
                body.append(t(x + w / 2, y + 33, txt, 14, 600, tc, "middle"))
            x += w

    bar(130, [(0.46, A, "“Defund the police!”", "white"),
              (0.08, COMMON_L, "", INK),
              (0.46, B, "“Police can do no wrong!”", "white")],
        "What you hear", "share of posts & coverage")
    bar(300, [(0.06, A, "", "white"),
              (0.88, COMMON_L, "Hold abusers accountable — and don't defund", COMMON),
              (0.06, B, "", "white")],
        "Who holds it", "share of people")
    # connectors between the two bars
    for xa, xb in ((x0 + span * 0.46, x0 + span * 0.06), (x0 + span * 0.54, x0 + span * 0.94)):
        body.append(f'<line x1="{xa:.1f}" y1="184" x2="{xb:.1f}" y2="300" stroke="{MUTED}" stroke-dasharray="4 4"/>')
    body.append(t(x0 + span / 2, 250, "the quiet consensus", 14, 600, COMMON, "middle", True))
    body.append(lines(x0, 400, ["Each side sees the other's loudest voices and assumes that's “them”.",
                                "Moderates differ mostly in emphasis (abuse vs. letting police work), not in policy."],
                      14, fill=MUTED))
    return frame(
        "2 · No major controversy",
        "A loud fringe on each side manufactures a fight most people aren't having.",
        "".join(body),
        "Shape: “Obviously [the thing nearly everyone already holds].”")


# ---------------------------------------------------------------- 3
def same_values():
    rnd = random.Random(3)
    body = []
    gw, gh, gy = 400, 270, 150
    left_x, right_x = 40, 520
    # Generate dots once (relative to grid origin) so both copies match.
    dots = []
    for _ in range(70):
        left = rnd.random() < 0.5
        crossover = rnd.random() >= 0.88
        col_left = left != crossover
        x = rnd.uniform(18, gw / 2 - 18) if col_left else rnd.uniform(gw / 2 + 18, gw - 18)
        y = rnd.uniform(18, gh - 18)
        # Values-disagreers ("rehab regardless" / "never release, rehab or not"):
        # chosen independently of who was out of place, never a crossover.
        values_diff = (not crossover) and rnd.random() < 0.13
        dots.append((x, y, A if left else B, values_diff))

    # Before: split by factual belief
    body.append(f'<rect x="{left_x}" y="{gy}" width="{gw}" height="{gh}" fill="white" stroke="{FAINT}"/>')
    body.append(f'<line x1="{left_x+gw/2}" y1="{gy}" x2="{left_x+gw/2}" y2="{gy+gh}" stroke="{FAINT}" stroke-width="2"/>')
    body.append(t(left_x + gw / 4, gy - 12, "Believes: rehab works", 13, 700, A, "middle"))
    body.append(t(left_x + 3 * gw / 4, gy - 12, "Believes: it doesn't", 13, 700, B, "middle"))
    body.append(t(left_x + gw / 4, gy + gh + 22, "→ “release & rehabilitate”", 13, 400, A, "middle"))
    body.append(t(left_x + 3 * gw / 4, gy + gh + 22, "→ “keep repeat offenders in”", 13, 400, B, "middle"))
    for x, y, c, _ in dots:
        body.append(dot(left_x + x, y + gy, c, 6))

    # After: same people, offered the conditional
    body.append(f'<rect x="{right_x}" y="{gy}" width="{gw}" height="{gh}" fill="white" stroke="{FAINT}"/>')
    body.append(t(right_x + gw / 2, gy - 12, "Offered the conditional instead", 13, 700, COMMON, "middle"))
    for x, y, c, vd in dots:
        body.append(dot(right_x + x, y + gy, c if vd else COMMON, 6))
    body.append(lines(right_x, gy + gh + 22, ["“If rehabilitation works, do more of it. If it doesn't,",
                                               "stop releasing repeat offenders on hope.”"], 13, weight=600, fill=COMMON))
    body.append(arrow(left_x + gw + 10, gy + gh / 2, right_x - 10, gy + gh / 2, COMMON, 2.5))
    return frame(
        "3 · Same values, different beliefs",
        "Policy follows from a factual belief. A conditional lets both columns sign.",
        "".join(body),
        "Shape: “If X is true, then Y.” The fight turns from “you're evil” into “you're mistaken”.")


# ---------------------------------------------------------------- 4
def misunderstanding():
    rnd = random.Random(4)
    body = []
    bw, bh, by = 270, 200, 210
    xs = [40, 345, 650]

    def box(x, stroke, dashed=False):
        d = ' stroke-dasharray="6 5"' if dashed else ""
        body.append(f'<rect x="{x}" y="{by}" width="{bw}" height="{bh}" rx="10" fill="white" stroke="{stroke}" stroke-width="2"{d}/>')

    def scatter(x, n, fill=None, ring=None, op=1.0):
        for _ in range(n):
            px, py = rnd.uniform(x + 16, x + bw - 16), rnd.uniform(by + 16, by + bh - 16)
            if ring:
                body.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="5.5" fill="none" stroke="{ring}" stroke-width="1.6" stroke-opacity="{op}"/>')
            else:
                body.append(dot(px, py, fill, 6, op))

    # 1. A's natural statement
    body.append(lines(xs[0], 130, ["A's natural statement"], 13, weight=700, fill=A))
    body.append(lines(xs[0], 154, ["“Diversity is good. Opposing", "immigration is just racism.”"], 14))
    box(xs[0], A)
    scatter(xs[0], 34, A)

    # 2. What A assumes B signs (ghost rings = expected, dots = actual)
    body.append(lines(xs[1], 130, ["What A thinks B believes"], 13, weight=700, fill=MUTED))
    body.append(lines(xs[1], 154, ["“Keep them out — they're", "the wrong race.”"], 14, italic=True, fill=MUTED))
    box(xs[1], MUTED, dashed=True)
    scatter(xs[1], 30, ring=B, op=0.35)
    scatter(xs[1], 3, B)
    body.append(t(xs[1] + bw / 2, by + bh + 22, "hollow = who A expects · filled = who's there", 12, 400, MUTED, "middle"))

    # 3. The argument B holds — and A might too
    body.append(lines(xs[2], 130, ["What B actually believes"], 13, weight=700, fill=COMMON))
    body.append(lines(xs[2], 154, ["“I value liberal culture; keep", "immigration low enough to assimilate.”"], 14))
    box(xs[2], COMMON)
    scatter(xs[2], 28, B)
    scatter(xs[2], 16, ring=A, op=0.9)
    body.append(t(xs[2] + bw / 2, by + bh + 22, "teal rings = A's who'd sign once they hear it", 12, 400, A, "middle"))

    body.append(lines(40, 462, ["A's surprise is double: (a) there's a persuasive argument they'd never heard,",
                                "and (b) much of B already believes it. The caricature in the middle barely matters."],
                      14, fill=INK))
    return frame(
        "4 · Misunderstandings",
        "A is fighting an empty box, and has never seen the full one.",
        "".join(body),
        "Shape: “Here's what I actually believe” — plus an argument that fits A's own values.")


# ---------------------------------------------------------------- 5
def unbundling():
    rnd = random.Random(5)
    body = []
    rx, rw, rh = 40, 880, 70
    mx = 470          # side A dot block
    mb = mx + 250     # side B dot block

    def row(y, name, verdict, vc, na, nb, stroke=FAINT, sw=1, size=15):
        body.append(f'<rect x="{rx}" y="{y}" width="{rw}" height="{rh}" rx="8" fill="white" stroke="{stroke}" stroke-width="{sw}"/>')
        body.append(t(rx + 16, y + 28, name, size, 600))
        body.append(lines(rx + 16, y + 48, verdict, 12, lh=15, weight=600, fill=vc))
        for n, c, ox in ((na, A, mx), (nb, B, mb)):
            signs = set(rnd.sample(range(16), n))
            for i in range(16):
                x = ox + (i % 8) * 20
                yy = y + 24 + (i // 8) * 22
                if i in signs:
                    body.append(dot(x, yy, c, 7))
                else:
                    body.append(f'<circle cx="{x}" cy="{yy}" r="6" fill="none" stroke="{c}" stroke-opacity="0.45" stroke-width="1.5"/>')

    body.append(t(mx, 118, "side A", 13, 700, A))
    body.append(t(mb, 118, "side B", 13, 700, B))
    body.append(t(rx, 118, "filled = would sign · hollow = wouldn't", 12, 400, MUTED))

    row(128, "“I support LGBT people”", ["The bundle. Looks like a clean 50 / 50."], MUTED, 16, 0,
        stroke=INK, sw=2, size=16)

    body.append(arrow(rx + 150, 204, rx + 150, 234, INK, 2.5))
    body.append(t(rx + 164, 224, "atomize", 13, 600, MUTED))
    body.append(t(rx + rw, 224, "Unbundled: one agreement, one real fight, one much smaller fight.",
                  14, 600, COMMON, "end"))

    atoms = [
        ("Be kind to LGB people", ["Both sides agree."], COMMON, 16, 15),
        ("Same-sex marriage", ["A real disagreement — but B is", "lukewarm, not hostile."], INK, 15, 6),
        ("Youth gender transition", ["Not much of a fight: few on A", "sign it either."], MUTED, 6, 1),
    ]
    for r, (name, verdict, vc, na, nb) in enumerate(atoms):
        row(242 + r * 80, name, verdict, vc, na, nb,
            stroke=COMMON if r == 0 else FAINT, sw=2 if r == 0 else 1)
    return frame(
        "5 · Coalition unbundling",
        "Bundles overstate support for each piece and hide the cross-partisan agreement inside.",
        "".join(body),
        "Shape: per-issue statements that reaffirm the rest — “still on my side, just more precise.”")


# ---------------------------------------------------------------- 6
def same_solution():
    body = []
    rnd = random.Random(6)
    a_sign = set(rnd.sample(range(16), 14))
    b_sign = set(rnd.sample(range(16), 13))
    # Attaching the other side's reason makes the policy look like their project.
    a_with_b = set(rnd.sample(sorted(a_sign), 2))
    b_with_a = set(rnd.sample(sorted(b_sign), 2))
    sign_rows(body, rnd, 120, [
        (["A's version: “Break up big tech — monopoly power", "hurts consumers and workers.”"],
         ["A's problem attached. B hears a different fight."], A, a_sign, b_with_a, False),
        (["B's version: “Break up big tech — the platforms", "censor disfavored voices.”"],
         ["B's problem attached. A hears a different fight."], B, a_with_b, b_sign, False),
        (["Both indirectly support: “Break up big tech.”"],
         ["Inferred from the A and B signatures above. Neither why is attached."], COMMON, a_sign, b_sign, True, True),
    ], rh=96, gap=12)
    return frame(
        "6 · Different problems, same solution",
        "Different motives converge on one policy. They just never noticed they agree.",
        "".join(body),
        "Shape: state the policy alone, with neither side's justification.")


# ------------------------------------------------- cross-cutting techniques
TA, TB = 580, 760   # dot blocks for side A / side B in technique rows


def signer_set(n, rnd):
    """None = not offered. An int is a random count. A set is those exact people."""
    if n is None or isinstance(n, set):
        return n
    return set(rnd.sample(range(16), n))


def implied_dot(x, y, c):
    """Dashed ring and a small core: counted, but not a signature of this text."""
    return (f'<circle cx="{x}" cy="{y}" r="7" fill="none" stroke="{c}" '
            f'stroke-width="1.5" stroke-dasharray="2.4 1.8"/>'
            f'<circle cx="{x}" cy="{y}" r="3" fill="{c}" fill-opacity="0.8"/>')


def sign_rows(body, rnd, y0, rows, rh=76, gap=10):
    """Rows of (statement lines, note lines, note colour, A signers, B signers, highlight).
    A signer count of None leaves that side's block empty (statement isn't offered to them).
    A seventh field, if true, draws signers as inferred support rather than signatures."""
    legend = "filled = would sign · hollow = wouldn't"
    if any(len(row) > 6 and row[6] for row in rows):
        legend += " · dashed = inferred"
    body.append(t(40, y0 - 10, legend, 12, 400, MUTED))
    body.append(t(TA, y0 - 10, "side A", 13, 700, A))
    body.append(t(TB, y0 - 10, "side B", 13, 700, B))
    for r, row in enumerate(rows):
        stmt, note, nc, na, nb, hl = row[:6]
        implied = len(row) > 6 and row[6]
        y = y0 + r * (rh + gap)
        stroke, sw = (COMMON, 2) if hl else (FAINT, 1)
        body.append(f'<rect x="40" y="{y}" width="880" height="{rh}" rx="8" fill="white" stroke="{stroke}" stroke-width="{sw}"/>')
        body.append(lines(56, y + 24, stmt, 14, lh=18, weight=600))
        body.append(lines(56, y + 26 + 18 * len(stmt), note, 12, lh=15, weight=600, fill=nc))
        for n, c, ox in ((na, A, TA), (nb, B, TB)):
            signs = signer_set(n, rnd)
            if signs is None:
                body.append(t(ox + 70, y + rh / 2 + 5, "—", 14, 400, FAINT, "middle"))
                continue
            for i in range(16):
                x = ox + (i % 8) * 20
                yy = y + rh / 2 - 11 + (i // 8) * 22
                if i not in signs:
                    body.append(f'<circle cx="{x}" cy="{yy}" r="6" fill="none" stroke="{c}" stroke-opacity="0.45" stroke-width="1.5"/>')
                elif implied:
                    body.append(implied_dot(x, yy, c))
                else:
                    body.append(dot(x, yy, c, 7))


WATER = "#dbe9f4"
LAND = "#efe6d2"
NO = "#d62828"


def landscape(body, x, y, w, h, a_moved=False, b_moved=False, seed=21):
    """Two banks and an empty island between them; dots for each side."""
    rnd = random.Random(seed)  # same seed -> same people in every copy
    body.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{WATER}"/>')
    bank = w * 0.27
    body.append(f'<rect x="{x}" y="{y}" width="{bank:.1f}" height="{h}" rx="8" fill="{LAND}"/>')
    body.append(f'<rect x="{x+w-bank:.1f}" y="{y}" width="{bank:.1f}" height="{h}" rx="8" fill="{LAND}"/>')
    ix, iw = x + w / 2, w * 0.17
    body.append(f'<ellipse cx="{ix:.1f}" cy="{y+h/2:.1f}" rx="{iw:.1f}" ry="{h*0.36:.1f}" fill="{LAND}"/>')
    r = max(2.5, w / 70)
    for side, moved, c in ((0, a_moved, A), (1, b_moved, B)):
        for _ in range(14):
            go = moved and rnd.random() < 0.8
            u, v = rnd.random(), rnd.random()
            if go:  # left half of island for A, right half for B
                px = ix + (-1 if side == 0 else 1) * (0.15 + 0.6 * u) * iw * 0.95
                py = y + h / 2 + (v - 0.5) * h * 0.5
            else:
                bx = x if side == 0 else x + w - bank
                px = bx + r + 2 + u * (bank - 2 * r - 4)
                py = y + r + 3 + v * (h - 2 * r - 6)
            body.append(dot(px, py, c, r))


def person(body, x, y, c, s=1.0):
    body.append(f'<circle cx="{x}" cy="{y}" r="{9*s}" fill="{c}"/>')
    body.append(f'<path d="M{x-14*s} {y+34*s} Q{x-14*s} {y+12*s} {x} {y+12*s} Q{x+14*s} {y+12*s} {x+14*s} {y+34*s} Z" fill="{c}"/>')


def no_sign(body, cx, cy, r):
    d = r * 0.707
    body.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{NO}" stroke-width="5" stroke-opacity="0.85"/>')
    body.append(f'<line x1="{cx-d:.1f}" y1="{cy-d:.1f}" x2="{cx+d:.1f}" y2="{cy+d:.1f}" stroke="{NO}" stroke-width="5" stroke-opacity="0.85"/>')


def bilateral():
    body = []
    heads = [(40, "1 · Today", "Each side on its own bank. The island is empty."),
             (350, "2 · Moving alone", "Each pictures moving while the other stays put."),
             (660, "3 · Offered together", "Both say the same thing to each other.")]
    for x, h1, h2 in heads:
        body.append(t(x, 122, h1, 16, 700))
        body.append(t(x, 142, h2, 12, 400, MUTED))

    # Stage 1
    landscape(body, 40, 200, 260, 150)

    # Stage 2: thought bubbles with a red "no"
    for (bx, by, px, py, c, am, bm) in ((385, 168, 336, 300, A, True, False),
                                        (370, 330, 640, 462, B, False, True)):
        body.append(pill(bx - 10, by - 8, 240, 116, "white", c, 18))
        landscape(body, bx, by, 220, 100, am, bm)
        no_sign(body, bx + 110, by + 50, 44)
        # thought trail
        tx, ty = (bx - 4, by + 104) if c == A else (bx + 224, by + 104)
        for k, rr in enumerate((6, 4, 3)):
            body.append(f'<circle cx="{tx + (px - tx) * (k + 1) / 4:.1f}" cy="{ty + (py - 6 - ty) * (k + 1) / 4:.1f}" r="{rr}" fill="white" stroke="{c}" stroke-width="1.5"/>')
        person(body, px, py, c, 0.8)

    # Stage 3: one shared speech bubble
    sx, sy, sw, sh = 668, 175, 252, 150
    body.append(f'<polygon points="{sx+50},{sy+sh+6} {sx+80},{sy+sh+6} {sx+28},{sy+sh+58}" fill="white" stroke="{COMMON}" stroke-width="2"/>')
    body.append(f'<polygon points="{sx+sw-80},{sy+sh+6} {sx+sw-50},{sy+sh+6} {sx+sw-28},{sy+sh+58}" fill="white" stroke="{COMMON}" stroke-width="2"/>')
    body.append(pill(sx - 8, sy - 8, sw + 16, sh + 16, "white", COMMON, 18))
    landscape(body, sx, sy, sw, sh, True, True)
    person(body, sx + 22, sy + sh + 68, A)
    person(body, sx + sw - 22, sy + sh + 68, B)
    body.append(t(sx + sw / 2, sy + sh + 92, "“I'll move if you move.”", 14, 700, COMMON, "middle"))
    return frame(
        "Technique · Conditional / bilateral assurance",
        "Nobody wants to move to the middle alone. Offered as a pair, the move is safe.",
        "".join(body),
        "Shape: “I'll accept Y, as long as you're also accepting X.”")


def horns(body, x, y, s=1.0):
    for d in (-1, 1):
        body.append(f'<polygon points="{x+d*4*s},{y-7*s} {x+d*9*s},{y-4*s} {x+d*9*s},{y-17*s}" fill="{NO}"/>')


def halo(body, x, y, s=1.0):
    body.append(f'<ellipse cx="{x}" cy="{y-15*s}" rx="{10*s}" ry="{3*s}" fill="none" stroke="#e9b949" stroke-width="2.5"/>')


def fine_print(body, x, y, w, n, colors):
    body.append(f'<rect x="{x}" y="{y}" width="{w}" height="{n*9+8}" rx="3" fill="white" stroke="{MUTED}"/>')
    for i in range(n):
        c = colors[i % len(colors)]
        body.append(f'<circle cx="{x+7}" cy="{y+8+i*9}" r="2" fill="{c}"/>')
        body.append(f'<line x1="{x+13}" y1="{y+8+i*9}" x2="{x+w-6-(i*7)%15}" y2="{y+8+i*9}" stroke="{FAINT}" stroke-width="3"/>')


def speech(body, x, y, w, h, rows, stroke, ax, bx, size=13):
    """Shared speech bubble with tails toward two speakers at ax and bx."""
    for tx in (ax, bx):
        cx = min(max(tx, x + 30), x + w - 30)
        body.append(f'<polygon points="{cx-10},{y+h-2} {cx+10},{y+h-2} {tx},{y+h+26}" fill="white" stroke="{stroke}" stroke-width="2"/>')
    body.append(pill(x, y, w, h, "white", stroke, 12))
    body.append(lines(x + w / 2, y + 22, rows, size, lh=size * 1.3, weight=600, anchor="middle"))


def defer_details():
    body = []
    heads = [(40, "1 · Concise, but suspicious", "Each imagines the other's fine print."),
             (350, "2 · Spell it all out", "Now they fight over the list."),
             (660, "3 · Concise + good faith", "Details deferred, with a pledge.")]
    for x, h1, h2 in heads:
        body.append(t(x, 122, h1, 16, 700))
        body.append(t(x, 142, h2, 12, 400, MUTED))
    py = 430  # speakers' head height

    # Panel 1: same short proposal, devilish imagined fine print
    for (bx, me, other) in ((40, A, B), (175, B, A)):
        body.append(pill(bx, 158, 125, 140, "white", me, 16))
        person(body, bx + 34, 205, other, 0.9)
        horns(body, bx + 34, 205, 0.9)
        fine_print(body, bx + 62, 172, 52, 12, [other])
        no_sign(body, bx + 104, 280, 15)
    for k, (cx, cy) in enumerate(((95, 318), (90, 334))):
        body.append(f'<circle cx="{cx}" cy="{cy}" r="{5-k*1.5}" fill="white" stroke="{A}" stroke-width="1.5"/>')
    for k, (cx, cy) in enumerate(((245, 318), (250, 334))):
        body.append(f'<circle cx="{cx}" cy="{cy}" r="{5-k*1.5}" fill="white" stroke="{B}" stroke-width="1.5"/>')
    speech(body, 60, 350, 220, 30, ["“Punish cops who abuse power.”"], MUTED, 80, 260, 12)
    person(body, 80, py, A)
    person(body, 260, py, B)

    # Panel 2: the big long proposal
    fine_print(body, 375, 160, 210, 24, [A, B])
    body.append(t(480, 158 + 24 * 9 + 30, "“Punish cops who do A, B, C, D, E, …”", 12, 600, INK, "middle"))
    no_sign(body, 480, 270, 80)
    person(body, 390, py, A)
    person(body, 570, py, B)

    # Panel 3: concise + good-faith pledge
    speech(body, 668, 200, 252, 150,
           ["“Punish cops who abuse", "their power. Details later —", "in the ordinary, reasonable", "sense. I'm acting in", "good faith.”"],
           COMMON, 690, 898, 13)
    for x, c in ((690, A), (898, B)):
        person(body, x, py, c)
        halo(body, x, py)
    body.append(f'<path d="M780 408 l14 14 l28 -30" fill="none" stroke="{COMMON}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>')
    return frame(
        "Technique · Defer the details",
        "The devil is in the details — so pledge good faith instead of enumerating them.",
        "".join(body),
        "Shape: “[agreement]. Details later — in the ordinary sense, in good faith.”")


def reservations():
    body = []
    rnd = random.Random(13)
    a_sign = set(rnd.sample(range(16), 15))
    b_sign = set(rnd.sample(range(16), 15))
    # The bare statement is harder to sign, so its signers are a subset of
    # the people who sign the reservation-named versions below.
    bare_a = set(rnd.sample(sorted(a_sign), 4))
    bare_b = set(rnd.sample(sorted(b_sign), 3))
    sign_rows(body, rnd, 120, [
        (["“I'd be okay with allowing abortion until 14 weeks.”"],
         ["Reads like the signer's ideal. It isn't."], MUTED, bare_a, bare_b, False),
        (["A signs: “I'd prefer fewer restrictions, but I'd be okay", "with allowing abortion until 14 weeks.”"],
         ["Names A's specific reservation."], A, a_sign, None, False),
        (["B signs: “I'd prefer fewer abortions, but I'd be okay", "with allowing abortion until 14 weeks.”"],
         ["Names B's specific reservation."], B, None, b_sign, False),
        (["Both indirectly support: “This isn't my ideal, but I'd be okay", "with allowing abortion until 14 weeks.”"],
         ["Inferred from the A and B signatures above."], COMMON, a_sign, b_sign, True, True),
    ], rh=72, gap=10)
    return frame(
        "Technique · Expressing reservations",
        "A commonality is rarely anyone's ideal. Saying so makes it easier to sign.",
        "".join(body),
        "Shape: “I've got my own views on [the details], but I do agree that [the commonality].”")


PATTERNS = {
    "1-compromise-in-the-middle": compromise,
    "2-no-major-controversy": no_controversy,
    "3-same-values-different-beliefs": same_values,
    "4-misunderstandings": misunderstanding,
    "5-coalition-unbundling": unbundling,
    "6-different-problems-same-solution": same_solution,
    "t1-bilateral-assurance": bilateral,
    "t2-defer-the-details": defer_details,
    "t3-expressing-reservations": reservations,
}

if __name__ == "__main__":
    for name, fn in PATTERNS.items():
        (OUT / f"{name}.svg").write_text(fn())
        print("wrote", name)
