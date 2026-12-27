#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MinecraftItemHtmlRenderer } from './src/renderer-core.mjs';

function usage() {
  console.log(`Minecraft item model -> standalone HTML

Usage:
  node render-item.mjs --pack <resource-pack-root> --item <namespace:item> --out <item.html>
  node render-item.mjs --pack <resource-pack-root> --model <namespace:model/path> --out <item.html>

Options:
  --property <name=value>   Supply an item-model dispatch property (repeatable)
  --help                    Show this help

Examples:
  node render-item.mjs --pack ./resourcepack --item minecraft:diamond_sword --out sword.html
  node render-item.mjs --pack ./resourcepack --model minecraft:item/diamond_sword --out sword.html
`);
}

const args = process.argv.slice(2);
const opts = { properties:{} };
for (let i=0;i<args.length;i++) {
  const a = args[i];
  if (a === '--help' || a === '-h') { usage(); process.exit(0); }
  if (a === '--pack') opts.pack = args[++i];
  else if (a === '--item') opts.item = args[++i];
  else if (a === '--model') opts.model = args[++i];
  else if (a === '--out') opts.out = args[++i];
  else if (a === '--property') {
    const pair = args[++i] || '';
    const eq = pair.indexOf('=');
    if (eq < 1) throw new Error(`Expected --property name=value, got: ${pair}`);
    const key = pair.slice(0,eq), raw = pair.slice(eq+1);
    let value = raw;
    if (raw === 'true') value = true;
    else if (raw === 'false') value = false;
    else if (raw.trim() !== '' && Number.isFinite(Number(raw))) value = Number(raw);
    opts.properties[key] = value;
  } else throw new Error(`Unknown argument: ${a}`);
}
if (!opts.pack || (!opts.item && !opts.model) || !opts.out) { usage(); process.exit(2); }

const root = path.resolve(opts.pack);
const files = new Map();
async function walk(dir) {
  for (const ent of await fs.readdir(dir, {withFileTypes:true})) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) await walk(full);
    else {
      const rel = path.relative(root, full).split(path.sep).join('/');
      if (rel.endsWith('.json') || rel.endsWith('.mcmeta')) files.set(rel, await fs.readFile(full, 'utf8'));
      else if (rel.endsWith('.png')) {
        const b = await fs.readFile(full);
        files.set(rel, { base64:b.toString('base64'), width:b.readUInt32BE(16), height:b.readUInt32BE(20) });
      }
    }
  }
}
await walk(root);
const renderer = new MinecraftItemHtmlRenderer(files, {properties:opts.properties});
const html = renderer.render({item:opts.item, model:opts.model});
await fs.mkdir(path.dirname(path.resolve(opts.out)), {recursive:true});
await fs.writeFile(opts.out, html, 'utf8');
console.log(`Wrote ${path.resolve(opts.out)} (${Buffer.byteLength(html)} bytes)`);
if (renderer.warnings.length) {
  console.warn('\nRenderer notes:');
  renderer.warnings.forEach(w => console.warn(` - ${w}`));
}
