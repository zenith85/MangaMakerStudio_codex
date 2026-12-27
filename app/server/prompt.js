const STYLE_SUFFIX = {
  manga_bw: "Render as a black-and-white manga panel with screentone shading and clean line art.",
  manga_simple:
    "Render as a simple black-and-white manga panel: bold clean line art, minimal flat shading with only a " +
    "couple of solid gray tones (no screentone dot patterns, no dense cross-hatching or heavy rendering), " +
    "plain uncluttered backgrounds — an everyday simple-manga look, not a highly detailed or textured one.",
  manhwa_color: "Render as a full-color manhwa/webtoon panel with soft cel shading.",
  novel_illustration: "Render as a full-bleed painterly light-novel illustration.",
  realistic:
    "Render as a photorealistic scene, like a still frame from a live-action film or a real photograph — " +
    "natural lighting, real textures and materials, accurate anatomy and proportions. No linework, no " +
    "cel-shading, no screentone, no manga/anime/illustration stylization of any kind.",
};

function describeFields(fields) {
  if (!fields || Object.keys(fields).length === 0) return "";
  return Object.entries(fields)
    .filter(([, value]) => String(value ?? "").trim() !== "")
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ");
}

// Shared between buildPrompt/buildEditPrompt (a panel's scene description) and
// buildEntityPrompt (a character/place/object's own description) — all three need to
// describe whichever characters/places/objects/references/panels got #/!/@-mentioned,
// just with different framing around it.
export function describeReferencedEntities({ characters = [], places = [], objects = [], references = [], continuityPanels = [] }) {
  const parts = [];
  if (characters.length) {
    parts.push(
      "Cast: " +
        characters
          .map((c) => {
            const details = describeFields(c.fields);
            return details ? `${c.name} (${details})` : c.name;
          })
          .join(", ") +
        ". Match each character's appearance exactly to their attached reference images."
    );
  }
  if (places.length) {
    parts.push(
      "Setting: " +
        places
          .map((p) => {
            const details = describeFields(p.fields);
            return details ? `${p.name} (${details})` : p.name;
          })
          .join(", ") +
        ", matching the attached reference image(s)."
    );
  }
  if (objects.length) {
    parts.push(
      "Objects present, matching their attached reference images exactly: " +
        objects.map((o) => o.name).join(", ") +
        "."
    );
  }
  if (references.length) {
    parts.push(
      "Additional reference images attached, matching them exactly wherever they apply: " +
        references.map((r) => r.name).join(", ") +
        "."
    );
  }
  if (continuityPanels.length) {
    parts.push(
      "Continuity — this scene follows directly from " +
        continuityPanels
          .map((p) => {
            const where = p.pageTitle ? ` on "${p.pageTitle}"` : "";
            return `Panel ${p.order + 1}${where}${p.plainText ? ` ("${p.plainText}")` : ""}`;
          })
          .join(", ") +
        ". Match the room, decor, lighting, and any props exactly as shown in the attached reference image(s) for those panels, unless this panel's own description says something changed."
    );
  }
  return parts;
}

// Optional trailing reference images: the caller (see index.js's /generate route) always
// appends these, when present, in this fixed order — last-page capture (or the older
// panel-grid thumbnail), current-page capture, previous-panel image, this panel's current
// image, then the pose sketch — after every entity/continuity image already pushed by
// describeReferencedEntities. Each is described by its exact position counted from the
// end (LAST, SECOND-TO-LAST, ...), since these are the only optional trailing images.
const TRAILING_ORDINALS = ["LAST", "SECOND-TO-LAST", "THIRD-TO-LAST", "FOURTH-TO-LAST", "FIFTH-TO-LAST", "SIXTH-TO-LAST", "SEVENTH-TO-LAST"];

const NO_COPY_PAGE =
  "It is context only, not a layout to copy: do not reproduce its panel grid, borders, speech bubbles, captions, sound effects, or any lettering in your output — draw a single clean panel with no text in it.";

export function buildPrompt({
  sceneDescription,
  characters,
  places,
  objects,
  references = [],
  continuityPanels = [],
  stylePreset,
  hasLastPageCapture = false,
  hasLastPageThumbnail = false,
  lastPageDialogue = [],
  hasCurrentPageCapture = false,
  currentPageDialogue = [],
  panelNumber = 0,
  hasPreviousPanelImage = false,
  hasCurrentImage = false,
  hasPoseSketch = false,
  setShot = null,
}) {
  const parts = [sceneDescription?.trim() || "A manga panel."];
  parts.push(...describeReferencedEntities({ characters, places, objects, references, continuityPanels }));

  const trailing = [];
  if (hasLastPageCapture) {
    trailing.push(
      (o) =>
        `The ${o} attached reference image is the PREVIOUS page of this manga exactly as the reader sees it — its panels, art, and speech bubbles. Use it to understand what just happened in the story, and for continuity of the setting, lighting, characters' appearance and clothing, and where characters/objects are positioned. ${NO_COPY_PAGE}`
    );
  } else if (hasLastPageThumbnail) {
    trailing.push(
      (o) =>
        `The ${o} attached reference image is a small composite of every panel on the PREVIOUS page, for overall scene/environment continuity — matching things like the setting, lighting, and where characters/objects are positioned when the new scene follows on from it. It is just visual context, not a layout to copy: do not reproduce its grid of panels, borders, or composition in your output.`
    );
  }
  if (hasCurrentPageCapture) {
    const where = panelNumber > 0 ? `the panel being drawn now is Panel ${panelNumber} on it` : "the panel being drawn now is one of its panels";
    trailing.push(
      (o) =>
        `The ${o} attached reference image is the CURRENT page this panel belongs to, as it looks right now — ${where} (whatever that slot shows at the moment will be replaced). Use it so this panel fits the page: consistent characters, setting, lighting, and story flow with the panels around it. ${NO_COPY_PAGE}`
    );
  }
  if (hasPreviousPanelImage) {
    trailing.push(
      (o) =>
        `The ${o} attached reference image is the panel that comes IMMEDIATELY BEFORE this one in the story, for shot-to-shot continuity — keep the same characters' appearance and clothing, the same setting, lighting, and props, and have this panel follow on naturally from that moment. It is context only, not an image to copy: compose this panel fresh according to its own description rather than reproducing that panel's framing.`
    );
  }
  if (hasCurrentImage) {
    trailing.push(
      (o) =>
        `The ${o} attached reference image is this panel's CURRENT image. Use it as the starting point: keep its composition, characters, setting, and style, and change only what this panel's description calls for.`
    );
  }
  if (hasPoseSketch) {
    trailing.push(
      (o) =>
        `The ${o} attached reference image is a simple hand-drawn stick-figure sketch showing the desired body pose/motion for the main character in this scene — match that pose and body positioning as closely as possible. Do NOT draw, keep, or reference the stick figure itself; render a normal fully-drawn character in that pose.`
    );
  }
  if (setShot) {
    const items = (setShot.items || [])
      .map((it) => {
        const what = it.linkName ? `${it.label} (this is ${it.linkName})` : it.label;
        const desc = it.description?.trim() ? ` — ${it.description.trim()}` : "";
        return `${what}, ${it.where}${desc}`;
      })
      .join("; ");
    trailing.push(
      (o) =>
        `The ${o} attached reference image is a rough 3D blockout of the scene rendered from the exact camera for this panel${setShot.lens ? ` (${setShot.lens})` : ""}. It sets the COMPOSITION: match its camera angle, height, lens/perspective, framing, and where every element sits and how big it appears. The grey boxes, cylinders and mannequins are only placeholders with text labels — do NOT draw any blocks, mannequins, grid, or labels; replace each placeholder with the real, fully drawn thing it stands for${items ? `. Elements in view: ${items}` : ""}.`
    );
  }
  trailing.forEach((describe, i) => parts.push(describe(TRAILING_ORDINALS[trailing.length - 1 - i])));

  if (lastPageDialogue.length) {
    parts.push(`Dialogue on the previous page, in reading order — ${lastPageDialogue.join("; ")}.`);
  }
  if (currentPageDialogue.length) {
    parts.push(`Dialogue on the current page, in reading order — ${currentPageDialogue.join("; ")}.`);
  }
  if (lastPageDialogue.length || currentPageDialogue.length) {
    parts.push("That dialogue is story context only — do not write any of it into the image.");
  }
  parts.push(STYLE_SUFFIX[stylePreset] || STYLE_SUFFIX.manga_bw);
  return parts.join(" ");
}

// Builds the prompt for editing an already-generated panel image, rather than composing
// a new scene from scratch — the panel's CURRENT (clean) image is always passed as the
// FIRST reference image (see generateImageViaCodex's referenceImages param). When the
// user has drawn a marker rectangle, a copy of that same image with the rectangle baked
// on goes SECOND, purely to point at the edit region — any #/!/@-mentioned
// characters/places/objects/references/panels follow after that, so the prompt has to
// spell out which reference image(s) are the edit target vs. just a locator vs. just for
// matching appearance.
// hasPoseSketch: like buildPrompt above, the caller (index.js's /edit route) always
// appends the pose sketch, when present, as the very LAST reference image — after the
// marker copy (if any), every entity reference image, and the manual layout guide (if
// any) — so "the LAST attached reference image" stays unambiguous regardless of how many
// other references are attached.
// hasManualReference: same idea, for the cut-and-move layout guide from ManualAdjustPad
// (see App.jsx) — always appended right before the pose sketch, so it's LAST when there's
// no pose sketch, or SECOND-TO-LAST when there is (same ordinal trick as buildPrompt's
// hasLastPageThumbnail/hasPoseSketch above).
export function buildEditPrompt({
  instructions,
  characters = [],
  places = [],
  objects = [],
  references = [],
  continuityPanels = [],
  stylePreset,
  hasMarker = false,
  hasCamera = false,
  hasManualReference = false,
  hasPoseSketch = false,
}) {
  const entityParts = describeReferencedEntities({ characters, places, objects, references, continuityPanels });
  const parts = [
    "Edit the FIRST attached reference image — that is the panel being edited; do not generate an unrelated new scene from scratch.",
  ];
  if (hasMarker) {
    parts.push(
      "The SECOND attached reference image is the exact same panel with red annotations drawn on it: a red rectangle marks the exact spot needing the change, a red arrow shows a direction of motion or how something should move/turn, and/or a red freehand doodle circles, underlines, or traces the shape of what needs to change. These are only locators, not part of the artwork. Do not draw, keep, or reference any red rectangle/arrow/doodle/outline in your output; the edited image must look like a normal panel with no markup on it."
    );
  }
  if (hasCamera) {
    parts.push(
      "That SECOND image also has a blue camera marker: the solid blue dot is where a new camera stands in the scene, and the blue cone shows the direction it is looking and its field of view. Redraw the whole scene as it would be seen from that camera position looking in that direction — change the viewing angle, perspective, framing and what is visible accordingly (things behind or beside the camera drop out of frame, things in the cone come into view, characters seen from that side show the matching side of their face/body). It is the same moment: same characters, poses, clothing, setting, lighting and art style, only the viewpoint moves. Do not draw the blue camera, dot or cone."
    );
  }
  parts.push(`Requested change: ${instructions?.trim() || "Improve the image."}`);
  parts.push(
    hasCamera
      ? "Apart from the new camera viewpoint and the requested change, keep the content of that first image the same (characters, setting, style)."
      : "Keep everything else in that first image the same (composition, characters, setting, style) except for what the requested change describes."
  );
  if (entityParts.length) {
    const afterNth = hasMarker ? "first two" : "first";
    parts.push(`Any OTHER attached reference images (after the ${afterNth}) are only for matching these, not additional edit targets:`);
    parts.push(...entityParts);
  }
  if (hasManualReference) {
    const ordinal = hasPoseSketch ? "SECOND-TO-LAST" : "LAST";
    parts.push(
      `The ${ordinal} attached reference image is a rough manual layout guide: pieces of the original panel were cut and dragged to new positions to show where they should actually end up. Ignore the blank white gaps and rough hard edges — those are not part of the artwork. Redraw the affected element(s) fully and normally in the position(s) shown there, not as a cut-and-pasted collage.`
    );
  }
  if (hasPoseSketch) {
    parts.push(
      "The LAST attached reference image is a simple hand-drawn stick-figure sketch showing the desired body pose/motion for the main character — match that pose and body positioning as closely as possible while applying the requested change. Do NOT draw, keep, or reference the stick figure itself; render a normal fully-drawn character in that pose."
    );
  }
  parts.push(STYLE_SUFFIX[stylePreset] || STYLE_SUFFIX.manga_bw);
  return parts.join(" ");
}

const KIND_NOUN = { characters: "character", places: "place", objects: "object" };

// Builds the prompt for generating a single reference asset (a character's
// reference sheet, a place's establishing image, an object's reference image)
// rather than a full composed manga panel.
export function buildEntityPrompt({
  kind, name, fields, style, description,
  characters, places, objects, references = [], continuityPanels = [],
}) {
  const noun = KIND_NOUN[kind] || "subject";
  const details = describeFields(fields);
  const parts = [`A single reference image of a ${noun} named ${name}.`];
  if (description?.trim()) parts.push(description.trim() + ".");
  if (details) parts.push(details + ".");
  parts.push(...describeReferencedEntities({ characters, places, objects, references, continuityPanels }));
  if (kind === "characters") {
    parts.push("Full body, front-facing, neutral pose, plain white background, character reference sheet style.");
  } else if (kind === "objects") {
    parts.push("Centered, plain white background, product/reference style.");
  }
  parts.push(STYLE_SUFFIX[style] || STYLE_SUFFIX.manga_bw);
  return parts.join(" ");
}
