#!/usr/bin/env node
// Rewrites hard-coded colours in the site's stylesheets to design-system tokens
// (the GENERATED block in assets/brand.css). The app's compiled CSS bakes colours into its classes,
// e.g. `.text-\[\#ffe878\]{color:#ffe878}`: the class name keeps its hex, only the value
// becomes `var(--ns-yellow-soft)`. Escaped hex in selectors (`\#ffe878`) is never touched.
// Colours with transparency keep it: #ffe87880 -> color-mix(in srgb, var(--ns-yellow-soft) 50%, transparent).
//
//   node .github/scripts/tokenize-css.mjs            rewrite the files below
//   node .github/scripts/tokenize-css.mjs --check    list colours that are not tokens yet (exit 1 if any)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FILES = ['index-vYkj3Uhm.css', 'assets/motion.css', 'assets/pages.css', 'assets/chat-buttons.css'];

// Each colour the site used, by family -> the design-system token it becomes.
const FAMILIES = {
  // brand: the four logo colours and their soft tints (and near-misses of them)
  '--ns-yellow': ['ffff00'],
  '--ns-orange': ['ff9900'],
  '--ns-cyan': ['00ffff', '00c8e0'],
  '--ns-violet': ['9900ff'],
  '--ns-yellow-soft': ['ffe878', 'ffdd63', 'ffed91', 'ffde68', 'ffdc68', 'fff8b5'],
  '--ns-orange-soft': ['ff964d', 'ff8d4d', 'ff9f43', 'ff8943', 'ff9346', 'ff8844', 'ffa940'],
  '--ns-cyan-soft': ['62b7ff', '43a8ff', '5ebcff', '2e99ff', '3193ff', '7ab5ff', '3b6df0'],
  '--ns-violet-soft': ['c68cff', '8b64ff', '8059ff', '7654ca', '6b4dff', 'a78bfa', 'c9b6ff', 'd7b2ff', '8d5cf6'],
  // deep purples (shadowed glows, orb cores): violet mixed into ink, defined in assets/brand.css
  '--ns-violet-deep': ['5e43a0', '5e37af', '573ea4'],
  // ink: the violet-black surfaces
  '--ns-ink': ['100d15', '09070d', '0b0910', '0d0b12', '0e0b14', '120f1c'],
  '--ns-ink-2': ['15111e', '17101f', '171320', '191422', '191522', '221b33', '321a52'],
  '--ns-ink-3': ['211b2c', '272034', '28213c', '2a2140', '382958'],
  // paper and text
  '--ns-paper': ['f5f0e7', 'f7f3ea', 'f1ecf4', 'e9e3ed'],
  '--nb-color-text-muted': ['d9d3e4', 'ddd6e6', 'cfc7da', 'bdb5c8', 'b9b1c6'],
  '--ns-mist': ['aba4b5', 'aaa1b1', 'a9a2b9', 'a59eb0', '9d96a7'],
  '--nb-color-text-subtle': ['8f879c', '8e8799', '8d8598', '898194', '82798e', '81798d', '7e768d', '777084', '756d86', '70687e', '5e566d'],
  // status
  '--nb-color-success': ['65d8a6'],
};
// Kept as they are: black/white (and their transparencies, used for lines and shades),
// WhatsApp's own greens, and the design system's own backdrop violet.
const KEEP = new Set(['000', '0000', '000000', 'fff', 'ffffff', 'fff0', '4ef08a', '19a94f', '0e7a37', '2ee07a', '6c3cf0']);

const TOKEN = {};
for (const [token, hexes] of Object.entries(FAMILIES)) for (const h of hexes) TOKEN[h] = token;

const expand = (h) => (h.length <= 4 ? h.split('').map((c) => c + c).join('') : h);
function replacement(raw) {
  const full = expand(raw.toLowerCase());
  const rgb = full.slice(0, 6), alpha = full.length === 8 ? parseInt(full.slice(6), 16) / 255 : 1;
  if (KEEP.has(raw.toLowerCase()) || KEEP.has(rgb)) return null;
  const token = TOKEN[rgb];
  if (!token) return undefined; // unknown: reported, not changed
  if (alpha >= 0.999) return `var(${token})`;
  return `color-mix(in srgb, var(${token}) ${+(alpha * 100).toFixed(1)}%, transparent)`;
}

// hex colours not preceded by a backslash (escaped hex in selectors stays)
const HEX = /(?<![\\\w-])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/g;

/** Replaces colours inside declarations only (between a property's ":" and ";" or "}"). */
export function tokenize(css, unknown = new Set()) {
  return css.replace(/(:)([^;{}]*)(?=[;}])/g, (m, colon, value) => {
    if (!HEX.test(value)) return m;
    HEX.lastIndex = 0;
    return colon + value.replace(HEX, (hit, hex) => {
      const r = replacement(hex);
      if (r === undefined) unknown.add('#' + hex.toLowerCase());
      return r || hit;
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  let left = 0;
  for (const f of FILES) {
    const path = join(root, f);
    const before = readFileSync(path, 'utf8');
    const unknown = new Set();
    const after = tokenize(before, unknown);
    if (check) {
      // anything still hard-coded that is not black/white/WhatsApp/backdrop
      const still = new Set();
      after.replace(/(:)([^;{}]*)(?=[;}])/g, (m, c, v) => { v.replace(HEX, (hit, hex) => { if (replacement(hex) !== null) still.add('#' + hex.toLowerCase()); }); return m; });
      if (still.size) { left += still.size; console.log(`${f}: ${[...still].join(' ')}`); }
      continue;
    }
    if (after !== before) writeFileSync(path, after);
    console.log(`${f}: ${(before.match(HEX) || []).length - (after.match(HEX) || []).length} colours -> tokens${unknown.size ? `; unknown: ${[...unknown].join(' ')}` : ''}`);
  }
  if (check) { console.log(left ? `${left} colours are not tokens` : 'every colour is a token (or black/white, WhatsApp green, backdrop violet)'); process.exit(left ? 1 : 0); }
}
