import { useLayoutEffect, useRef, useState } from "react";

// Panel links: white connectors between two panels, stored on the page as
// page.links = [{ id, a, b }] (panel ids). Made by selecting a panel and Ctrl+clicking
// another; removed by Ctrl+clicking the same pair again, or the × that appears on a link
// while one of its panels is selected. A link only ever runs through the gutters between
// panels — never across a panel's artwork — so it guides the eye without covering anything.
//
// Rendered as plain absolutely-positioned divs (one per straight segment) rather than an
// SVG, so html2canvas reproduces them exactly in PDF/CBZ/EPUB exports.

const GUTTER = 10; // matches .page-canvas gap/padding — gutter centre lines sit GUTTER/2 out
const LINE = 4; // white core thickness in px
const EDGE = 1.5; // black edge on each long side, so the link still shows on a white page
const TURN_PENALTY = 30; // prefer fewer corners over a slightly shorter path
const EPS = 0.5;

// Does an axis-aligned segment pass through the inside of rect r?
function segHitsRect(x1, y1, x2, y2, r) {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return maxX > r.l + EPS && minX < r.r - EPS && maxY > r.t + EPS && minY < r.b - EPS;
}

const pointInside = (x, y, r) => x > r.l + EPS && x < r.r - EPS && y > r.t + EPS && y < r.b - EPS;
const intersects = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

// The four exits of a panel: a point on each edge's middle, plus the point half a gutter
// outside it (where the route starts/ends), plus the outward direction.
function ports(r) {
  const cx = (r.l + r.r) / 2;
  const cy = (r.t + r.b) / 2;
  const h = GUTTER / 2;
  return [
    { edge: [cx, r.t], out: [cx, r.t - h], dir: "u" },
    { edge: [cx, r.b], out: [cx, r.b + h], dir: "d" },
    { edge: [r.l, cy], out: [r.l - h, cy], dir: "l" },
    { edge: [r.r, cy], out: [r.r + h, cy], dir: "r" },
  ];
}

const OPPOSITE = { u: "d", d: "u", l: "r", r: "l" };

function simplify(points) {
  const out = [];
  for (const p of points) {
    const n = out.length;
    if (n && Math.abs(out[n - 1][0] - p[0]) < 0.01 && Math.abs(out[n - 1][1] - p[1]) < 0.01) continue;
    if (n >= 2) {
      const [a, b] = [out[n - 2], out[n - 1]];
      const collinear = (Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - p[0]) < 0.01) || (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - p[1]) < 0.01);
      if (collinear) {
        out[n - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

// Direct bridge across the gutter when the two panels face each other (one above the
// other with overlapping columns, or side by side with overlapping rows).
function straightRoute(A, B, obstacles) {
  const tries = [0.5, 0.3, 0.7, 0.15, 0.85];
  const ol = Math.max(A.l, B.l);
  const or = Math.min(A.r, B.r);
  if (or - ol > 12) {
    const [y1, y2] = B.t >= A.b ? [A.b, B.t] : A.t >= B.b ? [A.t, B.b] : [null, null];
    if (y1 != null) {
      for (const f of tries) {
        const x = ol + (or - ol) * f;
        if (!obstacles.some((r) => segHitsRect(x, y1, x, y2, r))) return [[x, y1], [x, y2]];
      }
    }
  }
  const ot = Math.max(A.t, B.t);
  const ob = Math.min(A.b, B.b);
  if (ob - ot > 12) {
    const [x1, x2] = B.l >= A.r ? [A.r, B.l] : A.l >= B.r ? [A.l, B.r] : [null, null];
    if (x1 != null) {
      for (const f of tries) {
        const y = ot + (ob - ot) * f;
        if (!obstacles.some((r) => segHitsRect(x1, y, x2, y, r))) return [[x1, y], [x2, y]];
      }
    }
  }
  return null;
}

// Orthogonal route through the gutters: Dijkstra over a grid made of every gutter centre
// line (each panel edge ± half a gutter) and the panels' own port lines, with a cost per
// corner so it picks clean L/Z shapes.
function gutterRoute(A, B, obstacles, W, H) {
  const h = GUTTER / 2;
  const xsSet = new Set([h, W - h]);
  const ysSet = new Set([h, H - h]);
  for (const r of [...obstacles, A, B]) {
    xsSet.add(r.l - h).add(r.r + h);
    ysSet.add(r.t - h).add(r.b + h);
  }
  const pa = ports(A);
  const pb = ports(B);
  for (const p of [...pa, ...pb]) {
    xsSet.add(p.out[0]);
    ysSet.add(p.out[1]);
  }
  const xs = [...xsSet].filter((x) => x >= 0 && x <= W).sort((a, b) => a - b);
  const ys = [...ysSet].filter((y) => y >= 0 && y <= H).sort((a, b) => a - b);
  const all = [...obstacles, A, B];
  const free = (x, y) => !all.some((r) => pointInside(x, y, r));
  const key = (i, j) => i * ys.length + j;
  const idx = (arr, v) => arr.findIndex((a) => Math.abs(a - v) < 0.01);

  const DIRS = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
  const best = new Map();
  const prev = new Map();
  const queue = []; // tiny graphs (a few hundred nodes) — a sorted array is plenty
  const push = (state, cost, from) => {
    const k = `${state.i},${state.j},${state.dir}`;
    if (best.has(k) && best.get(k) <= cost) return;
    best.set(k, cost);
    prev.set(k, from);
    queue.push({ ...state, cost, k });
  };

  for (const p of pa) {
    const i = idx(xs, p.out[0]);
    const j = idx(ys, p.out[1]);
    if (i < 0 || j < 0 || !free(xs[i], ys[j])) continue;
    push({ i, j, dir: p.dir }, GUTTER / 2, { start: p });
  }

  const goals = new Map();
  for (const p of pb) {
    const i = idx(xs, p.out[0]);
    const j = idx(ys, p.out[1]);
    if (i >= 0 && j >= 0 && free(xs[i], ys[j])) goals.set(key(i, j), p);
  }
  if (!goals.size) return null;

  let found = null;
  let foundCost = Infinity;
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    if (cur.cost > best.get(cur.k)) continue;
    if (cur.cost >= foundCost) break;
    const goal = goals.get(key(cur.i, cur.j));
    if (goal) {
      // Arriving into the port means travelling opposite to its outward direction.
      const total = cur.cost + (cur.dir === OPPOSITE[goal.dir] ? 0 : TURN_PENALTY) + GUTTER / 2;
      if (total < foundCost) {
        foundCost = total;
        found = { k: cur.k, goal };
      }
    }
    for (const [dir, [dx, dy]] of Object.entries(DIRS)) {
      const ni = cur.i + dx;
      const nj = cur.j + dy;
      if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue;
      const [x1, y1, x2, y2] = [xs[cur.i], ys[cur.j], xs[ni], ys[nj]];
      if (!free(x2, y2) || all.some((r) => segHitsRect(x1, y1, x2, y2, r))) continue;
      const len = Math.abs(x2 - x1) + Math.abs(y2 - y1);
      push({ i: ni, j: nj, dir }, cur.cost + len + (dir === cur.dir ? 0 : TURN_PENALTY), { k: cur.k, i: cur.i, j: cur.j });
    }
  }
  if (!found) return null;

  const pts = [found.goal.edge, found.goal.out];
  let k = found.k;
  for (;;) {
    const [i, j] = k.split(",").map(Number);
    pts.push([xs[i], ys[j]]);
    const from = prev.get(k);
    if (from.start) {
      pts.push(from.start.out, from.start.edge);
      break;
    }
    k = from.k;
  }
  return pts.reverse();
}

export function routeLink(A, B, rects, W, H) {
  // A floating panel sits on top of another panel, so anything underneath it can't be
  // routed around — drop those from the obstacles for this link only.
  const obstacles = rects.filter((r) => r !== A && r !== B && !(A.floating && intersects(r, A)) && !(B.floating && intersects(r, B)));
  const pts = straightRoute(A, B, obstacles) || gutterRoute(A, B, obstacles, W, H);
  if (pts) return simplify(pts);
  // Last resort (e.g. overlapping diagonal layouts): a plain elbow between the centres.
  const a = [(A.l + A.r) / 2, (A.t + A.b) / 2];
  const b = [(B.l + B.r) / 2, (B.t + B.b) / 2];
  return [a, [b[0], a[1]], b];
}

// Point halfway along a route — where the delete × sits.
function midpoint(pts) {
  const lens = [];
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const l = Math.abs(pts[i + 1][0] - pts[i][0]) + Math.abs(pts[i + 1][1] - pts[i][1]);
    lens.push(l);
    total += l;
  }
  let left = total / 2;
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i] && lens[i] > 0) {
      const t = left / lens[i];
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
    left -= lens[i];
  }
  return pts[0];
}

export default function PageLinks({ page, selectedPanelId, onDeleteLink }) {
  const wrapRef = useRef(null);
  const [segments, setSegments] = useState([]);
  const [handles, setHandles] = useState([]); // [{ id, a, b, x, y }] — delete × positions
  const links = page.links || [];
  const signature = JSON.stringify([
    links.map((l) => [l.id, l.a, l.b]),
    page.layout,
    page.gridColumns,
    page.gridRows,
    (page.floatingPanels || []).map((p) => [p.x, p.y, p.width, p.height]),
  ]);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (!links.length) {
      setSegments([]);
      setHandles([]);
      return;
    }
    const compute = () => {
      const box = wrap.getBoundingClientRect();
      if (!box.width) return;
      const rects = new Map();
      for (const el of wrap.parentElement.querySelectorAll("[data-panel-id]")) {
        const r = el.getBoundingClientRect();
        rects.set(el.dataset.panelId, {
          l: r.left - box.left,
          t: r.top - box.top,
          r: r.right - box.left,
          b: r.bottom - box.top,
          floating: el.classList.contains("floating"),
        });
      }
      const all = [...rects.values()];
      const segs = [];
      const hs = [];
      for (const link of links) {
        const A = rects.get(link.a);
        const B = rects.get(link.b);
        if (!A || !B) continue; // a panel that no longer exists — just don't draw it
        const pts = routeLink(A, B, all, box.width, box.height);
        const [mx, my] = midpoint(pts);
        hs.push({ id: link.id, a: link.a, b: link.b, x: mx, y: my });
        for (let s = 0; s + 1 < pts.length; s++) {
          // first/last flags: those ends butt against a panel edge, so the black edge must
          // not extend past them onto the artwork; inner ends (corners) do extend, so the
          // outline closes neatly around the bend.
          segs.push({ a: pts[s], b: pts[s + 1], first: s === 0, last: s === pts.length - 2 });
        }
      }
      setSegments(segs);
      setHandles(hs);
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(wrap);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // Two passes: every segment's black outline first, then every white core on top, so
  // where segments meet at a corner the white runs through cleanly with no seam.
  const box = (seg, outline) => {
    const [[x1, y1], [x2, y2]] = [seg.a, seg.b];
    const horizontal = Math.abs(y2 - y1) < 0.01;
    const half = LINE / 2 + (outline ? EDGE : 0);
    // Along the segment: always half the core past each end (fills corners); the outline
    // goes a further EDGE only at corner ends, never at an end touching a panel.
    const startPad = LINE / 2 + (outline && !seg.first ? EDGE : 0);
    const endPad = LINE / 2 + (outline && !seg.last ? EDGE : 0);
    const forward = horizontal ? x2 >= x1 : y2 >= y1;
    const [padLo, padHi] = forward ? [startPad, endPad] : [endPad, startPad];
    if (horizontal) {
      const lo = Math.min(x1, x2);
      return { left: lo - padLo, top: y1 - half, width: Math.abs(x2 - x1) + padLo + padHi, height: half * 2 };
    }
    const lo = Math.min(y1, y2);
    return { left: x1 - half, top: lo - padLo, width: half * 2, height: Math.abs(y2 - y1) + padLo + padHi };
  };

  return (
    <div ref={wrapRef} className="page-links" aria-hidden="true">
      {segments.map((seg, i) => (
        <div key={`o${i}`} className="page-link-seg outline" style={box(seg, true)} />
      ))}
      {segments.map((seg, i) => (
        <div key={`c${i}`} className="page-link-seg" style={box(seg, false)} />
      ))}
      {onDeleteLink &&
        handles
          .filter((h) => selectedPanelId && (h.a === selectedPanelId || h.b === selectedPanelId))
          .map((h) => (
            <button
              key={h.id}
              type="button"
              className="page-link-delete"
              style={{ left: h.x, top: h.y }}
              title="Remove this link"
              // Acts on press, not click: the page canvas underneath handles pointerdown
              // itself (panel select/drag), which otherwise swallows the click.
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onDeleteLink(h.id);
              }}
              onClick={(e) => e.stopPropagation()}
            >
              ×
            </button>
          ))}
    </div>
  );
}
