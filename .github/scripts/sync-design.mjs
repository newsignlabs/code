#!/usr/bin/env node
// Pulls the Newsign Labs design system (github.com/newsignlabs/design) into this site:
//   assets/fonts/{inter,space-grotesk}/*.woff2 + OFL.txt   (self-hosted fonts, the weights below)
//   assets/brand.css, the block between its GENERATED markers (fonts + tokens); the rest of
//   brand.css is the hand-written skin, kept in one file so pages load one stylesheet
// The design system builds on newBrush, whose tokens chain through several variables and
// change per design style. So this script loads the design system's own CSS in a headless
// browser with data-nb-theme="newsign" (dark, the brand default) and writes the values it
// resolves to: the site gets exactly what the design site renders, without the 133 KB framework.
//
//   node .github/scripts/sync-design.mjs /path/to/design      (needs Playwright, as in CI images)
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, mkdtempSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const design = process.argv[2];
if (!design) { console.error('usage: node .github/scripts/sync-design.mjs /path/to/design'); process.exit(1); }

// newBrush semantic tokens the site uses, resolved for the dark "newsign" theme
const NB = [
  ...['surface', 'surface-subtle', 'surface-raised', 'surface-overlay', 'surface-sunken',
    'text', 'text-muted', 'text-subtle', 'text-link', 'border', 'border-subtle', 'border-strong',
    'accent', 'accent-hover', 'accent-active', 'accent-subtle', 'accent-text', 'on-accent', 'focus-ring',
    'success', 'warning', 'danger', 'info'].map((n) => `--nb-color-${n}`),
  ...['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl'].map((n) => `--nb-font-size-${n}`),
  ...['0-5', '1', '1-5', '2', '2-5', '3', '4', '5', '6', '8', '10', '12', '16', '20', '24', '32'].map((n) => `--nb-space-${n}`),
  ...['sm', 'md', 'lg', 'xl', '2xl', '3xl'].map((n) => `--nb-space-fluid-${n}`),
  ...['xs', 'sm', 'md', 'lg', 'xl', '2xl', 'full'].map((n) => `--nb-radius-${n}`),
  ...['1', '2', '3', '4', '5'].map((n) => `--nb-shadow-${n}`),
  '--nb-motion-duration-fast', '--nb-motion-duration-base', '--nb-motion-duration-slow', '--nb-motion-duration-slower',
  '--nb-motion-easing-standard', '--nb-motion-easing-emphasized',
  '--nb-control-height-sm', '--nb-control-height-md', '--nb-control-height-lg',
];

// Font weights the site loads. The design system ships Inter 400-700 and Space Grotesk 500-700;
// the site uses fewer files to stay fast on phones. Text asked for a missing weight uses the
// nearest one the browser has (500 -> 400, 700 body text -> 600), never a faked bold.
const WEIGHTS = { inter: [400, 600], 'space-grotesk': [600, 700] };

// 1. fonts
for (const family of ['inter', 'space-grotesk']) {
  const from = join(design, 'assets/fonts', family), to = join(root, 'assets/fonts', family);
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(to)) if (/\.woff2$/.test(f)) unlinkSync(join(to, f));
  for (const f of readdirSync(from)) {
    const w = /-(\d00)-normal\.woff2$/.exec(f);
    if (f === 'OFL.txt' || (w && WEIGHTS[family].includes(+w[1]))) copyFileSync(join(from, f), join(to, f));
  }
}

// 2. brand layer from newsign.css: @font-face rules and the --ns-* tokens (the source of truth)
const brand = readFileSync(join(design, 'assets/brand/newsign.css'), 'utf8');
const fontFaces = (brand.match(/@font-face\s*{[^}]*}/g) || [])
  .filter((r) => { const fam = /font-family:\s*"([^"]+)"/.exec(r)[1].toLowerCase().replace(/\s+/g, '-'); return WEIGHTS[fam].includes(+/font-weight:\s*(\d+)/.exec(r)[1]); })
  .map((r) => r.replace(/url\("\.\.\/fonts\//g, 'url("/assets/fonts/'));
const rootBlock = /:root\s*{([\s\S]*?)\n}/.exec(brand)[1];
const darkBlock = /\[data-nb-theme="newsign"\]\s*{([\s\S]*?)\n}/.exec(brand)[1];
const tokenLines = (block) => block.split('\n').map((l) => l.trim()).filter((l) => /^--[\w-]+\s*:/.test(l));

// 3. newBrush values, as the design system renders them
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'))); }
const css = ['assets/newbrush/newbrush.min.css', 'assets/brand/theme-dark.css', 'assets/brand/newsign.css'].map((p) => pathToFileURL(join(design, p)).href);
const browser = await chromium.launch();
const page = await browser.newPage();
// a real file next to nothing else: file:// stylesheets only load into a file:// page
const probeFile = join(mkdtempSync(join(tmpdir(), 'ns-sync-')), 'probe.html');
writeFileSync(probeFile, `<!doctype html><html data-nb-theme="newsign"><head>${css.map((h) => `<link rel="stylesheet" href="${h}">`).join('')}</head><body></body></html>`);
await page.goto(pathToFileURL(probeFile).href, { waitUntil: 'load' });
const resolved = await page.evaluate((names) => {
  const cs = getComputedStyle(document.documentElement);
  // colours come back in whatever form the token uses (often oklch); resolve them through a probe
  const probe = document.createElement('div'); document.body.append(probe);
  return names.map((n) => {
    let v = cs.getPropertyValue(n).trim();
    if (n.startsWith('--nb-color-') && v) { probe.style.color = `var(${n})`; v = getComputedStyle(probe).color; }
    return [n, v];
  });
}, NB);
await browser.close();
const missing = resolved.filter(([, v]) => !v).map(([n]) => n);
if (missing.length) { console.error('Not found in the design system:', missing.join(', ')); process.exit(1); }

let commit = 'unknown';
try { commit = execFileSync('git', ['-C', design, 'rev-parse', '--short', 'HEAD']).toString().trim(); } catch { /* not a git checkout */ }

const out = `/* Newsign Labs design system: fonts and tokens for this site (dark "newsign" theme).
   GENERATED by .github/scripts/sync-design.mjs from github.com/newsignlabs/design @ ${commit}.
   Do not edit by hand: change the design system, then run the script again.
   --ns-*  brand tokens (assets/brand/newsign.css)
   --nb-*  newBrush tokens as the design system resolves them for data-nb-theme="newsign" */

${fontFaces.join('\n')}

:root {
  ${tokenLines(rootBlock).join('\n  ')}

  /* dark "newsign" theme */
  ${tokenLines(darkBlock).join('\n  ')}

  /* newBrush, resolved */
  ${resolved.map(([n, v]) => `${n}: ${v};`).join('\n  ')}
}
`;
const BEGIN = '/* ===== GENERATED by .github/scripts/sync-design.mjs: do not edit by hand ===== */';
const END = '/* ===== END GENERATED ===== */';
const target = join(root, 'assets/brand.css');
const current = readFileSync(target, 'utf8');
const a = current.indexOf(BEGIN), b = current.indexOf(END);
if (a < 0 || b < a) { console.error('assets/brand.css is missing the GENERATED markers'); process.exit(1); }
writeFileSync(target, current.slice(0, a) + BEGIN + '\n' + out + END + current.slice(b + END.length));
console.log(`assets/brand.css (generated block) and assets/fonts/ written from design @ ${commit} (${resolved.length} newBrush tokens)`);
