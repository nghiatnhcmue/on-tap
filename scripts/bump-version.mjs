#!/usr/bin/env node
/**
 * scripts/bump-version.mjs — Đồng bộ phiên bản cache-busting cho toàn dự án.
 *
 *   node scripts/bump-version.mjs              # đồng bộ mọi ?v= theo BUILD hiện tại trong js/version.js
 *   node scripts/bump-version.mjs 20261201_312 # đặt BUILD mới rồi đồng bộ
 *   node scripts/bump-version.mjs --check      # chỉ kiểm tra; exit 1 nếu còn chỗ lệch
 *
 * Phạm vi: index.html, js/**\/*.js (gồm hằng inline CURRENT_BUILD trong index.html).
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION_FILE = join(ROOT, 'js', 'version.js');
const BUILD_RE = /^\d{8}_\d+$/;
const V_RE = /\?v=(\d{8}_\d+)/g;
const INLINE_RE = /(var CURRENT_BUILD = ')(\d{8}_\d+)(')/g;
const CONST_RE = /(export const BUILD = ')(\d{8}_\d+)(')/;

function listJs(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listJs(p));
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const newBuild = args.find(a => !a.startsWith('--'));

let versionSrc = readFileSync(VERSION_FILE, 'utf8');
const current = (versionSrc.match(CONST_RE) || [])[2];
if (!current) {
  console.error('Không tìm thấy `export const BUILD` trong js/version.js');
  process.exit(1);
}
if (newBuild && !BUILD_RE.test(newBuild)) {
  console.error(`Phiên bản không hợp lệ: ${newBuild} (định dạng YYYYMMDD_NNN)`);
  process.exit(1);
}
const target = newBuild || current;

if (!checkOnly && target !== current) {
  versionSrc = versionSrc.replace(CONST_RE, `$1${target}$3`);
  writeFileSync(VERSION_FILE, versionSrc);
}

const files = [join(ROOT, 'index.html'), ...listJs(join(ROOT, 'js'))];
const mismatches = [];
let changedFiles = 0;

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  src.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(V_RE)) if (m[1] !== target) mismatches.push(`${rel}:${i + 1}  ?v=${m[1]}`);
    for (const m of line.matchAll(INLINE_RE)) if (m[2] !== target) mismatches.push(`${rel}:${i + 1}  CURRENT_BUILD=${m[2]}`);
  });
  if (checkOnly) continue;
  const next = src.replace(V_RE, `?v=${target}`).replace(INLINE_RE, `$1${target}$3`);
  if (next !== src) {
    writeFileSync(file, next);
    changedFiles++;
  }
}

if (checkOnly) {
  if (mismatches.length) {
    console.error(`❌ ${mismatches.length} chỗ lệch phiên bản (mong đợi ${target}):`);
    mismatches.forEach(m => console.error('  ' + m));
    process.exit(1);
  }
  console.log(`✅ Mọi ?v= đều khớp BUILD ${target}`);
} else {
  console.log(`✅ BUILD = ${target}; đã cập nhật ${changedFiles} file (${mismatches.length} chỗ được đồng bộ).`);
}
