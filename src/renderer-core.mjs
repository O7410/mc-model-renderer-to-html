/*
 * Minecraft Java item model -> standalone HTML renderer.
 * Focus: resource-pack item definitions + raw block/item models, rendered as
 * CSS 3D planes with one embedded <img> per model face.
 * This is a lightweight renderer, not a byte-for-byte replacement for Minecraft's GPU renderer.
 */

const MISSING_SVG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16" fill="#ef00ef"/><path d="M0 0h8v8H0zm8 8h8v8H8z" fill="#222"/></svg>`
);
const PREFIX = 'minecraft:';
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0));
const arr3 = (v, d = [0, 0, 0]) => Array.isArray(v) ? [0,1,2].map(i => Number(v[i] ?? d[i])) : [...d];
const fmt = n => Number(n.toFixed(4));
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normType = s => String(s || '').replace(/^minecraft:/, '');
const ITEM_MODEL_CENTER = [64,-64,64];

function transformVector(matrix, vector) {
  return [
    matrix[0]*vector[0] + matrix[1]*vector[1] + matrix[2]*vector[2],
    matrix[3]*vector[0] + matrix[4]*vector[1] + matrix[5]*vector[2],
    matrix[6]*vector[0] + matrix[7]*vector[1] + matrix[8]*vector[2]
  ];
}

function namespacePath(id, folder) {
  if (typeof id !== 'string') throw new Error(`Expected resource location string; got ${JSON.stringify(id)}`);
  let ns = 'minecraft', path = id;
  const colon = id.indexOf(':');
  if (colon >= 0) { ns = id.slice(0, colon) || 'minecraft'; path = id.slice(colon + 1); }
  path = path.replace(/^\/+/, '').replace(/\.json$/i, '');
  return `assets/${ns}/${folder}/${path}.json`;
}

function mergeModels(parent, child) {
  const out = { ...(parent || {}), ...(child || {}) };
  out.textures = { ...(parent?.textures || {}), ...(child?.textures || {}) };
  out.display = { ...(parent?.display || {}), ...(child?.display || {}) };
  // A child replaces the parent's element list only when the field is supplied.
  if (Object.prototype.hasOwnProperty.call(child || {}, 'elements')) out.elements = child.elements;
  else out.elements = parent?.elements;
  if (child?.gui_light == null) out.gui_light = parent?.gui_light;
  return out;
}

function quaternionLinear(value) {
  const [x, y, z, w] = Array.isArray(value) ? value.map(Number) : [0,0,0,1];
  return [
    1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w),
    2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w),
    2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)
  ];
}

function nodeTransformMatrixCss(linear, translation) {
  const cssMatrix = Array(16).fill(0);
  for (let column=0; column<3; column++) {
    for (let row=0; row<3; row++) {
      cssMatrix[column*4+row] = linear[row*3+column];
    }
  }
  cssMatrix[12] = translation[0];
  cssMatrix[13] = translation[1];
  cssMatrix[14] = translation[2];
  cssMatrix[15] = 1;
  return `matrix3d(${cssMatrix.map(fmt).join(',')})`;
}

function nodeTransformCss(t) {
  if (!t) return '';
  const linear = nodeTransformLinear(t);
  let translation;
  if (Array.isArray(t) && t.length === 16 && t.every(Number.isFinite)) {
    translation = [t[12]*128,-t[13]*128,t[14]*128];
  } else {
    const tr = arr3(t.translation, [0,0,0]);
    translation = [tr[0]*128,-tr[1]*128,tr[2]*128];
  }
  const transformedCenter = transformVector(linear,ITEM_MODEL_CENTER);
  const centeredTranslation = translation.map((value,index) => value + transformedCenter[index] - ITEM_MODEL_CENTER[index]);
  return nodeTransformMatrixCss(linear,centeredTranslation);
}

const IDENTITY_3 = [1,0,0,0,1,0,0,0,1];

function multiply3(a, b) {
  return Array.from({length:9}, (_, index) => {
    const row = Math.floor(index / 3), col = index % 3;
    return a[row*3] * b[col] + a[row*3+1] * b[3+col] + a[row*3+2] * b[6+col];
  });
}

function scale3(v) {
  return [v[0],0,0,0,v[1],0,0,0,v[2]];
}

function rotate3(axis, angle) {
  const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180);
  if (axis === 'x') return [1,0,0,0,c,-s,0,s,c];
  if (axis === 'y') return [c,0,s,0,1,0,-s,0,c];
  return [c,-s,0,s,c,0,0,0,1];
}

function itemTransformLinear(rotation, scale) {
  return multiply3(
    multiply3(rotate3('x', -rotation[0]), rotate3('y', rotation[1])),
    multiply3(rotate3('z', -rotation[2]), scale3(scale))
  );
}

function nodeTransformLinear(t) {
  if (!t) return [...IDENTITY_3];
  if (Array.isArray(t) && t.length === 16 && t.every(Number.isFinite)) {
    const signs = [1,-1,1,1];
    const get = (row, col) => t[col*4+row] * signs[row] * signs[col];
    return [get(0,0),get(0,1),get(0,2),get(1,0),get(1,1),get(1,2),get(2,0),get(2,1),get(2,2)];
  }
  const scale = arr3(t.scale, [1,1,1]);
  if (t.left_rotation || t.right_rotation) {
    const linear = multiply3(
      multiply3(quaternionLinear(t.left_rotation), scale3(scale)),
      quaternionLinear(t.right_rotation)
    );
    const signs = [1,-1,1];
    return linear.map((value,index) => value * signs[Math.floor(index/3)] * signs[index%3]);
  }
  const rotation = arr3(t.rotation, [0,0,0]);
  return itemTransformLinear(rotation, scale);
}

function elementTransformLinear(rotation) {
  if (!rotation) return [...IDENTITY_3];
  const angle = Number(rotation.angle || 0);
  const axis = rotation.axis || 'y';
  const cssAngle = axis === 'x' || axis === 'z' ? -angle : angle;
  const scale = rotation.rescale && Math.abs(Math.cos(angle*Math.PI/180)) > 0.001
    ? 1/Math.cos(angle*Math.PI/180)
    : 1;
  const rescale = axis === 'x' ? [1,scale,scale] : axis === 'y' ? [scale,1,scale] : [scale,scale,1];
  return multiply3(rotate3(axis, cssAngle), scale3(rescale));
}

function faceNormal(direction) {
  switch (direction) {
    case 'north': return [0,0,-1];
    case 'south': return [0,0,1];
    case 'east': return [1,0,0];
    case 'west': return [-1,0,0];
    case 'up': return [0,-1,0];
    case 'down': return [0,1,0];
    default: return [0,0,0];
  }
}

function facesCamera(direction, transform, normalSign = 1) {
  const [a,b,c,d,e,f,g,h,i] = transform;
  const determinant = a*(e*i-f*h) - b*(d*i-f*g) + c*(d*h-e*g);
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-10) return true;
  const [nx,ny,nz] = faceNormal(direction).map(value => value * normalSign);
  const transformedZ = ((b*f-c*e)*nx + (c*d-a*f)*ny + (a*e-b*d)*nz) / determinant;
  return !Number.isFinite(transformedZ) || transformedZ > 1e-8;
}

function textureSprite(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.sprite === 'string') return value.sprite;
  return null;
}

function faceShade(direction, guiLight) {
  if (guiLight === 'front') return 1;
  return ({down:0.50, up:1.00, north:0.80, south:0.80, east:0.60, west:0.60})[direction] ?? 1;
}

function faceGeometry(direction, from, to) {
  const mid = (a,b) => (a+b)/2;
  const min = from.map((value,index) => Math.min(value,to[index]));
  const max = from.map((value,index) => Math.max(value,to[index]));
  const sx = max[0]-min[0], sy = max[1]-min[1], sz = max[2]-min[2];
  switch (direction) {
    case 'north': return {w:sx,h:sy,c:[mid(min[0],max[0]),mid(min[1],max[1]),min[2]], rot:'rotateY(180deg)'};
    case 'south': return {w:sx,h:sy,c:[mid(min[0],max[0]),mid(min[1],max[1]),max[2]], rot:''};
    case 'east':  return {w:sz,h:sy,c:[max[0],mid(min[1],max[1]),mid(min[2],max[2])], rot:'rotateY(90deg)'};
    case 'west':  return {w:sz,h:sy,c:[min[0],mid(min[1],max[1]),mid(min[2],max[2])], rot:'rotateY(-90deg)'};
    // Minecraft model coordinates are Y-up: UP is at maxY and DOWN at minY.
    // The Y sign is converted to CSS screen coordinates when the face is emitted.
    case 'up':    return {w:sx,h:sz,c:[mid(min[0],max[0]),max[1],mid(min[2],max[2])], rot:'rotateX(90deg)'};
    case 'down':  return {w:sx,h:sz,c:[mid(min[0],max[0]),min[1],mid(min[2],max[2])], rot:'rotateX(-90deg)'};
    default: return null;
  }
}

function defaultUv(direction, from, to) {
  switch (direction) {
    case 'north': return [16-to[0], 16-to[1], 16-from[0], 16-from[1]];
    case 'south': return [from[0], 16-to[1], to[0], 16-from[1]];
    case 'east':  return [16-to[2], 16-to[1], 16-from[2], 16-from[1]];
    case 'west':  return [from[2], 16-to[1], to[2], 16-from[1]];
    case 'up':    return [from[0], from[2], to[0], to[2]];
    case 'down':  return [from[0], 16-to[2], to[0], 16-from[2]];
    default: return [0,0,16,16];
  }
}

function generatedDisplay(model) {
  const gui = model.display?.gui;
  if (gui) return gui;
  // Vanilla's generated/builtin parent is a flat sprite, unlike block-style models.
  if (model.__generated) return { rotation:[0,0,0], translation:[0,0,0], scale:[1,1,1] };
  // Fallback equivalent to the familiar inventory block GUI transform.
  return { rotation:[30,225,0], translation:[0,0,0], scale:[0.625,0.625,0.625] };
}

function modelIdFromPath(path) {
  const m = path.match(/^assets\/([^/]+)\/models\/(.+)\.json$/);
  return m ? `${m[1]}:${m[2]}` : path;
}

export class MinecraftItemHtmlRenderer {
  constructor(files, options = {}) {
    this.files = files instanceof Map ? files : new Map(Object.entries(files || {}));
    this.options = options;
    this.properties = options.properties || {};
    if (!Object.hasOwn(this.properties, 'minecraft:display_context') && !Object.hasOwn(this.properties, 'display_context')) {
      this.properties = {...this.properties, 'minecraft:display_context':'gui'};
    }
    this.warnings = [];
    this.animationRules = new Map();
    this.textureCache = new Map();
    this.modelCache = new Map();
    this.resolving = new Set();
  }

  readJson(path) {
    const value = this.files.get(path);
    if (value == null) throw new Error(`Missing JSON file: ${path}`);
    try { return typeof value === 'string' ? JSON.parse(value) : value; }
    catch (e) { throw new Error(`Invalid JSON in ${path}: ${e.message}`); }
  }

  loadRawModel(id) {
    if (this.modelCache.has(id)) return structuredClone(this.modelCache.get(id));
    if (this.resolving.has(id)) throw new Error(`Cyclic model parent chain: ${[...this.resolving, id].join(' -> ')}`);
    this.resolving.add(id);
    let path = namespacePath(id, 'models');
    let child = this.readJson(path);
    let parent = null;
    let generated = false;
    if (child.parent) {
      if (child.parent === 'builtin/generated' || child.parent === 'minecraft:builtin/generated' || child.parent === 'builtin/entity' || child.parent === 'minecraft:builtin/entity') {
        generated = child.parent.includes('generated');
      } else {
        parent = this.loadRawModel(child.parent);
        generated = !!parent.__generated;
      }
    }
    let merged = mergeModels(parent, child);
    merged.__generated = generated;
    merged.__sourceId = id;
    this.resolving.delete(id);
    this.modelCache.set(id, structuredClone(merged));
    return merged;
  }

  loadItemDefinition(id) {
    return this.readJson(namespacePath(id, 'items'));
  }

  getProperty(name) {
    if (Object.prototype.hasOwnProperty.call(this.properties, name)) return this.properties[name];
    const short = String(name).replace(/^minecraft:/, '');
    if (Object.prototype.hasOwnProperty.call(this.properties, short)) return this.properties[short];
    return undefined;
  }

  resolveItemNode(node, path = 'item.model', depth = 0) {
    if (depth > 40) throw new Error('Item model definition nesting exceeds 40 levels');
    if (!node || typeof node !== 'object') throw new Error(`Invalid item model node at ${path}`);
    const type = normType(node.type);
    switch (type) {
      case 'model':
        return [{ modelId: node.model, definitionTransform: node.transformation, tints: node.tints || [] }];
      case 'composite': {
        return (node.models || []).flatMap((n, i) => this.resolveItemNode(n, `${path}.models[${i}]`, depth+1));
      }
      case 'condition': {
        const key = String(node.property || '');
        const val = this.getProperty(key);
        if (val === undefined) this.warnings.push(`Condition property "${key}" was not supplied; rendered the false branch.`);
        const yes = val === true || val === 'true' || val === 1 || val === '1';
        return this.resolveItemNode(yes ? node.on_true : node.on_false, `${path}.${yes?'on_true':'on_false'}`, depth+1);
      }
      case 'select': {
        const key = String(node.property || '');
        const val = this.getProperty(key);
        let found;
        for (const c of node.cases || []) {
          const values = Array.isArray(c.when) ? c.when : [c.when];
          if (val !== undefined && values.some(v => String(v) === String(val))) { found = c.model; break; }
        }
        if (!found) found = node.fallback || (node.cases || [])[0]?.model;
        if (!found) throw new Error(`No matching case or fallback for select property "${key}"`);
        if (val === undefined && key !== 'minecraft:display_context' && key !== 'display_context') {
          this.warnings.push(`Select property "${key}" was not supplied; using its fallback/first case.`);
        }
        return this.resolveItemNode(found, `${path}.selected`, depth+1);
      }
      case 'range_dispatch': {
        const key = String(node.property || '');
        const val = Number(this.getProperty(key));
        const entries = [...(node.entries || [])].sort((a,b) => Number(a.threshold)-Number(b.threshold));
        let chosen = node.fallback;
        if (Number.isFinite(val)) {
          for (const e of entries) if (Number(e.threshold) <= val) chosen = e.model;
        } else {
          chosen = chosen || entries[0]?.model;
          this.warnings.push(`Range property "${key}" was not supplied; using its fallback/lowest entry.`);
        }
        if (!chosen) throw new Error(`No matching range entry or fallback for property "${key}"`);
        return this.resolveItemNode(chosen, `${path}.selected`, depth+1);
      }
      case 'special': {
        this.warnings.push(`Special model type "${node.model?.type || 'unknown'}" needs Minecraft runtime state; drawing its base model only.`);
        return node.base ? [{ modelId: node.base, definitionTransform: node.transformation, tints: [] }] : [];
      }
      case 'empty': return [];
      case 'bundle/selected_item':
      case 'bundle/contents':
      case 'block_state':
      case 'unknown':
        this.warnings.push(`Unsupported item model node type "${type}" at ${path}; no geometry rendered.`);
        return [];
      default:
        this.warnings.push(`Unrecognized item model type "${type || '(missing)'}" at ${path}; no geometry rendered.`);
        return [];
    }
  }

  findTexture(spriteId) {
    if (!spriteId) return { src:MISSING_SVG, width:16, height:16, key:'missing' };
    let id = spriteId;
    if (id.startsWith('#')) throw new Error(`Unresolved texture variable ${id}`);
    if (this.textureCache.has(id)) return this.textureCache.get(id);
    const p = id.indexOf(':');
    const ns = p >= 0 ? id.slice(0,p) : 'minecraft';
    const path = p >= 0 ? id.slice(p+1) : id;
    const filePath = `assets/${ns}/textures/${path}.png`;
    const raw = this.files.get(filePath);
    if (raw == null) {
      this.warnings.push(`Missing texture ${filePath}; using checkerboard.`);
      const found = { src:MISSING_SVG, width:16, height:16, key:id };
      this.textureCache.set(id, found);
      return found;
    }
    const dataUri = typeof raw === 'string' && raw.startsWith('data:') ? raw : null;
    let width = 16, height = 16, src = dataUri || raw;
    if (!dataUri && typeof raw === 'string') {
      // File values may be a data URI or base64 payload.
      src = raw.startsWith('base64:') ? `data:image/png;base64,${raw.slice(7)}` : `data:image/png;base64,${raw}`;
    }
    if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
      const b = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      if (b.length >= 24) {
        width = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(16);
        height = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(20);
      }
      let binary = '';
      for (let i=0;i<b.length;i+=0x8000) binary += String.fromCharCode(...b.subarray(i, i+0x8000));
      src = `data:image/png;base64,${btoa(binary)}`;
    } else if (!dataUri && typeof raw === 'object' && raw.base64) {
      src = `data:image/png;base64,${raw.base64}`;
      width = raw.width || 16; height = raw.height || 16;
    }
    // Browser app passes metadata with data URI to avoid decoding PNG bytes here.
    const result = { src, width, height, key:id, animation:this.readTextureAnimation(filePath, width, height) };
    this.textureCache.set(id, result);
    return result;
  }

  readTextureAnimation(filePath, imageWidth, imageHeight) {
    const metadataPath = `${filePath}.mcmeta`;
    const raw = this.files.get(metadataPath);
    if (raw == null) return null;
    let metadata;
    try { metadata = typeof raw === 'string' ? JSON.parse(raw) : raw; }
    catch (error) {
      this.warnings.push(`Invalid texture metadata in ${metadataPath}: ${error.message}`);
      return null;
    }
    const animation = metadata?.animation;
    if (!animation) return null;
    const positiveInt = value => Number.isInteger(value) && value > 0;
    let frameWidth, frameHeight;
    if (positiveInt(animation.width)) {
      frameWidth = animation.width;
      frameHeight = positiveInt(animation.height) ? animation.height : imageHeight;
    } else if (positiveInt(animation.height)) {
      frameWidth = imageWidth;
      frameHeight = animation.height;
    } else {
      frameWidth = frameHeight = Math.min(imageWidth, imageHeight);
    }
    const columns = Math.floor(imageWidth / frameWidth);
    const rows = Math.floor(imageHeight / frameHeight);
    if (!columns || !rows || imageWidth % frameWidth || imageHeight % frameHeight) {
      this.warnings.push(`Invalid animation frame dimensions in ${metadataPath} for ${imageWidth}x${imageHeight} texture.`);
      return null;
    }
    const frameCount = columns * rows;
    const defaultTime = positiveInt(animation.frametime) ? animation.frametime : 1;
    const rawFrames = Array.isArray(animation.frames)
      ? animation.frames
      : Array.from({length:frameCount}, (_, index) => index);
    const frames = rawFrames.map(frame => typeof frame === 'number'
      ? {index:frame, time:defaultTime}
      : {index:frame?.index, time:positiveInt(frame?.time) ? frame.time : defaultTime})
      .filter(frame => Number.isInteger(frame.index) && frame.index >= 0 && frame.index < frameCount && positiveInt(frame.time));
    if (frames.length !== rawFrames.length) this.warnings.push(`Ignored invalid animation frame entries in ${metadataPath}.`);
    if (frames.length <= 1) return null;
    return {frameWidth, frameHeight, columns, rows, frames, interpolate:animation.interpolate === true};
  }

  animationFrameStyle(tex, frameIndex, {role = 'frame', opacity = 1} = {}) {
    if (!tex.animation) return '';
    const animation = tex.animation;
    const totalTicks = animation.frames.reduce((sum, frame) => sum + frame.time, 0);
    const duration = totalTicks * 50;
    const signature = JSON.stringify([animation.frames,animation.interpolate,frameIndex,role,opacity]);
    let hash = 2166136261;
    for (let i=0;i<signature.length;i++) hash = Math.imul(hash ^ signature.charCodeAt(i), 16777619);
    const name = `mc_opacity_${(hash>>>0).toString(36)}`;
    if (!this.animationRules.has(name)) {
      const starts = [0];
      for (const frame of animation.frames) starts.push(starts.at(-1)+frame.time);
      const pct = tick => fmt(tick/totalTicks*100);
      const point = (tick, value, timing) => `${pct(tick)}%{opacity:${fmt(value)};${timing ? `animation-timing-function:${timing};` : ''}}`;
      let points;
      if (!animation.interpolate) {
        points = [point(0,frameIndex === 0 ? opacity : 0,'steps(1,end)')];
        for (let i=1;i<animation.frames.length;i++) {
          points.push(point(starts[i],frameIndex === i ? opacity : 0,'steps(1,end)'));
        }
        points.push(point(totalTicks,frameIndex === 0 ? opacity : 0));
      } else if (role === 'loop-overlay') {
        const last = animation.frames.length-1;
        points = [
          point(0,0,'steps(1,end)'),
          point(starts[last],0,`steps(${animation.frames[last].time},end)`),
          point(totalTicks,opacity)
        ];
      } else if (frameIndex === 0) {
        points = [
          point(0,opacity,'steps(1,end)'),
          point(starts[1],0,'steps(1,end)'),
          point(totalTicks,0)
        ];
      } else {
        const next = starts[frameIndex+1];
        points = [point(0,0)];
        const previousStart = starts[frameIndex-1];
        const previousFrameSteps = `steps(${animation.frames[frameIndex-1].time},end)`;
        if (previousStart > 0) points.push(point(previousStart,0,previousFrameSteps));
        else points[0] = point(0,0,previousFrameSteps);
        points.push(point(starts[frameIndex],opacity,'steps(1,end)'));
        points.push(point(next,0));
        if (next < totalTicks) points.push(point(totalTicks,0));
      }
      this.animationRules.set(name, `@keyframes ${name}{${points.join('')}}`);
    }
    return `opacity:0;animation:${name} ${duration}ms linear infinite;`;
  }

  animationStylesheet() {
    return [...this.animationRules.values()].join('');
  }

  resolveTextureRef(ref, textures, seen = new Set()) {
    if (typeof ref !== 'string') return null;
    if (!ref.startsWith('#') && !Object.hasOwn(textures || {}, ref)) return ref;
    const key = ref.startsWith('#') ? ref.slice(1) : ref;
    if (seen.has(key)) { this.warnings.push(`Cyclic texture alias: ${[...seen,key].join(' -> ')}`); return null; }
    seen.add(key);
    const raw = textureSprite(textures?.[key]);
    if (!raw) { this.warnings.push(`Texture variable #${key} is undefined.`); return null; }
    return this.resolveTextureRef(raw, textures, seen);
  }

  textureFaceMarkup(face, dir, from, to, geo, textures, guiLight) {
    const spriteId = this.resolveTextureRef(face.texture, textures);
    const tex = this.findTexture(spriteId);
    const uv = Array.isArray(face.uv) && face.uv.length === 4 ? face.uv.map(Number) : defaultUv(dir, from, to);
    let [u1,v1,u2,v2] = uv;
    if (face.rotation) {
      // Minecraft's face rotation is clockwise; rotate the image inside a clipped plane.
      const r = ((Number(face.rotation) % 360) + 360) % 360;
      if (![0,90,180,270].includes(r)) this.warnings.push(`Non-right-angle UV rotation ${r}° is approximated.`);
    }
    const uSpan = Math.max(0.001, Math.abs(u2-u1));
    const vSpan = Math.max(0.001, Math.abs(v2-v1));
    const uvRotate = ((Number(face.rotation || 0) % 360) + 360) % 360;
    const swapsAxes = uvRotate === 90 || uvRotate === 270;
    // Model UVs address a logical 16x16 sprite regardless of PNG resolution.
    // Scale along the swapped axes before rotating so the selected crop fills the face.
    const frameW = 16 * (swapsAxes ? geo.h : geo.w) / uSpan;
    const frameH = 16 * (swapsAxes ? geo.w : geo.h) / vSpan;
    const uvOriginX = ((u1+u2)/2) * frameW * 8 / 16;
    const uvOriginY = ((v1+v2)/2) * frameH * 8 / 16;
    const baseLeft = geo.w*4 - uvOriginX;
    const baseTop = geo.h*4 - uvOriginY;
    const columns = tex.animation?.columns || 1, rows = tex.animation?.rows || 1;
    const frameCssWidth = frameW*8, frameCssHeight = frameH*8;
    const mirrorX = u2 < u1 ? ' scaleX(-1)' : '';
    const mirrorY = v2 < v1 ? ' scaleY(-1)' : '';
    const light = faceShade(dir, guiLight);
    const tint = Number.isInteger(face.tintindex) ? `data-tint-index="${face.tintindex}"` : '';
    const imageMarkup = (frame, sequenceIndex, {loopOverlay = false, hidden = false} = {}) => {
      const frameIndex = frame?.index ?? 0;
      const column = frameIndex%columns, row = Math.floor(frameIndex/columns);
      const left = baseLeft-column*frameCssWidth, top = baseTop-row*frameCssHeight;
      const frameOriginX = uvOriginX+column*frameCssWidth;
      const frameOriginY = uvOriginY+row*frameCssHeight;
      const animationStyle = tex.animation
        ? this.animationFrameStyle(tex,sequenceIndex,{role:loopOverlay?'loop-overlay':'frame'})
        : '';
      const classes = tex.animation ? 'face-texture face-texture-animation-frame' : 'face-texture';
      const aria = hidden ? ' aria-hidden="true"' : '';
      const alt = hidden ? '' : ` alt="${escapeHtml(dir)} face ${escapeHtml(spriteId || 'missing texture')}"`;
      const frameData = tex.animation ? ` data-animation-frame="${frameIndex}" data-animation-sequence="${sequenceIndex}"` : '';
      const style = `width:${fmt(frameCssWidth*columns)}px;height:${fmt(frameCssHeight*rows)}px;left:${fmt(left)}px;top:${fmt(top)}px;filter:brightness(${light});transform-origin:${fmt(frameOriginX)}px ${fmt(frameOriginY)}px;transform:rotate(${uvRotate}deg)${mirrorX}${mirrorY};${animationStyle}`;
      return `<img class="${classes}"${alt}${aria}${frameData} src="${tex.src}" style="${style}"/>`;
    };
    const textureImages = tex.animation
      ? tex.animation.frames.map((frame,index)=>imageMarkup(frame,index,{hidden:index>0})).join('')
        +(tex.animation.interpolate?imageMarkup(tex.animation.frames[0],0,{loopOverlay:true,hidden:true}):'')
      : imageMarkup(null,0);
    return `<div class="face-clip" data-face="${dir}" ${tint} style="left:${fmt(-geo.w*4)}px;top:${fmt(-geo.h*4)}px;width:${fmt(geo.w*8)}px;height:${fmt(geo.h*8)}px;transform:translate3d(${fmt((geo.c[0]-8)*8)}px,${fmt(-(geo.c[1]-8)*8)}px,${fmt((geo.c[2]-8)*8)}px) ${geo.rot};">
      ${textureImages}
    </div>`;
  }

  elementMarkup(element, textures, guiLight, modelLinear) {
    const from = arr3(element.from), to = arr3(element.to, [16,16,16]);
    const faces = element.faces || {};
    // Odd reflected bounds reverse FaceBakery's quad winding (e.g. inverted spawner/vault shells).
    const normalSign = Math.sign((to[0]-from[0])*(to[1]-from[1])*(to[2]-from[2])) || 1;
    const linear = multiply3(modelLinear, elementTransformLinear(element.rotation));
    let transform = '';
    if (element.rotation) {
      const r = element.rotation;
      const modelOrigin = arr3(r.origin, [8,8,8]);
      const origin = [(modelOrigin[0]-8)*8, -(modelOrigin[1]-8)*8, (modelOrigin[2]-8)*8];
      const angle = Number(r.angle || 0);
      const axis = r.axis || 'y';
      // S * R * S for the Minecraft-Y-up -> CSS-Y-down coordinate reflection.
      const axes = {x:`rotateX(${-angle}deg)`,y:`rotateY(${angle}deg)`,z:`rotateZ(${-angle}deg)`};
      const scale = r.rescale && Math.abs(Math.cos(angle*Math.PI/180)) > 0.001 ? 1/Math.cos(angle*Math.PI/180) : 1;
      let rescale = '';
      if (scale !== 1) {
        const sc = axis === 'x' ? [1,scale,scale] : axis === 'y' ? [scale,1,scale] : [scale,scale,1];
        rescale = ` scale3d(${sc.map(fmt).join(',')})`;
      }
      transform = `transform-origin:0 0 0;transform:translate3d(${origin[0]}px,${origin[1]}px,${origin[2]}px) ${axes[axis] || ''}${rescale} translate3d(${-origin[0]}px,${-origin[1]}px,${-origin[2]}px);`;
    }
    let out = `<div class="element" style="${transform}">`;
    for (const dir of ['down','up','north','south','west','east']) {
      const face = faces[dir];
      if (!face) continue;
      const geo = faceGeometry(dir, from, to);
      if (!geo || geo.w <= 0 || geo.h <= 0) continue;
      if (!facesCamera(dir, linear, normalSign)) continue;
      out += this.textureFaceMarkup(face, dir, from, to, geo, textures, guiLight);
    }
    out += '</div>';
    return out;
  }

  generatedMarkup(model, textures) {
    const keys = Object.keys(textures || {}).filter(k => /^layer\d+$/.test(k)).sort((a,b)=>Number(a.slice(5))-Number(b.slice(5)));
    if (!keys.length) {
      const ref = Object.keys(textures || {})[0];
      if (ref) keys.push(ref);
    }
    if (!keys.length) {
      this.warnings.push('Generated item has no layer0 texture.');
      return '';
    }
    let out = '<div class="generated-sprite">';
    keys.forEach((k, index) => {
      const id = this.resolveTextureRef(textureSprite(textures[k]), textures);
      const tex = this.findTexture(id);
      const z = index * 0.12;
      const columns = tex.animation?.columns || 1, rows = tex.animation?.rows || 1;
      const frameCssWidth = 80, frameCssHeight = 80;
      const imageStyle = (transform, frameIndex) => {
        const left = -(frameIndex%columns)*frameCssWidth;
        const top = -Math.floor(frameIndex/columns)*frameCssHeight;
        return `width:${80*columns}px;height:${80*rows}px;left:${left}px;top:${top}px;object-fit:${tex.animation?'fill':'contain'};transform:${transform};`;
      };
      const planeMarkup = (side, transform) => {
        const className = `generated-${side}`;
        if (!tex.animation) {
          return `<img class="${className}" alt="generated item ${side} layer ${index}" src="${tex.src}" style="${imageStyle(transform,0)}"/>`;
        }
        const frameMarkup = (frame, sequenceIndex, {loopOverlay = false, hidden = false} = {}) => {
          const aria = hidden ? ' aria-hidden="true"' : '';
          const alt = hidden ? '' : ` alt="generated item ${side} layer ${index}"`;
          const frameStyle = imageStyle(transform,frame.index)
            +this.animationFrameStyle(tex,sequenceIndex,{role:loopOverlay?'loop-overlay':'frame'});
          return `<img class="${className} generated-animation-frame"${alt}${aria} data-animation-frame="${frame.index}" data-animation-sequence="${sequenceIndex}" src="${tex.src}" style="${frameStyle}"/>`;
        };
        return tex.animation.frames.map((frame,sequenceIndex)=>frameMarkup(frame,sequenceIndex,{hidden:sequenceIndex>0})).join('')
          +(tex.animation.interpolate?frameMarkup(tex.animation.frames[0],0,{loopOverlay:true,hidden:true}):'');
      };
      out += planeMarkup('back',`translateZ(${-1-z}px) rotateY(180deg)`);
      out += planeMarkup('front',`translateZ(${1+z}px)`);
    });
    // A narrow sidewall gives generated models a physical edge without rasterizing the sprite.
    const firstId = this.resolveTextureRef(textureSprite(textures[keys[0]]), textures);
    const first = this.findTexture(firstId);
    const edgeColumns = first.animation?.columns || 1, edgeRows = first.animation?.rows || 1;
    const edgeMarkup = (frame,sequenceIndex,{loopOverlay=false}={}) => {
      const edgeLeft = -(frame.index%edgeColumns)*80, edgeTop = -Math.floor(frame.index/edgeColumns)*80;
      const animationStyle = first.animation
        ? this.animationFrameStyle(first,sequenceIndex,{role:loopOverlay?'loop-overlay':'frame',opacity:.22})
        : '';
      return `<div class="generated-edge" style="background-image:url('${first.src}');background-size:${edgeColumns*80}px ${edgeRows*80}px;background-position:${edgeLeft}px ${edgeTop}px;${animationStyle}"></div>`;
    };
    if (first.animation) {
      first.animation.frames.forEach((frame,sequenceIndex)=>{out += edgeMarkup(frame,sequenceIndex);});
      if (first.animation.interpolate) out += edgeMarkup(first.animation.frames[0],0,{loopOverlay:true});
    } else {
      out += edgeMarkup({index:0},0);
    }
    out += '</div>';
    return out;
  }

  compositeOffset(scenes) {
    if (scenes.length < 2) return null;
    const min = [Infinity,Infinity], max = [-Infinity,-Infinity];
    let modelCount = 0;
    for (const scene of scenes) {
      const model = this.loadRawModel(scene.modelId);
      if (model.__generated) continue;
      const gui = generatedDisplay(model);
      const rotation = arr3(gui.rotation,[0,0,0]);
      const scale = arr3(gui.scale,[1,1,1]);
      const guiLinear = itemTransformLinear(rotation,scale);
      const guiTranslation = arr3(gui.translation,[0,0,0]);
      const guiOffset = [guiTranslation[0]*8,-guiTranslation[1]*8,guiTranslation[2]*8];
      modelCount++;

      const definitionLinear = nodeTransformLinear(scene.definitionTransform);
      let definitionTranslation = [0,0,0];
      if (Array.isArray(scene.definitionTransform) && scene.definitionTransform.length === 16) {
        definitionTranslation = [scene.definitionTransform[12]*128,-scene.definitionTransform[13]*128,scene.definitionTransform[14]*128];
      } else if (scene.definitionTransform) {
        const translation = arr3(scene.definitionTransform.translation,[0,0,0]);
        definitionTranslation = [translation[0]*128,-translation[1]*128,translation[2]*128];
      }

      for (const element of model.elements || []) {
        if (!Object.keys(element.faces || {}).length) continue;
        const from = arr3(element.from), to = arr3(element.to,[16,16,16]);
        const elementLinear = elementTransformLinear(element.rotation);
        const originModel = arr3(element.rotation?.origin,[8,8,8]);
        const origin = [originModel[0]*8,-originModel[1]*8,originModel[2]*8];
        for (const x of [from[0],to[0]]) for (const y of [from[1],to[1]]) for (const z of [from[2],to[2]]) {
          let point = [x*8,-y*8,z*8];
          if (element.rotation) {
            const relative = point.map((value,index)=>value-origin[index]);
            point = transformVector(elementLinear,relative).map((value,index)=>value+origin[index]);
          }
          point = transformVector(definitionLinear,point).map((value,index)=>value+definitionTranslation[index]);
          point = transformVector(guiLinear,point.map((value,index)=>value-ITEM_MODEL_CENTER[index])).map((value,index)=>value+guiOffset[index]);
          min[0] = Math.min(min[0],point[0]); max[0] = Math.max(max[0],point[0]);
          min[1] = Math.min(min[1],point[1]); max[1] = Math.max(max[1],point[1]);
        }
      }
    }
    if (!Number.isFinite(min[0]) || !modelCount) return null;
    const center = [(min[0]+max[0])/2,(min[1]+max[1])/2];
    return [-center[0],-center[1]];
  }

  renderScenes(scenes) {
    const content = scenes.map(scene=>this.rawModelMarkup(scene.modelId,scene.definitionTransform)).join('');
    const offset = this.compositeOffset(scenes);
    return offset && offset.some(value=>Math.abs(value)>0.001)
      ? `<div class="scene-center" style="transform:translate3d(${fmt(offset[0])}px,${fmt(offset[1])}px,0);">${content}</div>`
      : content;
  }

  rawModelMarkup(id, definitionTransform) {
    const model = this.loadRawModel(id);
    const gui = generatedDisplay(model);
    const rot = arr3(gui.rotation, [0,0,0]);
    const trans = arr3(gui.translation, [0,0,0]);
    const scale = arr3(gui.scale, [1,1,1]);
    // ItemTransform.apply in vanilla applies the GUI transform to model-space
    // geometry after its local item-model transform and final center translation.
    const guiCss = `translate3d(${fmt(trans[0]*8)}px,${fmt(-trans[1]*8)}px,${fmt(trans[2]*8)}px) rotateX(${fmt(-rot[0])}deg) rotateY(${fmt(rot[1])}deg) rotateZ(${fmt(-rot[2])}deg) scale3d(${scale.map(fmt).join(',')})`;
    const defCss = nodeTransformCss(definitionTransform);
    const modelLinear = multiply3(itemTransformLinear(rot, scale), nodeTransformLinear(definitionTransform));
    let content = '';
    if (model.__generated) {
      content = this.generatedMarkup(model, model.textures || {});
    } else {
      for (const el of model.elements || []) content += this.elementMarkup(el, model.textures || {}, model.gui_light || 'side', modelLinear);
    }
    if (!content) this.warnings.push(`Model ${id} generated no geometry.`);
    return `<div class="model-transform" style="transform:${guiCss};">
      <div class="definition-transform" style="transform:${defCss || 'none'};">${content}</div>
    </div>`;
  }

  render({ item, model } = {}) {
    this.warnings = [];
    this.animationRules.clear();
    this.textureCache.clear();
    this.modelCache.clear();
    this.resolving.clear();
    let scenes = [];
    let inputId = item || model;
    if (!inputId) throw new Error('Provide an item identifier or raw model identifier.');
    if (item) {
      const definition = this.loadItemDefinition(item);
      scenes = this.resolveItemNode(definition.model, 'item.model');
    } else {
      scenes = [{ modelId:model, definitionTransform:null, tints:[] }];
    }
    let html = this.renderScenes(scenes);
    if (!html) html = '<div class="empty-model">No renderable geometry for this item model.</div>';
    return this.document(html, inputId);
  }

  renderCatalog(entries) {
    this.warnings = [];
    this.animationRules.clear();
    this.textureCache.clear();
    this.modelCache.clear();
    this.resolving.clear();
    const cards = entries.map(({id, name}) => {
      try {
        const definition = this.loadItemDefinition(id);
        const scenes = this.resolveItemNode(definition.model, `items.${id}.model`);
        const generated = scenes.some(scene => this.loadRawModel(scene.modelId).__generated);
        let content = this.renderScenes(scenes);
        if (!content) content = '<div class="empty-model" aria-label="No static preview">No static preview</div>';
        const markup = `<article class="item-card" tabindex="0" title="${escapeHtml(name)}" aria-label="${escapeHtml(name)}">
          <div class="item-stage"><div class="item-world">${content}</div></div>
          <span class="item-name">${escapeHtml(name)}</span>
        </article>`;
        return {generated, markup};
      } catch (error) {
        throw new Error(`Failed to render ${id}: ${error.message}`, {cause:error});
      }
    }).sort((a,b) => Number(a.generated)-Number(b.generated)).map(card => card.markup).join('');

    const textures = [];
    const textureIds = new Map();
    const deduplicatedCards = cards.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, src => {
      let index = textureIds.get(src);
      if (index === undefined) {
        index = textures.length;
        textureIds.set(src, index);
        textures.push(src);
      }
      return `__MC_TEXTURE_${index}__`;
    });
    const textureData = JSON.stringify(textures);
    return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Minecraft items</title>
<style>
:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#20242c;color:#e8e8e8}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:#20242c}
.catalog{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:8px;padding:12px}
.item-card{position:relative;min-width:0;height:128px;border:1px solid #3b424d;border-radius:6px;background:#282e38;overflow:hidden;outline-offset:2px}
.item-stage{position:absolute;inset:0;perspective:none;overflow:hidden}
.item-world{position:absolute;left:50%;top:50%;width:1px;height:1px;transform-style:preserve-3d;scale:.76}
.model-transform,.definition-transform,.element,.generated-sprite,.scene-center{position:absolute;left:0;top:0;transform-style:preserve-3d}
.face-clip{position:absolute;left:0;top:0;overflow:hidden;transform-style:preserve-3d}
.face-texture{position:absolute;max-width:none;max-height:none;image-rendering:pixelated}
.generated-sprite{width:80px;height:80px;left:-40px;top:-40px;transform:translateZ(0)}
.generated-sprite img{position:absolute;inset:0;width:80px;height:80px;object-fit:contain;image-rendering:pixelated;backface-visibility:hidden}
.generated-sprite .generated-front{filter:drop-shadow(1px 1px 0 rgba(0,0,0,.35))}
.generated-edge{position:absolute;inset:0;transform:translateZ(0);opacity:.22;pointer-events:none;background-repeat:no-repeat;background-position:center;background-size:contain}
.empty-model{position:absolute;left:0;top:0;transform:translate(-50%,-50%);font-size:10px;color:#bbb;white-space:nowrap}
.item-name{position:absolute;left:3px;right:3px;bottom:3px;padding:3px 4px;border-radius:4px;background:#101319eF;color:#fff;text-align:center;font-size:11px;line-height:1.2;opacity:0;pointer-events:none;overflow-wrap:anywhere;transition:opacity .1s}
.item-card:hover .item-name,.item-card:focus .item-name{opacity:1}
${this.animationStylesheet()}
</style></head><body>
<main class="catalog" aria-label="Minecraft items">${deduplicatedCards}</main>
<script type="application/json" id="catalog-textures">${textureData}</script>
<script>
const textures=JSON.parse(document.querySelector('#catalog-textures').textContent);
document.querySelectorAll('[src^="__MC_TEXTURE_"]').forEach(img=>{
  const index=Number(img.getAttribute('src').match(/_(\\d+)__$/)?.[1]);
  if(Number.isInteger(index)&&textures[index])img.src=textures[index];
});
document.querySelectorAll('[style]').forEach(node=>{
  node.setAttribute('style',node.getAttribute('style').replace(/__MC_TEXTURE_(\\d+)__/g,(_,index)=>textures[Number(index)]||''));
});
</script></body></html>`;
  }

  document(scene, inputId) {
    const warnings = this.warnings.length
      ? `<details class="warnings"><summary>${this.warnings.length} renderer note(s)</summary><ul>${this.warnings.map(w=>`<li>${escapeHtml(w)}</li>`).join('')}</ul></details>` : '';
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Minecraft item: ${escapeHtml(inputId)}</title>
<style>
:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#17191e;color:#e8e8e8}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#20242c}
.item-stage{position:relative;width:256px;height:256px;perspective:none;overflow:visible}
.item-world{position:absolute;left:50%;top:50%;width:1px;height:1px;transform-style:preserve-3d}
.model-transform,.definition-transform,.element,.generated-sprite,.scene-center{position:absolute;left:0;top:0;transform-style:preserve-3d}
.face-clip{position:absolute;left:0;top:0;overflow:hidden;transform-style:preserve-3d}
.face-texture{position:absolute;max-width:none;max-height:none;image-rendering:pixelated;}
.face-texture-animation-frame{pointer-events:none}
.generated-sprite{width:80px;height:80px;left:-40px;top:-40px;transform:translateZ(0);}
.generated-sprite img{position:absolute;inset:0;width:80px;height:80px;object-fit:contain;image-rendering:pixelated;backface-visibility:hidden;}
.generated-sprite .generated-front{filter:drop-shadow(1px 1px 0 rgba(0,0,0,.35))}
.generated-edge{position:absolute;inset:0;transform:translateZ(0);opacity:.22;pointer-events:none;background-repeat:no-repeat;background-position:center;background-size:contain}
.empty-model{position:absolute;left:0;top:0;transform:translate(-50%,-50%);font-size:13px;color:#bbb;white-space:nowrap}
.warnings{position:fixed;right:18px;bottom:18px;max-width:min(560px,45vw);font-size:12px;color:#e5c987;background:#20242c;border:1px solid #555;border-radius:8px;padding:8px 12px}
.warnings summary{cursor:pointer}
.warnings ul{margin:8px 0 0;padding-left:18px}
${this.animationStylesheet()}
</style>
</head>
<body>
<div class="item-stage"><div class="item-world">${scene}</div></div>
${warnings}
</body></html>`;
  }
}

export function renderMinecraftItem(files, options) {
  const renderer = new MinecraftItemHtmlRenderer(files, options);
  return renderer.render(options);
}
