import { study } from "./lib/studio.js";

const languages = ["signal","dsp"];
const prefix = "spectrum-";
const style = "font:13px var(--mardo-font);color:var(--mardo-muted);padding:8px 0";
const maxInline = 8;

function escapeText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function figure(result) {
  return '<div class="spectrum-figure" style="' + style + '">' +
    '<style>.spectrum-figure>svg{display:block;width:100%;height:auto;margin-bottom:8px}</style>' +
    result.svg + escapeText(result.note) + '</div>';
}

function readBlock(doc, block) {
  const [from, to] = block.at;
  if (to - from > 131072) throw new RangeError("Split this block into smaller experiments");
  const lines = doc.readText({range: [from, to]}).trim().split("\n");
  if (/^(?:`{3,}|~{3,})/.test(lines[0])) lines.shift();
  if (lines.length && /^(?:`{3,}|~{3,})$/.test(lines[lines.length - 1].trim())) lines.pop();
  return lines.join("\n");
}

export function onLoad({mardo, doc, settings = {}}) {
  let inline = [], pending = [], modal = null, alarm = null, revision = -1, turn = 0;
  const matches = block => languages.includes(String(block.lang).toLowerCase());
  // A document can enter or leave capped mode without a text edit.
  const readableVersion = () => mardo.editorInfo({editor: doc.id})?.capped === false ? doc.version : null;

  function clear() {
    inline = []; pending = []; alarm = null; modal = null; revision = -1; turn++;
  }

  // Do at most one new experiment per turn. Render only returns retained items.
  function advance() {
    alarm = null;
    if (!pending.length) return;
    if (readableVersion() !== revision) { clear(); return; }
    const block = pending.shift();
    const end = block.at[1];
    let html;
    try { html = figure(study(readBlock(doc, block))); }
    catch (error) { html = '<div style="' + style + '">' + escapeText(error.message) + '</div>'; }
    inline.push({id: prefix + "figure-" + inline.length, kind: "html",
      at: {editor: doc.id, range: [end, end]}, html});
    if (pending.length) alarm = {id: prefix + "next", kind: "alarm", at: {scope: "session"}, time: Date.now() + 12};
  }

  function refresh() {
    clear();
    revision = readableVersion();
    if (settings.inline === false || revision === null) return;
    for (const block of doc.codeBlocks()) {
      if (matches(block)) pending.push(block);
      if (pending.length === maxInline) break;
    }
    advance();
  }

  async function command({command, editor}) {
    if (editor !== doc.id || ![prefix + "inspect", prefix + "copy-svg", prefix + "copy-data"].includes(command)) return;
    const version = readableVersion();
    if (version === null) { clear(); return; }
    const window = mardo.editorInfo({editor: doc.id})?.window;
    if (!window) return;
    const current = ++turn;
    const stillCurrent = () => current === turn && readableVersion() === version;
    const target = {id: prefix + "result-" + current, at: {window, place: "modal"}};
    try {
      const caret = doc.selection()[0], blocks = doc.codeBlocks().filter(matches);
      const block = blocks.find(b => b.at[0] <= caret && caret <= b.at[1]) || (blocks.length === 1 && blocks[0]);
      if (!block) throw new RangeError("Place the caret in a signal or dsp fence");
      const result = study(readBlock(doc, block));
      if (command === prefix + "inspect") {
        modal = {...target, kind: "html", html: figure(result)};
      } else {
        const svg = command === prefix + "copy-svg";
        const copied = await mardo.clipboard({mode: "write", text: svg ? result.svg : result.report()});
        if (!stillCurrent()) return;
        modal = {...target, kind: "text", text: copied ? (svg ? "SVG copied" : "Report copied") : "Clipboard unavailable"};
      }
    } catch (error) {
      if (stillCurrent()) modal = {...target, kind: "text", text: error.message};
    }
  }

  return {
    on: {
      ready: refresh, settings: refresh, command,
      pause() { if (readableVersion() !== revision) refresh(); },
      alarm({id}) { if (id === prefix + "next") advance(); },
      dismiss({id}) { if (id === modal?.id) modal = null; }
    },
    onRender() {
      const items = inline.slice();
      if (alarm) items.push(alarm);
      if (modal) items.push(modal);
      return items;
    },
    onUnload: clear
  };
}
