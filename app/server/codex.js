import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { nanoid } from "nanoid";
import { spawn } from "node:child_process";
import { runInProjectTerminal, interruptProjectTerminal } from "./terminal.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECTS_DIR = path.join(__dirname, "projects");

// Observed 33s-5min in practice — Codex occasionally hits an internal hiccup (e.g. a
// transient "num_last_images_to_include" tool error) and silently retries once.
const CODEX_TIMEOUT_MS = 8 * 60 * 1000;
const POLL_INTERVAL_MS = 2000;

export class CodexError extends Error {}

// The prompt/paths are built from user-entered content (character names, fields,
// style) and now get written as literal keystrokes into a real shell (see
// terminal.js), not passed as an isolated argv element — so they must be quoted to
// prevent shell injection (e.g. a character named `"; rm -rf ~ #`). Quoting rules
// differ by shell: PowerShell (Windows) escapes an embedded ' by doubling it, while
// bash/sh (Linux/macOS) has no in-quote escape and needs the close-escape-reopen
// trick instead.
function shellQuote(value) {
  const str = String(value);
  if (process.platform === "win32") {
    return `'${str.replace(/'/g, "''")}'`;
  }
  return `'${str.replace(/'/g, `'\\''`)}'`;
}

function newestFileUnder(dir, extension, newerThanMs) {
  if (!fs.existsSync(dir)) return null;
  let newest = null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.name.endsWith(extension)) continue;
    const fullPath = path.join(entry.path ?? dir, entry.name);
    const stat = fs.statSync(fullPath);
    if (stat.mtimeMs < newerThanMs) continue; // ignore stale files from earlier runs
    if (!newest || stat.mtimeMs > newest.mtimeMs) newest = { fullPath, mtimeMs: stat.mtimeMs };
  }
  return newest?.fullPath ?? null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// generateImageViaCodex's fallback (below) picks "the newest file under Codex's own
// ~/.codex/generated_images" when Codex's copy-to-our-requested-path drops — but that
// folder is shared machine-wide across every project and every call. If two calls were
// ever in flight at once, each one's fallback could just as easily grab the OTHER
// call's output instead of its own. Serializing every codex exec (image generation and
// translation both, since they share this same terminal-and-poll-for-a-file mechanism)
// through one queue means at most one is ever running, so "the newest file since I
// started" is unambiguous. fn only starts once every previously queued call has
// settled (success or failure); its own outcome is returned to its caller untouched.
let codexQueue = Promise.resolve();
function withCodexLock(fn) {
  const result = codexQueue.then(fn, fn);
  codexQueue = result.then(
    () => {},
    () => {}
  );
  return result;
}

// Generate an image by running Codex CLI's built-in image_gen tool — via the same
// shared terminal session the browser's embedded terminal shows for this project
// (see terminal.js), so generation is visible instead of an invisible background call.
//
// outputPath, when given, is the REAL final destination (e.g. a character's
// characters/<id>/image.png or a panel's image.png) — Codex is told to save straight
// there, no separate temp file that then gets copied into place. When outputPath is
// null (the panel-edit preview endpoint), there is no permanent destination yet — the
// caller only wants the raw bytes back to show a before/after, and discards them if
// the user rejects the edit — so a scratch file is still used for that case.
//
// A small per-call scratch folder is still needed regardless, only to hold copies of
// the reference input images Codex reads from (and, when outputPath is null, the
// generated output itself) — it's deleted after every call either way.
export async function generateImageViaCodex(projectId, outputPath, prompt, referenceImages = []) {
  return withCodexLock(() => generateImageViaCodexLocked(projectId, outputPath, prompt, referenceImages));
}

async function generateImageViaCodexLocked(projectId, outputPath, prompt, referenceImages = []) {
  const projectDir = path.join(PROJECTS_DIR, projectId);
  const scratchDir = path.join(projectDir, ".tmp", nanoid(8));
  fs.mkdirSync(scratchDir, { recursive: true });
  const startedAtMs = Date.now();

  try {
    const refPaths = referenceImages.map((buf, i) => {
      const refPath = path.join(scratchDir, `ref_${i}.png`);
      fs.writeFileSync(refPath, buf);
      return refPath;
    });

    const finalPath = outputPath ?? path.join(scratchDir, `out_${nanoid(8)}.png`);
    if (outputPath) fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const refNote = refPaths.length
      ? ` Use these images as visual references for consistency: ${refPaths.join(", ")}.`
      : "";
    // Left ambiguous, Codex sometimes writes Python/PIL code to draw the image itself
    // instead of calling its built-in image generation tool — explicitly forbid that.
    const fullPrompt =
      `Use your built-in image generation tool (image_gen) to generate an image — ` +
      `do not write code (e.g. PIL/matplotlib/SVG) to draw it yourself. ` +
      `Prompt for the tool: ${prompt}.${refNote} ` +
      `Save the PNG to ${finalPath} and reply with only the absolute file path.`;

    const command = [
      "codex",
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      "workspace-write",
      "--cd",
      // Scoped to the whole project dir (not just scratchDir) so the sandbox's
      // workspace-write permission covers writing directly to finalPath too, when
      // finalPath lives elsewhere under this project (e.g. characters/<id>/image.png).
      shellQuote(projectDir),
      shellQuote(fullPrompt),
    ].join(" ");

    runInProjectTerminal(projectId, command);

    // A live shell has no clean "command finished" signal the way a spawned child
    // process does — so we detect completion by polling for the output file instead.
    const deadline = startedAtMs + CODEX_TIMEOUT_MS;
    let readPath = null;
    while (Date.now() < deadline) {
      // mtime check matters when finalPath is a redraw target that already had an
      // image before this call started — plain existsSync would be true instantly.
      if (fs.existsSync(finalPath) && fs.statSync(finalPath).mtimeMs >= startedAtMs) {
        readPath = finalPath;
        break;
      }
      // Codex writes to its own generated_images dir first, then copies to our
      // requested path — that copy can be dropped if its final response gets
      // truncated. Fall back to the newest matching file since this request started.
      const fallback = newestFileUnder(path.join(os.homedir(), ".codex", "generated_images"), ".png", startedAtMs);
      if (fallback) {
        if (outputPath) fs.copyFileSync(fallback, finalPath);
        readPath = outputPath ? finalPath : fallback;
        break;
      }
      await sleep(POLL_INTERVAL_MS);
    }

    if (!readPath) {
      // Stop the hung codex process rather than abandoning it — left running, it could
      // still finish minutes later and drop its output into the shared
      // ~/.codex/generated_images folder, right where the NEXT call's own fallback
      // above looks (see withCodexLock's comment for why that folder is unsafe to
      // share between overlapping calls in the first place).
      interruptProjectTerminal(projectId);
      throw new CodexError("codex exec did not produce an image file in time");
    }
    return fs.readFileSync(readPath);
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

// Batch-translates an array of manga speech-bubble texts via Codex CLI — same shared
// terminal + poll-for-output-file mechanism as generateImageViaCodex above, since a live
// PTY has no clean "done" signal to hook a return value onto. Codex is asked to write a
// JSON array (same order, same length) to a scratch file rather than just printing to
// the terminal, since nothing here parses the terminal's own output stream.
// Translations run `codex exec` as its own child process instead of typing it into the
// shared project terminal: a terminal left in a bad state (a half-typed line, an
// interactive program, a previous run still going) silently swallowed the command, so
// a page could hang for the full timeout and never translate. A child process also
// needs no lock (it doesn't touch the shared image folder), so the chapter-wide switch
// really does translate several pages at once.
export async function translateTextsViaCodex(projectId, texts, targetLanguageName) {
  if (texts.length === 0) return [];
  return translateTextsViaCodexLocked(projectId, texts, targetLanguageName);
}

function runCodexExec(cwd, prompt, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "codex",
      ["exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "--cd", cwd, prompt],
      { cwd, stdio: ["ignore", "pipe", "pipe"] }
    );
    let tail = "";
    const keep = (d) => {
      tail = (tail + d.toString()).slice(-2000);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new CodexError("codex exec did not produce a translation file in time"));
    }, timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new CodexError(`could not start codex: ${err.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new CodexError(`codex exec failed (exit ${code}): ${tail.trim().split("\n").slice(-3).join(" ")}`));
    });
  });
}

async function translateTextsViaCodexLocked(projectId, texts, targetLanguageName) {
  const projectDir = path.join(PROJECTS_DIR, projectId);
  const scratchDir = path.join(projectDir, ".tmp", nanoid(8));
  fs.mkdirSync(scratchDir, { recursive: true });
  const startedAtMs = Date.now();

  try {
    const inputPath = path.join(scratchDir, "input.json");
    const outputPath = path.join(scratchDir, "output.json");
    fs.writeFileSync(inputPath, JSON.stringify(texts, null, 2));

    const fullPrompt =
      `Read the JSON array of strings at ${inputPath} — each string is one manga speech-bubble's ` +
      `dialogue, in order. Translate every single one into natural, concise ${targetLanguageName} ` +
      `suitable for manga/comic dialogue (keep the tone, register, and punctuation style; keep it ` +
      `punchy, not overly formal). Write a JSON array of the exact same length, in the exact same ` +
      `order, containing ONLY the translated strings as plain JSON strings (no extra keys, no ` +
      `commentary, no markdown code fences) to ${outputPath}. Reply with only the absolute file path.`;

    await runCodexExec(projectDir, fullPrompt, CODEX_TIMEOUT_MS);
    if (!fs.existsSync(outputPath) || fs.statSync(outputPath).mtimeMs < startedAtMs) {
      throw new CodexError("codex exec finished without writing the translation file");
    }

    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    } catch {
      throw new CodexError("codex exec produced invalid JSON for the translation");
    }
    if (!Array.isArray(parsed) || parsed.length !== texts.length) {
      throw new CodexError("codex exec returned a translation array of the wrong length");
    }
    return parsed.map((s) => String(s));
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

// "Build with AI" for a 3D set (see index.js's /sets/:id/build): Codex writes the set's
// full shape list as JSON — starting from the current shapes, so it can edit as well as
// build from scratch. Runs as its own `codex exec` child, like translations.
// Must match the frontend's POSES keys in SetEditor.jsx.
const PERSON_POSES = [
  "standing", "walking", "running", "sitting", "sittingFloor", "kneeling", "oneKnee", "crouching", "lyingBack",
  "lyingFront", "pointing", "armsUp", "armsCrossed", "fighting", "reaching", "thinking", "falling",
];

export async function buildSetViaCodex(projectId, { prompt, objects, place, characters, props }) {
  const projectDir = path.join(PROJECTS_DIR, projectId);
  const scratchDir = path.join(projectDir, ".tmp", nanoid(8));
  fs.mkdirSync(scratchDir, { recursive: true });
  const startedAtMs = Date.now();
  try {
    const inputPath = path.join(scratchDir, "input.json");
    const outputPath = path.join(scratchDir, "output.json");
    fs.writeFileSync(
      inputPath,
      JSON.stringify({ request: prompt, place, currentShapes: objects, characters, objects: props }, null, 2)
    );
    const fullPrompt =
      `Read ${inputPath}. It describes a rough 3D blockout ("set") for staging manga panels: "request" is what the ` +
      `user wants, "place" describes the location (may be null), "currentShapes" is the set as it is now (may be ` +
      `empty), and "characters"/"objects" are the project's existing characters and props (id + description). ` +
      `Produce the COMPLETE new list of shapes after applying the request — keep existing shapes (same id) unless ` +
      `the request changes or removes them. Each shape is an object: ` +
      `{"id": string (keep existing ids, new ones any short unique string), "type": "box"|"cylinder"|"sphere"|"person", ` +
      `"label": short name, "color": hex like "#a0785a", "position": [x, y, z] in metres where y is the BOTTOM of the ` +
      `shape (0 = on the floor; e.g. a lamp on a 0.75m table has y 0.75), "rotation": degrees around the vertical axis ` +
      `(0 = a person faces +z), "scale": [width, height, depth] in metres (a "person" ALWAYS uses scale [1,1,1] = a ` +
      `1.7m adult, with y 0 standing on the floor even when sitting), "pose": for persons only, one of ` +
      `${PERSON_POSES.join(", ")} ("sitting" = on a chair, drawn on an invisible 0.45m seat — place them at the ` +
      `chair's spot, facing the table; "sittingFloor" = on the ground), "link": {"kind":"characters"|"objects","id":...} ` +
      `when the shape IS one of the given characters/objects, else null, "description": short visual note}. ` +
      `Use real-world sizes; build the room from thin boxes (floor ~0.04 high, walls ~0.15 thick, ~2.6 tall), centred ` +
      `around the origin, roughly within 12 m. Leave gaps for doors/windows by splitting walls. Keep it simple: ` +
      `ONE box per piece of furniture (no separate legs, seats or backs — a chair is one 0.5x0.9x0.5 box, a table one ` +
      `box of its full height), at most about 30 shapes. Write ONLY the JSON array (no markdown, no commentary) to ${outputPath}. ` +
      `Reply with only the absolute file path.`;
    await runCodexExec(projectDir, fullPrompt, CODEX_TIMEOUT_MS);
    if (!fs.existsSync(outputPath) || fs.statSync(outputPath).mtimeMs < startedAtMs) {
      throw new CodexError("codex exec finished without writing the set file");
    }
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    } catch {
      throw new CodexError("codex exec produced invalid JSON for the set");
    }
    if (!Array.isArray(parsed)) throw new CodexError("codex exec did not return a list of shapes");
    const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
    const vec = (v, d) => (Array.isArray(v) && v.length === 3 ? v.map((x, i) => num(x, d[i])) : d);
    return parsed
      .filter((o) => o && typeof o === "object")
      .slice(0, 80)
      .map((o) => ({
        id: String(o.id || nanoid(8)),
        type: ["box", "cylinder", "sphere", "person"].includes(o.type) ? o.type : "box",
        label: String(o.label || o.type || "Shape").slice(0, 60),
        color: /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : "#9aa5b1",
        position: vec(o.position, [0, 0, 0]).map((x, i) => (i === 1 ? Math.max(0, x) : x)),
        rotation: num(o.rotation, 0),
        scale: vec(o.scale, [1, 1, 1]).map((x) => Math.max(0.02, x)),
        ...(o.type === "person" ? { pose: PERSON_POSES.includes(o.pose) ? o.pose : "standing", scale: [1, 1, 1] } : {}),
        link: o.link && ["characters", "objects"].includes(o.link.kind) && o.link.id ? { kind: o.link.kind, id: String(o.link.id) } : null,
        description: String(o.description || "").slice(0, 300),
      }));
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}
