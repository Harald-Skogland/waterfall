// Turn a Figma REST variables dump into the four export files that
// convert-export.js reads (F.txt, A.txt, M1.txt, M2.txt), in the same row
// format as export-figma.js. This is the fast route: no Figma MCP calls.
//
// 1. Fetch the variables once (read-only; the token needs only the
//    file_variables:read scope and is never printed):
//      curl -s -H "X-Figma-Token: $(cat <token file>)" \
//        https://api.figma.com/v1/files/Km9gQRwloRaz27Js15EOlH/variables/local > vars.json
// 2. node scripts/export-rest.js vars.json <out folder>
// 3. node scripts/convert-export.js <out folder> "<snapshot label>"
//
// Only foundation, alias and mapped are read; .admin, .responsive,
// .AG Grid adapter, .unused and corner radius are ignored.
const fs = require("fs"), path = require("path");
const [src, out] = process.argv.slice(2);
if (!src || !out) { console.error("Usage: node scripts/export-rest.js <vars.json> <out folder>"); process.exit(1); }
const { variableCollections: C0, variables: V } = JSON.parse(fs.readFileSync(src, "utf8")).meta;
const col = name => Object.values(C0).find(c => c.name === name);
const sid = id => id.replace("VariableID:", "");
const strip = n => n.replace(/^color(-foundation|-alias)?\//, "");
const hx = c => [c.r, c.g, c.b].map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("").toUpperCase()
  + ((c.a !== undefined && c.a < 1) ? Math.round(c.a * 255).toString(16).padStart(2, "0").toUpperCase() : "");
const ref = x => {
  if (!x) return "";
  if (x.type === "VARIABLE_ALIAS") return "@" + sid(x.id);
  if (x.color && x.color.type === "VARIABLE_ALIAS") return "@" + sid(x.color.id) + "%" + Math.round(x.opacity);
  if ("r" in x) return "#" + hx(x);
  return "?";
};
const SC = { ALL_SCOPES: "all", ALL_FILLS: "fills", FRAME_FILL: "frame", SHAPE_FILL: "shape", TEXT_FILL: "text", STROKE_COLOR: "stroke", EFFECT_COLOR: "effect" };
const meta = v => [(v.scopes || []).map(x => SC[x] || x).join(","), v.hiddenFromPublishing ? "1" : "",
  ...["WEB", "ANDROID", "iOS"].map(p => (v.codeSyntax && v.codeSyntax[p]) || ""),
  (v.description || "").replace(/[|=\s]+/g, " ").trim()];

const rows = (name, fn) => {
  const c = col(name), modes = c.modes.map(m => m.modeId);
  return c.variableIds.map(id => V[id]).filter(v => v && v.resolvedType === "COLOR").map(v => fn(v, modes));
};
const F = rows("foundation", (v, [m0]) => { const x = v.valuesByMode[m0]; return [sid(v.id), strip(v.name), x && "r" in x ? hx(x) : "?", ...meta(v)].join("="); });
const A = rows("alias", (v, [m0]) => [sid(v.id), strip(v.name), ref(v.valuesByMode[m0]), ...meta(v)].join("="));
const M = rows("mapped", (v, [m0, m1]) => [sid(v.id), v.name, ref(v.valuesByMode[m0]), ref(v.valuesByMode[m1]), ...meta(v)].join("="));
const half = Math.ceil(M.length / 2);
fs.mkdirSync(out, { recursive: true });
for (const [f, r] of [["F", F], ["A", A], ["M1", M.slice(0, half)], ["M2", M.slice(half)]]) fs.writeFileSync(path.join(out, f + ".txt"), r.join("|"));
// Every collection, for the Problems and Overview page (Variables used / omitted):
//   [name, modes, total, color, number, string, boolean, hidden ("1" or ""), used ("1" or "")]
const USED = ["foundation", "alias", "mapped"];
const C = Object.values(C0).map(c => {
  const t = { COLOR: 0, FLOAT: 0, STRING: 0, BOOLEAN: 0 };
  c.variableIds.forEach(id => { const v = V[id]; if (v) t[v.resolvedType] = (t[v.resolvedType] || 0) + 1; });
  return [c.name, c.modes.map(m => m.name).join(", "), c.variableIds.length, t.COLOR, t.FLOAT, t.STRING, t.BOOLEAN, c.hiddenFromPublishing ? "1" : "", USED.includes(c.name) ? "1" : ""];
});
fs.writeFileSync(path.join(out, "collections.json"), JSON.stringify(C));
console.log(`Wrote ${F.length} foundation, ${A.length} alias, ${M.length} mapped rows to ${out}`);
