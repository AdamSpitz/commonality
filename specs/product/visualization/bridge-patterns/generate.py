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


def frame(title, subtitle, body, caption):
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="Inter, 'Helvetica Neue', Arial, sans-serif">
<rect width="{W}" height="{H}" fill="{BG}"/>
{t(40, 52, title, 28, 700)}
{t(40, 82, subtitle, 16, 400, MUTED)}
{body}
<line x1="40" y1="{H-58}" x2="{W-40}" y2="{H-58}" stroke="{FAINT}"/>
{t(40, H-30, caption, 15, 600, COMMON)}
{t(W-40, H-30, "Cartoon — illustrative, not data", 12, 400, MUTED, "end", True)}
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
    rnd = random.Random(1)
    x0, x1 = 80, 880
    base = 400
    body = []
    # Population: beeswarm-ish columns over a bell curve.
    bins = 40
    counts = [round(16 * math.exp(-((i - bins / 2 + 0.5) / 9.5) ** 2)) + 1 for i in range(bins)]
    bw = (x1 - x0) / bins
    for i, n in enumerate(counts):
        cx = x0 + (i + 0.5) * bw
        for k in range(n):
            body.append(dot(cx + rnd.uniform(-1.5, 1.5), base - 8 - k * 11, side_color(i / bins)))
    body.append(f'<line x1="{x0}" y1="{base+4}" x2="{x1}" y2="{base+4}" stroke="{INK}" stroke-width="2"/>')
    body.append(t(x0, base + 26, "← Fewer restrictions", 14, 600, A))
    body.append(t(x1, base + 26, "More restrictions →", 14, 600, B, "end"))
    body.append(t((x0 + x1) / 2, base + 26, "e.g. abortion: legal until week …", 13, 400, MUTED, "middle"))

    # Acceptance windows
    def window(xa, xb, y, fill, stroke, label, lc):
        body.append(pill(xa, y, xb - xa, 26, fill, stroke, 6))
        body.append(t((xa + xb) / 2, y + 18, label, 14, 600, lc, "middle"))

    window(x0, 470, 112, A_L, A, "Natural A: “No restrictions”", A)
    window(490, x1, 112, B_L, B, "Natural B: “Ban it”", B)
    body.append(t(480, 108, "50 / 50 fight", 13, 700, MUTED, "middle"))
    window(250, 710, 150, COMMON_L, COMMON, "Common ground: “I'd be okay with ~14 weeks”", COMMON)
    # dashed guides
    for gx in (250, 710):
        body.append(f'<line x1="{gx}" y1="176" x2="{gx}" y2="{base}" stroke="{COMMON}" stroke-dasharray="4 4"/>')
    body.append(t(165, 300, "pole", 13, 600, MUTED, "middle", True))
    body.append(t(795, 300, "pole", 13, 600, MUTED, "middle", True))
    return frame(
        "1 · Compromise in the middle",
        "Same people, different proposal. The split comes from the options on offer.",
        "".join(body),
        "Shape: “I'd be okay with X” — X sits in the overlap of the moderates' windows.")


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
    body.append(pill(40, 150, 300, 110, A_L, A, 14))
    body.append(t(60, 180, "Side A's problem", 13, 700, A))
    body.append(lines(60, 208, ["Monopoly power hurts", "consumers and workers."], 16))
    body.append(pill(40, 330, 300, 110, B_L, B, 14))
    body.append(t(60, 360, "Side B's problem", 13, 700, B))
    body.append(lines(60, 388, ["The platforms censor", "disfavored voices."], 16))

    # flows
    body.append(f'<path d="M340 205 C 470 205, 470 295, 590 295" fill="none" stroke="{A}" stroke-width="14" stroke-opacity="0.55"/>')
    body.append(f'<path d="M340 385 C 470 385, 470 295, 590 295" fill="none" stroke="{B}" stroke-width="14" stroke-opacity="0.55"/>')

    body.append(pill(590, 235, 330, 120, COMMON_L, COMMON, 14))
    body.append(t(610, 266, "Common ground — the policy itself", 13, 700, COMMON))
    body.append(lines(610, 298, ["“Break up / heavily regulate", "big tech.”"], 18, weight=600))
    body.append(lines(590, 395, ["No values reconciled, no facts corrected.", "Neither side's “why” is attached."], 13, fill=MUTED))
    return frame(
        "6 · Different problems, same solution",
        "Different motives converge on one policy. They just never noticed they agree.",
        "".join(body),
        "Shape: state the policy alone, with neither side's justification.")


PATTERNS = {
    "1-compromise-in-the-middle": compromise,
    "2-no-major-controversy": no_controversy,
    "3-same-values-different-beliefs": same_values,
    "4-misunderstandings": misunderstanding,
    "5-coalition-unbundling": unbundling,
    "6-different-problems-same-solution": same_solution,
}

if __name__ == "__main__":
    for name, fn in PATTERNS.items():
        (OUT / f"{name}.svg").write_text(fn())
        print("wrote", name)
