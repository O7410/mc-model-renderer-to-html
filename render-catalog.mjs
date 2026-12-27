#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { MinecraftItemHtmlRenderer } from './src/renderer-core.mjs';

function usage() {
  console.log(`Minecraft item catalog -> standalone HTML

Usage:
  node render-catalog.mjs --pack <resource-pack-root> --out <catalog.html>

The pack root must include assets/<namespace>/items, models, textures, and lang/en_us.json.
`);
}

const args = process.argv.slice(2);
const opts = {};
for (let i=0;i<args.length;i++) {
  if (args[i] === '--help' || args[i] === '-h') { usage(); process.exit(0); }
  if (args[i] === '--pack') opts.pack = args[++i];
  else if (args[i] === '--out') opts.out = args[++i];
  else throw new Error(`Unknown argument: ${args[i]}`);
}
if (!opts.pack || !opts.out) { usage(); process.exit(2); }

const root = path.resolve(opts.pack);
const files = new Map();
async function walk(dir) {
  for (const entry of await fs.readdir(dir, {withFileTypes:true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full);
      continue;
    }

    const rel = path.relative(root, full).split(path.sep).join('/');
    if (rel.endsWith('.json') || rel.endsWith('.mcmeta')) files.set(rel, await fs.readFile(full, 'utf8'));
    else if (rel.endsWith('.png')) {
      const bytes = await fs.readFile(full);
      files.set(rel, {
        base64:bytes.toString('base64'),
        width:bytes.readUInt32BE(16),
        height:bytes.readUInt32BE(20)
      });
    }
  }
}
await walk(root);

const itemFiles = [...files.keys()]
  .filter(file => /^assets\/[^/]+\/items\/.+\.json$/.test(file))
  .sort();
const languageFile = files.get('assets/minecraft/lang/en_us.json');
const translations = languageFile ? JSON.parse(languageFile) : {};
const items = itemFiles.map(file => {
  const [, namespace, itemPath] = file.match(/^assets\/([^/]+)\/items\/(.+)\.json$/);
  const id = `${namespace}:${itemPath}`;
  const translationPath = itemPath.replaceAll('/', '.');
  const key = `item.${namespace}.${translationPath}`;
  const blockKey = `block.${namespace}.${translationPath}`;
  const fallback = translationPath.split('.').at(-1).replaceAll('_', ' ');
  return {id, name:translations[key] || translations[blockKey] || fallback};
});

const renderer = new MinecraftItemHtmlRenderer(files);
const html = renderer.renderCatalog(items);
await fs.mkdir(path.dirname(path.resolve(opts.out)), {recursive:true});
await fs.writeFile(opts.out, html, 'utf8');
console.log(`Wrote ${path.resolve(opts.out)} with ${items.length} items (${Buffer.byteLength(html)} bytes)`);
if (renderer.warnings.length) {
  const warningCounts = new Map();
  for (const warning of renderer.warnings) warningCounts.set(warning, (warningCounts.get(warning) || 0) + 1);
  const uniqueWarnings = [...warningCounts];
  console.warn(`\nRenderer notes: ${renderer.warnings.length} occurrences across ${uniqueWarnings.length} distinct notes.`);
  for (const [warning, count] of uniqueWarnings.slice(0, 12)) {
    console.warn(` - ${warning}${count > 1 ? ` (${count} items)` : ''}`);
  }
  if (uniqueWarnings.length > 12) console.warn(` - ... ${uniqueWarnings.length - 12} more distinct notes.`);
}
