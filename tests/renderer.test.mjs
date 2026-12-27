import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MinecraftItemHtmlRenderer } from '../src/renderer-core.mjs';

async function loadPack(root) {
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
          files.set(rel, {base64:b.toString('base64'), width:b.readUInt32BE(16), height:b.readUInt32BE(20)});
        }
      }
    }
  }
  await walk(root);
  return files;
}

const testPack = await loadPack(path.resolve('examples/test-pack'));
const block = new MinecraftItemHtmlRenderer(testPack).render({item:'demo:test_cube'});
assert.equal((block.match(/class="face-texture"/g) || []).length, 3, 'only camera-facing cube faces are emitted');
assert.match(block, /data:image\/png;base64,/, 'texture was embedded');
assert.match(block, /rotateX\(-30deg\) rotateY\(225deg\) rotateZ\(0deg\)/, 'vanilla rotationXYZ order and Y-up conversion are applied');
assert.match(block, /data-face="up"[^>]*style="left:-56px;top:-56px;width:112px;height:112px;transform:translate3d\(0px,-56px,0px\) rotateX\(90deg\)/, 'up face is at maxY and centered in CSS coordinates');
assert.doesNotMatch(block, /data-face="down"/, 'camera-away bottom face is culled');
assert.match(block, /data-face="north"/, 'rotated camera-facing north face remains');
assert.match(block, /data-face="east"/, 'rotated camera-facing east face remains');
assert.match(block, /left:-56px;top:-56px/, 'face planes are centered around their model-space face centers');
assert.match(block, /\.item-stage\{[^}]*perspective:none/, 'inventory projection is orthographic');
assert.doesNotMatch(block, /class="face-clip"[^>]*filter:brightness/, 'face shading does not flatten the transformed face wrapper');
assert.match(block, /class="face-texture"[^>]*filter:brightness/, 'face shading is applied to the texture');
assert.doesNotMatch(block, /\.face-clip\{[^}]*backface-visibility:hidden/, 'block face visibility is not delegated to browser backface culling');
assert.doesNotMatch(block, /\.face-texture\{[^}]*backface-visibility:hidden/, 'mirrored UV transforms cannot cull the face texture');

const uvRotationPack = new Map(testPack);
uvRotationPack.set('assets/demo/models/uv_rotation_test.json', JSON.stringify({
  textures: { side: 'demo:item/test_cube' },
  elements: [{
    from: [4, 2, 4], to: [12, 15, 12],
    faces: { east: { uv: [2, 16, 15, 8], rotation: 90, texture: '#side' } }
  }]
}));
const uvRotationModel = new MinecraftItemHtmlRenderer(uvRotationPack).render({model:'demo:uv_rotation_test'});
assert.match(uvRotationModel, /style="width:128px;height:128px;left:-36px;top:-44px;filter:brightness\(0\.6\);transform-origin:68px 96px;transform:rotate\(90deg\) scaleY\(-1\);"/, 'rotated UV crop swaps axes and centers its crop over the face');

const shelfUvPack = new Map(testPack);
const shelfUvModel = JSON.parse(shelfUvPack.get('assets/demo/models/item/test_cube.json'));
shelfUvModel.elements = [{
  from:[0,0,13], to:[16,16,16],
  faces:{east:{uv:[8,0,9.5,8],texture:'#all'}}
}];
shelfUvPack.set('assets/demo/models/item/shelf_uv_test.json', JSON.stringify(shelfUvModel));
const shelfTexture = shelfUvPack.get('assets/demo/textures/item/test_cube.png');
shelfUvPack.set('assets/demo/textures/item/test_cube.png', {...shelfTexture,width:32,height:32});
const shelfUv = new MinecraftItemHtmlRenderer(shelfUvPack).render({model:'demo:item/shelf_uv_test'});
assert.match(shelfUv, /data-face="east"[^>]*>[\s\S]*?style="width:256px;height:256px/, 'shelf UVs use the logical 16x16 sprite even when the PNG is 32x32');

const cameraPack = new Map(testPack);
const cameraModel = JSON.parse(cameraPack.get('assets/demo/models/item/test_cube.json'));
cameraModel.display.gui.rotation = [0,0,0];
cameraPack.set('assets/demo/models/item/camera_test.json', JSON.stringify(cameraModel));
const cameraView = new MinecraftItemHtmlRenderer(cameraPack).render({model:'demo:item/camera_test'});
assert.deepEqual([...cameraView.matchAll(/data-face="(.*?)"/g)].map(match=>match[1]), ['south'], 'identity GUI rotation keeps only the forward-facing south face');

const rotatedFaceModel = structuredClone(cameraModel);
rotatedFaceModel.elements = [{
  from: [1,1,1], to: [15,15,15],
  rotation: {axis:'y', angle:180, origin:[8,8,8]},
  faces: {north:{texture:'#all'}}
}];
cameraPack.set('assets/demo/models/item/rotated_face_test.json', JSON.stringify(rotatedFaceModel));
const rotatedFaceView = new MinecraftItemHtmlRenderer(cameraPack).render({model:'demo:item/rotated_face_test'});
assert.deepEqual([...rotatedFaceView.matchAll(/data-face="(.*?)"/g)].map(match=>match[1]), ['north'], 'element rotation is included when deciding which side faces the camera');

const invertedPack = new Map(cameraPack);
const invertedFaceModel = {
  display:{gui:{rotation:[30,225,0],translation:[0,0,0],scale:[0.625,0.625,0.625]}},
  textures:{all:'demo:item/test_cube'},
  elements:[
    {
      from:[0,0,0],to:[16,16,16],
      faces:Object.fromEntries(['north','east','south','west','up','down'].map(dir=>[dir,{texture:'#all'}]))
    },
    {
      from:[15.998,0.002,0.002],to:[0.002,15.998,15.998],
      faces:Object.fromEntries(['north','east','south','west','up','down'].map(dir=>[dir,{texture:'#all'}]))
    }
  ]
};
invertedPack.set('assets/demo/models/item/inverted_face_test.json', JSON.stringify(invertedFaceModel));
const invertedFaceView = new MinecraftItemHtmlRenderer(invertedPack).render({model:'demo:item/inverted_face_test'});
assert.deepEqual([...invertedFaceView.matchAll(/data-face="(.*?)"/g)].map(match=>match[1]), ['up','north','east','down','south','west'], 'reversed element bounds retain the three view-facing inner faces in trial spawner and vault models');

const flat = new MinecraftItemHtmlRenderer(testPack).render({item:'demo:flat_icon'});
assert.match(flat, /generated-front/, 'generated parent produces front sprite layer');
assert.match(flat, /generated-back/, 'generated parent produces back sprite layer');
assert.match(flat, /\.generated-edge\{[^}]*background-repeat:no-repeat[^}]*background-size:contain/, 'generated edge texture is contained without tiling');
assert.doesNotMatch(flat, /radial-gradient|HTML\/CSS 3D item model/, 'single-item output has no gradient or corner label');

const animatedPack = new Map(testPack);
animatedPack.set('assets/demo/textures/item/test_cube.png.mcmeta', JSON.stringify({
  animation:{height:8,frametime:2,frames:[0,{index:1,time:3}],interpolate:true}
}));
const animated = new MinecraftItemHtmlRenderer(animatedPack).render({item:'demo:flat_icon'});
assert.match(animated, /@keyframes mc_opacity_/, 'animated textures use generated per-frame opacity keyframes');
assert.doesNotMatch(animated, /@keyframes[^}]*\b(?:left|top|background-position):/, 'animation keyframes do not move sprite sheets or backgrounds');
assert.match(animated, /animation-timing-function:steps\(2,end\)/, 'interpolated texture frames advance on Minecraft ticks');
assert.match(animated, /animation-timing-function:steps\(3,end\)/, 'per-frame animation durations control interpolation steps');
assert.match(animated, /animation:mc_opacity_[\w-]+ 250ms linear infinite/, 'animated frames honor per-frame Minecraft durations in ticks');
assert.doesNotMatch(animated, /requestAnimationFrame|\.animate\(|data-mc-frames/, 'animation does not need JavaScript frame updates');
assert.match(animated, /generated-animation-frame[^>]*data-animation-frame="1"/, 'generated sprite animation renders each sprite frame as a stationary layer');
assert.match(animated, /generated-animation-frame[^>]*data-animation-frame="0"[^>]*style="[^"]*animation:mc_opacity_[\w-]+ 250ms linear infinite;/, 'generated sprite animation includes a stationary wraparound crossfade layer');
assert.match(animated, /width:80px;height:160px/, 'generated sprite dimensions account for the texture frame grid');
const animatedFaces = new MinecraftItemHtmlRenderer(animatedPack).render({model:'demo:item/test_cube'});
assert.match(animatedFaces, /class="face-texture face-texture-animation-frame"[^>]*data-animation-frame="1"/, 'cuboid faces render stationary sprite-frame layers');
assert.match(animatedFaces, /data-animation-frame="0"[^>]*data-animation-sequence="0"[^>]*style="[^"]*animation:mc_opacity_[\w-]+ 250ms linear infinite;/, 'cuboid face animation includes a stationary wraparound layer');
const animatedUvPack = new Map(animatedPack);
const animatedUvModel = structuredClone(cameraModel);
animatedUvModel.display.gui.rotation = [0,-90,0];
animatedUvModel.elements = [{
  from:[0,0,0],to:[16,16,16],
  faces:{east:{uv:[0,0,16,16],rotation:90,texture:'#all'}}
}];
animatedUvPack.set('assets/demo/models/item/animated_uv_test.json', JSON.stringify(animatedUvModel));
const animatedUv = new MinecraftItemHtmlRenderer(animatedUvPack).render({model:'demo:item/animated_uv_test'});
assert.match(animatedUv, /data-animation-frame="1"[^>]*style="width:128px;height:256px;left:0px;top:-128px;filter:brightness\(0\.6\);transform-origin:64px 192px;transform:rotate\(90deg\);opacity:0;animation:mc_opacity_[\w-]+ 250ms linear infinite;/, 'rotated animated UV frames keep their transform pivot aligned with the cropped frame');

const aliasPack = new Map(testPack);
aliasPack.set('assets/demo/models/item/heavy_core_test.json', JSON.stringify({
  display:{gui:{rotation:[0,0,0],translation:[0,0,0],scale:[1,1,1]}},
  textures:{all:'demo:item/test_cube'},
  elements:[{from:[0,0,0],to:[16,16,16],faces:{south:{uv:[0,0,16,16],texture:'all'}}}]
}));
const aliasRenderer = new MinecraftItemHtmlRenderer(aliasPack);
const aliasedTexture = aliasRenderer.render({model:'demo:item/heavy_core_test'});
assert.match(aliasedTexture, /alt="south face demo:item\/test_cube"/, 'bare model texture-slot names such as heavy-core all resolve through the model texture map');
assert.equal(aliasRenderer.warnings.length, 0, 'model texture aliases do not trigger missing-texture warnings');

const catalog = new MinecraftItemHtmlRenderer(animatedPack).renderCatalog([
  {id:'demo:flat_icon', name:'Flat Icon'},
  {id:'demo:test_cube', name:'Test Cube'}
]);
assert.equal((catalog.match(/class="item-card"/g) || []).length, 2, 'catalog includes each requested item');
assert.match(catalog, /aria-label="Test Cube"/, 'catalog items have accessible names');
assert.ok(catalog.indexOf('aria-label="Test Cube"') < catalog.indexOf('aria-label="Flat Icon"'), 'generated models are sorted after non-generated models');
assert.match(catalog, /\.item-card:hover \.item-name/, 'catalog names appear on hover');
assert.match(catalog, /id="catalog-textures"/, 'catalog stores its deduplicated embedded textures');
assert.match(catalog, /\.generated-edge\{[^}]*background-repeat:no-repeat[^}]*background-size:contain/, 'catalog generated edge texture is contained without tiling');
assert.match(catalog, /@keyframes mc_opacity_/, 'catalog includes generated per-frame opacity keyframes');
assert.doesNotMatch(catalog, /requestAnimationFrame|\.animate\(/, 'catalog animation does not run a JavaScript frame loop');
assert.ok(catalog.includes(String.raw`match(/_(\d+)__$/`), 'catalog restores texture references from the deduplicated table');
assert.doesNotMatch(catalog, /radial-gradient|HTML\/CSS 3D item model/, 'catalog has no gradient or per-item corner label');

const contextPack = new Map(testPack);
contextPack.set('assets/demo/items/context_item.json', JSON.stringify({
  model:{
    type:'minecraft:select',
    property:'minecraft:display_context',
    cases:[{when:'gui',model:{type:'minecraft:model',model:'demo:item/test_cube'}}],
    fallback:{type:'minecraft:model',model:'demo:item/flat_icon'}
  }
}));
const contextRenderer = new MinecraftItemHtmlRenderer(contextPack);
const guiContext = contextRenderer.render({item:'demo:context_item'});
assert.doesNotMatch(guiContext, /class="generated-front"/, 'item rendering defaults display_context to gui rather than the fallback');
assert.ok(!contextRenderer.warnings.some(warning => warning.includes('display_context')), 'default GUI context is not reported as missing');

const on = new MinecraftItemHtmlRenderer(testPack, {properties:{'minecraft:using_item':true}}).render({item:'demo:conditional_cube'});
assert.equal((on.match(/class="face-texture"/g) || []).length, 3, 'condition true branch renders camera-facing faces');
const offRenderer = new MinecraftItemHtmlRenderer(testPack);
const off = offRenderer.render({item:'demo:conditional_cube'});
assert.match(off, /No renderable geometry/, 'condition false branch is empty by default');

const bedPack = new Map(testPack);
bedPack.set('assets/demo/models/item/bed_geom.json', JSON.stringify({
  display:{gui:{rotation:[0,0,0],translation:[2,3,0],scale:[1,1,1]}},
  textures:{all:'demo:item/test_cube'},
  elements:[{from:[0,0,0],to:[16,16,16],faces:{south:{texture:'#all'}}}]
}));
bedPack.set('assets/demo/items/bed.json', JSON.stringify({
  model:{type:'minecraft:composite',models:[
    {type:'minecraft:model',model:'demo:item/bed_geom'},
    {
      type:'minecraft:model',
      model:'demo:item/bed_geom',
      transformation:{
        translation:[1,0,1],
        left_rotation:[0,1,0,0],
        right_rotation:[0,0,0,1],
        scale:[1,1,1]
      }
    }
  ]}
}));
const bed = new MinecraftItemHtmlRenderer(bedPack).render({item:'demo:bed'});
assert.match(bed, /definition-transform" style="transform:matrix3d\(-1,0,0,0,0,1,0,0,0,0,-1,0,0,0,0,1\)/, 'item-definition transforms are applied before Minecraft centers the item model');
assert.match(bed, /class="scene-center" style="transform:translate3d\(-16px,24px,0\);"/, 'composite model bounds are centered after the GUI transform');

const translatedItemPack = new Map(bedPack);
const translatedDefinition = JSON.parse(translatedItemPack.get('assets/demo/items/bed.json'));
translatedDefinition.model.models[1].transformation = {
  translation:[1,0,1],
  left_rotation:[0,0,0,1],
  right_rotation:[0,0,0,1],
  scale:[1,1,1]
};
translatedItemPack.set('assets/demo/items/bed.json', JSON.stringify(translatedDefinition));
const translatedItem = new MinecraftItemHtmlRenderer(translatedItemPack).render({item:'demo:bed'});
assert.match(translatedItem, /matrix3d\(1,0,0,0,0,1,0,0,0,0,1,0,128,0,128,1\)/, 'item-definition translation of one block remains 128 CSS pixels');

const guiTranslationPack = new Map(testPack);
const guiTranslationModel = JSON.parse(guiTranslationPack.get('assets/demo/models/item/test_cube.json'));
guiTranslationModel.display.gui.translation = [2.5,-1.5,0];
guiTranslationPack.set('assets/demo/models/item/gui_translation_test.json', JSON.stringify(guiTranslationModel));
const guiTranslation = new MinecraftItemHtmlRenderer(guiTranslationPack).render({model:'demo:item/gui_translation_test'});
assert.match(guiTranslation, /transform:translate3d\(20px,12px,0px\) rotateX/, 'display GUI translations convert sixteenths of a block into model-space pixels');

const invertedBounds = new MinecraftItemHtmlRenderer(invertedPack).render({model:'demo:item/inverted_face_test'});
assert.match(invertedBounds, /data-face="west"[^>]*style="left:-63\.984px;top:-63\.984px;width:127\.968px;height:127\.968px;transform:translate3d\(-63\.984px,0px,0px\) rotateY\(-90deg\)/, 'reversed x bounds place the west-labeled inner face on the min-x side');

// Regression test against the user's actual Minecraft 26.4.1 oak-planks assets.
const oakPack = await loadPack(path.resolve('examples/oak-planks-pack'));
const oakRenderer = new MinecraftItemHtmlRenderer(oakPack);
const oak = oakRenderer.render({item:'minecraft:oak_planks'});
assert.equal((oak.match(/class="face-texture"/g) || []).length, 3, 'vanilla oak planks emit only the three camera-facing faces');
assert.match(oak, /rotateX\(-30deg\) rotateY\(225deg\) rotateZ\(0deg\)/, 'oak planks inherit block/block GUI transform');
assert.match(oak, /data-face="up"[^>]*style="left:-64px;top:-64px;width:128px;height:128px;transform:translate3d\(0px,-64px,0px\) rotateX\(90deg\)/, 'vanilla top face is positioned above the model origin');
assert.doesNotMatch(oak, /data-face="down"/, 'vanilla bottom face points away from the GUI camera and is culled');
assert.match(oak, /data-face="east"/, 'vanilla right-side face remains in the output');
assert.ok(oak.includes('minecraft:block/oak_planks'), 'vanilla oak planks texture reference resolves');
assert.equal(oakRenderer.warnings.length, 0, `vanilla oak planks should not emit renderer warnings: ${oakRenderer.warnings.join('; ')}`);

console.log('All renderer tests passed, including the Minecraft 26.4.1 oak-planks regression.');
