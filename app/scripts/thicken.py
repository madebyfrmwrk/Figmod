# Thickens an outline drawn as one filled even-odd path: the filled region is grown by a distance on every side,
# with round joins, so the line gains twice that in weight and keeps its centre. Curves are sampled finely.
import sys, re, pyclipper
from svgelements import Path, Move, Close
src, out, grow = sys.argv[1], sys.argv[2], float(sys.argv[3])
svg = open(src).read()
d = re.search(r'\sd="([^"]+)"', svg).group(1); size = float(re.search(r'viewBox="0 0 ([\d.]+)', svg).group(1))
S = 1000.0                                   # clipper works in integers
polys, cur = [], []
for seg in Path(d):
    if isinstance(seg, Move):
        if cur: polys.append(cur)
        cur = [(seg.end.x, seg.end.y)]
    elif isinstance(seg, Close):
        if cur: polys.append(cur); cur = []
    else:
        n = max(2, int(seg.length(error=1e-4) / 1.0))
        cur += [(seg.point(i / n).x, seg.point(i / n).y) for i in range(1, n + 1)]
if cur: polys.append(cur)
scaled = [[(round(x * S), round(y * S)) for x, y in p] for p in polys]
c = pyclipper.Pyclipper(); c.AddPaths(scaled, pyclipper.PT_SUBJECT, True)
region = c.Execute(pyclipper.CT_UNION, pyclipper.PFT_EVENODD, pyclipper.PFT_EVENODD)
o = pyclipper.PyclipperOffset(arc_tolerance=0.05 * S); o.AddPaths(region, pyclipper.JT_ROUND, pyclipper.ET_CLOSEDPOLYGON)
grown = o.Execute(grow * S)
path = ''.join('M' + 'L'.join('%.2f %.2f' % (x / S, y / S) for x, y in p) + 'Z' for p in grown)
open(out, 'w').write('<svg width="%g" height="%g" viewBox="%g %g %g %g" fill="none" xmlns="http://www.w3.org/2000/svg">\n<path d="%s" fill-rule="nonzero" fill="white"/>\n</svg>\n' % (size, size, -grow, -grow, size + 2 * grow, size + 2 * grow, path))
print('contours', len(polys), '->', len(grown), '| points', sum(len(p) for p in grown))
