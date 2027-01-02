# Words that are already part of the picture: a news strap, captions burned into the file, a title. Nothing is read;
# only where they stand, as fractions of the frame. Letters are many short strong edges in an even row, and writing that
# was laid on a video stays exactly in place while the picture behind it moves.
# usage: burned.py ffmpeg file from seconds width height  ->  {"boxes": [[x0, y0, x1, y1], ...]}
import json
import subprocess
import sys

import cv2
import numpy as np

ff, src, start, dur, w, h = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6])
fps = max(0.5, min(4.0, 9.0 / max(0.5, dur)))
raw = subprocess.run([ff, "-v", "error", "-ss", str(start), "-t", str(dur), "-i", src, "-vf", f"fps={fps},scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE).stdout
frames = np.frombuffer(raw[: len(raw) // (w * h) * (w * h)], np.uint8).reshape(-1, h, w)


def rows(g):
    """Boxes of what looks like a line of writing in one frame."""
    edge = cv2.morphologyEx(g, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    _, ink = cv2.threshold(edge, 70, 255, cv2.THRESH_BINARY)
    line = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((3, 17), np.uint8))
    line = cv2.morphologyEx(line, cv2.MORPH_OPEN, np.ones((5, 9), np.uint8))
    out = []
    n, _, st, _ = cv2.connectedComponentsWithStats(line)
    for x, y, bw, bh, area in st[1:]:
        if bh < h * 0.012 or bh > h * 0.11 or bw < bh * 3 or bw < w * 0.1 or area < bw * bh * 0.55:
            continue
        # Upright strokes: a row of letters goes light and dark many times along its middle.
        mid = g[y + bh // 3 : y + max(bh // 3 + 1, bh * 2 // 3), x : x + bw].astype(np.int16)
        flips = (np.abs(np.diff(mid, axis=1)) > 45).sum(axis=1).mean() if mid.size else 0
        if flips < max(6, bw / bh * 1.6):
            continue
        out.append((x, y, x + bw, y + bh))
    return out


def same(a, b):
    i = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return i / max(1, (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i)


found = [rows(f) for f in frames]
keep = []
for i, boxes in enumerate(found):
    for b in boxes:
        if any(same(b, k) > 0.5 for k in keep):
            continue
        # Seen again in the same place in the frame before or after (captions change their words, not their row).
        near = [x for j in (i - 1, i + 1) if 0 <= j < len(found) for x in found[j]]
        if any(abs(b[1] - x[1]) <= 3 and abs(b[3] - x[3]) <= 3 and min(b[2], x[2]) > max(b[0], x[0]) for x in near):
            keep.append(b)
print(json.dumps({"boxes": [[round(x0 / w, 4), round(y0 / h, 4), round(x1 / w, 4), round(y1 / h, 4)] for x0, y0, x1, y1 in keep[:24]]}))
