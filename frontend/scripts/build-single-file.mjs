// Builds the whole app as ONE HTML file: scripts, styles and fonts are inside it, so it can be
// published on GitHub Pages or opened in a browser with no other files beside it.
//
// Usage (from the frontend folder):
//   npm run build:single   Writes ../docs/index.html, the file GitHub Pages publishes.
//   npm run build:test     Writes the TEST file: demo data, a role launcher with no login, and the API
//                          on this computer. It is written OUTSIDE the project folder on purpose, so the
//                          demo accounts never go into the GitHub copy. The publish build has no demo accounts.
//
// The API address defaults to the Render address in DEPLOY.md. To use another one:
//   PAPILLON_API_BASE=https://your-api.example.com/api npm run build:single
//
// The API address is also written on one line near the top of the file, so it can be changed
// later by editing that file. The API must run on https when the file is published on GitHub Pages.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const testBuild = process.argv.includes('--test');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.output', 'public');
const target = testBuild
  ? join(root, '..', '..', 'papillon-xule-test', 'papillon-xule-test.html')
  : join(root, '..', 'docs', 'index.html');
// The live API. Another address can be set with PAPILLON_API_BASE.
const defaultApi = testBuild ? 'http://localhost:3000/api' : 'https://papillon-api-ed77.onrender.com/api';
const apiBase = (process.env.PAPILLON_API_BASE || defaultApi).trim().replace(/\/+$/, '');
const warnings = [];

execSync('npx nuxt generate', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, PAPILLON_SINGLE_FILE: '1', PAPILLON_DEMO: testBuild ? '1' : '0' },
});

const MIME = {
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

// Finds a built file from a URL in the page (/_nuxt/x.js) or from a relative URL in a stylesheet.
function fileFor(url, baseDir) {
  const clean = url.split(/[?#]/)[0];
  const path = clean.startsWith('/') ? join(outDir, clean) : join(baseDir, clean);
  return existsSync(path) && statSync(path).isFile() ? path : null;
}

function dataUri(path) {
  const type = MIME[extname(path)] ?? 'application/octet-stream';
  return `data:${type};base64,${readFileSync(path).toString('base64')}`;
}

// The icon font ships in four formats (about 6 MB together). Every current browser reads the WOFF2 one,
// so the other formats are dropped from the font list before the font is embedded.
function keepWoff2(css) {
  return css.replace(/src:([^;}]+)([;}])/g, (match, list, end) => {
    if (!/\.woff2/.test(list)) return match;
    const kept = (list.match(/url\([^)]*\)(?:\s*format\([^)]*\))?/g) || []).filter((entry) => /\.woff2/.test(entry));
    return kept.length ? `src:${kept.join(',')}${end}` : match;
  });
}

function inlineCssUrls(css, baseDir) {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, _quote, url) => {
    if (/^(data:|https?:|#)/.test(url)) return match;
    const file = fileFor(url, baseDir);
    if (!file) {
      warnings.push(`font or image not found, left as a link: ${url}`);
      return match;
    }
    return `url("${dataUri(file)}")`;
  });
}

const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];

if (!existsSync(join(outDir, 'index.html'))) {
  throw new Error(`No index.html in ${outDir}. The build did not finish.`);
}

let html = readFileSync(join(outDir, 'index.html'), 'utf8');

// Preloads and prefetches point at separate files that are no longer there once everything is inline.
html = html.replace(/<link\b[^>]*\brel="(?:modulepreload|preload|prefetch)"[^>]*>/g, '');

// Stylesheets become <style> blocks.
html = html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, (tag) => {
  const href = attr(tag, 'href');
  const file = href && fileFor(href, outDir);
  if (!file) {
    warnings.push(`stylesheet not found: ${href}`);
    return tag;
  }
  return `<style>${inlineCssUrls(keepWoff2(readFileSync(file, 'utf8')), dirname(file))}</style>`;
});

// Scripts become inline scripts. Module scripts stay modules, so they still run after the page is parsed.
html = html.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>\s*<\/script>/g, (tag, src) => {
  const file = fileFor(src, outDir);
  if (!file) {
    warnings.push(`script not found: ${src}`);
    return tag;
  }
  const code = readFileSync(file, 'utf8').replace(/<\/script/gi, '<\\/script');
  const type = /\btype="module"/.test(tag) ? ' type="module"' : '';
  return `<script${type}>${code}</script>`;
});

// Icons (and anything else linked from the root) are embedded as well.
html = html.replace(/<link\b[^>]*\bhref="(\/[^"]+)"[^>]*>/g, (tag, href) => {
  const file = fileFor(href, outDir);
  return file ? tag.replace(`href="${href}"`, `href="${dataUri(file)}"`) : tag;
});

// The API address, on its own line so it is easy to change in the published file.
const configScript = [
  '<script>',
  '  // Where the API is. Change this one line to point the app at your API.',
  '  // It must start with https:// when the file is published on GitHub Pages.',
  `  window.PAPILLON_API_BASE = ${JSON.stringify(apiBase)};`,
  '</script>',
].join('\n');
if (/<head>/i.test(html)) {
  html = html.replace(/<head>/i, `<head>\n${configScript}`);
} else {
  warnings.push('no <head> in the page; the API address line was not added');
}

const leftover = html.match(/(?:src|href)="\/_nuxt\/[^"]*"/g);
if (leftover) warnings.push(`links still point outside the file: ${leftover.join(', ')}`);

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, html);

const mb = (statSync(target).size / 1024 / 1024).toFixed(2);
console.log(`\nWrote ${target} (${mb} MB)`);
console.log(`API address in the file: ${apiBase}`);
for (const w of warnings) console.log(`Warning: ${w}`);
