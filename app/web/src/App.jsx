import { uid } from "./uid.js";
import PageLinks from "./PageLinks.jsx";
import { useEffect, useLayoutEffect, useState, useCallback, useRef, Fragment, memo, useMemo } from "react";
import html2canvas from "html2canvas";
import {
  Plus, LayoutGrid, MoreHorizontal, ChevronLeft, ChevronRight, Languages, RefreshCw, X, Trash2,
  Pencil, FolderOpen, FilePlus2, SquareStack, LayoutPanelLeft, FileText, FileArchive, BookOpen,
  ArrowLeft, ArrowRight, Users, MapPin, Box, Boxes, Image as ImageIcon, Folder, Check,
} from "lucide-react";
import { jsPDF } from "jspdf";
import JSZip from "jszip";
import { api } from "./api";
import Terminal from "./Terminal";
import SceneEditor from "./SceneEditor";
import { SetEditorModal } from "./SetEditor.jsx";
import Bubble, {
  newBubble,
  FONTS,
  defaultTailFor,
  DEFAULT_FONT_SIZE,
  boundaryFor,
  tailStyleFor,
  outlineWithTail,
  dotTrailPoints,
  archTailPoints,
  isDashed,
  isSharpCornered,
  hasNoBackground,
  normalizeSignedDegrees,
  customFontValue,
  customFontFamilyName,
  fontFamilyFor,
} from "./Bubble";
import ShapePicker from "./ShapePicker";
import ExpressionMark, {
  EXPRESSION_TYPES,
  newExpression,
  DEFAULT_THICKNESS,
  MIN_THICKNESS,
  MAX_THICKNESS,
  DEFAULT_LINE_COUNT,
  MIN_LINE_COUNT,
  MAX_LINE_COUNT,
} from "./ExpressionMark";
import ExpressionPicker from "./ExpressionPicker";
import GridResizeHandles, { RegularGridResizeHandles, parseGridAreas, isRegularGrid } from "./GridResize";

// Manga panel layout templates. Panels are assigned grid-area "p1", "p2", ...
// in order, so a layout's look comes entirely from its grid-template — no
// per-panel styling needed. `panelCount` drives how many panels a page gets.
const LAYOUTS = [
  { value: "single", label: "1 panel — splash page", panelCount: 1, areas: `"p1"`, columns: "1fr", rows: "1fr" },
  {
    value: "stack-2",
    label: "2 panels — stacked",
    panelCount: 2,
    areas: `"p1" "p2"`,
    columns: "1fr",
    rows: "1fr 1fr",
  },
  {
    value: "side-2",
    label: "2 panels — side by side",
    panelCount: 2,
    areas: `"p1 p2"`,
    columns: "1fr 1fr",
    rows: "1fr",
  },
  {
    value: "stack-3",
    label: "3 panels — stacked",
    panelCount: 3,
    areas: `"p1" "p2" "p3"`,
    columns: "1fr",
    rows: "1fr 1fr 1fr",
  },
  {
    value: "big-top-3",
    label: "3 panels — big top + 2 below",
    panelCount: 3,
    areas: `"p1 p1" "p2 p3"`,
    columns: "1fr 1fr",
    rows: "2fr 1fr",
  },
  {
    value: "big-bottom-3",
    label: "3 panels — 2 above + big bottom",
    panelCount: 3,
    areas: `"p1 p2" "p3 p3"`,
    columns: "1fr 1fr",
    rows: "1fr 2fr",
  },
  {
    value: "grid-2x2",
    label: "4 panels — grid",
    panelCount: 4,
    areas: `"p1 p2" "p3 p4"`,
    columns: "1fr 1fr",
    rows: "1fr 1fr",
  },
  {
    value: "small-big-medium-4",
    label: "4 panels — small, big, then 2 medium",
    panelCount: 4,
    areas: `"p1 p2" "p3 p2" "p4 p2"`,
    columns: "1fr 1.4fr",
    rows: "0.8fr 1fr 1fr",
  },
  {
    value: "small-verybig-medium-4",
    label: "4 panels — small, very big, then 2 medium",
    panelCount: 4,
    areas: `"p1 p1" "p2 p2" "p3 p4"`,
    columns: "1fr 1fr",
    rows: "0.5fr 4.5fr 2fr",
  },
  {
    value: "split-top-big-bottom-4",
    label: "4 panels — split top row, big split bottom row",
    panelCount: 4,
    areas: `"p1 p2" "p3 p4"`,
    columns: "1fr 1fr",
    rows: "1fr 3fr",
  },
  {
    value: "big-left-4",
    label: "4 panels — big left + 3 stacked right",
    panelCount: 4,
    areas: `"p1 p2" "p1 p3" "p1 p4"`,
    columns: "2fr 1fr",
    rows: "1fr 1fr 1fr",
  },
  {
    value: "big-right-4",
    label: "4 panels — 3 stacked left + big right",
    panelCount: 4,
    areas: `"p2 p1" "p3 p1" "p4 p1"`,
    columns: "1fr 2fr",
    rows: "1fr 1fr 1fr",
  },
  {
    value: "top-then-tall-left-stacked-right-5",
    label: "5 panels — top strip, then tall left + 3 stacked right",
    panelCount: 5,
    areas: `"p1 p1" "p2 p3" "p2 p4" "p2 p5"`,
    columns: "1fr 1fr",
    rows: "1fr 1fr 1fr 1fr",
  },
  {
    value: "grid-2x3",
    label: "6 panels — grid",
    panelCount: 6,
    areas: `"p1 p2" "p3 p4" "p5 p6"`,
    columns: "1fr 1fr",
    rows: "1fr 1fr 1fr",
  },
];

// CSS Grid can only ever produce rectangular cells, so the tilted/diagonal panel
// borders in real manga pages need a different technique: panels are positioned
// freehand (percent x/y/width/height, like a speech bubble) rather than placed in a
// named grid area, and a slanted divider between two panels is drawn by giving them
// the *same* overlapping box with complementary clip-path polygons — each only paints
// its half of that shared box, with a small inset on both sides of the divider so the
// gap between them matches the same gutter every other layout uses (without it, tilted
// panels touch edge-to-edge while every rectangular layout has a visible gap — exactly
// the "inconsistent spacing" that made earlier versions look off). A layout using this
// mode sets `panels` (one {x,y,width,height,clipPath?} per panel, in order) instead of
// areas/columns/rows; PageCanvas and LayoutPicker check for that to switch modes.
//
// The page itself isn't square (aspect-ratio 5/7 in CSS), so "1.6% of width" and "1.6%
// of height" are NOT the same number of pixels — using one flat percent for both axes
// made vertical gaps visibly wider than horizontal ones. GAP_X/GAP_Y below are each
// calibrated (given the page's actual pixel width and aspect ratio) so a gap along
// either axis resolves to the same ~10px the grid layouts use via `gap: 10px`.
const PAGE_W = 640; // matches .page-canvas max-width
const PAGE_ASPECT = 5 / 7; // matches .page-canvas aspect-ratio (width / height)
const GAP_X = (10 / PAGE_W) * 100; // percent of page width for a 10px horizontal gap
const GAP_Y = GAP_X * PAGE_ASPECT; // percent of page height for that same 10px, vertically

// Two panels sharing the full-width band from y0 to y0+h, split by a divider tilted
// between (0%, divLeftFrac) and (100%, divRightFrac) within that band. The divider runs
// along the y axis, so its gap is calibrated against page height (GAP_Y).
function tiltedRow(y0, h, divLeftFrac, divRightFrac) {
  const g = (GAP_Y / h) * 100; // page-percent gap converted to this band's local percent
  const leftY = divLeftFrac * 100;
  const rightY = divRightFrac * 100;
  return [
    { x: 0, y: y0, width: 100, height: h, clipPath: `polygon(0% 0%, 100% 0%, 100% ${rightY - g / 2}%, 0% ${leftY - g / 2}%)` },
    { x: 0, y: y0, width: 100, height: h, clipPath: `polygon(0% ${leftY + g / 2}%, 100% ${rightY + g / 2}%, 100% 100%, 0% 100%)` },
  ];
}

// Same idea, vertical: two panels sharing one box, split by a divider tilted between
// (divTopFrac, 0%) and (divBottomFrac, 100%). The divider runs along the x axis, so its
// gap is calibrated against page width (GAP_X).
function tiltedColumn(x0, y0, w, h, divTopFrac, divBottomFrac) {
  const g = (GAP_X / w) * 100;
  const topX = divTopFrac * 100;
  const bottomX = divBottomFrac * 100;
  return [
    { x: x0, y: y0, width: w, height: h, clipPath: `polygon(0% 0%, ${topX - g / 2}% 0%, ${bottomX - g / 2}% 100%, 0% 100%)` },
    { x: x0, y: y0, width: w, height: h, clipPath: `polygon(${topX + g / 2}% 0%, 100% 0%, 100% 100%, ${bottomX + g / 2}% 100%)` },
  ];
}

// A dramatic diagonal slash across a box, from (topFrac, 0%) to (bottomFrac, 100%).
function diagonalSplit(x0, y0, w, h, topFrac, bottomFrac) {
  const g = (GAP_X / w) * 100;
  const topX = topFrac * 100;
  const bottomX = bottomFrac * 100;
  return [
    { x: x0, y: y0, width: w, height: h, clipPath: `polygon(0% 0%, ${topX - g / 2}% 0%, ${bottomX - g / 2}% 100%, 0% 100%)` },
    { x: x0, y: y0, width: w, height: h, clipPath: `polygon(${topX + g / 2}% 0%, 100% 0%, 100% 100%, ${bottomX + g / 2}% 100%)` },
  ];
}

// Lays out a column of full-width bands stacked top to bottom with an exact GAP_Y
// between every pair, given their relative height weights (e.g. [18, 40, 19, 20]).
function stackBands(weights) {
  const totalGap = GAP_Y * (weights.length - 1);
  const scale = (100 - totalGap) / weights.reduce((a, b) => a + b, 0);
  let y = 0;
  return weights.map((w) => {
    const band = { y0: y, h: w * scale };
    y += band.h + GAP_Y;
    return band;
  });
}

// The empty-panel placeholder can't just be centered on a panel's full bounding box —
// for a tilted/diagonal slot two panels share the same box, so the box's own center is
// often outside (or right on the seam of) the actual visible clipped shape. This finds
// the true centroid of the clip-path polygon so the placeholder lands inside the shape
// a user actually sees.
function polygonCentroid(clipPath) {
  const match = clipPath.match(/polygon\(([^)]+)\)/);
  if (!match) return { x: 50, y: 50 };
  const pts = match[1].split(",").map((pair) => pair.trim().split(/\s+/).map((v) => parseFloat(v)));
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    const cross = x0 * y1 - x1 * y0;
    area += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  area /= 2;
  if (Math.abs(area) < 1e-6) {
    const n = pts.length;
    return { x: pts.reduce((s, p) => s + p[0], 0) / n, y: pts.reduce((s, p) => s + p[1], 0) / n };
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

// Converts the same polygon(x% y%, ...) string into an SVG <polygon points="..."> value
// in actual pixel space (frameW/frameH) instead of percent — see PanelThumb's diagonal-
// panel rendering, which draws each panel as a genuinely-shaped SVG polygon (a real
// trapezoid, different width top vs bottom) rather than a rectangle with clip-path
// hiding part of it. A real shape is a native SVG feature — much more reliably captured
// when exporting to PDF than a CSS clip-path trick layered on a plain rectangle.
function svgPolygonPoints(clipPath, frameW, frameH) {
  const match = clipPath.match(/polygon\(([^)]+)\)/);
  if (!match) return "";
  return match[1]
    .split(",")
    .map((pair) => {
      const [xPct, yPct] = pair.trim().split(/\s+/).map((v) => parseFloat(v));
      return `${(xPct / 100) * frameW},${(yPct / 100) * frameH}`;
    })
    .join(" ");
}

const DIAGONAL_LAYOUTS = [
  // A tilted band across the top (split into 2 panels by a diagonal seam), then 2
  // squares below. panelCount must match panels.length exactly — PageCanvas and
  // LayoutPicker both index into `panels` by array position, so an undercount here
  // silently drops the last slot entirely instead of erroring.
  {
    value: "tilt-top-4",
    label: "4 panels — tilted band split + 2 below",
    panelCount: 4,
    panels: (() => {
      const [band, squareRow] = stackBands([63, 37]);
      const squareW = (100 - GAP_X) / 2;
      return [
        ...tiltedRow(band.y0, band.h, 0.5, 0.5 + 0.16),
        { x: 0, y: squareRow.y0, width: squareW, height: squareRow.h },
        { x: squareW + GAP_X, y: squareRow.y0, width: squareW, height: squareRow.h },
      ];
    })(),
  },
  // One wide panel, then a tilted pair (wide left + narrower right panel), then 2 more
  // wide panels stacked below.
  {
    value: "diagonal-slice-5",
    label: "5 panels — wide top + diagonal + 2 wide",
    panelCount: 5,
    panels: (() => {
      const [top, column, row3, row4] = stackBands([18, 40, 19, 20]);
      return [
        { x: 0, y: top.y0, width: 100, height: top.h },
        ...tiltedColumn(0, column.y0, 100, column.h, 0.72, 0.6),
        { x: 0, y: row3.y0, width: 100, height: row3.h },
        { x: 0, y: row4.y0, width: 100, height: row4.h },
      ];
    })(),
  },
  // A simple, dramatic full-page diagonal split into 2 panels.
  {
    value: "diagonal-2",
    label: "2 panels — diagonal slash",
    panelCount: 2,
    panels: diagonalSplit(0, 0, 100, 100, 0.62, 0.38),
  },
  // Pure rectangles, no tilt at all — top 2 squares, a tall left panel running the rest
  // of the page's height, and a smaller panel + a wide bar stacked on the right.
  {
    value: "grid-mixed-5",
    label: "5 panels — 2 top + tall left + 2 right",
    panelCount: 5,
    areas: `"p1 p2" "p3 p4" "p3 p5"`,
    columns: "1fr 1fr",
    rows: "0.75fr 1.3fr 0.85fr",
  },
];

LAYOUTS.push(...DIAGONAL_LAYOUTS);

// Matches server/scene.js's EMPTY_SCENE_DOC — used here for the "Request edit"
// instructions editor, which is a fresh Tiptap doc each time, not loaded from a panel.
const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };

// Wraps a legacy plain-text description (entities saved before descriptionDoc existed,
// under fields.description) as a one-paragraph Tiptap doc, so old entities still show
// their description in the new SceneEditor instead of appearing blank.
function plainTextToDoc(text) {
  if (!text?.trim()) return EMPTY_DOC;
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

// Mirrors server/imageFilters.js's per-type params — kept in sync by hand since the
// server and browser bundles can't share source. Each filter takes exactly one adjustable
// slider param; `key` is the name that param is sent to the backend under.
const FILTER_TYPES = [
  { value: "screentone", label: "Screentone (dots)", param: { key: "cellSize", label: "Dot size", min: 1, max: 40, step: 1, default: 8, unit: "px" } },
  { value: "crosshatch", label: "Crosshatch", param: { key: "spacing", label: "Line spacing", min: 3, max: 30, step: 1, default: 10, unit: "px" } },
  { value: "inkThreshold", label: "Ink threshold", param: { key: "threshold", label: "Threshold", min: 0, max: 100, step: 1, default: 50, unit: "%" } },
  { value: "vignette", label: "Vignette", param: { key: "strength", label: "Strength", min: 0, max: 100, step: 1, default: 50, unit: "%" } },
];
function filterParamMeta(type) {
  return FILTER_TYPES.find((f) => f.value === type)?.param ?? FILTER_TYPES[0].param;
}

// Mirrors server/index.js's TRANSLATE_LANGUAGE_NAMES keys — "en" is the original (never
// sent to the backend, just flips the page's display flag back), the rest go through
// the /translate route.
const BUBBLE_LANGUAGES = [
  { value: "en", label: "English (original)" },
  { value: "ko", label: "한국어 (Korean)" },
  { value: "ja", label: "日本語 (Japanese)" },
  { value: "zh", label: "中文 (Chinese)" },
  { value: "ar", label: "العربية (Arabic)" },
];

const STYLE_PRESETS = [
  { value: "manga_bw", label: "Manga (B&W, screentone detail)" },
  { value: "manga_simple", label: "Manga (B&W, simple/clean)" },
  { value: "manhwa_color", label: "Manhwa (color)" },
  { value: "novel_illustration", label: "Novel illustration" },
  { value: "realistic", label: "Realistic (photo-real)" },
];

const ENTITY_KINDS = [
  { value: "characters", label: "Characters", singular: "character" },
  { value: "places", label: "Places", singular: "place" },
  { value: "objects", label: "Objects", singular: "object" },
  { value: "references", label: "References", singular: "reference" },
  { value: "sets", label: "3D Sets", singular: "3D set" },
];

// References don't have Codex generation, style, or descriptive fields — just a name and
// an uploaded picture — so EntityCreatorModal checks this to hide those sections.
const GENERATABLE_ENTITY_KINDS = new Set(["characters", "places", "objects"]);

// True if a Tiptap doc has any non-empty text or a mention anywhere in it — shared by
// panelHasContent below and the "Request edit" button's disabled state, since an editDoc
// is the same shape as a panel's sceneDoc.
function docHasContent(node) {
  if (!node) return false;
  if (node.type === "mention") return true;
  if (node.type === "text") return !!node.text?.trim();
  return (node.content || []).some(docHasContent);
}

// True if a panel has a generated image or any non-empty scene text/mention — used to
// warn before a layout change would drop it (see changeLayout in App()).
function panelHasContent(panel) {
  if (panel.hasImage) return true;
  return docHasContent(panel.sceneDoc);
}

// html2canvas doesn't reliably honor object-fit/object-position on <img> elements — it
// tends to just stretch the raw image to fill the box, ignoring the crop/pan the user
// set up on screen. So before capturing the page for PDF export, this bakes each panel
// image's actual visible crop onto an offscreen canvas (the same object-fit: cover +
// object-position math the browser itself uses) and swaps that in as the image's src —
// by the time html2canvas runs, there's no cropping left for it to get wrong. Returns a
// function that restores the original images afterward.
async function precropPanelImages(container) {
  if (!container) return () => {};
  const imgs = Array.from(container.querySelectorAll(".panel-slot img"));
  const restores = [];

  for (const img of imgs) {
    const cw = img.clientWidth;
    const ch = img.clientHeight;
    if (!img.naturalWidth || !cw || !ch) continue;

    const [posXStr, posYStr] = getComputedStyle(img).objectPosition.split(" ");
    const offsetX = parseFloat(posXStr) || 50;
    const offsetY = parseFloat(posYStr) || 50;

    const containerRatio = cw / ch;
    const imgRatio = img.naturalWidth / img.naturalHeight;
    let sx, sy, sw, sh;
    if (imgRatio > containerRatio) {
      sh = img.naturalHeight;
      sw = sh * containerRatio;
      sy = 0;
      sx = (img.naturalWidth - sw) * (offsetX / 100);
    } else {
      sw = img.naturalWidth;
      sh = sw / containerRatio;
      sx = 0;
      sy = (img.naturalHeight - sh) * (offsetY / 100);
    }

    // Brightness (see the brightness slider in the panel editor) is baked into the
    // canvas pixels here too — html2canvas doesn't reliably honor CSS filter either, and
    // baking it now (then clearing the live style below) also avoids it getting applied
    // twice: once here, once again by the browser rendering the swapped-in img's own
    // inline filter during capture.
    const filter = getComputedStyle(img).filter;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cw * 2));
    canvas.height = Math.max(1, Math.round(ch * 2));
    const ctx = canvas.getContext("2d");
    if (filter && filter !== "none") ctx.filter = filter;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");

    const originalSrc = img.src;
    const originalObjectPosition = img.style.objectPosition;
    const originalFilter = img.style.filter;
    restores.push(() => {
      img.src = originalSrc;
      img.style.objectPosition = originalObjectPosition;
      img.style.filter = originalFilter;
    });

    await new Promise((resolve) => {
      img.onload = resolve;
      img.src = dataUrl;
    });
    img.style.objectPosition = "50% 50%";
    img.style.filter = "none";
  }

  return () => restores.forEach((fn) => fn());
}

// html2canvas also doesn't reliably rasterize the bubble outline SVGs (see Bubble.jsx) —
// specifically, a tail whose point sits far outside the bubble's own box (relying on the
// SVG's overflow: visible, which a real browser honors but html2canvas's approximate
// renderer doesn't) comes out as a broken/jagged mark instead of a clean spike, the
// farther outside the box it reaches. Same fix as precropPanelImages above: bake the
// correct geometry onto a plain canvas overlay — computed directly from the bubble data,
// not read back from the DOM — and hide the live SVGs during capture, since html2canvas
// handles plain canvases fine. The bubble TEXT is untouched; it's ordinary DOM and
// already renders correctly.
function precropBubbleOutlines(container, page) {
  if (!container || !page) return () => {};
  const panelSlots = Array.from(container.querySelectorAll(".panel-slot"));
  const containerRect = container.getBoundingClientRect();
  if (!containerRect.width || !containerRect.height) return () => {};

  const SCALE = 2; // matches the scale: 2 passed to html2canvas for the actual capture
  const overlay = document.createElement("canvas");
  overlay.width = Math.round(containerRect.width * SCALE);
  overlay.height = Math.round(containerRect.height * SCALE);
  overlay.style.position = "absolute";
  overlay.style.left = "0";
  overlay.style.top = "0";
  overlay.style.width = "100%";
  overlay.style.height = "100%";
  overlay.style.pointerEvents = "none";
  const ctx = overlay.getContext("2d");
  ctx.scale(SCALE, SCALE);

  const rotatePoint = (p, center, deg) => {
    if (!deg) return p;
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
  };

  // Grid/freeform panels render first, floating panels after (see PageCanvas) — the DOM's
  // .panel-slot elements land in that same order, so pairing this combined array up
  // positionally with panelSlots correctly reaches floating panels too. Only using
  // page.panels here (as this used to) meant a floating panel's bubbles never got this
  // treatment at all: their live SVGs still got hidden for capture (see the blanket
  // .bubble-outline query below), but nothing was ever drawn to replace them, so they
  // came out completely invisible in the exported PDF regardless of any bgColor chosen.
  const allPanels = [...page.panels, ...(page.floatingPanels || [])];

  allPanels.forEach((panel, i) => {
    const slot = panelSlots[i];
    if (!slot || !(panel.bubbles || []).length) return;
    const slotRect = slot.getBoundingClientRect();
    const originX = slotRect.left - containerRect.left;
    const originY = slotRect.top - containerRect.top;

    for (const bubble of panel.bubbles) {
      const rotate = bubble.rotate || 0;
      const bx = originX + (bubble.x / 100) * slotRect.width;
      const by = originY + (bubble.y / 100) * slotRect.height;
      const bw = (bubble.width / 100) * slotRect.width;
      const bh = (bubble.height / 100) * slotRect.height;
      const center = { x: bx + bw / 2, y: by + bh / 2 };
      const toScreen = (p) => rotatePoint({ x: bx + (p.x / 100) * bw, y: by + (p.y / 100) * bh }, center, rotate);

      const boundary = boundaryFor(bubble.shape);
      // bubble.tailStyle is a per-bubble override (see the "Arch" switch in
      // ShapePicker) — matches the live SVG's own tailStyle logic exactly (Bubble.jsx).
      const tailStyle = bubble.tailStyle === "arch" ? "arch" : tailStyleFor(bubble.shape);
      const outline = (tailStyle === "spike" ? outlineWithTail(boundary, bubble) : boundary).map(toScreen);
      const dots = tailStyle === "dots" ? dotTrailPoints(boundary, bubble) : [];
      const archPts = tailStyle === "arch" ? archTailPoints(boundary, bubble).map(toScreen) : [];
      const avgScale = (bw + bh) / 2 / 100; // dot radii are in the same 0-100 local units as the boundary

      // Noise/SFX bubbles have no bubble fill or outline at all (see hasNoBackground in
      // Bubble.jsx) — painting the usual white box here would put an opaque rectangle
      // behind their hollow text in the exported PDF that never shows on screen.
      if (!hasNoBackground(bubble.shape)) {
        ctx.save();
        ctx.beginPath();
        outline.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        // Matches Bubble.jsx's live SVG: a custom bgColor wins, "transparent" skips the
        // fill entirely (but the outline stroke below still draws), otherwise white.
        if (bubble.bgColor !== "transparent") {
          ctx.fillStyle = bubble.bgColor || "white";
          ctx.fill();
        }
        ctx.lineJoin = isSharpCornered(bubble.shape) ? "miter" : "round";
        ctx.setLineDash(isDashed(bubble.shape) ? [5, 4] : []);
        ctx.lineWidth = 2;
        // Same as bgColor above: a custom borderColor wins, "none" skips the stroke.
        if (bubble.borderColor !== "none") {
          ctx.strokeStyle = bubble.borderColor || "#1a1a1a";
          ctx.stroke();
        }
        ctx.restore();
      }

      for (const d of dots) {
        const p = toScreen(d);
        ctx.beginPath();
        ctx.arc(p.x, p.y, d.r * avgScale, 0, Math.PI * 2);
        if (bubble.bgColor !== "transparent") {
          ctx.fillStyle = bubble.bgColor || "white";
          ctx.fill();
        }
        ctx.lineWidth = 2;
        if (bubble.borderColor !== "none") {
          ctx.strokeStyle = bubble.borderColor || "#1a1a1a";
          ctx.stroke();
        }
      }

      if (archPts.length > 1) {
        // Matches Bubble.jsx: bubble.archColor (black or white) picks the connector's
        // own color, independent of the main outline's borderColor.
        ctx.save();
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.lineWidth = 2;
        ctx.strokeStyle = bubble.archColor === "white" ? "#ffffff" : "#1a1a1a";
        ctx.beginPath();
        archPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        ctx.restore();
      }
    }
  });

  container.appendChild(overlay);
  const svgs = Array.from(container.querySelectorAll(".bubble-outline"));
  const prevVisibility = svgs.map((svg) => svg.style.visibility);
  svgs.forEach((svg) => {
    svg.style.visibility = "hidden";
  });

  return () => {
    overlay.remove();
    svgs.forEach((svg, i) => {
      svg.style.visibility = prevVisibility[i];
    });
  };
}

// Dark is this app's original look and the default for anyone who hasn't chosen yet;
// the choice is global (not per-project), so it's read/written directly to
// localStorage rather than living in project data. Applied via a data-theme attribute
// on the root element, which index.css's `:root[data-theme="light"]` block hooks into.
function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") || "dark");
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);
  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));
  return [theme, toggleTheme];
}

// A day/night pill switch, placed beside the app title (both on the project-landing
// screen and the in-project sidebar) — the one control for a preference that otherwise
// has no visible home of its own.
function ThemeToggle({ theme, onToggle }) {
  const isLight = theme === "light";
  return (
    <button
      type="button"
      className={`theme-toggle${isLight ? " light" : ""}`}
      role="switch"
      aria-checked={isLight}
      title={isLight ? "Switch to dark mode" : "Switch to light mode"}
      onClick={onToggle}
    >
      <span className="theme-toggle-track">
        <span className="theme-toggle-knob">{isLight ? "☀️" : "🌙"}</span>
      </span>
    </button>
  );
}

// A panel lives in one of two arrays on a page: `panels` (the grid layout) or
// `floatingPanels` (freely dragged/resized above it — see the "+ Floating panel"
// button). Bubbles/expressions/image-drag callbacks are shared between both kinds of
// panel (they're passed the same way into PanelThumb either way), so their handlers
// below need to find/patch a panel without knowing which array it's actually in.
function findPanelInPage(page, panelId) {
  return page.panels.find((p) => p.id === panelId) || (page.floatingPanels || []).find((p) => p.id === panelId);
}
function patchPanelInPage(page, panelId, updater) {
  if (page.panels.some((p) => p.id === panelId)) {
    return { ...page, panels: page.panels.map((p) => (p.id === panelId ? updater(p) : p)) };
  }
  return { ...page, floatingPanels: (page.floatingPanels || []).map((p) => (p.id === panelId ? updater(p) : p)) };
}

const escapeXml = (str) =>
  String(str).replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&apos;", '"': "&quot;" }[c]));

// Assembles a fixed-layout EPUB3 (plus an EPUB2 toc.ncx, for older readers that don't
// understand nav.xhtml) from already-rendered page images — see exportAllPagesEpub
// above, which is the only caller. Same "client builds the whole file, server just
// persists the bytes" split as the PDF/CBZ exports use. Each page gets its own
// full-bleed XHTML file sized to that page's own pixel dimensions — fixed layout, so a
// reader displays comic art at native size/aspect instead of reflowing it like prose.
function buildEpub(pages, title) {
  const zip = new JSZip();
  const bookId = `urn:uuid:${uid()}`;
  const pad = (n) => String(n).padStart(3, "0");

  // Must be the very FIRST entry in the zip, stored uncompressed — that's how a reader
  // recognizes an EPUB from its opening bytes before parsing anything else.
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });

  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
  );

  const manifestItems = pages
    .map(
      (p, i) =>
        `    <item id="page${i + 1}" href="page-${pad(i + 1)}.xhtml" media-type="application/xhtml+xml"/>\n` +
        `    <item id="img${i + 1}" href="images/page-${pad(i + 1)}.png" media-type="image/png"/>`
    )
    .join("\n");
  const spineItems = pages.map((_, i) => `    <itemref idref="page${i + 1}"/>`).join("\n");

  zip.file(
    "OEBPS/content.opf",
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="BookId">${bookId}</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:language>en</dc:language>
    <meta property="rendition:layout">pre-paginated</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
${manifestItems}
  </manifest>
  <spine toc="ncx">
${spineItems}
  </spine>
</package>`
  );

  const label = (p, i) => escapeXml(p.title || `Page ${i + 1}`);
  const navItems = pages.map((p, i) => `      <li><a href="page-${pad(i + 1)}.xhtml">${label(p, i)}</a></li>`).join("\n");
  zip.file(
    "OEBPS/nav.xhtml",
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Contents</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <ol>
${navItems}
    </ol>
  </nav>
</body>
</html>`
  );

  const navPoints = pages
    .map(
      (p, i) =>
        `    <navPoint id="navPoint-${i + 1}" playOrder="${i + 1}">\n` +
        `      <navLabel><text>${label(p, i)}</text></navLabel>\n` +
        `      <content src="page-${pad(i + 1)}.xhtml"/>\n` +
        `    </navPoint>`
    )
    .join("\n");
  zip.file(
    "OEBPS/toc.ncx",
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${bookId}"/>
    <meta name="dtb:depth" content="1"/>
  </head>
  <docTitle><text>${escapeXml(title)}</text></docTitle>
  <navMap>
${navPoints}
  </navMap>
</ncx>`
  );

  pages.forEach((p, i) => {
    const n = pad(i + 1);
    zip.file(`OEBPS/images/page-${n}.png`, p.blob);
    zip.file(
      `OEBPS/page-${n}.xhtml`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <title>${label(p, i)}</title>
  <meta name="viewport" content="width=${p.width}, height=${p.height}"/>
  <style>html,body{margin:0;padding:0;}img{width:100%;height:100%;display:block;}</style>
</head>
<body>
  <img src="images/page-${n}.png" alt="${label(p, i)}"/>
</body>
</html>`
    );
  });

  return zip.generateAsync({ type: "blob" });
}

export default function App() {
  const [theme, toggleTheme] = useTheme();
  const [projects, setProjects] = useState(null); // null = not loaded yet
  const [currentProjectId, setCurrentProjectId] = useState(null);
  const [kind, setKind] = useState("characters");
  const [entities, setEntities] = useState({ characters: [], places: [], objects: [], references: [], sets: [] });
  const [folders, setFolders] = useState({ characters: [], places: [], objects: [], references: [] });
  // Which folder (of the current `kind`) is currently open, filtering the asset grid down
  // to just its contents — null means the root view (folders + unfiled entities).
  // Per-kind rather than a single flat value would let switching tabs "remember" an open
  // folder, but that's more surprising than useful here, so switching kind always resets
  // this back to root (see the kind-tab onClick below).
  const [openFolderId, setOpenFolderId] = useState(null);
  const [customFonts, setCustomFonts] = useState([]); // project-scoped — uploaded once, usable by every bubble in it
  const [editingEntity, setEditingEntity] = useState(null); // { kind, entity } | { kind, entity: null } for "new"
  // Every page of the project, in book order, across all chapters. `pages` (below) is
  // just the open chapter's slice of it — almost everything page-related (page picker,
  // arrows, Pages Manager, "export all") works on that slice.
  const [allPages, setAllPages] = useState([]);
  const [chapters, setChapters] = useState([]);
  const [currentChapterId, setCurrentChapterId] = useState(null); // null = chapter list screen
  const pages = useMemo(() => allPages.filter((p) => p.chapterId === currentChapterId), [allPages, currentChapterId]);
  const currentChapter = chapters.find((c) => c.id === currentChapterId) || null;
  const [currentPage, setCurrentPage] = useState(null);
  const [selectedPanelId, setSelectedPanelId] = useState(null);
  const [showPagesManager, setShowPagesManager] = useState(false);
  const [showTerminal, setShowTerminal] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfQuality, setPdfQualityState] = useState(() => {
    const v = localStorage.getItem("pdfQuality");
    return PDF_QUALITY[v] ? v : "high";
  });
  const setPdfQuality = (v) => {
    setPdfQualityState(v);
    localStorage.setItem("pdfQuality", v);
  };
  // Which PDF export is waiting for a quality choice: "page", "all", or null.
  const [pdfAsk, setPdfAsk] = useState(null);
  const [pdfStatus, setPdfStatus] = useState("");
  const [pdfSavedPath, setPdfSavedPath] = useState(""); // relative to the project folder; lets the "Open" button find it
  const [cbzBusy, setCbzBusy] = useState(false);
  const [cbzStatus, setCbzStatus] = useState("");
  const [cbzSavedPath, setCbzSavedPath] = useState("");
  const [epubBusy, setEpubBusy] = useState(false);
  const [epubStatus, setEpubStatus] = useState("");
  const [epubSavedPath, setEpubSavedPath] = useState("");
  const [translateBusy, setTranslateBusy] = useState(false);
  const [translateError, setTranslateError] = useState("");
  const pageCanvasRef = useRef(null);
  // "Reference last page" / "Reference current page" (Scene tab) hand Codex a picture of
  // a whole page exactly as the reader sees it — layout, art AND speech bubbles. The
  // visible canvas can't be used for that: the panel being edited is selected there
  // (edit handles would show up), and the previous page isn't mounted at all. So a
  // second, hidden PageCanvas renders the requested page behind everything, gets captured
  // the same way the PDF export does, and unmounts again — no visible page flipping.
  const [pageCapture, setPageCapture] = useState(null); // { page, resolve, reject } | null
  const pageCaptureRef = useRef(null);
  const capturePage = (pageId) => {
    const target = pageId === currentPage?.id ? currentPage : allPages.find((p) => p.id === pageId);
    if (!target) return Promise.resolve(null);
    return new Promise((resolve, reject) => setPageCapture({ page: target, resolve, reject }));
  };
  useEffect(() => {
    if (!pageCapture) return;
    let cancelled = false;
    (async () => {
      let restoreImages = () => {};
      let restoreBubbles = () => {};
      try {
        await new Promise((r) => setTimeout(r, 50));
        const el = pageCaptureRef.current;
        // Panel images load asynchronously — wait for every one before capturing.
        await Promise.all(
          Array.from(el.querySelectorAll("img")).map((img) =>
            img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; })
          )
        );
        restoreImages = await precropPanelImages(el);
        restoreBubbles = precropBubbleOutlines(el, pageCapture.page);
        const canvas = await html2canvas(el, { backgroundColor: "#ffffff", scale: 2 });
        if (!cancelled) pageCapture.resolve(canvas.toDataURL("image/jpeg", 0.85));
      } catch (err) {
        if (!cancelled) pageCapture.reject(err);
      } finally {
        restoreImages();
        restoreBubbles();
        if (!cancelled) setPageCapture(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pageCapture]);

  // "checking" | "online" | "offline" — whether a local agent is running on THIS
  // visitor's own machine (see api.js: every API call targets their own localhost, not
  // wherever this page itself was served from). Without this, someone with no local
  // agent running just sees every request silently fail with no explanation.
  const [agentStatus, setAgentStatus] = useState("checking");
  const [agentCheckAttempt, setAgentCheckAttempt] = useState(0);
  const recheckAgent = () => {
    setAgentStatus("checking");
    setAgentCheckAttempt((n) => n + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    fetch("http://localhost:8787/api/health", { signal: controller.signal })
      .then((res) => setAgentStatus(res.ok ? "online" : "offline"))
      .catch(() => setAgentStatus("offline"))
      .finally(() => clearTimeout(timeout));
  }, [agentCheckAttempt]);

  const openSavedPdf = async () => {
    try {
      await api.openProjectFile(currentProjectId, pdfSavedPath);
    } catch (err) {
      setPdfStatus(`Failed: ${err.message}`);
    }
  };

  const openSavedCbz = async () => {
    try {
      await api.openProjectFile(currentProjectId, cbzSavedPath);
    } catch (err) {
      setCbzStatus(`Failed: ${err.message}`);
    }
  };

  const openSavedEpub = async () => {
    try {
      await api.openProjectFile(currentProjectId, epubSavedPath);
    } catch (err) {
      setEpubStatus(`Failed: ${err.message}`);
    }
  };

  // Which language version of the chapter is shown. Purely a view setting: picking a
  // language never translates anything by itself. Remembered per project. Until one is
  // picked, it follows whatever language most of the chapter's pages were last set to.
  const [viewLangChoice, setViewLangChoice] = useState(null);
  useEffect(() => {
    setViewLangChoice(currentProjectId ? localStorage.getItem(`viewLang:${currentProjectId}`) : null);
  }, [currentProjectId]);
  const viewLang = useMemo(() => {
    if (viewLangChoice) return viewLangChoice;
    const counts = {};
    for (const p of pages) {
      const l = p.language || "en";
      counts[l] = (counts[l] || 0) + 1;
    }
    return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || "en";
  }, [viewLangChoice, pages]);
  const chooseViewLang = (lang) => {
    setViewLangChoice(lang);
    if (currentProjectId) localStorage.setItem(`viewLang:${currentProjectId}`, lang);
  };

  // A page "has" a language version when every bubble with text has a translation in it.
  const pageHasVersion = (page, lang) =>
    lang === "en" ||
    [...(page?.panels || []), ...(page?.floatingPanels || [])].every((pn) =>
      (pn.bubbles || []).every((b) => !(b.text || "").trim() || b.translations?.[lang])
    );

  // When the shown page has no version in the chosen language, ask once per page and
  // language whether to translate it. "Not now" isn't asked again this session.
  const [translateAsk, setTranslateAsk] = useState(null); // { pageId, lang }
  const dismissedAsks = useRef(new Set());
  useEffect(() => {
    if (!currentPage || viewLang === "en" || pageHasVersion(currentPage, viewLang)) {
      setTranslateAsk((a) => (a && a.pageId === currentPage?.id && a.lang === viewLang && !translateBusy ? null : a));
      return;
    }
    if (dismissedAsks.current.has(`${currentPage.id}:${viewLang}`)) return;
    setTranslateAsk({ pageId: currentPage.id, lang: viewLang });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, viewLang]);

  // Pages grid: translate the chosen pages into `lang`, 3 at a time. Bubbles that
  // already have that language are skipped server-side, so re-running is cheap.
  const translatePages = async (ids, lang, onProgress) => {
    const failed = [];
    let done = 0;
    const queue = [...ids];
    const worker = async () => {
      while (queue.length) {
        const id = queue.shift();
        try {
          const updated = await api.translatePage(currentProjectId, id, lang);
          setCurrentPage((cur) => (cur?.id === updated.id ? updated : cur));
          setAllPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        } catch {
          failed.push(allPages.find((p) => p.id === id)?.title || id);
        }
        done += 1;
        onProgress?.(done);
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker));
    return { failed };
  };

  const dismissTranslateAsk = () => {
    if (translateAsk) dismissedAsks.current.add(`${translateAsk.pageId}:${translateAsk.lang}`);
    setTranslateAsk(null);
    setTranslateError("");
  };
  const confirmTranslateAsk = async () => {
    if (!translateAsk) return;
    const { pageId, lang } = translateAsk;
    setTranslateError("");
    setTranslateBusy(true);
    try {
      const updated = await api.translatePage(currentProjectId, pageId, lang);
      setCurrentPage((cur) => (cur?.id === updated.id ? updated : cur));
      setAllPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setTranslateAsk(null);
    } catch (err) {
      setTranslateError(err.message);
    } finally {
      setTranslateBusy(false);
    }
  };

  const refreshProjects = useCallback(() => api.listProjects().then(setProjects), []);

  const refreshEntities = useCallback((projectId) => {
    for (const k of ["characters", "places", "objects", "references", "sets"]) {
      api.listEntities(projectId, k).then((list) => setEntities((prev) => ({ ...prev, [k]: list })));
    }
  }, []);

  const refreshFolders = useCallback((projectId) => {
    for (const k of ["characters", "places", "objects", "references", "sets"]) {
      api.listFolders(projectId, k).then((list) => setFolders((prev) => ({ ...prev, [k]: list })));
    }
  }, []);

  const refreshPages = useCallback((projectId) => api.listPages(projectId).then(setAllPages), []);
  const refreshChapters = useCallback((projectId) => api.listChapters(projectId).then(setChapters), []);

  const refreshCustomFonts = useCallback((projectId) => api.listFonts(projectId).then(setCustomFonts), []);

  // Registers each uploaded font's @font-face so `customFontFamilyName(font.id)` (see
  // Bubble.jsx's fontFamilyFor) actually resolves to something — done here, once per
  // project, rather than per-bubble, since the same uploaded font can be reused by any
  // bubble anywhere in the project.
  useEffect(() => {
    const styleEl = document.createElement("style");
    document.head.appendChild(styleEl);
    styleEl.textContent = customFonts
      .map((f) => `@font-face { font-family: "${customFontFamilyName(f.id)}"; src: url("${f.url}"); }`)
      .join("\n");
    return () => styleEl.remove();
  }, [customFonts]);

  useEffect(() => {
    refreshProjects();
  }, [refreshProjects]);

  const openProject = (id) => {
    setCurrentProjectId(id);
    setCurrentChapterId(null); // land on the chapter list first
    setChapters([]);
    setAllPages([]);
    setCurrentPage(null);
    setSelectedPanelId(null);
    setOpenFolderId(null);
    setShowTerminal(true); // auto-open, cwd'd into this project's folder
    refreshEntities(id);
    refreshFolders(id);
    refreshChapters(id).then(() => refreshPages(id));
    refreshCustomFonts(id);
  };

  // ---- Chapters ----
  const openChapter = async (chapterId) => {
    setCurrentChapterId(chapterId);
    setSelectedPanelId(null);
    const first = allPages.find((p) => p.chapterId === chapterId);
    if (first) await openPage(first.id);
    else setCurrentPage(null);
  };

  const showChapterList = () => {
    setCurrentChapterId(null);
    setCurrentPage(null);
    setSelectedPanelId(null);
  };

  const createChapter = async () => {
    const created = await api.createChapter(currentProjectId, "");
    setChapters((cs) => [...cs, created]);
    return created;
  };

  const renameChapter = async (chapterId, title) => {
    const updated = await api.renameChapter(currentProjectId, chapterId, title);
    setChapters((cs) => cs.map((c) => (c.id === chapterId ? { ...c, ...updated } : c)));
  };

  const deleteChapter = async (chapterId) => {
    try {
      await api.deleteChapter(currentProjectId, chapterId);
      setChapters((cs) => cs.filter((c) => c.id !== chapterId));
    } catch (err) {
      window.alert(err.message);
    }
  };

  // Groups pictures within one entity kind — a folder is pure metadata (see store.js),
  // so creating/renaming/deleting one never touches the entities inside it except to
  // clear their folderId back to unfiled when the folder itself goes away.
  const createFolder = async (name) => {
    const folder = await api.createFolder(currentProjectId, kind, name);
    setFolders((prev) => ({ ...prev, [kind]: [...prev[kind], folder] }));
  };

  const renameFolder = async (folderId, name) => {
    const updated = await api.renameFolder(currentProjectId, kind, folderId, name);
    setFolders((prev) => ({ ...prev, [kind]: prev[kind].map((f) => (f.id === folderId ? updated : f)) }));
  };

  const deleteFolder = async (folderId) => {
    const target = folders[kind].find((f) => f.id === folderId);
    if (!target) return;
    const count = entities[kind].filter((e) => e.folderId === folderId).length;
    const detail = count > 0 ? ` — ${count} item(s) inside will become unfiled, not deleted` : "";
    if (!window.confirm(`Delete folder "${target.name}"?${detail}`)) return;

    await api.deleteFolder(currentProjectId, kind, folderId);
    setFolders((prev) => ({ ...prev, [kind]: prev[kind].filter((f) => f.id !== folderId) }));
    setEntities((prev) => ({
      ...prev,
      [kind]: prev[kind].map((e) => (e.folderId === folderId ? { ...e, folderId: null } : e)),
    }));
    if (openFolderId === folderId) setOpenFolderId(null);
  };

  const moveEntityToFolder = async (entityKind, entityId, folderId) => {
    const updated = await api.moveEntityToFolder(currentProjectId, entityKind, entityId, folderId);
    setEntities((prev) => ({ ...prev, [entityKind]: prev[entityKind].map((e) => (e.id === entityId ? updated : e)) }));
  };

  // A quick rename from the asset card's right-click menu — same PATCH the full editor's
  // name field uses, just without opening it first.
  const renameEntity = async (entityKind, entityId, name) => {
    const formData = new FormData();
    formData.append("name", name);
    const updated = await api.updateEntity(currentProjectId, entityKind, entityId, formData);
    setEntities((prev) => ({ ...prev, [entityKind]: prev[entityKind].map((e) => (e.id === entityId ? updated : e)) }));
  };

  // 3D Sets open straight into the set editor rather than the entity form.
  const [openSetId, setOpenSetId] = useState(null);
  const createSet = async () => {
    const fd = new FormData();
    fd.append("name", `Set ${entities.sets.length + 1}`);
    if (openFolderId) fd.append("folderId", openFolderId);
    const created = await api.createEntity(currentProjectId, "sets", fd);
    setEntities((prev) => ({ ...prev, sets: [...prev.sets, created] }));
    setOpenSetId(created.id);
  };

  const deleteEntityById = async (entityKind, entityId) => {
    const target = entities[entityKind].find((e) => e.id === entityId);
    if (!target) return;
    if (!window.confirm(`Delete "${target.name}"? This can't be undone.`)) return false;
    await api.deleteEntity(currentProjectId, entityKind, entityId);
    setEntities((prev) => ({ ...prev, [entityKind]: prev[entityKind].filter((e) => e.id !== entityId) }));
    return true;
  };

  // Uploads a font file from the user's computer, makes it available project-wide (not
  // just to the bubble that triggered the upload), and returns its new `custom:<id>`
  // bubble.font value so the caller can apply it immediately.
  const uploadCustomFont = async (file) => {
    const formData = new FormData();
    formData.append("font", file);
    const font = await api.createFont(currentProjectId, formData);
    setCustomFonts((prev) => [...prev, font]);
    return customFontValue(font.id);
  };

  const createProject = async (name) => {
    const project = await api.createProject(name);
    await refreshProjects();
    openProject(project.id);
  };

  const deleteProjectById = async (id, name) => {
    if (!window.confirm(`Delete "${name}" and everything in it — characters, places, objects, pages, panels? This can't be undone.`)) {
      return;
    }
    await api.deleteProject(id);
    await refreshProjects();
    if (currentProjectId === id) setCurrentProjectId(null);
  };

  const [folderStatus, setFolderStatus] = useState("");
  const openCurrentProjectFolder = async () => {
    setFolderStatus("");
    try {
      await api.openProjectFolder(currentProjectId);
      setFolderStatus("Opened in file manager");
    } catch (err) {
      setFolderStatus(`Failed: ${err.message}`);
    }
  };

  const openPage = async (id) => {
    const page = await api.getPage(currentProjectId, id);
    setCurrentPage(page);
    setSelectedPanelId(null);
  };

  // Big prev/next arrows beside the page canvas — quicker than reaching for the page
  // picker dropdown when just paging through a project in order.
  const currentPageIndex = currentPage ? pages.findIndex((p) => p.id === currentPage.id) : -1;
  const goToPrevPage = () => {
    if (currentPageIndex > 0) openPage(pages[currentPageIndex - 1].id);
  };
  const goToNextPage = () => {
    if (currentPageIndex >= 0 && currentPageIndex < pages.length - 1) openPage(pages[currentPageIndex + 1].id);
  };

  // Also patches the page into `pages` (not just `currentPage`) so mentioning this
  // page's panels for continuity from elsewhere in the project stays up to date.
  const refreshCurrentPage = async () => {
    if (!currentPage) return;
    const updated = await api.getPage(currentProjectId, currentPage.id);
    setCurrentPage(updated);
    setAllPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  // Live drag feedback (no network call) — see PanelThumb's pointermove handler.
  const dragPanelImage = (panelId, imageOffset) => {
    setCurrentPage((page) => patchPanelInPage(page, panelId, (p) => ({ ...p, imageOffset })));
  };

  // Persist the final position once the drag ends.
  const commitPanelImage = (panelId, imageOffset) => {
    api.updatePanel(currentProjectId, currentPage.id, panelId, { imageOffset });
  };

  // Dropping an image file straight onto a panel on the page itself — same upload this
  // panel's own Canvas tab offers (see PanelEditor's uploadImage), just without having to
  // open the editor and switch to that tab first. Works whether or not the panel already
  // has an image; dropping just replaces it, exactly like that tab's drop zone does.
  const uploadPanelImageDropped = async (panelId, file) => {
    if (!file || !file.type.startsWith("image/")) return;
    const formData = new FormData();
    formData.append("image", file);
    await api.uploadPanelImage(currentProjectId, currentPage.id, panelId, formData);
    await refreshCurrentPage();
  };

  // Same drop target, but for a character/place/object/reference card dragged in from
  // the sidebar (see EntityAssetSection's dragProps) instead of a file from the OS —
  // re-fetches that entity's own already-uploaded picture and uploads it as this panel's
  // image through the exact same route as every other panel-image source, so there's
  // nothing panel-specific to duplicate here (filters, PDF/CBZ export, etc. all just work).
  const dropEntityImageOnPanel = async (panelId, entity) => {
    if (!entity?.imageUrl) return;
    const res = await fetch(entity.imageUrl);
    const blob = await res.blob();
    const formData = new FormData();
    formData.append("image", blob, `${entity.name || "entity"}.png`);
    await api.uploadPanelImage(currentProjectId, currentPage.id, panelId, formData);
    await refreshCurrentPage();
  };

  // Generic live-preview patch (no network call) — used by the panel editor sidebar's
  // zoom slider so the canvas visibly updates while dragging, not just once it's
  // released. Mirrors dragPanelImage above; that one's offset-specific, this one isn't
  // since the sidebar has more than one field that wants this (zoom now, maybe more later).
  const updatePanelLive = (panelId, patch) => {
    setCurrentPage((page) => patchPanelInPage(page, panelId, (p) => ({ ...p, ...patch })));
  };

  // Live bubble edits (drag/resize/tail-aim in progress) — local only, no network call.
  const updateBubblesLive = (panelId, bubbles) => {
    setCurrentPage((page) => patchPanelInPage(page, panelId, (p) => ({ ...p, bubbles })));
  };

  // Persist bubbles — called once at the end of a drag, or immediately for discrete
  // actions (add/delete/shape change/text edit).
  const commitBubbles = (panelId, bubbles) => {
    updateBubblesLive(panelId, bubbles);
    api.updatePanel(currentProjectId, currentPage.id, panelId, { bubbles });
  };

  const addBubble = (panelId) => {
    const panel = findPanelInPage(currentPage, panelId);
    commitBubbles(panelId, [...(panel.bubbles || []), newBubble()]);
  };

  // Live expression-mark edits (drag/resize/rotate in progress) — local only, no
  // network call. Mirrors updateBubblesLive/commitBubbles/addBubble above.
  const updateExpressionsLive = (panelId, expressions) => {
    setCurrentPage((page) => patchPanelInPage(page, panelId, (p) => ({ ...p, expressions })));
  };

  const commitExpressions = (panelId, expressions) => {
    updateExpressionsLive(panelId, expressions);
    api.updatePanel(currentProjectId, currentPage.id, panelId, { expressions });
  };

  const addExpression = (panelId) => {
    const panel = findPanelInPage(currentPage, panelId);
    commitExpressions(panelId, [...(panel.expressions || []), newExpression()]);
  };

  // Live floating-panel move/resize (dragging in progress) — local only, no network
  // call. Persisted the same way as everything else on a panel: the generic PATCH
  // endpoint, which finds the panel in whichever of the two arrays actually has it.
  const updateFloatingLive = (panelId, patch) => {
    setCurrentPage((page) => patchPanelInPage(page, panelId, (p) => ({ ...p, ...patch })));
  };

  const commitFloatingPatch = (panelId, patch) => {
    updateFloatingLive(panelId, patch);
    api.updatePanel(currentProjectId, currentPage.id, panelId, patch);
  };

  // Adds a floating panel and immediately opens it in the sidebar — same idea as
  // clicking a freshly-created grid panel, so the user lands straight on "generate an
  // image or add bubbles" instead of having to go find the tiny new box on the page.
  const addFloatingPanel = async () => {
    const updated = await api.createFloatingPanel(currentProjectId, currentPage.id);
    setCurrentPage(updated);
    setAllPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    const created = updated.floatingPanels[updated.floatingPanels.length - 1];
    setSelectedPanelId(created.id);
  };

  // Live grid track resize (dragging a seam between panels, see GridResizeHandles) — local
  // only, so the canvas visibly reflows while dragging, not just once it's released.
  const updateGridLive = (patch) => {
    setCurrentPage((page) => ({ ...page, ...patch }));
  };

  // Persist the dragged column/row track sizes once at the end of a drag.
  const commitGrid = (patch) => {
    updateGridLive(patch);
    api.updatePage(currentProjectId, currentPage.id, patch);
  };

  const createPage = async ({ title, layout, stylePreset }) => {
    const panelCount = LAYOUTS.find((l) => l.value === layout)?.panelCount ?? 4;
    const page = await api.createPage(currentProjectId, { title, layout, stylePreset, panelCount, chapterId: currentChapterId });
    await refreshPages(currentProjectId);
    setCurrentPage(page);
  };

  const renamePage = async (pageId, title) => {
    const updated = await api.updatePage(currentProjectId, pageId, { title });
    setAllPages((prev) => prev.map((p) => (p.id === pageId ? updated : p)));
    if (currentPage?.id === pageId) setCurrentPage(updated);
  };

  // Deleting a page shifts every later page's position by one, so their sequence-number
  // titles would otherwise go stale (page "4" suddenly being the 3rd page in the book) —
  // reorderPages' renumbering (see below) is what keeps them matching reality, same as
  // it does after an insert or a drag reorder.
  const deletePage = async (pageId) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target) return;
    const withContent = target.panels.filter(panelHasContent).length;
    const detail = withContent > 0 ? ` — ${withContent} panel(s) have a generated image or scene text` : "";
    if (!window.confirm(`Delete "${target.title}" and all its panels${detail}? This can't be undone.`)) return;

    await api.deletePage(currentProjectId, pageId);
    if (currentPage?.id === pageId) {
      setCurrentPage(null);
      setSelectedPanelId(null);
    }

    const remainingIds = pages.filter((p) => p.id !== pageId).map((p) => p.id);
    if (remainingIds.length > 0) {
      await reorderPages(remainingIds);
    } else {
      setAllPages([]);
    }
  };

  // Pages Manager: reorders the whole book to `pageIds`'s order and renumbers every
  // page's title to its new 1-based position (see the /reorder route) — used both for
  // drag-to-reorder and, after inserting a new page below, for slotting it into place.
  // `pageIds` is the open chapter's new page order (callers only ever see that chapter).
  // The server wants the whole book, so the chapter's pages are slotted back into the
  // positions its pages occupied, leaving every other chapter exactly where it was. A
  // brand-new page (not in allPages yet) lands at the end; a deleted one (missing from
  // pageIds) is dropped.
  const reorderPages = async (pageIds) => {
    const wanted = new Set(pageIds);
    const queue = [...pageIds];
    const full = [];
    let afterChapter = -1; // insertion point just past this chapter's last slot
    for (const p of allPages) {
      if (p.chapterId === currentChapterId || wanted.has(p.id)) {
        if (wanted.has(p.id)) full.push(queue.shift());
        afterChapter = full.length;
      } else {
        full.push(p.id);
      }
    }
    // Leftovers are new pages not in allPages yet — keep them with their chapter.
    full.splice(afterChapter < 0 ? full.length : afterChapter, 0, ...queue);
    const updated = await api.reorderPages(currentProjectId, full);
    setAllPages(updated);
    if (currentPage) {
      const stillCurrent = updated.find((p) => p.id === currentPage.id);
      if (stillCurrent) setCurrentPage(stillCurrent);
    }
    return updated;
  };

  // Inserts a brand-new page so it lands at `index` (0-based, in book order) — creates it
  // normally (which always appends), then reorders the whole book with it spliced into
  // place. The reorder call is what actually assigns its sequence-number title, so
  // whatever title we send here is only ever visible for an instant.
  const insertPageAt = async (index, choice = {}) => {
    const neighbor = pages[Math.max(0, index - 1)] || currentPage;
    const layout = choice.layout || neighbor?.layout || "grid-2x2";
    const stylePreset = choice.stylePreset || neighbor?.stylePreset || "manga_bw";
    const panelCount = LAYOUTS.find((l) => l.value === layout)?.panelCount ?? 4;
    const created = await api.createPage(currentProjectId, {
      title: "New page",
      layout,
      stylePreset,
      panelCount,
      chapterId: currentChapterId,
    });

    const ids = pages.map((p) => p.id);
    ids.splice(index, 0, created.id);
    const updated = await reorderPages(ids);
    const opened = updated.find((p) => p.id === created.id);
    if (opened) setCurrentPage(opened);
  };

  // Renders the page canvas exactly as shown on screen (panels, images, speech bubbles)
  // to a raster image via html2canvas, drops that into a same-aspect-ratio PDF page, and
  // posts the bytes to the backend to live under projects/<id>/pages/<title>.pdf.
  // Deselecting first hides edit-only chrome (delete buttons, resize/tail handles) that
  // shouldn't appear in the exported page.
  // Panel links (see PageLinks.jsx). Clicking a panel selects it; Ctrl/Cmd+clicking a
  // second panel while one is selected links the two (or unlinks them if already linked)
  // and moves the selection to it, so you can chain 1 → 2 → 3 with repeated Ctrl+clicks.
  const saveLinks = async (links) => {
    const pageId = currentPage.id;
    setCurrentPage((p) => (p && p.id === pageId ? { ...p, links } : p));
    setAllPages((ps) => ps.map((p) => (p.id === pageId ? { ...p, links } : p)));
    await api.updatePage(currentProjectId, pageId, { links });
  };

  const selectPanel = (panelId, e) => {
    const linking = (e?.ctrlKey || e?.metaKey) && selectedPanelId && selectedPanelId !== panelId && currentPage;
    if (linking) {
      const links = currentPage.links || [];
      const existing = links.find(
        (l) => (l.a === selectedPanelId && l.b === panelId) || (l.a === panelId && l.b === selectedPanelId)
      );
      saveLinks(existing ? links.filter((l) => l !== existing) : [...links, { id: uid(), a: selectedPanelId, b: panelId }]);
    }
    setSelectedPanelId(panelId);
  };

  const deleteLink = (linkId) => saveLinks((currentPage.links || []).filter((l) => l.id !== linkId));

  const exportPagePdf = async (quality = pdfQuality) => {
    const hadSelection = selectedPanelId;
    setSelectedPanelId(null);
    await new Promise((r) => setTimeout(r, 50));

    setPdfBusy(true);
    setPdfStatus("");
    setPdfSavedPath("");
    let restoreImages = () => {};
    let restoreBubbles = () => {};
    try {
      restoreImages = await precropPanelImages(pageCanvasRef.current);
      restoreBubbles = precropBubbleOutlines(pageCanvasRef.current, currentPage);
      const canvas = await html2canvas(pageCanvasRef.current, { backgroundColor: "#1c1d24", scale: 2 });
      // JPEG, not PNG: a 2x page capture as lossless PNG is ~8 MB, so whole-book PDFs
      // ballooned to hundreds of MB. Size/quality comes from the PDF quality setting.
      const imgData = pdfPageImage(canvas, quality);
      const pdf = new jsPDF({ unit: "px", format: [canvas.width, canvas.height], compress: true });
      pdf.addImage(imgData, "JPEG", 0, 0, canvas.width, canvas.height);
      const blob = pdf.output("blob");

      const formData = new FormData();
      if (currentChapter) formData.append("suffix", currentChapter.title);
      formData.append("pdf", blob, "page.pdf");
      const result = await api.savePagePdf(currentProjectId, currentPage.id, formData);
      setPdfStatus(`Saved as pages/${result.filename}`);
      setPdfSavedPath(`pages/${result.filename}`);
    } catch (err) {
      setPdfStatus(`Failed: ${err.message}`);
    } finally {
      restoreImages();
      restoreBubbles();
      setPdfBusy(false);
      if (hadSelection) setSelectedPanelId(hadSelection);
    }
  };

  // Same per-page capture as exportPagePdf, but zips the single page image into a
  // one-image CBZ instead — mostly for symmetry with "Save as PDF" right next to it in
  // the menu, since a one-page CBZ isn't something you'd normally want on its own.
  // Shares cbzBusy/cbzStatus/cbzSavedPath with exportAllPagesCbz below, same as
  // exportPagePdf shares pdfBusy/pdfStatus/pdfSavedPath with exportAllPagesPdf.
  const exportPageCbz = async () => {
    const hadSelection = selectedPanelId;
    setSelectedPanelId(null);
    await new Promise((r) => setTimeout(r, 50));

    setCbzBusy(true);
    setCbzStatus("");
    setCbzSavedPath("");
    let restoreImages = () => {};
    let restoreBubbles = () => {};
    try {
      restoreImages = await precropPanelImages(pageCanvasRef.current);
      restoreBubbles = precropBubbleOutlines(pageCanvasRef.current, currentPage);
      const canvas = await html2canvas(pageCanvasRef.current, { backgroundColor: "#1c1d24", scale: 2 });
      const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));

      const zip = new JSZip();
      zip.file("page-001.png", pngBlob);
      const blob = await zip.generateAsync({ type: "blob" });

      const formData = new FormData();
      if (currentChapter) formData.append("suffix", currentChapter.title);
      formData.append("cbz", blob, "page.cbz");
      const result = await api.savePageCbz(currentProjectId, currentPage.id, formData);
      setCbzStatus(`Saved as pages/${result.filename}`);
      setCbzSavedPath(`pages/${result.filename}`);
    } catch (err) {
      setCbzStatus(`Failed: ${err.message}`);
    } finally {
      restoreImages();
      restoreBubbles();
      setCbzBusy(false);
      if (hadSelection) setSelectedPanelId(hadSelection);
    }
  };

  // Same per-page capture as exportPagePdf, looped across every page into one multi-page
  // PDF instead of one file per page. html2canvas can only capture DOM that's actually on
  // screen, and only one page is ever mounted at a time (`currentPage`) — so this works by
  // briefly flipping the visible page through each one in turn, capturing it, then moving
  // on. That means the page view visibly flashes through every page during export; this
  // is simpler than rendering pages off-screen and the page count is normally small enough
  // that it doesn't matter in practice.
  const exportAllPagesPdf = async (quality = pdfQuality) => {
    const hadSelection = selectedPanelId;
    const hadPageId = currentPage?.id;
    setSelectedPanelId(null);

    setPdfBusy(true);
    setPdfStatus("");
    setPdfSavedPath("");
    // `pages` only gets refreshed by certain actions (creating/deleting a page, etc.) —
    // bubble/scene edits update `currentPage` alone, so whichever page you were just
    // editing can be stale here otherwise (missing whatever you just added). Same
    // substitution as allPanelsForMention below, for the same reason. Declared outside
    // the try so the finally block below (which restores whatever page was open before
    // export) can use the same fresh data instead of reverting it back to stale.
    const freshPages = pages.map((p) => (p.id === currentPage?.id ? currentPage : p));
    try {
      let pdf = null;
      for (const page of freshPages) {
        setCurrentPage(page);
        await new Promise((r) => setTimeout(r, 50));

        const restoreImages = await precropPanelImages(pageCanvasRef.current);
        const restoreBubbles = precropBubbleOutlines(pageCanvasRef.current, page);
        const canvas = await html2canvas(pageCanvasRef.current, { backgroundColor: "#1c1d24", scale: 2 });
        restoreImages();
        restoreBubbles();
        // JPEG for size — see exportPagePdf.
        const imgData = pdfPageImage(canvas, quality);

        if (!pdf) {
          pdf = new jsPDF({ unit: "px", format: [canvas.width, canvas.height], compress: true });
        } else {
          pdf.addPage([canvas.width, canvas.height]);
        }
        pdf.addImage(imgData, "JPEG", 0, 0, canvas.width, canvas.height);
      }

      if (!pdf) throw new Error("no pages to export");
      const blob = pdf.output("blob");
      const formData = new FormData();
      if (currentChapter) formData.append("suffix", currentChapter.title);
      formData.append("pdf", blob, "book.pdf");
      const result = await api.saveProjectPdf(currentProjectId, formData);
      setPdfStatus(`Saved as ${result.filename}`);
      setPdfSavedPath(result.filename);
    } catch (err) {
      setPdfStatus(`Failed: ${err.message}`);
    } finally {
      const restored = freshPages.find((p) => p.id === hadPageId);
      setCurrentPage(restored || null);
      setPdfBusy(false);
      if (hadSelection) setSelectedPanelId(hadSelection);
    }
  };

  // Same per-page capture loop as exportAllPagesPdf, but zips the page images into a CBZ
  // (a plain zip of page001.png, page002.png, ... — the format every comic/manga reader
  // expects) instead of assembling a PDF.
  const exportAllPagesCbz = async () => {
    const hadSelection = selectedPanelId;
    const hadPageId = currentPage?.id;
    setSelectedPanelId(null);

    setCbzBusy(true);
    setCbzStatus("");
    setCbzSavedPath("");
    const freshPages = pages.map((p) => (p.id === currentPage?.id ? currentPage : p));
    try {
      const zip = new JSZip();
      let pageNumber = 0;
      for (const page of freshPages) {
        setCurrentPage(page);
        await new Promise((r) => setTimeout(r, 50));

        const restoreImages = await precropPanelImages(pageCanvasRef.current);
        const restoreBubbles = precropBubbleOutlines(pageCanvasRef.current, page);
        const canvas = await html2canvas(pageCanvasRef.current, { backgroundColor: "#1c1d24", scale: 2 });
        restoreImages();
        restoreBubbles();

        pageNumber += 1;
        const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        zip.file(`page-${String(pageNumber).padStart(3, "0")}.png`, pngBlob);
      }

      if (pageNumber === 0) throw new Error("no pages to export");
      const blob = await zip.generateAsync({ type: "blob" });
      const formData = new FormData();
      if (currentChapter) formData.append("suffix", currentChapter.title);
      formData.append("cbz", blob, "book.cbz");
      const result = await api.saveProjectCbz(currentProjectId, formData);
      setCbzStatus(`Saved as ${result.filename}`);
      setCbzSavedPath(result.filename);
    } catch (err) {
      setCbzStatus(`Failed: ${err.message}`);
    } finally {
      const restored = freshPages.find((p) => p.id === hadPageId);
      setCurrentPage(restored || null);
      setCbzBusy(false);
      if (hadSelection) setSelectedPanelId(hadSelection);
    }
  };

  // Same per-page capture loop as exportAllPagesCbz, but assembles a proper fixed-layout
  // EPUB (see buildEpub below) instead of a plain zip — needs each page's pixel
  // dimensions too, since a fixed-layout EPUB page is sized to its own image rather than
  // reflowing like prose.
  const exportAllPagesEpub = async () => {
    const hadSelection = selectedPanelId;
    const hadPageId = currentPage?.id;
    setSelectedPanelId(null);

    setEpubBusy(true);
    setEpubStatus("");
    setEpubSavedPath("");
    const freshPages = pages.map((p) => (p.id === currentPage?.id ? currentPage : p));
    try {
      const captured = [];
      for (const page of freshPages) {
        setCurrentPage(page);
        await new Promise((r) => setTimeout(r, 50));

        const restoreImages = await precropPanelImages(pageCanvasRef.current);
        const restoreBubbles = precropBubbleOutlines(pageCanvasRef.current, page);
        const canvas = await html2canvas(pageCanvasRef.current, { backgroundColor: "#1c1d24", scale: 2 });
        restoreImages();
        restoreBubbles();

        const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        captured.push({ blob: pngBlob, width: canvas.width, height: canvas.height, title: page.title });
      }

      if (captured.length === 0) throw new Error("no pages to export");
      const projectName = projects?.find((p) => p.id === currentProjectId)?.name || "Manga";
      const blob = await buildEpub(captured, projectName);
      const formData = new FormData();
      if (currentChapter) formData.append("suffix", currentChapter.title);
      formData.append("epub", blob, "book.epub");
      const result = await api.saveProjectEpub(currentProjectId, formData);
      setEpubStatus(`Saved as ${result.filename}`);
      setEpubSavedPath(result.filename);
    } catch (err) {
      setEpubStatus(`Failed: ${err.message}`);
    } finally {
      const restored = freshPages.find((p) => p.id === hadPageId);
      setCurrentPage(restored || null);
      setEpubBusy(false);
      if (hadSelection) setSelectedPanelId(hadSelection);
    }
  };

  // Switching to a layout with fewer panels drops the trailing ones (grid position
  // comes from array order — see PageCanvas), so warn first if any would be lost.
  const changeLayout = async (layoutValue) => {
    const panelCount = LAYOUTS.find((l) => l.value === layoutValue)?.panelCount ?? 4;
    const dropped = currentPage.panels.slice(panelCount);
    if (dropped.length > 0) {
      const withContent = dropped.filter(panelHasContent).length;
      const detail =
        withContent > 0
          ? `, including ${withContent} with a generated image or scene text`
          : " (all empty)";
      const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
      if (
        !window.confirm(
          `This layout has ${plural(panelCount, "panel")} — the last ${plural(dropped.length, "panel")}${detail} will be removed. Continue?`
        )
      ) {
        return;
      }
    }
    const updated = await api.updatePage(currentProjectId, currentPage.id, { layout: layoutValue, panelCount });
    setCurrentPage(updated);
    await refreshPages(currentProjectId);
    if (selectedPanelId && !findPanelInPage(updated, selectedPanelId)) setSelectedPanelId(null);
  };

  const deletePanel = async (panelId) => {
    if (!window.confirm("Delete this panel? This can't be undone.")) return;
    const updated = await api.deletePanel(currentProjectId, currentPage.id, panelId);
    setCurrentPage(updated);
    setAllPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setSelectedPanelId(null);
  };

  // Swaps this panel with its neighbor — the panel stays selected throughout, it's just
  // moved to a different spot in the grid (see the server's reindexPanelOrder comment).
  const movePanel = async (panelId, direction) => {
    const updated = await api.movePanel(currentProjectId, currentPage.id, panelId, direction);
    setCurrentPage(updated);
    setAllPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const selectedPanel = (currentPage && findPanelInPage(currentPage, selectedPanelId)) || null;

  // Every panel across every page in the project, for the scene editor's #mention list
  // (continuity references aren't limited to the current page). `currentPage` stands in
  // for its own entry in `pages` so its panels are never stale mid-edit.
  // The panel right before `panel` in reading order, for "Reference previous panel" —
  // the grid slot before it on this page, or the last grid panel of the previous page
  // when it's the first one. Floating panels sit outside the reading order, so they get
  // none. Only returned when it actually has an image to reference.
  const previousPanelFor = (panel) => {
    if (!panel || panel.floating || !currentPage) return null;
    let prev = null;
    let prevPageId = currentPage.id;
    if (panel.order > 0) {
      prev = currentPage.panels.find((p) => p.order === panel.order - 1);
    } else if (currentPageIndex > 0) {
      const prevPage = pages[currentPageIndex - 1];
      prev = prevPage.panels.reduce((a, b) => (!a || b.order > a.order ? b : a), null);
      prevPageId = prevPage.id;
    }
    return prev?.hasImage ? { pageId: prevPageId, panelId: prev.id } : null;
  };

  const allPanelsForMention = pages
    .map((p) => (p.id === currentPage?.id ? currentPage : p))
    .flatMap((p) => p.panels.map((panel) => ({ ...panel, pageTitle: p.title })));
  // Same, plus floating panels — for the "copy an image from a panel" pickers only.
  // Mentions stay grid-only above, since the server's continuity lookup only searches
  // each page's grid panels.
  const allPanelsForImagePicker = pages
    .map((p) => (p.id === currentPage?.id ? currentPage : p))
    .flatMap((p) => [
      ...p.panels.map((panel) => ({ ...panel, pageTitle: p.title })),
      ...(p.floatingPanels || []).map((panel, i) => ({ ...panel, pageTitle: p.title, floatingIndex: i })),
    ]);

  // ---------- Local agent not reachable / not yet checked ----------
  if (agentStatus === "checking") return <div className="agent-checking">Checking for local agent…</div>;
  if (agentStatus === "offline") return <DownloadPrompt onRetry={recheckAgent} />;

  // ---------- Landing: no project open yet ----------
  if (!currentProjectId) {
    return (
      <>
        <ProjectLanding
          projects={projects}
          onOpen={openProject}
          onCreate={createProject}
          onDelete={deleteProjectById}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        <TerminalOverlay
          show={showTerminal}
          projectId={currentProjectId}
          onToggle={() => setShowTerminal((v) => !v)}
        />
      </>
    );
  }

  const terminalToggle = (
    <TerminalOverlay show={showTerminal} projectId={currentProjectId} onToggle={() => setShowTerminal((v) => !v)} />
  );

  const projectName = projects?.find((p) => p.id === currentProjectId)?.name || "";
  return (
    <div className="app-shell">
    <header className="app-topbar">
      <div className="app-brand" onClick={() => setCurrentProjectId(null)} title="All projects">
        <span className="app-brand-mark">漫</span>
      </div>
      <nav className="crumbs" aria-label="Location">
        <button type="button" className="crumb" onClick={() => setCurrentProjectId(null)}>
          Projects
        </button>
        <ChevronRight className="crumb-sep" size={14} strokeWidth={1.75} aria-hidden="true" />
        <button
          type="button"
          className={`crumb${currentChapterId ? "" : " current"}`}
          onClick={showChapterList}
        >
          {projectName}
        </button>
        {currentChapterId && (
          <>
            <ChevronRight className="crumb-sep" size={14} strokeWidth={1.75} aria-hidden="true" />
            <select
              className="crumb-select"
              value={currentChapterId}
              title="Switch chapter"
              onChange={(e) => (e.target.value === "__list" ? showChapterList() : openChapter(e.target.value))}
            >
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
              <option value="__list">All chapters…</option>
            </select>
            <ChevronRight className="crumb-sep" size={14} strokeWidth={1.75} aria-hidden="true" />
            <select
              className="crumb-select current"
              value={currentPage?.id || ""}
              title="Switch page"
              onChange={(e) => openPage(e.target.value)}
            >
              <option value="" disabled>
                Select a page…
              </option>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  Page {p.title}
                </option>
              ))}
            </select>
            <span className="crumb-count">of {pages.length}</span>
          </>
        )}
      </nav>
      {currentChapterId && (
      <PageBar
        chapters={chapters}
        currentChapterId={currentChapterId}
        onSwitchChapter={openChapter}
        onShowChapters={showChapterList}
        pages={pages}
        currentPage={currentPage}
        onOpen={openPage}
        onCreate={createPage}
        onInsertAt={insertPageAt}
        onChangeLayout={changeLayout}
        onDelete={deletePage}
        onRename={renamePage}
        onOpenPagesManager={() => setShowPagesManager(true)}
        onAddFloatingPanel={addFloatingPanel}
        onExportPdf={() => setPdfAsk("page")}
        onExportCbz={exportPageCbz}
        onExportAllPdf={() => setPdfAsk("all")}
        onExportAllCbz={exportAllPagesCbz}
        onExportAllEpub={exportAllPagesEpub}
        pdfBusy={pdfBusy}
        pdfStatus={pdfStatus}
        pdfSavedPath={pdfSavedPath}
        onOpenSavedPdf={openSavedPdf}
        cbzBusy={cbzBusy}
        cbzStatus={cbzStatus}
        cbzSavedPath={cbzSavedPath}
        onOpenSavedCbz={openSavedCbz}
        epubBusy={epubBusy}
        epubStatus={epubStatus}
        epubSavedPath={epubSavedPath}
        onOpenSavedEpub={openSavedEpub}
        viewLang={viewLang}
        onChangeViewLang={chooseViewLang}
      />
      )}
      <div className="app-topbar-actions">
        <button className="btn btn-ghost btn-sm" onClick={openCurrentProjectFolder} title="Open this project's folder">
          <FolderOpen size={15} strokeWidth={1.75} aria-hidden="true" />
          Open folder
        </button>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </div>
    </header>
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-title">Library</div>
        {folderStatus && (
          <p className={`empty-hint${folderStatus.startsWith("Failed") ? " error" : ""}`}>{folderStatus}</p>
        )}

        <div className="tabs tabs-iconic">
          {ENTITY_KINDS.map((k) => {
            const KindIcon = { characters: Users, places: MapPin, objects: Box, references: ImageIcon, sets: Boxes }[k.value];
            return (
            <button
              key={k.value}
              className={k.value === kind ? "active" : ""}
              title={k.label}
              onClick={() => {
                setKind(k.value);
                setOpenFolderId(null);
              }}
            >
              <KindIcon size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{k.value === "references" ? "Refs" : k.value === "sets" ? "Sets" : k.label}</span>
            </button>
            );
          })}
        </div>

        <EntityAssetSection
          kind={kind}
          entities={entities[kind]}
          folders={folders[kind]}
          openFolderId={openFolderId}
          onOpenFolder={setOpenFolderId}
          onCreateFolder={createFolder}
          onRenameFolder={renameFolder}
          onDeleteFolder={deleteFolder}
          onMoveToFolder={(entityId, folderId) => moveEntityToFolder(kind, entityId, folderId)}
          onAddNew={() => (kind === "sets" ? createSet() : setEditingEntity({ kind, entity: null }))}
          onEditEntity={(entity) => (kind === "sets" ? setOpenSetId(entity.id) : setEditingEntity({ kind, entity }))}
          onRenameEntity={(entityId, name) => renameEntity(kind, entityId, name)}
          onDeleteEntity={(entityId) => deleteEntityById(kind, entityId)}
        />
      </aside>

      <main className="main">
        {!currentChapterId ? (
          <ChapterList
            projectName={projects?.find((p) => p.id === currentProjectId)?.name || ""}
            chapters={chapters}
            allPages={allPages}
            onOpen={openChapter}
            onCreate={async () => {
              const created = await createChapter();
              await openChapter(created.id);
            }}
            onRename={renameChapter}
            onDelete={deleteChapter}
          />
        ) : (
        <>

        {currentPage ? (
          <div className="page-canvas-nav">
            <button
              className="page-nav-arrow"
              onClick={goToPrevPage}
              disabled={currentPageIndex <= 0}
              title="Previous page"
              aria-label="Previous page"
            >
              <ChevronLeft size={22} strokeWidth={1.75} />
            </button>
            <PageCanvas
              containerRef={pageCanvasRef}
              page={currentPage}
              selectedPanelId={selectedPanelId}
              onSelect={selectPanel}
              onDragImage={dragPanelImage}
              onDragImageEnd={commitPanelImage}
              onDropImage={uploadPanelImageDropped}
              onDropEntityImage={dropEntityImageOnPanel}
              customFonts={customFonts}
              lang={viewLang}
              onBubblesLive={updateBubblesLive}
              onBubblesCommit={commitBubbles}
              onExpressionsLive={updateExpressionsLive}
              onExpressionsCommit={commitExpressions}
              onFloatingLive={updateFloatingLive}
              onFloatingCommit={commitFloatingPatch}
              onGridLive={updateGridLive}
              onGridCommit={commitGrid}
              onDeleteLink={deleteLink}
            />
            <button
              className="page-nav-arrow"
              onClick={goToNextPage}
              disabled={currentPageIndex < 0 || currentPageIndex >= pages.length - 1}
              title="Next page"
              aria-label="Next page"
            >
              <ChevronRight size={22} strokeWidth={1.75} />
            </button>
          </div>
        ) : (
          <p className="empty-hint">
            {pages.length ? "Pick a page above." : "This chapter has no pages yet — click + above to add one."}
          </p>
        )}
        </>
        )}
      </main>

      {pageCapture && (
        <div className="page-capture-stage" aria-hidden="true">
          <PageCanvas
            containerRef={pageCaptureRef}
            page={pageCapture.page}
            selectedPanelId={null}
            onSelect={() => {}}
            onDragImage={() => {}}
            onDragImageEnd={() => {}}
            onDropImage={() => {}}
            onDropEntityImage={() => {}}
            customFonts={customFonts}
            lang={viewLang}
            onBubblesLive={() => {}}
            onBubblesCommit={() => {}}
            onExpressionsLive={() => {}}
            onExpressionsCommit={() => {}}
            onFloatingLive={() => {}}
            onFloatingCommit={() => {}}
            onGridLive={() => {}}
            onGridCommit={() => {}}
          />
        </div>
      )}

      {selectedPanel && (
        <PanelEditor
          key={selectedPanel.id}
          projectId={currentProjectId}
          page={currentPage}
          panel={selectedPanel}
          characters={entities.characters}
          places={entities.places}
          objects={entities.objects}
          references={entities.references}
          sets={entities.sets}
          onSetsChanged={() => refreshEntities(currentProjectId)}
          allPanels={allPanelsForMention}
          imagePickerPanels={allPanelsForImagePicker}
          previousPageId={(() => {
            // Book order, so page 1 of a chapter still references the last page of the one before.
            const i = currentPage ? allPages.findIndex((p) => p.id === currentPage.id) : -1;
            return i > 0 ? allPages[i - 1].id : null;
          })()}
          previousPanel={previousPanelFor(selectedPanel)}
          capturePage={capturePage}
          onClose={() => setSelectedPanelId(null)}
          onUpdated={refreshCurrentPage}
          onDelete={deletePanel}
          onMove={movePanel}
          onLiveUpdate={updatePanelLive}
          onAddBubble={addBubble}
          onCommitBubbles={commitBubbles}
          onAddExpression={addExpression}
          onCommitExpressions={commitExpressions}
          customFonts={customFonts}
          onUploadFont={uploadCustomFont}
        />
      )}

      {openSetId && (
        <SetEditorModal
          projectId={currentProjectId}
          sets={entities.sets}
          initialSetId={openSetId}
          places={entities.places}
          characters={entities.characters}
          objects={entities.objects}
          onSetsChanged={() => refreshEntities(currentProjectId)}
          onDelete={async (id) => {
            if (await deleteEntityById("sets", id)) setOpenSetId(null);
          }}
          onClose={() => setOpenSetId(null)}
        />
      )}

      {editingEntity && (
        <EntityCreatorModal
          projectId={currentProjectId}
          kind={editingEntity.kind}
          entity={editingEntity.entity}
          characters={entities.characters}
          places={entities.places}
          objects={entities.objects}
          references={entities.references}
          allPanels={allPanelsForMention}
          imagePickerPanels={allPanelsForImagePicker}
          folderId={openFolderId}
          onClose={() => setEditingEntity(null)}
          onSaved={() => refreshEntities(currentProjectId)}
        />
      )}

      {pdfAsk && (
        <PdfQualityDialog
          title={pdfAsk === "all" ? `Export all ${pages.length} pages as PDF` : "Save this page as PDF"}
          pageCount={pdfAsk === "all" ? pages.length : 1}
          current={pdfQuality}
          onCancel={() => setPdfAsk(null)}
          onChoose={(key) => {
            const which = pdfAsk;
            setPdfAsk(null);
            setPdfQuality(key);
            if (which === "all") exportAllPagesPdf(key);
            else exportPagePdf(key);
          }}
        />
      )}
      {showPagesManager && (
        <PagesManagerModal
          pages={pages}
          currentPage={currentPage}
          onClose={() => setShowPagesManager(false)}
          onOpenPage={openPage}
          onInsertAt={insertPageAt}
          onReorder={reorderPages}
          onTranslatePages={translatePages}
          defaultLang={viewLang}
        />
      )}

      {translateAsk && currentPage?.id === translateAsk.pageId && (
        <div className="modal-backdrop" onClick={translateBusy ? undefined : dismissTranslateAsk}>
          <div className="modal translate-ask-modal" onClick={(e) => e.stopPropagation()}>
            <h2>
              No {BUBBLE_LANGUAGES.find((l) => l.value === translateAsk.lang)?.label.replace(/\s*\(.*\)$/, "")} version
            </h2>
            <p>
              Page {currentPage.title} has no {BUBBLE_LANGUAGES.find((l) => l.value === translateAsk.lang)?.label} version
              yet. Would you like me to translate this page?
            </p>
            {translateError && <p className="error">{translateError}</p>}
            <div className="modal-actions">
              <button type="button" onClick={dismissTranslateAsk} disabled={translateBusy}>
                Not now
              </button>
              <button type="button" className="primary" onClick={confirmTranslateAsk} disabled={translateBusy}>
                {translateBusy ? "Translating…" : "Translate this page"}
              </button>
            </div>
          </div>
        </div>
      )}

      {terminalToggle}
    </div>
    </div>
  );
}

const TERMINAL_DEFAULT_SIZE = { width: 640, height: 380 };
const TERMINAL_MIN_SIZE = { width: 320, height: 180 };

// Floating, draggable, resizable window for the embedded terminal (see Terminal.jsx).
// Floats above the rest of the app (but stays below modals — a confirmation dialog
// must never end up hidden behind it). The underlying shell session lives server-side
// per project — closing this window just detaches the viewer (Generate can still write
// into it); reopening reattaches to the same running session. `key={projectId}` forces
// a fresh viewer connection when you switch projects, so it attaches to that project's
// session instead of the old one.
function TerminalOverlay({ show, projectId, onToggle }) {
  const [pos, setPos] = useState(() => ({
    x: Math.max(20, window.innerWidth - TERMINAL_DEFAULT_SIZE.width - 20),
    y: Math.max(20, window.innerHeight - TERMINAL_DEFAULT_SIZE.height - 60),
  }));
  const [size, setSize] = useState(TERMINAL_DEFAULT_SIZE);
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const restoreRef = useRef(null);
  const dragRef = useRef(null);
  const resizeRef = useRef(null);

  const onTitleMouseDown = (e) => {
    if (maximized || minimized || e.target.closest("button")) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, startPosX: pos.x, startPosY: pos.y };
    const onMove = (ev) => {
      const { startX, startY, startPosX, startPosY } = dragRef.current;
      // Keeps the whole window on screen, not just its top-left edge — the titlebar's
      // buttons live on the right, and the resize handle lives at the bottom-right
      // corner, so clamping only one edge could push either out of reach.
      setPos({
        x: clamp(startPosX + (ev.clientX - startX), 0, Math.max(0, window.innerWidth - size.width)),
        y: clamp(startPosY + (ev.clientY - startY), 0, Math.max(0, window.innerHeight - size.height)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const onResizeMouseDown = (e) => {
    if (maximized) return;
    e.stopPropagation();
    resizeRef.current = { startX: e.clientX, startY: e.clientY, startWidth: size.width, startHeight: size.height };
    const onMove = (ev) => {
      const { startX, startY, startWidth, startHeight } = resizeRef.current;
      // Capped against the viewport edges too (not just a minimum) — otherwise growing
      // the window past the screen edge pushes its own titlebar buttons out of reach,
      // same failure as the uncapped drag bug above.
      setSize({
        width: clamp(startWidth + (ev.clientX - startX), TERMINAL_MIN_SIZE.width, window.innerWidth - pos.x),
        height: clamp(startHeight + (ev.clientY - startY), TERMINAL_MIN_SIZE.height, window.innerHeight - pos.y),
      });
    };
    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const toggleMaximize = () => {
    if (maximized) {
      if (restoreRef.current) {
        setPos(restoreRef.current.pos);
        setSize(restoreRef.current.size);
      }
      setMaximized(false);
    } else {
      restoreRef.current = { pos, size };
      setPos({ x: 20, y: 20 });
      setSize({ width: window.innerWidth - 40, height: window.innerHeight - 40 });
      setMaximized(true);
    }
  };

  return (
    <>
      <button className="terminal-toggle" onClick={onToggle}>
        {show ? "▼ Terminal" : "▲ Terminal"}
      </button>
      {show && (
        <div
          className="terminal-window"
          style={
            minimized
              ? { left: pos.x, bottom: 12, width: size.width, height: undefined }
              : { left: pos.x, top: pos.y, width: size.width, height: size.height }
          }
        >
          <div className="terminal-window-titlebar" onMouseDown={onTitleMouseDown}>
            <span>Terminal</span>
            <div className="terminal-window-controls">
              <button title={minimized ? "Restore" : "Minimize"} onClick={() => setMinimized((v) => !v)}>
                {minimized ? "▢" : "—"}
              </button>
              <button title={maximized ? "Restore" : "Maximize"} onClick={toggleMaximize}>
                {maximized ? "❐" : "□"}
              </button>
              <button title="Close" onClick={onToggle}>
                ✕
              </button>
            </div>
          </div>
          {!minimized && (
            <div className="terminal-window-body">
              <Terminal key={projectId} projectId={projectId} />
            </div>
          )}
          {!minimized && !maximized && <div className="terminal-window-resize-handle" onMouseDown={onResizeMouseDown} />}
        </div>
      )}
    </>
  );
}

// Shown instead of the app when no local agent answers on this visitor's own machine
// (see the health-check in App()). Download links point at files served from THIS same
// host (public/downloads/), not GitHub — so a real visitor never needs a GitHub account.
function DownloadPrompt({ onRetry }) {
  return (
    <div className="download-prompt">
      <h1>Get the local app</h1>
      <p>
        This runs on your own computer — your projects, your Codex account, and the terminal all stay on your
        machine, never on ours. Download and run it once, then come back here.
      </p>
      <div className="download-prompt-buttons">
        <a href="/downloads/manga-agent-windows.zip">Download for Windows</a>
        <a href="/downloads/manga-agent-linux.zip">Download for Linux</a>
      </div>
      <ol className="download-prompt-steps">
        <li>Download the zip for your OS above and extract it.</li>
        <li>
          Run <code>manga-agent</code> (or <code>manga-agent.exe</code> on Windows) — a window/terminal will show it
          running on <code>localhost:8787</code>.
        </li>
        <li>Come back to this page and click "Check again" below.</li>
      </ol>
      <button className="download-prompt-retry" onClick={onRetry}>
        Check again
      </button>
    </div>
  );
}

function ProjectLanding({ projects, onOpen, onCreate, onDelete, theme, onToggleTheme }) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onCreate(name.trim());
    } finally {
      setBusy(false);
    }
  };

  if (projects === null) {
    return <div className="landing" />; // still loading
  }

  return (
    <div className="landing">
      <header className="app-topbar">
        <div className="app-brand">
          <span className="app-brand-mark">漫</span>
          <span className="app-brand-name">Ibraheem Manga Studio</span>
        </div>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      </header>

      <div className="landing-body view-enter">
        <div className="section-head">
          <div>
            <h1 className="section-title">Projects</h1>
            <p className="section-sub">
              {projects.length} {projects.length === 1 ? "project" : "projects"}
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setShowForm(true)}>
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            New project
          </button>
        </div>

        {showForm && (
          <form className="new-project-form card" onSubmit={submit}>
            <input placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <button type="button" className="btn" onClick={() => setShowForm(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
              {busy ? "Creating…" : "Create"}
            </button>
          </form>
        )}

        <div className="project-grid">
          {projects.map((p) => (
            <div className="project-card-wrap" key={p.id}>
              <button className="project-card" onClick={() => onOpen(p.id)}>
                <div className="project-card-cover">
                  {p.coverUrl ? (
                    <img src={thumbUrl(p.coverUrl, 400)} alt="" loading="lazy" />
                  ) : (
                    <span className="project-card-empty">No pages yet</span>
                  )}
                </div>
                <div className="project-card-info">
                  <strong>{p.name}</strong>
                  <span>
                    {p.pageCount ?? 0} {p.pageCount === 1 ? "page" : "pages"}
                  </span>
                </div>
              </button>
              <button
                className="project-card-delete"
                title={`Delete ${p.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(p.id, p.name);
                }}
              >
                <Trash2 size={14} strokeWidth={1.75} />
              </button>
            </div>
          ))}
          <button className="project-card project-card-new" onClick={() => setShowForm(true)}>
            <span><Plus size={26} strokeWidth={1.5} /></span>
            New project
          </button>
        </div>
        {projects.length === 0 && !showForm && (
          <p className="empty-hint">No projects yet — create your first one.</p>
        )}
      </div>
    </div>
  );
}

// Simple key/value editor for arbitrary structured details (gender, hairColor, texture, ...)
function FieldsEditor({ fields, onChange }) {
  const rows = Object.entries(fields);

  const setRow = (index, key, value) => {
    const next = [...rows];
    next[index] = [key, value];
    onChange(Object.fromEntries(next));
  };
  const addRow = () => onChange(Object.fromEntries([...rows, ["", ""]]));
  const removeRow = (index) => onChange(Object.fromEntries(rows.filter((_, i) => i !== index)));

  return (
    <div className="fields-editor">
      {rows.map(([key, value], i) => (
        <div className="field-row" key={i}>
          <input placeholder="field (e.g. gender)" value={key} onChange={(e) => setRow(i, e.target.value, value)} />
          <input placeholder="value" value={value} onChange={(e) => setRow(i, key, e.target.value)} />
          <button type="button" className="delete" onClick={() => removeRow(i)}>
            ×
          </button>
        </div>
      ))}
      <button type="button" className="add-field" onClick={addRow}>
        + Field
      </button>
    </div>
  );
}

// The sidebar's "+ Add new"/folders/asset-grid block for one entity kind — root view
// shows every folder plus whatever isn't filed into one; opening a folder narrows the
// grid down to just its contents (single level, no nesting). An asset card is always
// draggable; where it can be DROPPED depends on which view is showing (folder cards at
// root, the "back" breadcrumb inside a folder) — see EntityFolderCard/onDrop below.
function EntityAssetSection({
  kind,
  entities,
  folders,
  openFolderId,
  onOpenFolder,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveToFolder,
  onAddNew,
  onEditEntity,
  onRenameEntity,
  onDeleteEntity,
}) {
  const [draggingId, setDraggingId] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null); // a folder id, or "unfiled" for the breadcrumb
  const [contextMenu, setContextMenu] = useState(null); // { entity, x, y } | null
  const contextMenuRef = useRef(null);
  // The menu's actual on-screen box, clamped to fit the viewport — its height depends on
  // how many folders exist, so a fixed offset can't account for it; this measures the
  // real rendered size instead. Recomputed (via useLayoutEffect, before the browser
  // paints) every time contextMenu changes, so a fresh right-click always starts from the
  // raw cursor position rather than compounding a previous clamp.
  const [menuPos, setMenuPos] = useState(null);

  const openFolder = openFolderId ? folders.find((f) => f.id === openFolderId) : null;
  const visibleEntities = openFolder
    ? entities.filter((e) => e.folderId === openFolderId)
    : entities.filter((e) => !e.folderId);

  const promptNewFolder = () => {
    const name = window.prompt("New folder name");
    if (name?.trim()) onCreateFolder(name.trim());
  };

  // Closes on any click outside the menu itself — a click ON one of its own buttons
  // fires this too (pointerdown precedes click), but since the target is inside
  // contextMenuRef it's left alone here and the button's own onClick (which closes the
  // menu itself, after acting) runs normally right after.
  useEffect(() => {
    if (!contextMenu) return;
    const onDocPointerDown = (e) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target)) setContextMenu(null);
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [contextMenu]);

  // Renders (invisibly, via menuPos starting null below) at the raw cursor position first
  // so there's something to measure, then immediately corrects it here — useLayoutEffect
  // runs before the browser paints, so the user only ever sees the clamped position, not
  // a flash of the overflowing one.
  useLayoutEffect(() => {
    if (!contextMenu) {
      setMenuPos(null);
      return;
    }
    const el = contextMenuRef.current;
    const margin = 8;
    const width = el?.offsetWidth ?? 200;
    const height = el?.offsetHeight ?? 0;
    setMenuPos({
      left: Math.max(margin, Math.min(contextMenu.x, window.innerWidth - width - margin)),
      top: Math.max(margin, Math.min(contextMenu.y, window.innerHeight - height - margin)),
    });
  }, [contextMenu]);

  const dragProps = (entity) => ({
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", entity.id);
      // A second, distinct payload alongside the plain id above — this is what lets a
      // panel on the page canvas (a completely different drop target, see PanelThumb's
      // onFileDrop) recognize "an entity picture was dropped on me" instead of just a
      // page-relative move within this sidebar, and know which picture to fetch.
      e.dataTransfer.setData(
        "application/x-manga-entity",
        JSON.stringify({ kind, id: entity.id, name: entity.name, imageUrl: entity.imageUrl })
      );
      setDraggingId(entity.id);
    },
    onDragEnd: () => {
      setDraggingId(null);
      setDragOverTarget(null);
    },
  });

  const dropProps = (target) => ({
    onDragOver: (e) => {
      if (draggingId == null) return;
      e.preventDefault();
      setDragOverTarget(target);
    },
    onDragLeave: () => setDragOverTarget((v) => (v === target ? null : v)),
    onDrop: (e) => {
      e.preventDefault();
      const entityId = e.dataTransfer.getData("text/plain");
      setDragOverTarget(null);
      if (entityId) onMoveToFolder(entityId, target === "unfiled" ? null : target);
    },
  });

  return (
    <>
      <div className="entity-toolbar">
        <button className="primary add-entity-button" onClick={onAddNew}>
          <Plus size={15} strokeWidth={2} aria-hidden="true" />
          New {ENTITY_KINDS.find((k) => k.value === kind).singular}
        </button>
        <button type="button" className="add-folder-button" onClick={promptNewFolder} title="Group pictures into a folder">
          <Folder size={14} strokeWidth={1.75} aria-hidden="true" />
          Folder
        </button>
      </div>

      {openFolder ? (
        <button
          type="button"
          className={`entity-folder-breadcrumb${dragOverTarget === "unfiled" ? " drag-over" : ""}`}
          onClick={() => onOpenFolder(null)}
          {...dropProps("unfiled")}
        >
          ← All {kind} <span className="entity-folder-breadcrumb-name">/ {openFolder.name}</span>
        </button>
      ) : (
        folders.length > 0 && (
          <div className="entity-folder-grid">
            {folders.map((folder) => (
              <EntityFolderCard
                key={folder.id}
                folder={folder}
                count={entities.filter((e) => e.folderId === folder.id).length}
                isDragOver={dragOverTarget === folder.id}
                onOpen={() => onOpenFolder(folder.id)}
                onRename={() => {
                  const name = window.prompt("Rename folder", folder.name);
                  if (name?.trim() && name.trim() !== folder.name) onRenameFolder(folder.id, name.trim());
                }}
                onDelete={() => onDeleteFolder(folder.id)}
                {...dropProps(folder.id)}
              />
            ))}
          </div>
        )
      )}

      <div className="asset-grid">
        {visibleEntities.map((entity) => (
          <button
            className={`asset-card${draggingId === entity.id ? " dragging" : ""}`}
            key={entity.id}
            onClick={() => onEditEntity(entity)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu({ entity, x: e.clientX, y: e.clientY });
            }}
            {...dragProps(entity)}
          >
            {entity.imageUrl ? (
              <img src={entity.imageUrl} alt={entity.name} draggable={false} />
            ) : (
              <div className="asset-card-placeholder">No image</div>
            )}
            <span>{entity.name}</span>
          </button>
        ))}
        {visibleEntities.length === 0 && (
          <p className="empty-hint">{openFolder ? "No pictures in this folder yet." : `No ${kind} yet.`}</p>
        )}
      </div>

      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="context-menu"
          style={{
            left: menuPos?.left ?? contextMenu.x,
            top: menuPos?.top ?? contextMenu.y,
            visibility: menuPos ? "visible" : "hidden",
          }}
        >
          <button
            type="button"
            className="page-menu-item"
            onClick={() => {
              const name = window.prompt("Rename", contextMenu.entity.name);
              setContextMenu(null);
              if (name?.trim() && name.trim() !== contextMenu.entity.name) onRenameEntity(contextMenu.entity.id, name.trim());
            }}
          >
            Rename
          </button>

          <div className="context-menu-label">Move to folder</div>
          <button
            type="button"
            className="page-menu-item"
            onClick={() => {
              onMoveToFolder(contextMenu.entity.id, null);
              setContextMenu(null);
            }}
          >
            {contextMenu.entity.folderId == null ? "✓ " : ""}Unfiled
          </button>
          {folders.map((folder) => (
            <button
              key={folder.id}
              type="button"
              className="page-menu-item"
              onClick={() => {
                onMoveToFolder(contextMenu.entity.id, folder.id);
                setContextMenu(null);
              }}
            >
              {contextMenu.entity.folderId === folder.id ? "✓ " : ""}
              {folder.name}
            </button>
          ))}

          <button
            type="button"
            className="page-menu-item page-menu-item-danger"
            onClick={() => {
              onDeleteEntity(contextMenu.entity.id);
              setContextMenu(null);
            }}
          >
            Delete
          </button>
        </div>
      )}
    </>
  );
}

// One folder tile in the root view — click opens it, the small ✎/× controls rename or
// delete it, and it doubles as a drop target while another card is being dragged (see
// EntityAssetSection's dropProps).
function EntityFolderCard({ folder, count, isDragOver, onOpen, onRename, onDelete, ...dropProps }) {
  return (
    <div className={`entity-folder-card${isDragOver ? " drag-over" : ""}`} {...dropProps}>
      <button type="button" className="entity-folder-card-open" onClick={onOpen} title={`Open "${folder.name}"`}>
        <span className="entity-folder-card-icon"><Folder size={16} strokeWidth={1.75} /></span>
        <span className="entity-folder-card-name">{folder.name}</span>
        <span className="entity-folder-card-count">{count}</span>
      </button>
      <div className="entity-folder-card-actions">
        <button type="button" onClick={onRename} title="Rename folder" aria-label="Rename folder">
          <Pencil size={13} strokeWidth={1.75} />
        </button>
        <button type="button" onClick={onDelete} title="Delete folder" aria-label="Delete folder">
          <X size={13} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

// The character/place/object creator: fill in info, pick a style, then either upload a
// picture or click Generate to bridge everything to Codex. Redraw just re-runs
// generate against the same entity, replacing its image.
function EntityCreatorModal({
  projectId, kind, entity: initialEntity, characters, places, objects, references, allPanels, imagePickerPanels, folderId,
  onClose, onSaved,
}) {
  const singular = ENTITY_KINDS.find((k) => k.value === kind).singular;
  const generatable = GENERATABLE_ENTITY_KINDS.has(kind);
  const [entity, setEntity] = useState(initialEntity);
  const [name, setName] = useState(initialEntity?.name || "");
  const [style, setStyle] = useState(initialEntity?.style || "manga_bw");
  const [fields, setFields] = useState(
    Object.fromEntries(Object.entries(initialEntity?.fields || {}).filter(([k]) => k !== "description"))
  );
  // descriptionDoc is the new #/!/@-mention-aware format; fall back to the legacy plain
  // fields.description string (entities saved before this existed) wrapped as a doc.
  const [descriptionDoc, setDescriptionDoc] = useState(
    initialEntity?.descriptionDoc || plainTextToDoc(initialEntity?.fields?.description || "")
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imageTab, setImageTab] = useState("create");
  // A picture picked before the entity is first saved can't be uploaded yet (there's no
  // entity id for the image endpoint to attach it to) — buffered here instead, previewed
  // via an object URL, and sent along with the very first save. Editing an existing
  // entity's picture still uploads immediately (see uploadImage below); this is only for
  // the "brand new, not saved yet" case.
  const [pendingFile, setPendingFile] = useState(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState(null);
  const [showChooseFromPanel, setShowChooseFromPanel] = useState(false);

  useEffect(() => {
    return () => {
      if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    };
  }, [pendingPreviewUrl]);

  const saveDetails = async () => {
    setBusy(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("name", name.trim());
      // References are just a name + picture — no style/fields to save.
      if (generatable) {
        formData.append("style", style);
        formData.append("fields", JSON.stringify(fields));
        formData.append("descriptionDoc", JSON.stringify(descriptionDoc));
      }
      if (entity) {
        const updated = await api.updateEntity(projectId, kind, entity.id, formData);
        setEntity(updated);
      } else {
        if (pendingFile) formData.append("image", pendingFile);
        // Lands the new entity straight into whichever folder is currently open, instead
        // of always unfiled and needing a second drag to group it — only matters for the
        // create path, since moving an already-saved entity between folders goes through
        // the dedicated drag/drop action instead, not this form.
        if (folderId) formData.append("folderId", folderId);
        const created = await api.createEntity(projectId, kind, formData);
        setEntity(created);
        if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
        setPendingFile(null);
        setPendingPreviewUrl(null);
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    if (!entity) {
      setError("Save the details first, then generate.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await api.generateEntity(projectId, kind, entity.id);
      setEntity(updated);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // The file input calls this — for a brand new (unsaved) entity it just buffers the
  // picked file for saveDetails to send; for an existing one it uploads right away.
  const pickImage = (file) => {
    if (!file) return;
    if (!entity) {
      if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
      setPendingFile(file);
      setPendingPreviewUrl(URL.createObjectURL(file));
      return;
    }
    uploadImage(file);
  };

  const onImageDrop = (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) pickImage(file);
  };

  // Same idea as PanelEditor's copyFromPanel — grabs an already-generated panel's
  // image as this entity's picture, most useful for References (a plain uploaded
  // picture with no generation of its own) pointing at a moment from a panel.
  const chooseFromPanel = async (sourcePanel) => {
    setShowChooseFromPanel(false);
    setError("");
    try {
      const blob = await fetch(sourcePanel.imageUrl).then((r) => r.blob());
      pickImage(blob);
    } catch (err) {
      setError(err.message);
    }
  };

  // Kept up to date every render so the paste listener below (registered once, on
  // mount) always calls the current pickImage — it closes over entity/pendingPreviewUrl,
  // which change as the user picks images, and a stale closure would silently stop
  // revoking old blob URLs (or worse, act on stale state) after the first paste.
  const pickImageRef = useRef(pickImage);
  pickImageRef.current = pickImage;

  // Paste (Ctrl/Cmd+V) anywhere in this dialog picks up an image straight from the
  // clipboard — a screenshot or a copied picture — same as drag-and-drop. Listens on
  // the document rather than a specific element since paste events only fire on
  // whatever currently has focus, and a plain (non-editable) div can't receive them
  // directly. Only acts when the clipboard actually contains image data, so pasting
  // text into Name/Details fields is unaffected.
  useEffect(() => {
    const onPaste = (e) => {
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
      if (!item) return;
      e.preventDefault();
      pickImageRef.current(item.getAsFile());
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const uploadImage = async (file) => {
    setBusy(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("image", file);
      const updated = await api.updateEntity(projectId, kind, entity.id, formData);
      setEntity(updated);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!entity) return onClose();
    await api.deleteEntity(projectId, kind, entity.id);
    onSaved();
    onClose();
  };

  // An entity can't usefully reference itself — excluded from its own kind's mention
  // list the same way a panel's scene editor excludes the panel currently being edited.
  const mentionCharacters = kind === "characters" ? characters.filter((c) => c.id !== entity?.id) : characters;
  const mentionPlaces = kind === "places" ? places.filter((p) => p.id !== entity?.id) : places;
  const mentionObjects = kind === "objects" ? objects.filter((o) => o.id !== entity?.id) : objects;

  return (
    <>
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal entity-modal">
        <div className="panel-editor-header">
          <h2>{entity ? entity.name : `New ${singular}`}</h2>
          <button onClick={onClose}>Close</button>
        </div>

        <div className="entity-modal-body">
          <section className="entity-info-section">
            <h4>Name</h4>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />

            {generatable && (
              <>
                <h4>Description</h4>
                <SceneEditor
                  content={descriptionDoc}
                  onChange={setDescriptionDoc}
                  characters={mentionCharacters}
                  places={mentionPlaces}
                  objects={mentionObjects}
                  references={references}
                  panels={allPanels}
                />

                <h4>Details</h4>
                <FieldsEditor fields={fields} onChange={setFields} />

                <h4>Style</h4>
                <select value={style} onChange={(e) => setStyle(e.target.value)}>
                  {STYLE_PRESETS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </>
            )}

            {error && <p className="error">{error}</p>}

            <button className="primary" onClick={saveDetails} disabled={busy || !name.trim()}>
              {busy ? "Saving…" : entity ? "Save changes" : "Create"}
            </button>

            {entity && (
              <button className="delete-entity" onClick={remove}>
                Delete {singular}
              </button>
            )}
          </section>

          <section className="entity-image-section">
            <h4>Picture</h4>
            {generatable && (
              <div className="tabs entity-image-tabs">
                <button className={imageTab === "create" ? "active" : ""} onClick={() => setImageTab("create")}>
                  Create
                </button>
                <button className={imageTab === "generate" ? "active" : ""} onClick={() => setImageTab("generate")}>
                  Generate
                </button>
              </div>
            )}

            {pendingPreviewUrl || entity?.imageUrl ? (
              <img
                className="entity-preview"
                src={pendingPreviewUrl || entity.imageUrl}
                alt={name || entity?.name}
                onDragOver={(e) => e.preventDefault()}
                onDrop={onImageDrop}
              />
            ) : (
              <div
                className="entity-preview entity-preview-empty"
                onDragOver={(e) => e.preventDefault()}
                onDrop={onImageDrop}
              >
                Drop an image here, paste one (Ctrl/Cmd+V), or choose one below
              </div>
            )}

            {!generatable || imageTab === "create" ? (
              <>
                <p className="scene-editor-hint">
                  Browse for a picture on your computer, or pick one straight from an already-generated panel.
                </p>
                <div className="panel-image-actions">
                  <input
                    type="file"
                    accept="image/*"
                    disabled={busy}
                    onChange={(e) => pickImage(e.target.files[0])}
                  />
                  <button
                    type="button"
                    className="panel-image-action-btn"
                    onClick={() => setShowChooseFromPanel(true)}
                    disabled={busy}
                  >
                    From panel
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="scene-editor-hint">
                  Uses the name, description, and details below to generate a picture via Codex.
                </p>
                <button className="primary" onClick={generate} disabled={busy || !entity}>
                  {busy ? "Generating…" : entity?.imageUrl ? "Redraw" : "Generate"}
                </button>
              </>
            )}

            {pendingFile && !entity && <p className="empty-hint">Picked — click "Create" to save it.</p>}
          </section>
        </div>
      </div>
    </div>

    {showChooseFromPanel && (
      <ChooseImageModal
        title="Choose image from a panel"
        emptyHint="No panels have an image yet."
        items={imagePickerPanels
          .filter((p) => p.hasImage)
          .map((p) => ({
            key: p.id,
            imageUrl: p.imageUrl,
            label: panelPickerLabel(p),
            value: p,
          }))}
        onPick={chooseFromPanel}
        onClose={() => setShowChooseFromPanel(false)}
      />
    )}
    </>
  );
}

// PDF export quality presets. Pages are always captured at 2x; lower presets shrink that
// capture before JPEG-encoding it, so the PDF page size stays the same and only the
// embedded picture gets smaller. Rough sizes are per page of a typical manga page.
const PDF_QUALITY = {
  high: { label: "High (print)", resize: 1, jpeg: 0.92, mbPerPage: 0.5, desc: "Full sharpness" },
  medium: { label: "Medium", resize: 0.75, jpeg: 0.8, mbPerPage: 0.2, desc: "Good for reading" },
  small: { label: "Small (screen)", resize: 0.5, jpeg: 0.65, mbPerPage: 0.08, desc: "Lightest file, softer" },
};

function pdfPageImage(canvas, qualityKey) {
  const q = PDF_QUALITY[qualityKey] || PDF_QUALITY.high;
  let src = canvas;
  if (q.resize < 1) {
    src = document.createElement("canvas");
    src.width = Math.max(1, Math.round(canvas.width * q.resize));
    src.height = Math.max(1, Math.round(canvas.height * q.resize));
    const ctx = src.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, src.width, src.height);
  }
  return src.toDataURL("image/jpeg", q.jpeg);
}

// Shown when a project is opened: one card per chapter (cover = first image of its first
// page), plus a card to add a new chapter. Clicking a chapter opens its pages.
function ChapterList({ projectName, chapters, allPages, onOpen, onCreate, onRename, onDelete }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="chapter-list view-enter">
      <div className="section-head">
        <div>
          <h1 className="section-title">{projectName}</h1>
          <p className="section-sub">
            {chapters.length} {chapters.length === 1 ? "chapter" : "chapters"} · {allPages.length}{" "}
            {allPages.length === 1 ? "page" : "pages"}
          </p>
        </div>
      </div>
      <div className="chapter-grid">
        {chapters.map((c) => {
          const own = allPages.filter((p) => p.chapterId === c.id);
          const coverPanel = own[0] && [...own[0].panels, ...(own[0].floatingPanels || [])].find((p) => p.imageUrl);
          return (
            <div key={c.id} className="chapter-card" onClick={() => onOpen(c.id)} title={`Open ${c.title}`}>
              <div className="chapter-card-cover">
                {coverPanel ? (
                  <img src={thumbUrl(coverPanel.imageUrl, 400)} alt="" draggable={false} />
                ) : (
                  <span>No pages yet</span>
                )}
              </div>
              <div className="chapter-card-info">
                <strong>{c.title}</strong>
                <span>
                  {own.length} page{own.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="chapter-card-actions">
                <button
                  type="button"
                  title="Rename chapter"
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = window.prompt("Rename chapter", c.title);
                    if (next != null && next.trim() && next.trim() !== c.title) onRename(c.id, next.trim());
                  }}
                >
                  <Pencil size={14} strokeWidth={1.75} />
                </button>
                {own.length === 0 && chapters.length > 1 && (
                  <button
                    type="button"
                    title="Delete this empty chapter"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm(`Delete "${c.title}"?`)) onDelete(c.id);
                    }}
                  >
                    <Trash2 size={14} strokeWidth={1.75} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className="chapter-card chapter-card-new"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onCreate();
            } finally {
              setBusy(false);
            }
          }}
        >
          <span><Plus size={26} strokeWidth={1.5} /></span>
          New chapter
        </button>
      </div>
    </div>
  );
}

// Asked every time a PDF is exported: pick how big/sharp the embedded page pictures are.
function PdfQualityDialog({ title, pageCount, current, onCancel, onChoose }) {
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal pdf-quality-modal">
        <h2>{title}</h2>
        <p>Choose the PDF quality. Lower quality makes a much smaller file.</p>
        <div className="pdf-quality-options">
          {Object.entries(PDF_QUALITY).map(([key, q]) => (
            <button
              key={key}
              type="button"
              className={`pdf-quality-option${key === current ? " active" : ""}`}
              onClick={() => onChoose(key)}
            >
              <strong>{q.label}</strong>
              <span>
                {q.desc} · about {Math.max(1, Math.round(q.mbPerPage * pageCount))} MB
              </span>
            </button>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function PageBar({
  onInsertAt,
  chapters,
  currentChapterId,
  onSwitchChapter,
  onShowChapters,
  pages,
  currentPage,
  onOpen,
  onCreate,
  onChangeLayout,
  onDelete,
  onRename,
  onOpenPagesManager,
  onAddFloatingPanel,
  onExportPdf,
  onExportCbz,
  onExportAllPdf,
  onExportAllCbz,
  onExportAllEpub,
  pdfBusy,
  pdfStatus,
  pdfSavedPath,
  onOpenSavedPdf,
  cbzBusy,
  cbzStatus,
  cbzSavedPath,
  onOpenSavedCbz,
  epubBusy,
  epubStatus,
  epubSavedPath,
  onOpenSavedEpub,
  viewLang,
  onChangeViewLang,
}) {
  const [showForm, setShowForm] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showLayoutPicker, setShowLayoutPicker] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [title, setTitle] = useState("");
  const [layout, setLayout] = useState("grid-2x2");
  const [stylePreset, setStylePreset] = useState("manga_bw");
  const menuRef = useRef(null);
  const langMenuRef = useRef(null);

  useEffect(() => {
    if (!showLangMenu) return;
    const onDocPointerDown = (e) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target)) setShowLangMenu(false);
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [showLangMenu]);

  // One shared popover anchor (the ⋮ button) for both the action list and the layout
  // grid — closes both on an outside click, same trigger point either way instead of
  // jumping to wherever "Change layout" used to live in the old always-visible row.
  useEffect(() => {
    if (!showMenu && !showLayoutPicker) return;
    const onDocPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setShowMenu(false);
        setShowLayoutPicker(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [showMenu, showLayoutPicker]);

  const submit = async (e) => {
    e.preventDefault();
    await onCreate({ title, layout, stylePreset });
    setTitle("");
    setShowForm(false);
  };

  const pickLayout = (value) => {
    onChangeLayout(value);
    setShowLayoutPicker(false);
  };

  // One-click page add — skips the title/layout/style form entirely, naming the page
  // after its own position in the book (so it reads "3" for the 3rd page regardless of
  // what earlier pages happen to be titled) and carrying over the CURRENT page's
  // layout/style so a run of quick-added pages stays visually consistent with the book
  // rather than resetting to the form's hardcoded defaults every time.
  // Adds the new page right after the one you're on (not at the end of the chapter),
  // with the same layout and style; at the end if no page is open.
  const quickAddPage = () => {
    const i = currentPage ? pages.findIndex((p) => p.id === currentPage.id) : -1;
    onInsertAt(i >= 0 ? i + 1 : pages.length, {
      layout: currentPage?.layout || "grid-2x2",
      stylePreset: currentPage?.stylePreset || "manga_bw",
    });
  };

  const renamePageTitle = () => {
    if (!currentPage) return;
    const next = window.prompt("Rename page", currentPage.title);
    if (next != null && next.trim() && next.trim() !== currentPage.title) {
      onRename(currentPage.id, next.trim());
    }
  };

  return (
    <div className="page-bar">
      {currentPage && (
        <div className="page-menu-wrap" ref={langMenuRef}>
          <button
            type="button"
            className="page-language-toggle"
            onClick={() => setShowLangMenu((v) => !v)}
            title="Which language version of this chapter to show"
          >
            <Languages size={15} strokeWidth={1.75} aria-hidden="true" />
            {BUBBLE_LANGUAGES.find((l) => l.value === viewLang)?.label}
          </button>

          {showLangMenu && (
            <div className="page-menu-popover">
              {BUBBLE_LANGUAGES.map((l) => (
                <button
                  key={l.value}
                  type="button"
                  className={`page-menu-item${l.value === viewLang ? " active" : ""}`}
                  onClick={() => {
                    setShowLangMenu(false);
                    onChangeViewLang(l.value);
                  }}
                >
                  {l.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="toolbar-spacer" />
      <button
        type="button"
        className="page-menu-trigger labeled"
        onClick={quickAddPage}
        title="Add a new page right after this one"
        aria-label="Add a new page"
      >
        <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
        <span>Page</span>
      </button>

      <button
        type="button"
        className="page-menu-trigger labeled"
        onClick={onOpenPagesManager}
        title="Manage pages — reorder by drag, insert a page anywhere"
        aria-label="Manage pages"
      >
        <LayoutGrid size={16} strokeWidth={1.75} aria-hidden="true" />
        <span>Pages</span>
      </button>

      <div className="page-menu-wrap" ref={menuRef}>
        <button
          type="button"
          className="page-menu-trigger"
          onClick={() => {
            setShowLayoutPicker(false);
            setShowMenu((v) => !v);
          }}
          title="Page actions"
          aria-label="Page actions"
        >
          <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>

        {showMenu && (
          <div className="page-menu-popover">
            <button
              type="button"
              className="page-menu-item"
              onClick={() => {
                setShowForm((v) => !v);
                setShowMenu(false);
              }}
            >
              <FilePlus2 size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />New page…
            </button>
            {currentPage && (
              <button
                type="button"
                className="page-menu-item"
                title="Add a floating panel — drag/resize it anywhere on top of the page"
                onClick={() => {
                  onAddFloatingPanel();
                  setShowMenu(false);
                }}
              >
                <SquareStack size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />Floating panel
              </button>
            )}
            {currentPage && (
              <button
                type="button"
                className="page-menu-item"
                onClick={() => {
                  setShowMenu(false);
                  setShowLayoutPicker(true);
                }}
              >
                <LayoutPanelLeft size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />Change layout
              </button>
            )}
            {currentPage && (
              <button
                type="button"
                className="page-menu-item"
                onClick={() => {
                  setShowMenu(false);
                  renamePageTitle();
                }}
              >
                <Pencil size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />Rename page
              </button>
            )}
            {currentPage && <div className="menu-sep" />}
            {currentPage && (
              <button
                type="button"
                className="page-menu-item"
                disabled={pdfBusy || cbzBusy || epubBusy}
                onClick={() => {
                  setShowMenu(false);
                  onExportPdf();
                }}
              >
                <FileText size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />{pdfBusy ? "Saving PDF…" : "Save page as PDF"}
              </button>
            )}
            {currentPage && (
              <button
                type="button"
                className="page-menu-item"
                disabled={pdfBusy || cbzBusy || epubBusy}
                onClick={() => {
                  setShowMenu(false);
                  onExportCbz();
                }}
              >
                <FileArchive size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />{cbzBusy ? "Saving CBZ…" : "Save page as CBZ"}
              </button>
            )}
            {pages.length > 1 && (
              <button
                type="button"
                className="page-menu-item"
                disabled={pdfBusy || cbzBusy || epubBusy}
                onClick={() => {
                  setShowMenu(false);
                  onExportAllPdf();
                }}
              >
                <FileText size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />{pdfBusy ? "Saving PDF…" : "Export chapter as PDF"}
              </button>
            )}
            {pages.length > 1 && (
              <button
                type="button"
                className="page-menu-item"
                disabled={pdfBusy || cbzBusy || epubBusy}
                onClick={() => {
                  setShowMenu(false);
                  onExportAllCbz();
                }}
              >
                <FileArchive size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />{cbzBusy ? "Saving CBZ…" : "Export chapter as CBZ"}
              </button>
            )}
            {pages.length > 1 && (
              <button
                type="button"
                className="page-menu-item"
                disabled={pdfBusy || cbzBusy || epubBusy}
                onClick={() => {
                  setShowMenu(false);
                  onExportAllEpub();
                }}
              >
                <BookOpen size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />{epubBusy ? "Saving EPUB…" : "Export chapter as EPUB"}
              </button>
            )}
            {currentPage && <div className="menu-sep" />}
            {currentPage && (
              <button
                type="button"
                className="page-menu-item page-menu-item-danger"
                onClick={() => {
                  setShowMenu(false);
                  onDelete(currentPage.id);
                }}
              >
                <Trash2 size={15} strokeWidth={1.75} className="menu-icon" aria-hidden="true" />Delete page
              </button>
            )}
          </div>
        )}

        {showLayoutPicker && currentPage && (
          <div className="page-menu-popover page-menu-popover-wide">
            <LayoutPicker value={currentPage.layout} onChange={pickLayout} />
          </div>
        )}
      </div>

      <div className="page-bar-status">
      {pdfStatus && (
        <span className={`pdf-status${pdfStatus.startsWith("Failed") ? " pdf-status-error" : ""}`}>{pdfStatus}</span>
      )}
      {pdfSavedPath && (
        <button className="pdf-open-button" onClick={onOpenSavedPdf}>
          Open
        </button>
      )}
      {cbzStatus && (
        <span className={`pdf-status${cbzStatus.startsWith("Failed") ? " pdf-status-error" : ""}`}>{cbzStatus}</span>
      )}
      {cbzSavedPath && (
        <button className="pdf-open-button" onClick={onOpenSavedCbz}>
          Open
        </button>
      )}
      {epubStatus && (
        <span className={`pdf-status${epubStatus.startsWith("Failed") ? " pdf-status-error" : ""}`}>{epubStatus}</span>
      )}
      {epubSavedPath && (
        <button className="pdf-open-button" onClick={onOpenSavedEpub}>
          Open
        </button>
      )}

      </div>

      {showForm && (
        <form className="new-page-form" onSubmit={submit}>
          <input placeholder="Page title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <LayoutPicker value={layout} onChange={setLayout} />
          <select value={stylePreset} onChange={(e) => setStylePreset(e.target.value)}>
            {STYLE_PRESETS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <button type="submit">Create</button>
        </form>
      )}
    </div>
  );
}

// Small server-side JPEG instead of the full-size panel PNG (see the ?thumb route in
// server/index.js) — the overview shows dozens of pages at once, and loading every
// full-size image is what made this view slow and choppy.
function thumbUrl(url, width = 320) {
  if (!url) return url;
  return `${url}${url.includes("?") ? "&" : "?"}thumb=${width}`;
}

// A single page's cover thumbnail in the Pages Manager — a small live replica of the
// page's actual panel arrangement (same layout template lookup as LayoutPicker/
// PageCanvas), each slot filled with that panel's own image. Read-only preview. The whole
// card is the drop target while dragging: dropping on its left half puts the dragged page
// before it, right half after it (dropSide), shown as a bar on that edge.
// Language versions a page has: every bubble with text carries a translation in it.
// Pages without any text return [] (nothing to translate).
function pageLangVersions(page) {
  const bubbles = [...(page.panels || []), ...(page.floatingPanels || [])]
    .flatMap((pn) => pn.bubbles || [])
    .filter((b) => (b.text || "").trim());
  if (!bubbles.length) return [];
  return BUBBLE_LANGUAGES.filter((l) => l.value !== "en" && bubbles.every((b) => b.translations?.[l.value])).map(
    (l) => l.value
  );
}

const PagesManagerThumb = memo(function PagesManagerThumb({
  selected,
  selecting,
  onToggleSelect,
  page,
  index,
  isCurrent,
  onOpenAndClose,
  isDragging,
  dropSide,
  isFirst,
  onOpen,
  onDragStart,
  onDragEnd,
  onDragOverThumb,
  onDropThumb,
  onInsertAt,
}) {
  const template = LAYOUTS.find((l) => l.value === page.layout) || LAYOUTS.find((l) => l.value === "grid-2x2");
  const isFreeform = !!template.panels;

  const sideFromEvent = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX < r.left + r.width / 2 ? "before" : "after";
  };

  return (
    <div
      className={`pages-manager-thumb${isCurrent ? " current" : ""}${selected ? " selected" : ""}${isDragging ? " dragging" : ""}${
        dropSide ? ` drop-${dropSide}` : ""
      }`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", page.id); // Firefox needs setData to start a drag
        onDragStart(index);
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        onDragOverThumb(index, sideFromEvent(e));
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDropThumb(index, sideFromEvent(e));
      }}
      onClick={(e) => {
        // While selecting (or with Ctrl/Cmd/Shift), a click toggles selection instead of opening.
        if (selecting || e.ctrlKey || e.metaKey || e.shiftKey) onToggleSelect(page.id, e);
        else onOpen(page.id);
      }}
      onDoubleClick={() => {
        if (!selecting) onOpenAndClose(page.id);
      }}
      title={selecting ? `Select page ${page.title}` : `Open page ${page.title} (double-click to open and close)`}
    >
      <button
        type="button"
        className={`pages-manager-check${selected ? " on" : ""}`}
        aria-label={selected ? "Unselect page" : "Select page"}
        onClick={(e) => {
          e.stopPropagation();
          onToggleSelect(page.id, e);
        }}
      >
        {selected && <Check size={13} strokeWidth={3} />}
      </button>
      {isCurrent && <span className="pages-manager-current-badge">Current</span>}
      <div
        className="pages-manager-thumb-image"
        style={isFreeform ? undefined : { gridTemplateAreas: template.areas, gridTemplateColumns: template.columns, gridTemplateRows: template.rows }}
      >
        {page.panels.map((panel, i) => {
          const slot = isFreeform ? template.panels[i] : null;
          if (isFreeform && !slot) return null;
          const style = isFreeform
            ? { left: `${slot.x}%`, top: `${slot.y}%`, width: `${slot.width}%`, height: `${slot.height}%`, clipPath: slot.clipPath }
            : { gridArea: `p${i + 1}` };
          return (
            <div key={panel.id} className={`pages-manager-thumb-panel${isFreeform ? " freeform" : ""}`} style={style}>
              {panel.imageUrl && (
                <img src={thumbUrl(panel.imageUrl)} alt="" draggable={false} loading="lazy" decoding="async" />
              )}
            </div>
          );
        })}
        {(page.floatingPanels || []).map((panel) => (
          <div
            key={panel.id}
            className="pages-manager-thumb-panel freeform floating"
            style={{ left: `${panel.x}%`, top: `${panel.y}%`, width: `${panel.width}%`, height: `${panel.height}%` }}
          >
            {panel.imageUrl && (
              <img src={thumbUrl(panel.imageUrl)} alt="" draggable={false} loading="lazy" decoding="async" />
            )}
          </div>
        ))}
      </div>
      {(() => {
        const hasImage = [...page.panels, ...(page.floatingPanels || [])].some((pn) => pn.imageUrl);
        if (hasImage) return null;
        const text = [...page.panels, ...(page.floatingPanels || [])]
          .flatMap((pn) => pn.bubbles || [])
          .map((b) => b.text)
          .filter(Boolean)
          .join(" · ");
        return text ? <div className="pages-manager-thumb-text">{text}</div> : null;
      })()}
      <span className="pages-manager-thumb-label">
        {page.title}
        {pageLangVersions(page).map((l) => (
          <span key={l} className="pages-manager-lang" title={`Has a ${l.toUpperCase()} version`}>
            {l.toUpperCase()}
          </span>
        ))}
      </span>

      {/* Insert buttons sit in the gaps beside the card (visible on hover). Every card has
          one after it; only the first card also gets one before it. */}
      {isFirst && (
        <button
          type="button"
          className="pages-manager-insert before"
          title="Insert a new page before this one"
          onClick={(e) => {
            e.stopPropagation();
            onInsertAt(index);
          }}
        >
          +
        </button>
      )}
      <button
        type="button"
        className="pages-manager-insert after"
        title="Insert a new page after this one"
        onClick={(e) => {
          e.stopPropagation();
          onInsertAt(index + 1);
        }}
      >
        +
      </button>
    </div>
  );
});

// Full-book overview: every page as a draggable thumbnail in an aligned grid. Drag a page
// onto another (left/right half = before/after), or use the + beside any page / the "Add
// page" card to insert. Page titles are kept in sync with position by the /pages/reorder
// route.
function PagesManagerModal({ pages, currentPage, onClose, onOpenPage, onInsertAt, onReorder, onTranslatePages, defaultLang }) {
  // Selection: click a page's checkbox (or Ctrl/Shift-click) to start; while anything is
  // selected, plain clicks toggle too. Shift-click selects the range from the last click.
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const lastToggled = useRef(null);
  const selecting = selectedIds.size > 0;
  const toggleSelect = useCallback(
    (id, e) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (e?.shiftKey && lastToggled.current) {
          const a = pages.findIndex((p) => p.id === lastToggled.current);
          const b = pages.findIndex((p) => p.id === id);
          const [lo, hi] = a < b ? [a, b] : [b, a];
          for (let i = lo; i <= hi; i++) next.add(pages[i].id);
        } else if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      lastToggled.current = id;
    },
    [pages]
  );
  const allSelected = pages.length > 0 && selectedIds.size === pages.length;
  const selectAll = () => setSelectedIds(allSelected ? new Set() : new Set(pages.map((p) => p.id)));
  const clearSelection = () => setSelectedIds(new Set());

  const [translateLang, setTranslateLang] = useState(defaultLang && defaultLang !== "en" ? defaultLang : "ko");
  const [translating, setTranslating] = useState(null); // "3/10" while running
  const [translateMsg, setTranslateMsg] = useState("");
  const translateSelected = async () => {
    const ids = pages.filter((p) => selectedIds.has(p.id)).map((p) => p.id);
    if (!ids.length) return;
    setTranslateMsg("");
    setTranslating(`0/${ids.length}`);
    const { failed } = await onTranslatePages(ids, translateLang, (done) => setTranslating(`${done}/${ids.length}`));
    setTranslating(null);
    const name = BUBBLE_LANGUAGES.find((l) => l.value === translateLang)?.label;
    setTranslateMsg(
      failed.length
        ? `Translated ${ids.length - failed.length} of ${ids.length} to ${name}. Failed: ${failed.join(", ")}`
        : `Translated ${ids.length} ${ids.length === 1 ? "page" : "pages"} to ${name}.`
    );
    if (!failed.length) clearSelection();
  };

  const [dragIndex, setDragIndex] = useState(null); // index of the page being dragged
  const [dropTarget, setDropTarget] = useState(null); // { index, side } under the cursor
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef(null);
  const dragIndexRef = useRef(null);
  dragIndexRef.current = dragIndex;

  // Open scrolled to the page you're on (centered), not to page 1.
  useEffect(() => {
    const el = scrollRef.current?.querySelector(".pages-manager-thumb.current");
    if (el) el.scrollIntoView({ block: "center" });
  }, []);

  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const onDragStart = useCallback((index) => setDragIndex(index), []);
  const onDragEnd = useCallback(() => {
    setDragIndex(null);
    setDropTarget(null);
  }, []);
  const onDragOverThumb = useCallback((index, side) => {
    setDropTarget((t) => (t && t.index === index && t.side === side ? t : { index, side }));
  }, []);

  const onDropThumb = useCallback(
    (index, side) => {
      const from = dragIndexRef.current;
      setDragIndex(null);
      setDropTarget(null);
      if (from == null) return;
      // "Gap" = how many pages (in the pre-drag order) come before the drop point.
      const gap = side === "before" ? index : index + 1;
      const to = gap > from ? gap - 1 : gap; // removing the dragged page shifts later gaps left
      if (to === from) return;
      const ids = pages.map((p) => p.id);
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
      run(() => onReorder(ids));
    },
    [pages, onReorder]
  );

  // Clicking + (or Add page) first asks for the new page's layout and art style,
  // defaulting to the page just before the insertion point.
  const [pendingInsert, setPendingInsert] = useState(null); // { index, layout, stylePreset }
  const openAndClose = useCallback(
    (id) => {
      onOpenPage(id);
      onClose();
    },
    [onOpenPage, onClose]
  );
  const insertAt = useCallback(
    (index) => {
      const neighbor = pages[Math.max(0, index - 1)];
      setPendingInsert({
        index,
        layout: neighbor?.layout || "grid-2x2",
        stylePreset: neighbor?.stylePreset || "manga_bw",
      });
    },
    [pages]
  );
  const confirmInsert = () => {
    const { index, layout, stylePreset } = pendingInsert;
    setPendingInsert(null);
    run(() => onInsertAt(index, { layout, stylePreset }));
  };

  // Auto-scroll the list while dragging near its top/bottom edge, so a page can be moved
  // anywhere in a long book without dropping and re-dragging.
  const onScrollAreaDragOver = (e) => {
    const el = scrollRef.current;
    if (!el || dragIndexRef.current == null) return;
    const r = el.getBoundingClientRect();
    const zone = 70;
    if (e.clientY < r.top + zone) el.scrollTop -= Math.ceil((r.top + zone - e.clientY) / 4);
    else if (e.clientY > r.bottom - zone) el.scrollTop += Math.ceil((e.clientY - (r.bottom - zone)) / 4);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal pages-manager-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pages-manager-header">
          <h2>
            Pages <span className="pages-manager-count">{pages.length} pages</span>
          </h2>
          <button type="button" className="btn btn-sm pages-manager-selectall" onClick={selectAll}>
            <span className={`pages-manager-check inline${allSelected ? " on" : ""}`}>
              {allSelected && <Check size={12} strokeWidth={3} />}
            </span>
            {allSelected ? "Unselect all" : "Select all"}
          </button>
          <button type="button" className="pages-manager-close" onClick={onClose} aria-label="Close">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        <p className="empty-hint">
          Click to open · double-click to open and close · drag to move · + between pages to insert · tick the box (or
          Shift-click a range) to select pages to translate.
        </p>

        <div
          ref={scrollRef}
          className={`pages-manager-scroll${busy ? " busy" : ""}`}
          onDragOver={onScrollAreaDragOver}
        >
          <div className="pages-manager-grid">
            {pages.map((page, index) => (
              <PagesManagerThumb
                key={page.id}
                page={page}
                index={index}
                isCurrent={page.id === currentPage?.id}
                selected={selectedIds.has(page.id)}
                selecting={selecting}
                onToggleSelect={toggleSelect}
                isDragging={dragIndex === index}
                dropSide={dragIndex != null && dropTarget?.index === index && dragIndex !== index ? dropTarget.side : null}
                isFirst={index === 0}
                onOpen={onOpenPage}
                onOpenAndClose={openAndClose}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDragOverThumb={onDragOverThumb}
                onDropThumb={onDropThumb}
                onInsertAt={insertAt}
              />
            ))}
            <button type="button" className="pages-manager-add" onClick={() => insertAt(pages.length)} disabled={busy}>
              <span>+</span>
              Add page
            </button>
          </div>
        </div>

        {pendingInsert && (
          <div className="pages-manager-insert-dialog" onClick={() => setPendingInsert(null)}>
            <div className="pages-manager-insert-card" onClick={(e) => e.stopPropagation()}>
              <h3>New page {pendingInsert.index + 1}: choose its layout</h3>
              <LayoutPicker
                value={pendingInsert.layout}
                onChange={(layout) => setPendingInsert((p) => ({ ...p, layout }))}
              />
              <label className="pages-manager-insert-style">
                Art style
                <select
                  value={pendingInsert.stylePreset}
                  onChange={(e) => setPendingInsert((p) => ({ ...p, stylePreset: e.target.value }))}
                >
                  {STYLE_PRESETS.map((st) => (
                    <option key={st.value} value={st.value}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="modal-actions">
                <button type="button" onClick={() => setPendingInsert(null)}>
                  Cancel
                </button>
                <button type="button" className="primary" onClick={confirmInsert}>
                  Add page
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="pages-manager-footer">
          {selecting ? (
            <div className="pages-manager-selbar">
              <span className="pages-manager-selcount">
                {selectedIds.size} {selectedIds.size === 1 ? "page" : "pages"} selected
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={clearSelection} disabled={!!translating}>
                Clear
              </button>
              <span className="pages-manager-selgap" />
              <Languages size={16} strokeWidth={1.75} aria-hidden="true" className="menu-icon" />
              <select value={translateLang} onChange={(e) => setTranslateLang(e.target.value)} disabled={!!translating}>
                {BUBBLE_LANGUAGES.filter((l) => l.value !== "en").map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-primary" onClick={translateSelected} disabled={!!translating}>
                {translating ? `Translating ${translating}…` : "Translate"}
              </button>
            </div>
          ) : (
            <span className="pages-manager-footnote">{translateMsg || (busy ? "Saving…" : "")}</span>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={!!translating}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

// Visual grid of layout thumbnails — each one renders a small live replica of the
// actual panel arrangement (same grid template as the real page), so you can see the
// shape directly instead of guessing from a text label.
function LayoutPicker({ value, onChange }) {
  return (
    <div className="layout-picker">
      {LAYOUTS.map((l) => (
        <button
          key={l.value}
          type="button"
          className={`layout-option ${l.value === value ? "selected" : ""}`}
          onClick={() => onChange(l.value)}
          title={l.label}
        >
          <div
            className="layout-preview"
            style={l.panels ? undefined : { gridTemplateAreas: l.areas, gridTemplateColumns: l.columns, gridTemplateRows: l.rows }}
          >
            {Array.from({ length: l.panelCount }, (_, i) =>
              l.panels ? (
                <div
                  key={i}
                  className="layout-preview-panel"
                  style={{
                    position: "absolute",
                    left: `${l.panels[i].x}%`,
                    top: `${l.panels[i].y}%`,
                    width: `${l.panels[i].width}%`,
                    height: `${l.panels[i].height}%`,
                    clipPath: l.panels[i].clipPath,
                  }}
                />
              ) : (
                <div key={i} className="layout-preview-panel" style={{ gridArea: `p${i + 1}` }} />
              )
            )}
          </div>
          <span className="layout-option-label">{l.panelCount}p</span>
        </button>
      ))}
    </div>
  );
}

function PageCanvas({
  containerRef,
  page,
  selectedPanelId,
  onSelect,
  onDragImage,
  onDragImageEnd,
  onDropImage,
  onDropEntityImage,
  customFonts,
  lang,
  onBubblesLive,
  onBubblesCommit,
  onExpressionsLive,
  onExpressionsCommit,
  onFloatingLive,
  onFloatingCommit,
  onGridLive,
  onGridCommit,
  onDeleteLink,
}) {
  // Bubble boxes are sized in % of their panel, so they shrink with the page, but font
  // sizes are px. Without scaling, text that fits at full width overflows (and gets cut)
  // when the page is shown narrower, e.g. with the editor open or during export. Scale
  // fonts by page width relative to the full 640px page (see Bubble.jsx --bubble-scale).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const apply = () => el.style.setProperty("--bubble-scale", String(el.offsetWidth / 640 || 1));
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [containerRef]);
  const template = LAYOUTS.find((l) => l.value === page.layout) || LAYOUTS.find((l) => l.value === "grid-2x2");
  const isFreeform = !!template.panels;
  // A "regular" grid (every row the same column count, no panel spans a cell — see
  // isRegularGrid) renders as nested per-row grids instead of one shared grid, so each
  // row's column split is independent — dragging a vertical seam in one row can never
  // move a panel in another row (see RegularGridResizeHandles). A layout with any
  // spanning cell (a tall left panel, a wide top banner, etc.) can't offer that — the
  // spanning panel's width/height has to stay consistent across everything it crosses —
  // so those keep the original single-shared-grid behavior, unchanged.
  const grid = isFreeform ? null : parseGridAreas(template.areas);
  const regular = !isFreeform && isRegularGrid(grid);
  // A page can override its layout template's default track sizes by dragging the seams
  // between panels — cleared server-side whenever the layout itself changes, since a
  // different template's grid-area structure makes an old override meaningless.
  const rows = page.gridRows || template.rows;
  const columns = page.gridColumns || template.columns; // flat string — only the irregular branch below reads this
  // Per-row column-track array — page.gridColumns is already in this shape once any row
  // has been hand-resized; otherwise expand the flat override (or the template default)
  // into one copy per row, which is exactly what every row was already showing.
  const regularColumns = regular
    ? Array.isArray(page.gridColumns)
      ? page.gridColumns
      : grid.map(() => page.gridColumns || template.columns)
    : null;

  const renderPanel = (panel, slotStyle, clipPath) => (
    <PanelThumb
      key={panel.id}
      panel={panel}
      selected={panel.id === selectedPanelId}
      slotStyle={slotStyle}
      clipPath={clipPath}
      onSelect={onSelect}
      onDragImage={onDragImage}
      onDragImageEnd={onDragImageEnd}
      onDropImage={onDropImage}
      onDropEntityImage={onDropEntityImage}
      customFonts={customFonts}
      lang={lang}
      onBubblesLive={onBubblesLive}
      onBubblesCommit={onBubblesCommit}
      onExpressionsLive={onExpressionsLive}
      onExpressionsCommit={onExpressionsCommit}
    />
  );

  return (
    <div
      ref={containerRef}
      className="page-canvas"
      style={
        isFreeform
          ? undefined
          : regular
          ? { gridTemplateColumns: "1fr", gridTemplateRows: rows }
          : { gridTemplateAreas: template.areas, gridTemplateColumns: columns, gridTemplateRows: rows }
      }
    >
      {isFreeform &&
        page.panels.map((panel, i) => {
          // Guards a page saved under a layout that no longer matches its actual panel
          // count (shouldn't happen going forward, but an already-broken page from
          // before this was fixed should still open instead of crashing the whole app).
          const slot = template.panels[i];
          if (!slot) return null;
          const slotStyle = { position: "absolute", left: `${slot.x}%`, top: `${slot.y}%`, width: `${slot.width}%`, height: `${slot.height}%` };
          return renderPanel(panel, slotStyle, slot.clipPath);
        })}

      {regular &&
        grid.map((rowLabels, r) => (
          <div key={r} className="page-canvas-row" style={{ gridTemplateColumns: regularColumns[r] }}>
            {rowLabels.map((label) => {
              // Same guard as the freeform branch above, for the same reason — a slot
              // the template declares (p1/p2/...) but page.panels no longer has an entry
              // for renders as an empty gap instead of crashing.
              const p = page.panels[parseInt(label.slice(1), 10) - 1];
              return p ? renderPanel(p, undefined, undefined) : null;
            })}
          </div>
        ))}

      {!isFreeform &&
        !regular &&
        page.panels.map((panel, i) => renderPanel(panel, { gridArea: `p${i + 1}` }, undefined))}

      {!isFreeform &&
        (regular ? (
          <RegularGridResizeHandles
            containerRef={containerRef}
            columns={regularColumns}
            rows={rows}
            onLiveChange={onGridLive}
            onCommit={onGridCommit}
          />
        ) : (
          <GridResizeHandles
            containerRef={containerRef}
            columns={columns}
            rows={rows}
            areas={template.areas}
            onLiveChange={onGridLive}
            onCommit={onGridCommit}
          />
        ))}

      {/* Rendered AFTER the grid panels above (not interleaved with them) — floats over
          the whole layout rather than occupying a grid-area/freeform slot of its own,
          positioned by its own x/y/width/height instead of an array-index-driven slot. */}
      {(page.floatingPanels || []).map((panel) => (
        <PanelThumb
          key={panel.id}
          panel={panel}
          selected={panel.id === selectedPanelId}
          slotStyle={{ position: "absolute", left: `${panel.x}%`, top: `${panel.y}%`, width: `${panel.width}%`, height: `${panel.height}%` }}
          floating
          pageContainerRef={containerRef}
          onFloatingLive={onFloatingLive}
          onFloatingCommit={onFloatingCommit}
          onSelect={onSelect}
          onDragImage={onDragImage}
          onDragImageEnd={onDragImageEnd}
          onDropImage={onDropImage}
          onDropEntityImage={onDropEntityImage}
          customFonts={customFonts}
          lang={lang}
          onBubblesLive={onBubblesLive}
          onBubblesCommit={onBubblesCommit}
          onExpressionsLive={onExpressionsLive}
          onExpressionsCommit={onExpressionsCommit}
        />
      ))}

      <PageLinks page={page} selectedPanelId={selectedPanelId} onDeleteLink={onDeleteLink} />
    </div>
  );
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

// Used to hand the CURRENT edit candidate (only ever held in memory as a Blob — see
// editCandidate) back to the server as a follow-up edit's base image, the same way
// poseSketch already travels as a data URL (see decodeDataUrl server-side) — chaining
// refinements onto the latest candidate instead of restarting from the original panel
// image every time.
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// object-fit: cover sizes the image to exactly fill the (axis-aligned) frame — rotating
// that already-fitted box with a plain CSS rotate() just spins it in place, which uncovers
// the frame's corners (or past 45°, most of it, since the box's long/short axes swap
// relative to the frame). This is the minimum extra scale, for the given rotation and
// frame aspect ratio (width/height), needed so the rotated box still fully covers an
// axis-aligned frame of that aspect ratio with no gaps.
function requiredCoverScale(rotateDeg, aspect) {
  const rad = (rotateDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return Math.max(1, c + s / aspect, aspect * s + c);
}

// A panel's image is manually sized to its natural aspect ratio (scaled by imageScale,
// set from the panel editor sidebar) and positioned with left/top rather than
// object-fit: cover, so zooming actually zooms the source photo instead of just resizing
// an already-decided crop (see the sizing math above). Holding and dragging the image
// pans that crop — this tracks the drag in pixels, converts it to a percentage of how
// far the image overflows the frame in each axis, and only treats it as a "select this
// panel" click if the pointer never moved. Rotate/resize used to have on-canvas overlay
// buttons here too, but those lived inside .panel-slot-image-layer, which gets a
// clip-path for tilted/diagonal layouts — a corner-positioned button is frequently
// outside a slanted panel's actual visible polygon, so it was invisible and unclickable
// on exactly those panels. Moved to the panel editor sidebar instead, which is never
// clipped and always in the same place regardless of panel shape.
function PanelThumb({
  panel,
  selected,
  slotStyle,
  clipPath,
  onSelect,
  onDragImage,
  onDragImageEnd,
  onDropImage,
  onDropEntityImage,
  onBubblesLive,
  onBubblesCommit,
  onExpressionsLive,
  onExpressionsCommit,
  floating,
  pageContainerRef,
  onFloatingLive,
  onFloatingCommit,
  customFonts,
  lang,
}) {
  const imgRef = useRef(null);
  const containerRef = useRef(null);
  // Highlights the panel while a file is being dragged over it — dragenter/dragleave
  // fire on every child element too as the pointer crosses them, so a plain counter
  // (rather than a boolean flipped on enter/leave) avoids the highlight flickering off
  // whenever the drag passes over a bubble/handle sitting on top of the panel.
  const dragCounter = useRef(0);
  const [dragOver, setDragOver] = useState(false);
  const dragRef = useRef(null);
  const [frameSize, setFrameSize] = useState({ w: 0, h: 0 });
  const [natural, setNatural] = useState(null);

  // Measured directly off the real box (rather than derived from the layout template's
  // width/height fractions) so it's exact regardless of the page-canvas's own padding/gap.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth && el.clientHeight) setFrameSize({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // We size/position the image manually instead of object-fit: cover (below), so we need
  // its natural dimensions ourselves — object-fit would otherwise have worked this out
  // internally without exposing them.
  const onImgLoad = (e) => setNatural({ w: e.target.naturalWidth, h: e.target.naturalHeight });
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth) setNatural({ w: img.naturalWidth, h: img.naturalHeight });
  }, [panel.imageUrl]);

  // Diagonal/tilted panels (clipPath truthy) render as a real SVG polygon shape instead
  // of a plain <img> — see the return below — so there's no rendered <img> element here
  // for `natural` to come from the usual way. Measured off a detached Image() instead,
  // and immediately re-encoded as a data: URI: an SVG <image> referencing this app's own
  // backend (a different port = a different origin) can silently fail to actually paint
  // when the page gets rasterized for a PDF export, even with proper CORS — inlining the
  // pixels directly sidesteps that rather than depending on it not happening.
  const [svgImageHref, setSvgImageHref] = useState(null);
  useEffect(() => {
    if (!clipPath || !panel.imageUrl) {
      setSvgImageHref(null);
      return;
    }
    let cancelled = false;
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      if (cancelled) return;
      setNatural({ w: im.naturalWidth, h: im.naturalHeight });
      const c = document.createElement("canvas");
      c.width = im.naturalWidth;
      c.height = im.naturalHeight;
      c.getContext("2d").drawImage(im, 0, 0);
      setSvgImageHref(c.toDataURL("image/png"));
    };
    im.src = panel.imageUrl;
    return () => {
      cancelled = true;
    };
  }, [clipPath, panel.imageUrl]);

  const offset = panel.imageOffset || { x: 50, y: 50 };
  const rotate = panel.imageRotate || 0;
  const flipH = !!panel.imageFlipH;
  const zoom = panel.imageScale || 1;
  const frameW = frameSize.w || 1;
  const frameH = frameSize.h || 1;
  const rotateScale = requiredCoverScale(rotate, frameW / frameH);

  // `object-fit: cover` picks a fixed crop from the frame's own box size and never
  // revisits it — so scaling that already-cropped result via transform just shrinks/grows
  // the SAME crop, never showing more or less of the original photo. To make zoom behave
  // like an actual camera zoom (same frame size, more or less of the source visible), we
  // size the image ourselves at its natural aspect ratio, scaled by `zoom`, and position
  // it with left/top instead of object-position — object-fit never enters into it.
  let coverW = frameW;
  let coverH = frameH;
  if (natural && natural.w && natural.h) {
    const naturalRatio = natural.w / natural.h;
    const frameRatio = frameW / frameH;
    if (naturalRatio > frameRatio) {
      coverH = frameH;
      coverW = frameH * naturalRatio;
    } else {
      coverW = frameW;
      coverH = frameW / naturalRatio;
    }
  }
  const renderedW = coverW * zoom;
  const renderedH = coverH * zoom;
  const imgLeft = (frameW - renderedW) * (offset.x / 100);
  const imgTop = (frameH - renderedH) * (offset.y / 100);
  // Rotation must pivot on the FRAME's center, not this box's own center — panning moves
  // the box off-center, and rotating around the wrong point would spin the crop around
  // some point that visibly drifts as you pan.
  const rotateOriginX = frameW / 2 - imgLeft;
  const rotateOriginY = frameH / 2 - imgTop;

  const bubbles = panel.bubbles || [];
  const placeholderStyle = clipPath
    ? (() => {
        const c = polygonCentroid(clipPath);
        return { position: "absolute", left: `${c.x}%`, top: `${c.y}%`, transform: "translate(-50%, -50%)" };
      })()
    : undefined;

  const updateBubble = (bubbleId, patch, { commit }) => {
    const next = bubbles.map((b) => (b.id === bubbleId ? { ...b, ...patch } : b));
    (commit ? onBubblesCommit : onBubblesLive)(panel.id, next);
  };

  const deleteBubble = (bubbleId) => {
    onBubblesCommit(panel.id, bubbles.filter((b) => b.id !== bubbleId));
  };

  const expressions = panel.expressions || [];
  const updateExpression = (markId, patch, { commit }) => {
    const next = expressions.map((m) => (m.id === markId ? { ...m, ...patch } : m));
    (commit ? onExpressionsCommit : onExpressionsLive)(panel.id, next);
  };
  const deleteExpression = (markId) => {
    onExpressionsCommit(panel.id, expressions.filter((m) => m.id !== markId));
  };

  // Moving/resizing the floating panel itself — separate from onPointerDown below,
  // which pans/crops the IMAGE inside a panel. Both live on the same box, so each has
  // its own dedicated handle (a titlebar strip, a corner handle) and stops the pointer
  // event from bubbling to the other's listener. Math is percent-of-the-whole-page-
  // canvas (pageContainerRef), not percent-of-this-panel's-own-box (containerRef) —
  // unlike Bubble/ExpressionMark, this box IS the thing being measured, so it can't be
  // its own reference frame.
  const onFloatDragStart = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect(panel.id, e);
    const rect = pageContainerRef.current.getBoundingClientRect();
    const startX = panel.x;
    const startY = panel.y;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let lastPatch = {};
    const onMove = (ev) => {
      const dxPct = ((ev.clientX - startClientX) / rect.width) * 100;
      const dyPct = ((ev.clientY - startClientY) / rect.height) * 100;
      lastPatch = { x: clamp(startX + dxPct, 0, 100 - panel.width), y: clamp(startY + dyPct, 0, 100 - panel.height) };
      onFloatingLive(panel.id, lastPatch);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      onFloatingCommit(panel.id, lastPatch);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onFloatResizeStart = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = pageContainerRef.current.getBoundingClientRect();
    const startW = panel.width;
    const startH = panel.height;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let lastPatch = {};
    // Capping at 100 - panel.x/y (room left to the page edge from wherever the panel
    // happens to be anchored) meant resizing just stopped dead the moment the panel's
    // far edge reached the page boundary, regardless of how much further you dragged —
    // that's the "stops at a certain height" bug. A floating panel is an overlay, not
    // bound to the page grid, so there's no real reason it can't extend past the edge
    // (bleed) — just keep it from growing absurdly large.
    const onMove = (ev) => {
      const dwPct = ((ev.clientX - startClientX) / rect.width) * 100;
      const dhPct = ((ev.clientY - startClientY) / rect.height) * 100;
      lastPatch = { width: clamp(startW + dwPct, 1, 300), height: clamp(startH + dhPct, 1, 300) };
      onFloatingLive(panel.id, lastPatch);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      onFloatingCommit(panel.id, lastPatch);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onPointerDown = (e) => {
    if (!panel.hasImage || e.button !== 0) return;
    e.preventDefault();

    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startOffset: offset,
      // SIGNED difference, not Math.max(0, ...) — when the image is smaller than the
      // frame (zoomed below 1x) this is negative, which is what makes the offset
      // formula below drag in the same direction as the mouse in that case too. Forcing
      // it positive (as a "no overflow" fallback used to) flipped the drag direction
      // specifically when zoomed out. The || frameW only guards the exact knife-edge
      // where image size equals frame size, to avoid a literal divide-by-zero.
      overflowX: renderedW - frameW || frameW,
      overflowY: renderedH - frameH || frameH,
      moved: false,
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    d.moved = true;

    // No clamping — the frame's own overflow: hidden already crops whatever exits it,
    // so dragging far enough to crop the image out entirely (or, when zoomed below 1x,
    // to expose background on every side) is a deliberate, allowed outcome now, not
    // something to prevent.
    const nx = d.startOffset.x - (dx / d.overflowX) * 100;
    const ny = d.startOffset.y - (dy / d.overflowY) * 100;
    d.lastOffset = { x: nx, y: ny };
    onDragImage(panel.id, d.lastOffset);
  };

  const onPointerUp = (e) => {
    const d = dragRef.current;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    dragRef.current = null;
    if (!d) return;
    if (d.moved) onDragImageEnd(panel.id, d.lastOffset);
    else onSelect(panel.id, e);
  };

  // Dropping an image file from the OS directly onto the panel — same upload as the
  // Canvas tab's drop zone (see PanelEditor's onImageDrop), just reachable without
  // opening the editor first. Native HTML5 drag events, entirely separate from the
  // pointer-based pan/crop drag above, so the two never conflict on the same box.
  const onDragEnter = (e) => {
    e.preventDefault();
    dragCounter.current += 1;
    setDragOver(true);
  };
  const onDragLeave = (e) => {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setDragOver(false);
    }
  };
  const onFileDrop = (e) => {
    e.preventDefault();
    dragCounter.current = 0;
    setDragOver(false);

    // A character/place/object/reference card dragged in from the sidebar (see
    // EntityAssetSection's dragProps) carries this instead of real OS files — check it
    // first, since such a drag still fires this same onDrop but e.dataTransfer.files is
    // empty for it (there's no actual file involved, just a DOM element being dragged).
    const entityPayload = e.dataTransfer.getData("application/x-manga-entity");
    if (entityPayload) {
      try {
        onDropEntityImage(panel.id, JSON.parse(entityPayload));
      } catch {
        // Malformed payload (shouldn't happen — we control both ends) — ignore rather
        // than crash the drop handler.
      }
      return;
    }

    const file = e.dataTransfer.files?.[0];
    if (file) onDropImage(panel.id, file);
  };

  return (
    <div
      ref={containerRef}
      data-panel-id={panel.id}
      className={`panel-slot ${selected ? "selected" : ""} ${panel.hasImage ? "has-image" : ""} ${floating ? "floating" : ""} ${dragOver ? "drag-over" : ""}`}
      style={clipPath ? { ...slotStyle, clipPath } : slotStyle}
      onPointerDown={onPointerDown}
      onDragEnter={onDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onFileDrop}
    >
      {floating && selected && (
        <button
          type="button"
          className="floating-panel-drag-handle"
          onPointerDown={onFloatDragStart}
          title="Drag to move"
        >
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="5 9 2 12 5 15" />
            <polyline points="9 5 12 2 15 5" />
            <polyline points="15 19 12 22 9 19" />
            <polyline points="19 9 22 12 19 15" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <line x1="12" y1="2" x2="12" y2="22" />
          </svg>
        </button>
      )}
      {/* The OUTER panel-slot (not this inner image layer) still gets its own
          clip-path for tilted/diagonal layouts — two panels there share an identical
          bounding box, and without clipping the outer element too, clicks in one
          panel's visible area can hit-test against its neighbor's unclipped box
          instead, since that's what actually captures the pointer event. This layer's
          own clip-path is gone: for a diagonal panel the shape now comes from a real
          SVG polygon below instead, not a rectangle with part of it hidden. */}
      {/* This layer's own background/border are a plain rectangle CSS paints
          unconditionally — for a diagonal panel that would opaquely cover whichever
          sibling panel shares this exact box, exactly the bug this rework fixes.
          Cleared so only the SVG polygon shape below is ever actually visible. */}
      <div
        className="panel-slot-image-layer"
        // An empty panel selects on a click anywhere in it, not just on the small
        // placeholder text (a bubble covering the panel used to leave no way to select it).
        onClick={panel.hasImage ? undefined : (e) => onSelect(panel.id, e)}
        style={
          clipPath
            ? { background: "transparent", border: "none" }
            : panel.backgroundColor === "transparent"
            ? // A "transparent" panel should disappear entirely, not just its fill — the
              // default border/shadow (see .panel-slot.floating below) would otherwise
              // still draw a visible outline around what's supposed to be invisible.
              { background: "transparent", border: "none", boxShadow: "none" }
            : panel.backgroundColor
            ? { background: panel.backgroundColor }
            : undefined
        }
      >
        {panel.hasImage ? (
          clipPath ? (
            svgImageHref && (
              <svg
                width="100%"
                height="100%"
                viewBox={`0 0 ${frameW} ${frameH}`}
                preserveAspectRatio="none"
                style={{ position: "absolute", inset: 0, overflow: "hidden" }}
              >
                <defs>
                  <clipPath id={`panel-shape-${panel.id}`}>
                    <polygon points={svgPolygonPoints(clipPath, frameW, frameH)} />
                  </clipPath>
                </defs>
                <image
                  href={svgImageHref}
                  xlinkHref={svgImageHref}
                  x={imgLeft}
                  y={imgTop}
                  width={renderedW}
                  height={renderedH}
                  clipPath={`url(#panel-shape-${panel.id})`}
                  transform={`translate(${rotateOriginX} ${rotateOriginY}) scale(${flipH ? -1 : 1} 1) rotate(${rotate}) scale(${rotateScale}) translate(${-rotateOriginX} ${-rotateOriginY})`}
                  style={{ filter: `brightness(${panel.imageBrightness ?? 100}%)` }}
                />
              </svg>
            )
          ) : (
            <img
              ref={imgRef}
              src={panel.imageUrl}
              alt=""
              draggable={false}
              crossOrigin="anonymous"
              onLoad={onImgLoad}
              style={{
                position: "absolute",
                left: imgLeft,
                top: imgTop,
                width: renderedW,
                height: renderedH,
                transform: `scaleX(${flipH ? -1 : 1}) rotate(${rotate}deg) scale(${rotateScale})`,
                transformOrigin: `${rotateOriginX}px ${rotateOriginY}px`,
                filter: `brightness(${panel.imageBrightness ?? 100}%)`,
              }}
            />
          )
        ) : (
          <span className="placeholder" style={placeholderStyle}>
            {floating ? "Click to set up this floating panel" : `Click to set up panel ${panel.order + 1}`}
          </span>
        )}
      </div>

      {floating && selected && (
        <div className="floating-panel-resize-handle" onPointerDown={onFloatResizeStart} title="Drag to resize" />
      )}

      {bubbles.map((bubble) => (
        <Bubble
          key={bubble.id}
          bubble={bubble}
          containerRef={containerRef}
          editable={selected}
          onChange={(patch, opts) => updateBubble(bubble.id, patch, opts)}
          onDelete={() => deleteBubble(bubble.id)}
          customFonts={customFonts}
          lang={lang}
        />
      ))}

      {expressions.map((mark) => (
        <ExpressionMark
          key={mark.id}
          mark={mark}
          containerRef={containerRef}
          editable={selected}
          onChange={(patch, opts) => updateExpression(mark.id, patch, opts)}
          onDelete={() => deleteExpression(mark.id)}
        />
      ))}
    </div>
  );
}

// A grid of big, easy-to-scan thumbnails to pick an image from (another panel, or a
// Reference entity) — replaces a small anchored dropdown list, which stopped being
// practical once a project has enough panels/references that the options no longer fit
// in a short list. Backdrop click or the Close button dismiss it without picking
// anything; picking an option is expected to close it itself (see copyFromPanel/
// chooseFromReference in PanelEditor, which already do).
function ChooseImageModal({ title, emptyHint, items, onPick, onClose }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal choose-image-modal" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {items.length === 0 ? (
          <p className="empty-hint">{emptyHint}</p>
        ) : (
          <div className="choose-image-grid">
            {items.map(({ key, imageUrl, label, value }) => (
              <button key={key} type="button" className="choose-image-option" onClick={() => onPick(value)}>
                <img src={imageUrl} alt="" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// Lets the user draw boxes/arrows over a preview image to point Codex at what needs to
// change — a box marks a location, an arrow shows a direction of motion ("turn the head
// this way" is hard to say in words but easy to draw). Shared between PanelEditor's
// "Request edit" tab and EditCompareModal's "after edit chat" follow-ups, since both just
// need "draw on this image, hand me back the marker list" — the caller owns `markers` and
// decides what to do with them (send alongside the edit request).
// Label for a panel in the "copy image from a panel" pickers (see
// allPanelsForImagePicker) — floating panels have no grid slot, so they're numbered
// among their page's floating panels instead.
function panelPickerLabel(p) {
  const name = p.floating ? `Floating panel ${p.floatingIndex + 1}` : `Panel ${p.order + 1}`;
  return p.pageTitle ? `${p.pageTitle} · ${name}` : name;
}

// The Camera POV marker: a dot where the camera stands plus a 60° view cone toward
// where it looks. Coordinates are 0-100 percentages of a box that is NOT square, so the
// cone is worked out in aspect-corrected units (x scaled by width/height) and mapped
// back — otherwise a wide panel would squash the cone's angle.
function cameraConePoints(m, aspect) {
  const ax = m.x1 * aspect, ay = m.y1;
  const dx = (m.x2 - m.x1) * aspect, dy = m.y2 - m.y1;
  const len = Math.hypot(dx, dy) || 1;
  const angle = Math.atan2(dy, dx);
  const half = Math.PI / 6;
  const edge = (a) => ({ x: (ax + Math.cos(a) * len) / aspect, y: ay + Math.sin(a) * len });
  return [edge(angle - half), edge(angle + half)];
}

function CameraMarkerSvg({ marker: m, aspect }) {
  const [a, b] = cameraConePoints(m, aspect);
  return (
    <svg className="edit-marker-arrow-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
      <polygon
        points={`${m.x1},${m.y1} ${a.x},${a.y} ${b.x},${b.y}`}
        fill="rgba(10, 132, 255, 0.2)"
        stroke="#0a84ff"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      <line x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} stroke="#0a84ff" strokeWidth="0.4" strokeDasharray="1.5 1" />
      <ellipse cx={m.x1} cy={m.y1} rx={2 / aspect} ry={2} fill="#0a84ff" stroke="#fff" strokeWidth="0.5" />
    </svg>
  );
}

function MarkerDrawer({ imageUrl, markers, onChangeMarkers, label }) {
  const [tool, setTool] = useState("rect"); // "rect" | "arrow" | "doodle" | "camera" — which shape the next drag draws
  const [aspect, setAspect] = useState(null);
  const [drawingMarker, setDrawingMarker] = useState(null); // in-progress shape, not yet finalized
  const boxRef = useRef(null);
  const dragRef = useRef(null);

  // Percentages relative to the box's own rendered bounding rect, which is sized via
  // `aspect` to exactly match the image's natural aspect ratio (see onLoad below) — so
  // these line up 1:1 with the image-pixel math the backend does in drawMarkers,
  // regardless of how big the box is drawn on screen.
  const percentFromEvent = (e) => {
    const rect = boxRef.current.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100),
      y: clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100),
    };
  };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = percentFromEvent(e);
    dragRef.current = { tool, start, points: tool === "doodle" ? [start] : undefined };
    setDrawingMarker(
      tool === "arrow" || tool === "camera"
        ? { type: tool, x1: start.x, y1: start.y, x2: start.x, y2: start.y }
        : tool === "doodle"
        ? { type: "doodle", points: [start] }
        : { type: "rect", x: start.x, y: start.y, width: 0, height: 0 }
    );
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const cur = percentFromEvent(e);
    if (d.tool === "arrow" || d.tool === "camera") {
      // A camera is drawn the same way as an arrow: press where the camera stands, drag
      // toward what it's looking at.
      d.last = { type: d.tool, x1: d.start.x, y1: d.start.y, x2: cur.x, y2: cur.y };
    } else if (d.tool === "doodle") {
      // Every move event appends a point rather than overwriting one — a freehand
      // stroke is the whole path, not a start/end pair like the other two tools.
      d.points.push(cur);
      d.last = { type: "doodle", points: d.points };
    } else {
      d.last = {
        type: "rect",
        x: Math.min(d.start.x, cur.x),
        y: Math.min(d.start.y, cur.y),
        width: Math.abs(cur.x - d.start.x),
        height: Math.abs(cur.y - d.start.y),
      };
    }
    setDrawingMarker(d.last);
  };

  const onPointerUp = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    const d = dragRef.current;
    dragRef.current = null;
    setDrawingMarker(null);
    const m = d?.last;
    if (!m) return;
    // A stray click (no real drag) leaves a near-zero-size shape — drop it rather than
    // adding a meaningless sliver of a marker.
    const tooSmall =
      m.type === "arrow" || m.type === "camera"
        ? Math.hypot(m.x2 - m.x1, m.y2 - m.y1) < 1
        : m.type === "doodle"
        ? m.points.length < 2
        : m.width < 1 || m.height < 1;
    if (tooSmall) return;
    // Only one viewpoint makes sense per edit — a new camera replaces the old one.
    const kept = m.type === "camera" ? markers.filter((x) => x.type !== "camera") : markers;
    onChangeMarkers([...kept, { id: uid(), ...m }]);
  };

  return (
    <>
      <div className="edit-marker-toolbar">
        {label && <span className="edit-marker-toolbar-label">{label}</span>}
        <button
          type="button"
          className={`edit-marker-tool-btn${tool === "rect" ? " active" : ""}`}
          onClick={() => setTool("rect")}
        >
          Box
        </button>
        <button
          type="button"
          className={`edit-marker-tool-btn${tool === "arrow" ? " active" : ""}`}
          onClick={() => setTool("arrow")}
        >
          Arrow
        </button>
        <button
          type="button"
          className={`edit-marker-tool-btn${tool === "doodle" ? " active" : ""}`}
          onClick={() => setTool("doodle")}
        >
          Doodle
        </button>
        <button
          type="button"
          className={`edit-marker-tool-btn${tool === "camera" ? " active" : ""}`}
          onClick={() => setTool("camera")}
          title="Drag from where the camera stands toward what it looks at — the scene is redrawn from that viewpoint"
        >
          Camera POV
        </button>
      </div>
      <div
        ref={boxRef}
        className="edit-marker-box"
        style={aspect ? { aspectRatio: aspect } : undefined}
        onPointerDown={onPointerDown}
      >
        <img src={imageUrl} alt="" draggable={false} onLoad={(e) => setAspect(e.target.naturalWidth / e.target.naturalHeight)} />
        {[...markers, ...(drawingMarker ? [drawingMarker] : [])].map((m, i) =>
          m.type === "arrow" ? (
            <svg key={m.id || "drawing"} className="edit-marker-arrow-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
              <defs>
                <marker
                  id={`edit-marker-arrowhead-${m.id || "drawing"}`}
                  markerWidth="4"
                  markerHeight="4"
                  refX="3.5"
                  refY="2"
                  orient="auto"
                >
                  <polygon points="0 0, 4 2, 0 4" fill="#ff3b30" />
                </marker>
              </defs>
              <line
                x1={m.x1}
                y1={m.y1}
                x2={m.x2}
                y2={m.y2}
                stroke="#ff3b30"
                strokeWidth="1"
                markerEnd={`url(#edit-marker-arrowhead-${m.id || "drawing"})`}
              />
            </svg>
          ) : m.type === "camera" ? (
            <CameraMarkerSvg key={m.id || "drawing"} marker={m} aspect={aspect || 1} />
          ) : m.type === "doodle" ? (
            <svg key={m.id || "drawing"} className="edit-marker-arrow-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
              <polyline
                points={m.points.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                stroke="#ff3b30"
                strokeWidth="1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <div
              key={m.id || "drawing"}
              className="edit-marker-rect"
              style={{ left: `${m.x}%`, top: `${m.y}%`, width: `${m.width}%`, height: `${m.height}%` }}
            />
          )
        )}
        {markers.length > 0 && (
          <button
            type="button"
            className="edit-marker-clear"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onChangeMarkers([])}
            title="Clear all markers"
          >
            ×
          </button>
        )}
      </div>
    </>
  );
}

// Pops up once a requested edit comes back — big before/after images instead of the
// small inline thumbnails this replaced, since a tiny side-by-side pair made it hard to
// actually judge the change. Clicking either image IS the decision (no separate "keep
// this one" button to also click); there's no backdrop-dismiss, since "before" already
// covers "never mind, keep what I had."
// Stays open across as many rounds of chat refinement as wanted — clicking Before/After
// is the only thing that actually closes it (commits or discards). The chat box lets you
// say "I don't like this" or "add more X" without forcing a decision yet; each message
// re-edits the CURRENT "after" candidate (see sendEditChatMessage in PanelEditor), so
// it's a real chain of refinements, not repeated one-shot edits of the original.
function EditCompareModal({
  beforeUrl,
  afterUrl,
  chatUrl,
  busy,
  onKeepOriginal,
  onKeepEdited,
  onKeepChatEdited,
  chat,
  chatInput,
  onChatInputChange,
  onSendChat,
  chatBusy,
  chatError,
  chatMarkers,
  onChangeChatMarkers,
}) {
  return (
    <div className="modal-backdrop">
      <div className="modal edit-compare-modal">
        <h2>Choose a version</h2>
        <p className="scene-editor-hint">
          Click the image you want to keep{chatUrl ? "" : ", or refine the After below first"} — or draw on the
          last box to point at something for your next note.
        </p>
        <div className={`edit-compare-grid edit-compare-grid-${chatUrl ? 4 : 3}`}>
          <button type="button" className="edit-compare-option" onClick={onKeepOriginal} disabled={busy}>
            <span className="edit-compare-label">Before</span>
            <img src={beforeUrl} alt="Before edit" />
          </button>
          <button type="button" className="edit-compare-option" onClick={onKeepEdited} disabled={busy}>
            <span className="edit-compare-label">After</span>
            <img src={afterUrl} alt="After edit" />
          </button>
          {chatUrl && (
            <button type="button" className="edit-compare-option" onClick={onKeepChatEdited} disabled={busy}>
              <span className="edit-compare-label">After edit chat</span>
              <img src={chatUrl} alt="After edit chat refinement" />
            </button>
          )}
          <div className="edit-compare-option edit-compare-draw">
            <MarkerDrawer
              imageUrl={chatUrl || afterUrl}
              markers={chatMarkers}
              onChangeMarkers={onChangeChatMarkers}
              label="Point at something"
            />
          </div>
        </div>
        {busy && <p className="empty-hint">Saving…</p>}

        <div className="edit-chat">
          <h4>After edit chat</h4>
          {chat.length > 0 && (
            <div className="edit-chat-log">
              {chat.map((m, i) => (
                <p key={i} className="edit-chat-message">
                  {m.text}
                </p>
              ))}
            </div>
          )}
          <div className="edit-chat-input-row">
            <textarea
              className="edit-chat-input"
              placeholder="I don't like this — try making the pose calmer, or add more background detail…"
              value={chatInput}
              disabled={chatBusy || busy}
              onChange={(e) => onChatInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  onSendChat();
                }
              }}
            />
            <button type="button" className="primary" onClick={onSendChat} disabled={chatBusy || busy || !chatInput.trim()}>
              {chatBusy ? "Refining…" : "Send"}
            </button>
          </div>
          {chatError && <p className="error">{chatError}</p>}
        </div>
      </div>
    </div>
  );
}

// A freeform sketch canvas for drawing a quick stick-figure pose — sent to Codex as an
// extra reference image (see buildPrompt/buildEditPrompt's hasPoseSketch) so it can match
// a desired body position/motion instead of guessing from text alone. Deliberately just a
// plain drawing surface (not a rigged/posable skeleton) since the ask is to draw a pose,
// not manipulate a template.
function PoseSketchPad({ value, onChange, disabled }) {
  const canvasRef = useRef(null);

  // Only re-synced on mount (and when `value` is cleared to null) — every stroke while
  // drawing updates the canvas directly via the imperative 2D context, not through a
  // React re-render, so this effect re-running mid-stroke on every parent render doesn't
  // fight with what's actively being drawn.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!value) return;
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.src = value;
  }, [value === null]);

  const getPoint = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startDraw = (e) => {
    if (disabled) return;
    e.preventDefault();
    const ctx = canvasRef.current.getContext("2d");
    let last = getPoint(e);
    const move = (ev) => {
      const p = getPoint(ev);
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      onChange(canvasRef.current.toDataURL("image/png"));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    onChange(null);
  };

  return (
    <div className="pose-sketch-pad">
      <canvas
        ref={canvasRef}
        width={320}
        height={320}
        className="pose-sketch-canvas"
        onPointerDown={startDraw}
      />
      <button type="button" className="panel-image-action-btn" onClick={clear} disabled={disabled}>
        Clear sketch
      </button>
    </div>
  );
}

// A rough "cut and move" layout tool over the panel's own image — drag-select a region,
// then drag inside the selection to relocate it (leaving a blank gap behind, like a
// classic MS Paint rectangular-selection move). Sent to Codex as an extra reference image
// alongside the edit instructions (see buildEditPrompt's hasManualReference) so something
// drawn in the wrong place can be pointed at by roughly showing where it should end up,
// instead of trying to describe a position in words. Deliberately left rough (blank gaps,
// hard edges) — Codex is told this is a layout guide, not artwork to reproduce as-is.
// The 8 classic MS Paint resize handles around a selection, positioned as percentages of
// .manual-adjust-selection's own box (which already sits exactly over the selection rect
// — see overlayStyle below) rather than recomputed against the canvas separately.
const MANUAL_ADJUST_HANDLES = [
  { key: "nw", left: "0%", top: "0%" },
  { key: "n", left: "50%", top: "0%" },
  { key: "ne", left: "100%", top: "0%" },
  { key: "e", left: "100%", top: "50%" },
  { key: "se", left: "100%", top: "100%" },
  { key: "s", left: "50%", top: "100%" },
  { key: "sw", left: "0%", top: "100%" },
  { key: "w", left: "0%", top: "50%" },
];

const MANUAL_ADJUST_CURSOR_FOR_HANDLE = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
};

function ManualAdjustPad({ imageUrl, value, onChange, disabled }) {
  const canvasRef = useRef(null);
  const [selection, setSelection] = useState(null); // { x, y, width, height } in canvas-pixel units | null
  // Hints at what a click would currently do — a resize arrow over a handle, a grab hand
  // over the selection body, a crosshair anywhere else. Driven by hover when idle (see
  // onHoverMove) and pinned explicitly for the duration of a drag (see onPointerDown).
  const [cursor, setCursor] = useState("crosshair");
  const dragRef = useRef(null);

  const loadImage = (src) => {
    const img = new Image();
    // Without this, drawing the panel's image (served from the backend's own origin,
    // not the frontend's) onto the canvas taints it — getImageData/putImageData below
    // would then throw a SecurityError on every cut/move. The backend already sends
    // Access-Control-Allow-Origin: * (see index.js's app.use(cors())), so requesting it
    // in CORS mode here is enough to keep the canvas readable. A plain data URL (the
    // `value` case, reopening a prior in-progress edit) has no origin to taint with, so
    // this is harmless there too.
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = canvasRef.current;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d").drawImage(img, 0, 0);
    };
    img.src = src;
  };

  // Loads once on mount only — whichever cuts/moves already exist (`value`, so reopening
  // the dialog continues where it left off) or else the panel's own clean image. Every
  // further pixel change after that happens directly on the canvas via the imperative 2D
  // context (see onPointerDown below), same rationale as PoseSketchPad above — this never
  // needs to resync from props mid-session, only on Reset (which redraws explicitly).
  useEffect(() => {
    loadImage(value || imageUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getPoint = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp(Math.round(((e.clientX - rect.left) / rect.width) * canvas.width), 0, canvas.width),
      y: clamp(Math.round(((e.clientY - rect.top) / rect.height) * canvas.height), 0, canvas.height),
    };
  };

  // Canvas pixels per on-screen pixel — the canvas renders at its own intrinsic
  // resolution but can be scaled down on screen (see .manual-adjust-canvas's
  // max-height), so a fixed on-screen hit-test radius for the resize handles needs
  // converting into canvas-pixel units to stay a consistent size to the eye regardless
  // of the source image's resolution.
  const getScale = () => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return rect.width ? canvas.width / rect.width : 1;
  };

  // What's under a point: a resize handle ("nw"/"n"/.../"w"), "move" (inside the
  // selection but not on a handle), or null (outside it — a click there starts a fresh
  // selection instead). Handles are checked before the interior so one always wins even
  // though it's technically also within the selection's own bounding box.
  const hitTest = (p, sel, scale) => {
    if (!sel) return null;
    const r = 9 * scale;
    const { x, y, width: w, height: h } = sel;
    const midX = x + w / 2;
    const midY = y + h / 2;
    const near = (px, py) => Math.abs(p.x - px) <= r && Math.abs(p.y - py) <= r;
    if (near(x, y)) return "nw";
    if (near(x + w, y)) return "ne";
    if (near(x, y + h)) return "sw";
    if (near(x + w, y + h)) return "se";
    if (near(midX, y)) return "n";
    if (near(midX, y + h)) return "s";
    if (near(x, midY)) return "w";
    if (near(x + w, midY)) return "e";
    if (p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h) return "move";
    return null;
  };

  // Live hover feedback while idle — see the `cursor` state comment above. No-ops during
  // an active drag, since onPointerDown already pinned the cursor to whatever's dragging.
  const onHoverMove = (e) => {
    if (dragRef.current) return;
    const hit = hitTest(getPoint(e), selection, getScale());
    setCursor(hit === "move" ? "grab" : hit ? MANUAL_ADJUST_CURSOR_FOR_HANDLE[hit] : "crosshair");
  };

  const onPointerDown = (e) => {
    if (disabled) return;
    e.preventDefault();
    const start = getPoint(e);
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const hit = hitTest(start, selection, getScale());

    if (hit && hit !== "move") {
      // Resizing: lift the selected pixels onto their own small canvas — putImageData is
      // always a 1:1 pixel copy, so redrawing them at a NEW size on release needs
      // drawImage instead, which only works from an image-like source, not raw
      // ImageData — then blank the spot behind them, same "gap" look as a move.
      const sel = selection;
      const patch = ctx.getImageData(sel.x, sel.y, sel.width, sel.height);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(sel.x, sel.y, sel.width, sel.height);
      const base = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const patchCanvas = document.createElement("canvas");
      patchCanvas.width = sel.width;
      patchCanvas.height = sel.height;
      patchCanvas.getContext("2d").putImageData(patch, 0, 0);
      dragRef.current = { mode: "resize", handle: hit, base, patchCanvas, sel: { ...sel }, live: sel };
      setCursor(MANUAL_ADJUST_CURSOR_FOR_HANDLE[hit]);
    } else if (hit === "move") {
      // Moving: lift the selected pixels, blank the spot behind them (white — same "gap"
      // look the rest of this tool leaves), then follow the pointer with the lifted patch
      // until release, when it's stamped down for good.
      const sel = selection;
      const patch = ctx.getImageData(sel.x, sel.y, sel.width, sel.height);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(sel.x, sel.y, sel.width, sel.height);
      const base = ctx.getImageData(0, 0, canvas.width, canvas.height);
      dragRef.current = { mode: "move", base, patch, sel, offset: { x: start.x - sel.x, y: start.y - sel.y } };
      setCursor("grabbing");
    } else {
      dragRef.current = { mode: "select", start };
      setSelection({ x: start.x, y: start.y, width: 0, height: 0 });
      setCursor("crosshair");
    }

    const onMove = (ev) => {
      const d = dragRef.current;
      if (!d) return;
      const p = getPoint(ev);
      if (d.mode === "select") {
        d.last = {
          x: Math.min(d.start.x, p.x),
          y: Math.min(d.start.y, p.y),
          width: Math.abs(p.x - d.start.x),
          height: Math.abs(p.y - d.start.y),
        };
        setSelection(d.last);
      } else if (d.mode === "move") {
        const nx = clamp(p.x - d.offset.x, 0, canvas.width - d.sel.width);
        const ny = clamp(p.y - d.offset.y, 0, canvas.height - d.sel.height);
        ctx.putImageData(d.base, 0, 0);
        ctx.putImageData(d.patch, nx, ny);
        d.sel = { ...d.sel, x: nx, y: ny };
      } else {
        // Resizing: each edge in the handle's name (e.g. "sw" = south + west) moves that
        // one side of the rect toward the pointer while the OPPOSITE side stays put, same
        // as dragging a Paint selection handle — a plain string search covers all 8
        // combinations since a handle only ever names one vertical + one horizontal side.
        const MIN = 6; // canvas px — small but never lets a handle collapse the rect to nothing
        let { x, y, width, height } = d.sel;
        if (d.handle.includes("e")) width = clamp(p.x - d.sel.x, MIN, canvas.width - d.sel.x);
        if (d.handle.includes("s")) height = clamp(p.y - d.sel.y, MIN, canvas.height - d.sel.y);
        if (d.handle.includes("w")) {
          const right = d.sel.x + d.sel.width;
          x = clamp(p.x, 0, right - MIN);
          width = right - x;
        }
        if (d.handle.includes("n")) {
          const bottom = d.sel.y + d.sel.height;
          y = clamp(p.y, 0, bottom - MIN);
          height = bottom - y;
        }
        d.live = { x, y, width, height };
        ctx.putImageData(d.base, 0, 0);
        ctx.drawImage(d.patchCanvas, 0, 0, d.patchCanvas.width, d.patchCanvas.height, x, y, width, height);
        setSelection(d.live);
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const d = dragRef.current;
      dragRef.current = null;
      if (!d) return;
      if (d.mode === "select") {
        // A stray click leaves a near-zero-size box — treat that as a deselect rather
        // than a meaningless sliver selection.
        const m = d.last;
        setSelection(m && m.width > 3 && m.height > 3 ? m : null);
      } else {
        setSelection(d.mode === "move" ? d.sel : d.live);
        // Only a move/resize actually changes any pixels, so only those are worth
        // reporting up — drawing (or clearing) a selection alone leaves the image
        // untouched.
        onChange(canvas.toDataURL("image/png"));
      }
      setCursor("crosshair");
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const reset = () => {
    setSelection(null);
    setCursor("crosshair");
    loadImage(imageUrl);
    onChange(null);
  };

  const canvas = canvasRef.current;
  const overlayStyle =
    selection && canvas
      ? {
          left: `${(selection.x / canvas.width) * 100}%`,
          top: `${(selection.y / canvas.height) * 100}%`,
          width: `${(selection.width / canvas.width) * 100}%`,
          height: `${(selection.height / canvas.height) * 100}%`,
        }
      : null;

  return (
    <div className="manual-adjust-pad">
      <p className="scene-editor-hint">
        Drag to select a region, then drag inside it to move — or drag a handle on its edge
        to resize. The blank gaps left behind are fine — Codex only uses this to see where
        things should end up.
      </p>
      <div className="manual-adjust-canvas-box">
        <canvas
          ref={canvasRef}
          className="manual-adjust-canvas"
          style={{ cursor }}
          onPointerDown={onPointerDown}
          onPointerMove={onHoverMove}
        />
        {overlayStyle && (
          <div className="manual-adjust-selection" style={overlayStyle}>
            {MANUAL_ADJUST_HANDLES.map((h) => (
              <div key={h.key} className="manual-adjust-handle" style={{ left: h.left, top: h.top }} />
            ))}
          </div>
        )}
      </div>
      {selection && !value && (
        // Drawing a selection alone changes nothing (see onUp's "select" branch) — only
        // a completed move/resize calls onChange, which is the only thing "Request edit"
        // actually sends. Without this, it's easy to select a region, feel like you've
        // pointed at something, and close the dialog having sent nothing at all.
        <p className="manual-adjust-warning">
          That's just a selection so far — drag it (or a handle on its edge) to actually
          move or resize it, or nothing will be sent with your edit.
        </p>
      )}
      <button type="button" className="panel-image-action-btn" onClick={reset} disabled={disabled}>
        Reset to original
      </button>
    </div>
  );
}

function PanelEditor({
  projectId,
  page,
  panel,
  characters,
  places,
  objects,
  references,
  sets = [],
  onSetsChanged,
  allPanels,
  imagePickerPanels,
  previousPageId,
  previousPanel,
  capturePage,
  onClose,
  onUpdated,
  onDelete,
  onMove,
  onLiveUpdate,
  onAddBubble,
  onCommitBubbles,
  onAddExpression,
  onCommitExpressions,
  customFonts,
  onUploadFont,
}) {
  const [sceneDoc, setSceneDoc] = useState(panel.sceneDoc);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("scene");
  const [imageBusy, setImageBusy] = useState(false);
  const fileInputRef = useRef(null);
  const [imageError, setImageError] = useState("");
  const [editDoc, setEditDoc] = useState(EMPTY_DOC);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [editCandidate, setEditCandidate] = useState(null); // { blob, url } | null — the ORIGINAL edit result
  // "After edit" chat — follow-up plain-text notes ("I don't like this", "add more X")
  // that refine the edit further without closing the compare modal, shown as a THIRD
  // column (see EditCompareModal) alongside Before/After rather than replacing After —
  // each message re-edits the latest chat candidate if there is one, else the original
  // After (chaining refinements on refinements, not restarting from scratch every time).
  // Reset whenever a fresh edit session starts (requestEdit) or ends (discardEdit).
  const [editChatCandidate, setEditChatCandidate] = useState(null); // { blob, url } | null
  const [editChat, setEditChat] = useState([]); // [{ text }]
  const [editChatInput, setEditChatInput] = useState("");
  const [editChatBusy, setEditChatBusy] = useState(false);
  const [editChatError, setEditChatError] = useState("");
  // Marks (boxes and/or arrows) pointing Codex at what needs to change, as 0-100
  // percentages of the panel's own image — drawn via MarkerDrawer over the preview below,
  // sent alongside the edit request, but never part of the edited result (see backend's
  // drawMarkers/buildEditPrompt). A box marks a location; an arrow shows a direction of
  // motion — e.g. "turn the head this way" is hard to say in words but easy to draw.
  const [editMarkers, setEditMarkers] = useState([]); // [{ id, type: "rect", x, y, width, height } | { id, type: "arrow", x1, y1, x2, y2 } | { id, type: "doodle", points: [{x,y}, ...] }]
  // Same idea, but for the "after edit chat" follow-ups — drawn over whichever candidate
  // image the next chat message would refine (see sendEditChatMessage), so a refinement
  // can point at a spot/direction too, not just describe it in words.
  const [editChatMarkers, setEditChatMarkers] = useState([]);
  const [showCopyFromPanel, setShowCopyFromPanel] = useState(false);
  const [showChooseReference, setShowChooseReference] = useState(false);
  // A hand-drawn stick-figure pose guide — shared between Generate/Regenerate (Scene tab)
  // and Request edit (Edit image tab), since both just send it to Codex as an extra
  // reference image (see buildPrompt/buildEditPrompt's hasPoseSketch). Ephemeral: never
  // saved to the panel itself, only used for the next generate/edit call — see PoseSketchPad.
  const [poseSketch, setPoseSketch] = useState(null); // data URL | null
  const [showPoseSketch, setShowPoseSketch] = useState(false);
  // A camera shot staged in a place's 3D set (see SetEditor) — { image, placeId, lens,
  // camera, items }. The rendered view goes to Codex as a composition guide on the next
  // Generate; the camera itself is saved on the panel (setCamera) so reopening the set
  // from this panel starts from the same view.
  const [setShot, setSetShot] = useState(null);
  const [showSetEditor, setShowSetEditor] = useState(false);
  // A rough cut-and-move layout guide over the panel's CURRENT image (see ManualAdjustPad)
  // — Edit image tab only, since it needs an existing image to cut from. Same ephemeral
  // lifetime as poseSketch: sent alongside the next "Request edit" call, never saved to
  // the panel itself (see buildEditPrompt's hasManualReference).
  const [manualRef, setManualRef] = useState(null); // data URL | null
  const [showManualAdjust, setShowManualAdjust] = useState(false);
  // "Reference last page" (Scene tab only, next to Pose reference) — when on, the next
  // Generate/Regenerate hands Codex a small composite of every panel on the PREVIOUS
  // page as extra context, so it can match the established setting/lighting/character
  // positions without the user having to describe "the environment" by hand each time.
  // Ephemeral, same as poseSketch — nothing here is saved to the panel.
  const [referenceLastPage, setReferenceLastPage] = useState(false);
  // "Reference previous panel" — same idea, but hands Codex just the image of the panel
  // right before this one (see previousPanelFor), for tighter shot-to-shot continuity.
  const [referencePreviousPanel, setReferencePreviousPanel] = useState(false);
  // "Reference current page" — a picture of THIS page as it looks now (other panels and
  // their speech bubbles), so the new panel fits the page it lands on.
  const [referenceCurrentPage, setReferenceCurrentPage] = useState(false);
  // "Reference current image" — this panel's own existing image, so a regenerate stays
  // close to it and only changes what the description changes.
  const [referenceCurrentImage, setReferenceCurrentImage] = useState(false);
  // Live value while dragging the zoom slider or typing in either number box — null
  // means "not editing, show the committed panel value instead" (see the inputs below).
  const [zoomDraft, setZoomDraft] = useState(null);
  const [rotateDraft, setRotateDraft] = useState(null);
  const [brightnessDraft, setBrightnessDraft] = useState(null);
  const [filterType, setFilterType] = useState(panel.imageFilter || FILTER_TYPES[0].value);
  const [filterParamValue, setFilterParamValue] = useState(
    panel.imageFilterParams?.[filterParamMeta(panel.imageFilter || FILTER_TYPES[0].value).key] ??
      filterParamMeta(panel.imageFilter || FILTER_TYPES[0].value).default
  );
  const [filterBusy, setFilterBusy] = useState(false);
  const [filterError, setFilterError] = useState("");

  // Switching the filter type has no baked history to read a param value back from
  // (panel.imageFilterParams only ever holds params for whichever type is currently/was
  // last baked) — unless you're switching back to that exact type, in which case restore
  // what was actually baked rather than resetting to the generic default.
  const onChangeFilterType = (type) => {
    setFilterType(type);
    const meta = filterParamMeta(type);
    setFilterParamValue(type === panel.imageFilter ? panel.imageFilterParams?.[meta.key] ?? meta.default : meta.default);
  };

  // PanelEditor remounts per-panel (see key={selectedPanel.id} at the call site) so a
  // stale candidate never shows for the wrong panel — this just avoids leaking the
  // object URL itself when that remount/unmount happens.
  useEffect(() => {
    return () => {
      if (editCandidate) URL.revokeObjectURL(editCandidate.url);
      if (editChatCandidate) URL.revokeObjectURL(editChatCandidate.url);
    };
  }, [editCandidate, editChatCandidate]);

  const generate = async () => {
    setBusy(true);
    setError("");
    try {
      const lastPageId = referenceLastPage && previousPageId ? previousPageId : undefined;
      const prevPanel = referencePreviousPanel && previousPanel ? previousPanel : undefined;
      const lastPageImage = lastPageId ? await capturePage(lastPageId) : undefined;
      const currentPageImage = referenceCurrentPage ? await capturePage(page.id) : undefined;
      await api.generatePanel(projectId, page.id, panel.id, {
        sceneDoc,
        poseSketch,
        lastPageId,
        lastPageImage,
        referenceCurrentPage,
        currentPageImage,
        referenceCurrentImage: referenceCurrentImage && panel.hasImage,
        previousPanel: prevPanel,
        ...(setShot ? { setShot, setCamera: setShot.camera } : {}),
      });
      await onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadImage = async (file) => {
    setImageBusy(true);
    setImageError("");
    try {
      const formData = new FormData();
      formData.append("image", file);
      await api.uploadPanelImage(projectId, page.id, panel.id, formData);
      await onUpdated();
    } catch (err) {
      setImageError(err.message);
    } finally {
      setImageBusy(false);
    }
  };

  // Reuses uploadImage (a manual upload = a "redraw" too, same as a file picked from
  // disk) — just fetches the source panel's already-generated image as a blob first
  // instead of reading from a file input.
  const copyFromPanel = async (sourcePanel) => {
    setShowCopyFromPanel(false);
    setImageBusy(true);
    setImageError("");
    try {
      const blob = await fetch(sourcePanel.imageUrl).then((r) => r.blob());
      await uploadImage(blob);
    } catch (err) {
      setImageError(err.message);
      setImageBusy(false);
    }
  };

  // Same idea as copyFromPanel above, but pulling from the project's Reference entities
  // (the sidebar's "References" list) instead of another panel.
  const chooseFromReference = async (reference) => {
    setShowChooseReference(false);
    setImageBusy(true);
    setImageError("");
    try {
      const blob = await fetch(reference.imageUrl).then((r) => r.blob());
      await uploadImage(blob);
    } catch (err) {
      setImageError(err.message);
      setImageBusy(false);
    }
  };

  const openImageLocation = async () => {
    setImageError("");
    try {
      await api.openPanelImage(projectId, page.id, panel.id);
    } catch (err) {
      setImageError(err.message);
    }
  };

  const onImageDrop = (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) uploadImage(file);
  };

  // Rotate/resize used to be overlay buttons on the panel canvas itself, but those live
  // inside an element that gets clip-path'd for tilted/diagonal layouts — a corner-
  // positioned button ends up outside the actual visible (slanted) shape on exactly those
  // panels, so it was invisible and unclickable there. This sidebar is never clipped and
  // always in the same spot regardless of panel shape, so it lives here instead.
  const rotateImage = async () => {
    const next = ((panel.imageRotate || 0) + 90) % 360;
    await api.updatePanel(projectId, page.id, panel.id, { imageRotate: next });
    await onUpdated();
  };

  const flipImageHorizontal = async () => {
    await api.updatePanel(projectId, page.id, panel.id, { imageFlipH: !panel.imageFlipH });
    await onUpdated();
  };

  const commitZoom = async (value) => {
    await api.updatePanel(projectId, page.id, panel.id, { imageScale: value });
    setZoomDraft(null);
    await onUpdated();
  };

  // A resize/move can leave the old pan offset pointing at a spot that's no longer
  // inside the frame at all — especially after zooming in a lot — so the image looks
  // like it's just vanished. This snaps back to a known-good state (centered, no zoom)
  // rather than trying to guess a "still valid" offset.
  const centerImage = async () => {
    await api.updatePanel(projectId, page.id, panel.id, { imageOffset: { x: 50, y: 50 }, imageScale: 1 });
    setZoomDraft(null);
    await onUpdated();
  };

  // 100 = untouched. Generation sometimes comes out overexposed, so this exists purely
  // to dim/darken the result after the fact rather than needing to regenerate.
  const commitBrightness = async (value) => {
    await api.updatePanel(projectId, page.id, panel.id, { imageBrightness: value });
    setBrightnessDraft(null);
    await onUpdated();
  };

  // Floating panels sit on top of the page rather than in a grid slot with neighbors on
  // every side, so a custom (or transparent) backdrop behind the image actually shows —
  // see the panel-slot-image-layer style above, which reads this straight from the panel.
  const setBackgroundColor = async (backgroundColor) => {
    await api.updatePanel(projectId, page.id, panel.id, { backgroundColor });
    await onUpdated();
  };

  // Typed rotation isn't limited to 90° steps like the button above — normalized into
  // [0, 360) so e.g. -10 and 710 both land on the same, sensible 350°.
  const commitRotate = async (value) => {
    const normalized = ((value % 360) + 360) % 360;
    await api.updatePanel(projectId, page.id, panel.id, { imageRotate: normalized });
    setRotateDraft(null);
    await onUpdated();
  };

  // Sends the panel's CURRENT (already-committed) image to Codex as a reference, along
  // with the requested change, and gets back a candidate — not committed anywhere yet.
  // Shown next to the original so the user picks before anything on disk changes.
  const requestEdit = async () => {
    setEditBusy(true);
    setEditError("");
    try {
      const blob = await api.requestPanelEdit(projectId, page.id, panel.id, editDoc, editMarkers, poseSketch, manualRef);
      if (editCandidate) URL.revokeObjectURL(editCandidate.url);
      setEditCandidate({ blob, url: URL.createObjectURL(blob) });
      // A fresh edit request starts a new refinement session — any chat candidate from
      // a previous one no longer applies.
      if (editChatCandidate) URL.revokeObjectURL(editChatCandidate.url);
      setEditChatCandidate(null);
      setEditChat([]);
      setEditChatInput("");
      setEditChatError("");
    } catch (err) {
      setEditError(err.message);
    } finally {
      setEditBusy(false);
    }
  };

  // A follow-up note ("I don't like this", "add more X") — re-edits the latest chat
  // candidate if there is one already, else the original After, and shows the result as
  // its own THIRD column (see EditCompareModal) rather than replacing After. Lets the
  // compare modal stay open through several rounds of back-and-forth before anything is
  // actually committed or discarded.
  const sendEditChatMessage = async () => {
    const text = editChatInput.trim();
    if (!text || !editCandidate) return;
    setEditChatBusy(true);
    setEditChatError("");
    try {
      const baseImage = await blobToDataUrl((editChatCandidate || editCandidate).blob);
      const blob = await api.refinePanelEdit(projectId, page.id, panel.id, text, baseImage, editChatMarkers);
      if (editChatCandidate) URL.revokeObjectURL(editChatCandidate.url);
      setEditChatCandidate({ blob, url: URL.createObjectURL(blob) });
      setEditChat((prev) => [...prev, { text }]);
      setEditChatInput("");
      setEditChatMarkers([]);
    } catch (err) {
      setEditChatError(err.message);
    } finally {
      setEditChatBusy(false);
    }
  };

  const discardEdit = () => {
    if (editCandidate) URL.revokeObjectURL(editCandidate.url);
    if (editChatCandidate) URL.revokeObjectURL(editChatCandidate.url);
    setEditCandidate(null);
    setEditChatCandidate(null);
    setEditDoc(EMPTY_DOC);
    setEditMarkers([]);
    setEditChatMarkers([]);
    setEditChat([]);
    setEditChatInput("");
    setEditChatError("");
  };

  // Commits the edited candidate the same way a manual file upload would — it's just
  // bytes from the user's point of view, whether they came from disk or from Codex.
  const useEditedVersion = async () => {
    if (!editCandidate) return;
    await uploadImage(editCandidate.blob);
    discardEdit();
  };

  // Same as useEditedVersion, but commits the chat-refined candidate instead of the
  // original After.
  const useEditChatVersion = async () => {
    if (!editChatCandidate) return;
    await uploadImage(editChatCandidate.blob);
    discardEdit();
  };

  // Bakes (or re-bakes, e.g. after changing type or the slider) a filter derivative from
  // the panel's current ORIGINAL image — the original itself is never touched, so this
  // commits immediately rather than going through an accept/discard step like requestEdit
  // above.
  const applyFilter = async () => {
    setFilterBusy(true);
    setFilterError("");
    try {
      const meta = filterParamMeta(filterType);
      await api.applyPanelFilter(projectId, page.id, panel.id, filterType, { [meta.key]: filterParamValue });
      await onUpdated();
    } catch (err) {
      setFilterError(err.message);
    } finally {
      setFilterBusy(false);
    }
  };

  // Just flips which already-on-disk file (original vs. derivative) imageUrl points at —
  // see withPanelImage on the backend — so toggling back and forth is instant either way.
  const toggleFilter = async (enabled) => {
    await api.updatePanel(projectId, page.id, panel.id, { imageFilterEnabled: enabled });
    await onUpdated();
  };

  const clearImage = async () => {
    setImageBusy(true);
    setImageError("");
    try {
      await api.clearPanelImage(projectId, page.id, panel.id);
      // The "Edit image" tab only exists while there's an image to point Codex at (see
      // its button above) — bounce back to Scene so clearing the image doesn't leave the
      // user stranded on a tab that just disappeared.
      if (tab === "edit") setTab("scene");
      await onUpdated();
    } catch (err) {
      setImageError(err.message);
    } finally {
      setImageBusy(false);
    }
  };

  const bubbles = panel.bubbles || [];
  const setBubbleShape = (bubbleId, shape) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, shape } : b)));
  };
  const setBubbleTail = (bubble, wantTail) => {
    const tail = wantTail ? bubble.tail || defaultTailFor(bubble) : null;
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubble.id ? { ...b, tail } : b)));
  };
  const setBubbleTailStyle = (bubbleId, tailStyle) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, tailStyle } : b)));
  };
  const setBubbleArchColor = (bubbleId, archColor) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, archColor } : b)));
  };
  const setBubbleFont = (bubbleId, font) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, font } : b)));
  };
  const setBubbleFontSize = (bubbleId, fontSize) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, fontSize } : b)));
  };
  const setBubbleBold = (bubbleId, bold) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, bold } : b)));
  };
  const setBubbleItalic = (bubbleId, italic) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, italic } : b)));
  };
  const setBubbleUnderline = (bubbleId, underline) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, underline } : b)));
  };
  const setBubbleTextColor = (bubbleId, textColor) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, textColor } : b)));
  };
  const setBubbleBgColor = (bubbleId, bgColor) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, bgColor } : b)));
  };
  const setBubbleBorderColor = (bubbleId, borderColor) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, borderColor } : b)));
  };
  const setBubbleRotate = (bubbleId, rotate) => {
    onCommitBubbles(panel.id, bubbles.map((b) => (b.id === bubbleId ? { ...b, rotate } : b)));
  };
  const removeBubble = (bubbleId) => {
    onCommitBubbles(panel.id, bubbles.filter((b) => b.id !== bubbleId));
  };

  const expressions = panel.expressions || [];
  const setExpressionType = (markId, type) => {
    onCommitExpressions(panel.id, expressions.map((m) => (m.id === markId ? { ...m, type } : m)));
  };
  const setExpressionRotate = (markId, rotate) => {
    onCommitExpressions(panel.id, expressions.map((m) => (m.id === markId ? { ...m, rotate } : m)));
  };
  const setExpressionThickness = (markId, thickness) => {
    onCommitExpressions(panel.id, expressions.map((m) => (m.id === markId ? { ...m, thickness } : m)));
  };
  const setExpressionLineCount = (markId, lineCount) => {
    onCommitExpressions(panel.id, expressions.map((m) => (m.id === markId ? { ...m, lineCount } : m)));
  };
  const removeExpression = (markId) => {
    onCommitExpressions(panel.id, expressions.filter((m) => m.id !== markId));
  };

  return (
    <>
    <div className="panel-editor">
      <div className="panel-editor-header">
        <h3>{panel.floating ? "Floating panel" : `Panel ${panel.order + 1}`}</h3>
        <div className="panel-editor-header-actions">
          <button className="delete-panel" onClick={() => onDelete(panel.id)} title="Delete panel">
            <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
            Delete
          </button>
          <button className="icon-only" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="tabs panel-editor-tabs">
        <button className={tab === "image" ? "active" : ""} onClick={() => setTab("image")}>
          Canvas
        </button>
        <button className={tab === "scene" ? "active" : ""} onClick={() => setTab("scene")}>
          Scene
        </button>
        <button className={tab === "bubbles" ? "active" : ""} onClick={() => setTab("bubbles")}>
          Speech
        </button>
        <button className={tab === "expressions" ? "active" : ""} onClick={() => setTab("expressions")}>
          Facials
        </button>
        {/* Only meaningful once there's an image to point Codex at — hidden rather than
            shown-but-empty for a brand new panel. */}
        {panel.hasImage && (
          <button className={tab === "edit" ? "active" : ""} onClick={() => setTab("edit")}>
            Edit image
          </button>
        )}
      </div>

      {/* Moving means swapping grid slots (see server's reindexPanelOrder) — floating
          panels have no fixed neighbors to swap with, they're just dragged wherever. On
          its own row (not crammed alongside the 4 tabs above) so both rows have room to
          show their full label instead of squeezing 6 buttons into one line. */}
      {!panel.floating && (
        <div className="tabs panel-editor-move-row">
          <button
            className="panel-move-btn"
            title="Move panel earlier"
            onClick={() => onMove(panel.id, "left")}
            disabled={panel.order === 0}
          >
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" /> Move earlier
          </button>
          <button
            className="panel-move-btn"
            title="Move panel later"
            onClick={() => onMove(panel.id, "right")}
            disabled={panel.order === page.panels.length - 1}
          >
            Move later <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}

      {(tab === "scene" || tab === "edit") && (
        <p className="scene-editor-hint">
          <strong>#</strong> character/place/object, <strong>!</strong> reference image,{" "}
          <strong>@</strong> another panel — in the editor below.
        </p>
      )}

      {tab === "image" && (
        <section className="panel-editor-upper panel-editor-image">
          <h4>Panel image</h4>
          <p className="scene-editor-hint">
            Generated images don't always land well-composed in the frame. Upload your own
            picture here instead — it'll drop into the panel the same way, and you can still
            drag it to reposition and resize its crop right on the panel.
          </p>

          {panel.hasImage ? (
            <img
              className="panel-image-preview"
              src={panel.imageUrl}
              alt=""
              onDragOver={(e) => e.preventDefault()}
              onDrop={onImageDrop}
            />
          ) : (
            <div
              className="panel-image-preview panel-image-preview-empty"
              onDragOver={(e) => e.preventDefault()}
              onDrop={onImageDrop}
            >
              Drop an image here, or choose one below
            </div>
          )}

          <div className="panel-image-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              disabled={imageBusy}
              onChange={(e) => e.target.files[0] && uploadImage(e.target.files[0])}
              hidden
            />
            <button
              className="panel-image-action-btn"
              onClick={() => fileInputRef.current.click()}
              disabled={imageBusy}
            >
              File
            </button>
            <button
              className="panel-image-action-btn"
              onClick={() => setShowCopyFromPanel(true)}
              disabled={imageBusy}
            >
              From panel
            </button>
            <button
              className="panel-image-action-btn"
              onClick={() => setShowChooseReference(true)}
              disabled={imageBusy}
            >
              From reference
            </button>
            {panel.hasImage && (
              <button className="panel-image-action-btn" onClick={openImageLocation}>
                Browse
              </button>
            )}
            {panel.hasImage && (
              <button
                className="panel-image-action-btn"
                onClick={centerImage}
                title="Reset the image's pan/zoom — fixes it disappearing after a resize or move"
              >
                🎯
              </button>
            )}
          </div>

          {panel.floating && (
            <label className="bubble-list-color panel-background-color">
              Panel background
              <input
                type="color"
                value={panel.backgroundColor && panel.backgroundColor !== "transparent" ? panel.backgroundColor : "#ffffff"}
                disabled={panel.backgroundColor === "transparent"}
                onChange={(e) => setBackgroundColor(e.target.value)}
              />
              <span className="bubble-list-transparent-toggle">
                <input
                  type="checkbox"
                  checked={panel.backgroundColor === "transparent"}
                  onChange={(e) => setBackgroundColor(e.target.checked ? "transparent" : undefined)}
                />
                Transparent
              </span>
            </label>
          )}

          {panel.hasImage && (
            <div className="panel-image-transform">
              <button className="panel-image-action-btn" onClick={rotateImage}>
                ⟳ Rotate 90°
              </button>
              <button
                className={`panel-image-action-btn${panel.imageFlipH ? " active" : ""}`}
                onClick={flipImageHorizontal}
              >
                ⇋ Flip
              </button>
              <label className="panel-zoom-control">
                <span className="panel-zoom-label">Rotation</span>
                <span className="panel-zoom-control-row">
                  <input
                    type="number"
                    className="panel-number-input"
                    step="1"
                    value={rotateDraft ?? Math.round(panel.imageRotate || 0)}
                    onChange={(e) => setRotateDraft(e.target.value)}
                    onBlur={(e) => commitRotate(parseFloat(e.target.value) || 0)}
                    onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
                  />
                  <span className="panel-zoom-value">°</span>
                </span>
              </label>
              <label className="panel-zoom-control">
                <span className="panel-zoom-label">Zoom</span>
                <span className="panel-zoom-control-row">
                  <input
                    type="range"
                    min="0.2"
                    max="10"
                    step="0.01"
                    value={zoomDraft ?? (panel.imageScale || 1)}
                    onChange={(e) => {
                      setZoomDraft(e.target.value);
                      onLiveUpdate(panel.id, { imageScale: parseFloat(e.target.value) });
                    }}
                    onMouseUp={(e) => commitZoom(parseFloat(e.target.value))}
                    onTouchEnd={(e) => commitZoom(parseFloat(e.target.value))}
                  />
                  <input
                    type="number"
                    className="panel-number-input"
                    min="0.2"
                    max="10"
                    step="0.01"
                    value={zoomDraft ?? (panel.imageScale || 1)}
                    onChange={(e) => {
                      setZoomDraft(e.target.value);
                      const v = parseFloat(e.target.value);
                      if (!Number.isNaN(v)) onLiveUpdate(panel.id, { imageScale: v });
                    }}
                    onBlur={(e) => commitZoom(clamp(parseFloat(e.target.value) || 1, 0.2, 10))}
                    onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
                  />
                  <span className="panel-zoom-value">×</span>
                </span>
              </label>
              <label className="panel-zoom-control">
                <span className="panel-zoom-label">Brightness</span>
                <span className="panel-zoom-control-row">
                  <input
                    type="range"
                    min="40"
                    max="160"
                    step="1"
                    value={brightnessDraft ?? (panel.imageBrightness ?? 100)}
                    onChange={(e) => {
                      setBrightnessDraft(e.target.value);
                      onLiveUpdate(panel.id, { imageBrightness: parseFloat(e.target.value) });
                    }}
                    onMouseUp={(e) => commitBrightness(parseFloat(e.target.value))}
                    onTouchEnd={(e) => commitBrightness(parseFloat(e.target.value))}
                  />
                  <input
                    type="number"
                    className="panel-number-input"
                    min="40"
                    max="160"
                    step="1"
                    value={brightnessDraft ?? (panel.imageBrightness ?? 100)}
                    onChange={(e) => {
                      setBrightnessDraft(e.target.value);
                      const v = parseFloat(e.target.value);
                      if (!Number.isNaN(v)) onLiveUpdate(panel.id, { imageBrightness: v });
                    }}
                    onBlur={(e) => commitBrightness(clamp(parseFloat(e.target.value) || 100, 40, 160))}
                    onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
                  />
                  <span className="panel-zoom-value">%</span>
                </span>
              </label>
            </div>
          )}

          {panel.hasImage && (
            <div className="panel-screentone">
              <label className="panel-zoom-control">
                <span className="panel-zoom-label">Filter</span>
                <span className="panel-zoom-control-row">
                  <select
                    className="bubble-list-font"
                    value={filterType}
                    onChange={(e) => onChangeFilterType(e.target.value)}
                  >
                    {FILTER_TYPES.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
              <label className="panel-zoom-control">
                <span className="panel-zoom-label">{filterParamMeta(filterType).label}</span>
                <span className="panel-zoom-control-row">
                  <input
                    type="range"
                    min={filterParamMeta(filterType).min}
                    max={filterParamMeta(filterType).max}
                    step={filterParamMeta(filterType).step}
                    value={filterParamValue}
                    onChange={(e) => setFilterParamValue(parseFloat(e.target.value))}
                  />
                  <input
                    type="number"
                    className="panel-number-input"
                    min={filterParamMeta(filterType).min}
                    max={filterParamMeta(filterType).max}
                    step={filterParamMeta(filterType).step}
                    value={filterParamValue}
                    onChange={(e) => {
                      const meta = filterParamMeta(filterType);
                      setFilterParamValue(clamp(parseFloat(e.target.value) || meta.default, meta.min, meta.max));
                    }}
                    onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
                  />
                  <span className="panel-zoom-value">{filterParamMeta(filterType).unit}</span>
                </span>
              </label>
              <button className="panel-image-action-btn" onClick={applyFilter} disabled={filterBusy}>
                {filterBusy ? "Applying filter…" : panel.hasFilter ? "Re-apply filter" : "Apply filter"}
              </button>
              {panel.hasFilter && (
                <label className="bubble-list-bold panel-screentone-toggle">
                  <input
                    type="checkbox"
                    checked={!!panel.imageFilterEnabled}
                    onChange={(e) => toggleFilter(e.target.checked)}
                  />
                  Show filter
                </label>
              )}
              {filterError && <p className="error">{filterError}</p>}
            </div>
          )}

          {imageError && <p className="error">{imageError}</p>}

          {panel.hasImage && (
            <button className="delete-panel image-clear-button" onClick={clearImage} disabled={imageBusy}>
              Remove image
            </button>
          )}
        </section>
      )}

      {tab === "scene" && (
        <section className="panel-editor-upper">
          <h4>Scene description</h4>
          <SceneEditor
            content={sceneDoc}
            onChange={setSceneDoc}
            characters={characters}
            places={places}
            objects={objects}
            references={references}
            panels={allPanels.filter((p) => p.id !== panel.id)}
          />
          {characters.length === 0 && places.length === 0 && objects.length === 0 && references.length === 0 && (
            <p className="empty-hint">Add characters, places, objects, or references in the sidebar first.</p>
          )}

          <button type="button" className="panel-image-action-btn" onClick={() => setShowPoseSketch(true)}>
            {poseSketch ? "✓ Pose reference drawn — edit" : "+ Draw pose reference"}
          </button>

          <div className="set-shot-row">
            <button
              type="button"
              className="panel-image-action-btn"
              onClick={() => setShowSetEditor(true)}
              title="Place the camera in a place's 3D set — the AI draws this panel from that exact view"
            >
              <Box size={14} /> {setShot ? "✓ 3D set shot — edit" : "Stage in 3D set"}
            </button>
            {setShot && (
              <>
                <img className="set-shot-thumb" src={setShot.image} alt="3D set shot" onClick={() => setShowSetEditor(true)} />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSetShot(null)} title="Don't use the 3D shot">
                  <X size={14} />
                </button>
              </>
            )}
          </div>

          <label
            className="tail-toggle reference-last-page-toggle"
            title={
              previousPageId
                ? "Hand Codex a picture of the previous page as the reader sees it (art and speech bubbles) plus its dialogue, so it knows what just happened"
                : "There's no previous page in this project yet"
            }
          >
            <span className="tail-toggle-label">Reference last page</span>
            <button
              type="button"
              role="switch"
              aria-checked={referenceLastPage}
              disabled={!previousPageId}
              className={`tail-toggle-switch${referenceLastPage ? " on" : ""}`}
              onClick={() => setReferenceLastPage((v) => !v)}
            >
              <span className="tail-toggle-knob" />
            </button>
          </label>

          <label
            className="tail-toggle reference-last-page-toggle"
            title={
              previousPanel
                ? "Hand Codex the image of the panel right before this one, so this shot follows on from it"
                : "The previous panel has no image yet (or this is a floating panel)"
            }
          >
            <span className="tail-toggle-label">Reference previous panel</span>
            <button
              type="button"
              role="switch"
              aria-checked={referencePreviousPanel}
              disabled={!previousPanel}
              className={`tail-toggle-switch${referencePreviousPanel ? " on" : ""}`}
              onClick={() => setReferencePreviousPanel((v) => !v)}
            >
              <span className="tail-toggle-knob" />
            </button>
          </label>

          <label
            className="tail-toggle reference-last-page-toggle"
            title="Hand Codex a picture of this page as it looks now (other panels and speech bubbles) plus its dialogue, so the new panel fits the page"
          >
            <span className="tail-toggle-label">Reference current page</span>
            <button
              type="button"
              role="switch"
              aria-checked={referenceCurrentPage}
              className={`tail-toggle-switch${referenceCurrentPage ? " on" : ""}`}
              onClick={() => setReferenceCurrentPage((v) => !v)}
            >
              <span className="tail-toggle-knob" />
            </button>
          </label>

          <label
            className="tail-toggle reference-last-page-toggle"
            title={
              panel.hasImage
                ? "Hand Codex this panel's existing image, so the regenerated one stays close to it and only changes what the description changes"
                : "This panel has no image yet"
            }
          >
            <span className="tail-toggle-label">Reference current image</span>
            <button
              type="button"
              role="switch"
              aria-checked={referenceCurrentImage && panel.hasImage}
              disabled={!panel.hasImage}
              className={`tail-toggle-switch${referenceCurrentImage && panel.hasImage ? " on" : ""}`}
              onClick={() => setReferenceCurrentImage((v) => !v)}
            >
              <span className="tail-toggle-knob" />
            </button>
          </label>

          {error && <p className="error">{error}</p>}

          {panel.hasImage ? (
            <button className="primary" onClick={generate} disabled={busy}>
              {busy ? "Generating…" : "Regenerate panel"}
            </button>
          ) : (
            <button className="primary" onClick={generate} disabled={busy}>
              {busy ? "Generating…" : "Generate panel"}
            </button>
          )}
        </section>
      )}

      {tab === "edit" && panel.hasImage && (
        <section className="panel-editor-lower">
          <h4>Edit generated image</h4>
          <p className="scene-editor-hint">
            Optionally draw on the image below to point Codex at what needs the change —
            a box for an exact spot, an arrow for a direction of motion (e.g. "turn the
            head this way"), or Camera POV (drag from where the camera stands toward what
            it looks at) to redraw the whole scene from that viewpoint. None of this markup
            shows up in the edited result.
          </p>
          <MarkerDrawer imageUrl={panel.imageUrl} markers={editMarkers} onChangeMarkers={setEditMarkers} />
          <SceneEditor
            content={editDoc}
            onChange={setEditDoc}
            characters={characters}
            places={places}
            objects={objects}
            references={references}
            panels={allPanels.filter((p) => p.id !== panel.id)}
          />
          <button type="button" className="panel-image-action-btn" onClick={() => setShowPoseSketch(true)}>
            {poseSketch ? "✓ Pose reference drawn — edit" : "+ Draw pose reference"}
          </button>
          <button type="button" className="panel-image-action-btn" onClick={() => setShowManualAdjust(true)}>
            {manualRef ? "✓ Manual adjust reference — edit" : "+ Manual adjust reference"}
          </button>

          <button
            className="primary"
            onClick={requestEdit}
            disabled={editBusy || (!docHasContent(editDoc) && !editMarkers.some((m) => m.type === "camera"))}
          >
            {editBusy ? "Requesting edit…" : "Request edit"}
          </button>

          {editError && <p className="error">{editError}</p>}
        </section>
      )}

      {tab === "bubbles" && (
        <section className="panel-editor-lower">
          <p className="scene-editor-hint">
            On the panel itself: drag a bubble to move it, its corner to resize, and the small
            dot to aim its tail. Double-click to edit its text. Pick each bubble's shape from
            the dropdown below, and switch its tail on or off with the toggle next to it.
          </p>
          <button className="primary" onClick={() => onAddBubble(panel.id)}>
            + Add speech bubble
          </button>

          {bubbles.length > 0 && <h4 className="bubble-list-heading">Your bubbles</h4>}
          <div className="bubble-list">
            {bubbles.map((b, i) => (
              <div className="bubble-list-row" key={b.id}>
                <div className="bubble-list-row-header">
                  <span className="bubble-list-label">
                    {b.text?.trim() ? b.text.trim().slice(0, 90) : `Bubble ${i + 1}`}
                  </span>
                  <button className="delete" onClick={() => removeBubble(b.id)}>
                    ×
                  </button>
                </div>
                <ShapePicker
                  bubble={b}
                  onSetShape={(shape) => setBubbleShape(b.id, shape)}
                  onSetTail={(wantTail) => setBubbleTail(b, wantTail)}
                  onSetTailStyle={(tailStyle) => setBubbleTailStyle(b.id, tailStyle)}
                  onSetArchColor={(archColor) => setBubbleArchColor(b.id, archColor)}
                />
                <select
                  className="bubble-list-font"
                  style={{ fontFamily: fontFamilyFor(b.font, customFonts) }}
                  value={b.font || FONTS[0].value}
                  onChange={(e) => setBubbleFont(b.id, e.target.value)}
                >
                  {FONTS.map((f) => (
                    <option key={f.value} value={f.value} style={{ fontFamily: f.family }}>
                      {f.label}
                    </option>
                  ))}
                  {customFonts.length > 0 && (
                    <optgroup label="Your fonts">
                      {customFonts.map((f) => (
                        <option
                          key={f.id}
                          value={customFontValue(f.id)}
                          style={{ fontFamily: customFontFamilyName(f.id) }}
                        >
                          {f.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <label className="bubble-list-font-upload" title="Upload a font file (.ttf, .otf, .woff, .woff2)">
                  + Font
                  <input
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      const value = await onUploadFont(file);
                      setBubbleFont(b.id, value);
                    }}
                  />
                </label>
                <label className="bubble-list-thickness">
                  Font size
                  <div className="bubble-list-thickness-controls">
                    <input
                      type="range"
                      min="6"
                      max="120"
                      value={b.fontSize || DEFAULT_FONT_SIZE}
                      onChange={(e) => setBubbleFontSize(b.id, parseInt(e.target.value, 10) || DEFAULT_FONT_SIZE)}
                    />
                    <input
                      type="number"
                      min="6"
                      max="120"
                      value={b.fontSize || DEFAULT_FONT_SIZE}
                      onChange={(e) => setBubbleFontSize(b.id, clamp(parseInt(e.target.value, 10) || DEFAULT_FONT_SIZE, 6, 120))}
                    />
                  </div>
                </label>
                <div className="bubble-format-toggles">
                  <button
                    type="button"
                    className={`bubble-format-btn${b.bold ? " active" : ""}`}
                    onClick={() => setBubbleBold(b.id, !b.bold)}
                    title="Bold"
                  >
                    <strong>B</strong>
                  </button>
                  <button
                    type="button"
                    className={`bubble-format-btn${b.italic ? " active" : ""}`}
                    onClick={() => setBubbleItalic(b.id, !b.italic)}
                    title="Italic"
                  >
                    <em>I</em>
                  </button>
                  <button
                    type="button"
                    className={`bubble-format-btn${b.underline ? " active" : ""}`}
                    onClick={() => setBubbleUnderline(b.id, !b.underline)}
                    title="Underline"
                  >
                    <span style={{ textDecoration: "underline" }}>U</span>
                  </button>
                </div>
                <label className="bubble-list-thickness">
                  Rotation
                  <div className="bubble-list-thickness-controls">
                    <input
                      type="number"
                      min="-180"
                      max="180"
                      value={normalizeSignedDegrees(b.rotate || 0)}
                      onChange={(e) => setBubbleRotate(b.id, clamp(parseInt(e.target.value, 10) || 0, -180, 180))}
                    />
                  </div>
                </label>
                <label className="bubble-list-thickness">
                  Text color
                  <div className="bubble-list-thickness-controls">
                    <input
                      type="color"
                      value={b.textColor || "#111111"}
                      onChange={(e) => setBubbleTextColor(b.id, e.target.value)}
                    />
                  </div>
                </label>
                <label className="bubble-list-thickness">
                  Background
                  <div className="bubble-list-thickness-controls">
                    <input
                      type="color"
                      value={b.bgColor && b.bgColor !== "transparent" ? b.bgColor : "#ffffff"}
                      disabled={b.bgColor === "transparent"}
                      onChange={(e) => setBubbleBgColor(b.id, e.target.value)}
                    />
                    <span className="bubble-list-transparent-toggle">
                      <input
                        type="checkbox"
                        checked={b.bgColor === "transparent"}
                        onChange={(e) => setBubbleBgColor(b.id, e.target.checked ? "transparent" : undefined)}
                      />
                      Transparent
                    </span>
                  </div>
                </label>
                <label className="bubble-list-thickness">
                  Border
                  <div className="bubble-list-thickness-controls">
                    <input
                      type="color"
                      value={b.borderColor && b.borderColor !== "none" ? b.borderColor : "#1a1a1a"}
                      disabled={b.borderColor === "none"}
                      onChange={(e) => setBubbleBorderColor(b.id, e.target.value)}
                    />
                    <span className="bubble-list-transparent-toggle">
                      <input
                        type="checkbox"
                        checked={b.borderColor === "none"}
                        onChange={(e) => setBubbleBorderColor(b.id, e.target.checked ? "none" : undefined)}
                      />
                      No border
                    </span>
                  </div>
                </label>
              </div>
            ))}
            {bubbles.length === 0 && <p className="empty-hint">No speech bubbles yet.</p>}
          </div>
        </section>
      )}

      {tab === "expressions" && (
        <section className="panel-editor-lower">
          <p className="scene-editor-hint">
            On the panel itself: drag a mark onto a face to move it, its corner to
            resize, and the ↻ handle to rotate it. Pick each mark's type and line
            thickness below.
          </p>
          <button className="primary" onClick={() => onAddExpression(panel.id)}>
            + Add expression mark
          </button>

          {expressions.length > 0 && <h4 className="bubble-list-heading">Your expression marks</h4>}
          <div className="bubble-list">
            {expressions.map((m, i) => (
              <div className="bubble-list-row" key={m.id}>
                <div className="bubble-list-row-header">
                  <span className="bubble-list-label">
                    {EXPRESSION_TYPES.find((t) => t.value === m.type)?.label ?? `Mark ${i + 1}`}
                  </span>
                  <button className="delete" onClick={() => removeExpression(m.id)}>
                    ×
                  </button>
                </div>
                <ExpressionPicker mark={m} onSetType={(type) => setExpressionType(m.id, type)} />
                <label className="bubble-list-font-size">
                  Rotation
                  <input
                    type="number"
                    min="-180"
                    max="180"
                    value={normalizeSignedDegrees(m.rotate || 0)}
                    onChange={(e) => setExpressionRotate(m.id, clamp(parseInt(e.target.value, 10) || 0, -180, 180))}
                  />
                </label>
                <label className="bubble-list-thickness">
                  Thickness
                  <div className="bubble-list-thickness-controls">
                    <input
                      type="range"
                      min={MIN_THICKNESS}
                      max={MAX_THICKNESS}
                      step="0.1"
                      value={m.thickness ?? DEFAULT_THICKNESS}
                      onChange={(e) => setExpressionThickness(m.id, parseFloat(e.target.value) || DEFAULT_THICKNESS)}
                    />
                    <input
                      type="number"
                      min={MIN_THICKNESS}
                      max={MAX_THICKNESS}
                      step="0.1"
                      value={m.thickness ?? DEFAULT_THICKNESS}
                      onChange={(e) =>
                        setExpressionThickness(m.id, clamp(parseFloat(e.target.value) || DEFAULT_THICKNESS, MIN_THICKNESS, MAX_THICKNESS))
                      }
                    />
                  </div>
                </label>
                {m.type === "speedlines" && (
                  <label className="bubble-list-thickness">
                    Line count
                    <div className="bubble-list-thickness-controls">
                      <input
                        type="range"
                        min={MIN_LINE_COUNT}
                        max={MAX_LINE_COUNT}
                        step="1"
                        value={m.lineCount ?? DEFAULT_LINE_COUNT}
                        onChange={(e) => setExpressionLineCount(m.id, parseInt(e.target.value, 10) || DEFAULT_LINE_COUNT)}
                      />
                      <input
                        type="number"
                        min={MIN_LINE_COUNT}
                        max={MAX_LINE_COUNT}
                        step="1"
                        value={m.lineCount ?? DEFAULT_LINE_COUNT}
                        onChange={(e) =>
                          setExpressionLineCount(
                            m.id,
                            clamp(parseInt(e.target.value, 10) || DEFAULT_LINE_COUNT, MIN_LINE_COUNT, MAX_LINE_COUNT)
                          )
                        }
                      />
                    </div>
                  </label>
                )}
              </div>
            ))}
            {expressions.length === 0 && <p className="empty-hint">No expression marks yet.</p>}
          </div>
        </section>
      )}
    </div>

    {editCandidate && (
      <EditCompareModal
        beforeUrl={panel.imageUrl}
        afterUrl={editCandidate.url}
        chatUrl={editChatCandidate?.url}
        busy={imageBusy}
        onKeepOriginal={discardEdit}
        onKeepEdited={useEditedVersion}
        onKeepChatEdited={useEditChatVersion}
        chat={editChat}
        chatInput={editChatInput}
        onChatInputChange={setEditChatInput}
        onSendChat={sendEditChatMessage}
        chatBusy={editChatBusy}
        chatError={editChatError}
        chatMarkers={editChatMarkers}
        onChangeChatMarkers={setEditChatMarkers}
      />
    )}

    {showSetEditor && (
      <SetEditorModal
        projectId={projectId}
        sets={sets}
        initialSetId={setShot?.setId || panel.setCamera?.setId || sets[0]?.id}
        places={places}
        characters={characters}
        objects={objects}
        onSetsChanged={onSetsChanged}
        shot={{
          aspect: (() => {
            // The slot's real on-page shape (stored panelWidth/Height aren't always set).
            const el = document.querySelector(`.page-canvas [data-panel-id="${panel.id}"]`) || document.querySelector(`[data-panel-id="${panel.id}"]`);
            const r = el?.getBoundingClientRect();
            if (r && r.width > 4 && r.height > 4) return r.width / r.height;
            return (panel.panelWidth || 640) / (panel.panelHeight || 448);
          })(),
          camera: setShot?.camera || panel.setCamera || null,
        }}
        onClose={() => setShowSetEditor(false)}
        onUseShot={(s) => {
          setSetShot(s);
          setShowSetEditor(false);
        }}
      />
    )}

    {showPoseSketch && (
      <div className="modal-backdrop" onClick={() => setShowPoseSketch(false)}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <h2>Pose reference</h2>
          <p>
            Draw a quick stick-figure pose to show Codex the body position/motion you
            want — it's just a guide and won't appear in the generated art.
          </p>
          <PoseSketchPad value={poseSketch} onChange={setPoseSketch} />
          <div className="modal-actions">
            <button type="button" onClick={() => setShowPoseSketch(false)}>
              Done
            </button>
          </div>
        </div>
      </div>
    )}

    {showManualAdjust && (
      <div className="modal-backdrop" onClick={() => setShowManualAdjust(false)}>
        <div className="modal manual-adjust-modal" onClick={(e) => e.stopPropagation()}>
          <h2>Manual adjust reference</h2>
          <p>
            Cut a piece of the current image and drag it where it should actually be — a
            rough layout guide for Codex, not a final edit.
          </p>
          <ManualAdjustPad imageUrl={panel.imageUrl} value={manualRef} onChange={setManualRef} />
          <div className="modal-actions">
            <button type="button" onClick={() => setShowManualAdjust(false)}>
              Done
            </button>
          </div>
        </div>
      </div>
    )}

    {showCopyFromPanel && (
      <ChooseImageModal
        title="Copy image from another panel"
        emptyHint="No other panels have an image yet."
        items={imagePickerPanels
          .filter((p) => p.id !== panel.id && p.hasImage)
          .map((p) => ({
            key: p.id,
            imageUrl: p.imageUrl,
            label: panelPickerLabel(p),
            value: p,
          }))}
        onPick={copyFromPanel}
        onClose={() => setShowCopyFromPanel(false)}
      />
    )}

    {showChooseReference && (
      <ChooseImageModal
        title="Choose image from a reference"
        emptyHint="No references have an image yet."
        items={references
          .filter((r) => r.hasImage)
          .map((r) => ({ key: r.id, imageUrl: r.imageUrl, label: r.name, value: r }))}
        onPick={chooseFromReference}
        onClose={() => setShowChooseReference(false)}
      />
    )}
    </>
  );
}
