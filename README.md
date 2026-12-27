# Minecraft item model → standalone HTML

A dependency-free Node.js renderer that reads Minecraft Java resource-pack JSON and PNG assets and emits a self-contained HTML file. The generated page uses real `<img>` elements for each face/layer and CSS 3D transforms to display the item in the inventory-style GUI. Minecraft renders GUI items with an orthographic projection; the HTML renderer preserves the model transforms without adding camera perspective.

## Quick start (Node.js 20+)

```bash
node render-item.mjs \
  --pack /path/to/resource-pack \
  --item minecraft:diamond_sword \
  --out diamond-sword.html
```

Generate a compact standalone HTML catalog of every item definition in a vanilla asset tree:

```bash
node render-catalog.mjs \
  --pack scripts/decompile-26.4.1/decompiled \
  --out examples/all-items.html
```

The catalog deduplicates embedded textures, reveals localized item names on hover or keyboard focus, and places `item/generated` models after other items. `examples/all-items.html` is generated from the supplied Minecraft 26.4.1 assets. Items requiring live Minecraft state or special renderers are labeled when no static preview is available.

For a raw model instead of an item definition:

```bash
node render-item.mjs --pack /path/to/resource-pack \
  --model minecraft:item/diamond_sword --out diamond-sword.html
```

Open the output HTML in a browser. The output is standalone: PNG textures are embedded as `data:image/png;base64,...` and do not need to remain beside the HTML. For the vanilla client JAR, extract its assets with `unzip -q client.jar -d vanilla-client`, then use `--pack vanilla-client`.

### Web UI

Serve this folder locally (ES modules are blocked by some browsers when opened via `file://`):

```bash
python -m http.server 8000
```

Open `http://localhost:8000`, choose the resource-pack root folder, enter an item identifier such as `minecraft:diamond_sword`, and click **Render item**. The generated HTML appears in the text area and can be downloaded.

## Supported input

- Client item definitions in `assets/<namespace>/items/*.json` and raw models in `assets/<namespace>/models/*.json`.
- Model parent inheritance and texture-variable aliases (`#layer0`, `#all`, etc.).
- Cuboid elements, custom face UV rectangles, face UV rotation, element axis/angle/origin rotation, and `rescale`. Only faces pointing toward the GUI camera after all item/model/element transforms are emitted.
- Item-definition transforms, including block-unit translations and quaternion rotations.
- `display.gui` rotation, translation and scale, plus fallback inventory transform for block-like models.
- `builtin/generated` / `item/generated` sprite layers (front/back layers and simple depth treatment).
- Item-model nodes: `model`, `composite`, `condition`, `select`, `range_dispatch`, `special` base-model fallback, and `empty`.
- Item-model dispatch defaults `minecraft:display_context` to `gui`, so inventory GUI cases are selected when available.
- Animated textures read `<texture>.png.mcmeta` frame grids, per-frame durations, and interpolation settings.
- 26.1+ object-form texture entries (`{"sprite":"namespace:path","force_translucent":true}`). `force_translucent` is accepted but browser compositing is naturally determined by PNG alpha.
- Explicit item-model dispatch values via `--property name=value` or the browser UI. Example:

```bash
node render-item.mjs --pack ./pack --item demo:chargeable \
  --property minecraft:using_item=true --property minecraft:charge=0.7 \
  --out chargeable.html
```

## Known limitations

This is a compact HTML/CSS renderer, not Minecraft's full rendering engine. It does not run item-component logic, shader-based lighting, mipmap selection, block occlusion culling, or special runtime renderers (player heads, patterned banners, shields, etc.). Animated frames use stationary per-frame layers and CSS opacity keyframes; interpolated textures advance in Minecraft tick-sized steps, and rotated UVs keep a fixed pivot as frames change. Special item model nodes draw their `base` model when present. Context-sensitive `select`/`condition`/`range_dispatch` nodes need the relevant property values supplied. Generated sprite items are extruded as layered front/back planes; their sidewalls are approximate rather than a pixel-perfect alpha silhouette. Nontrivial tint sources are not evaluated from item components. The all-items catalog includes each item definition, but state-dependent/special items may have no static model preview.

## Vanilla client download + Vineflower decompilation

A helper script downloads the requested release directly from Mojang's version manifest, verifies the client JAR SHA-1, finds the latest regular Vineflower JAR from GitHub Releases, and runs the decompiler:

```bash
./scripts/decompile-client.sh 26.4.1 ./decompile-26.4.1
```

Requirements: `curl`, `jq`, Java, and internet access. Vineflower's latest release page is linked in the project notes. The target game client itself requires Java 25 to run; Vineflower only needs a compatible Java runtime for the decompilation process.

## Vanilla oak-planks example

`examples/oak-planks-pack` contains the vanilla 26.4.1 oak-planks item definition, model inheritance chain, `block/block` GUI transform, and texture. Render it with:

```bash
node render-item.mjs --pack examples/oak-planks-pack \
  --item minecraft:oak_planks --out oak-planks.html
```

A ready-to-open standalone result is included at `examples/oak-planks.html`, along with a software-projected reference preview at `examples/oak-planks-projection-preview.png`.

`examples/lectern.html` is a standalone vanilla lectern render used to inspect multi-element geometry and rotated faces.

## Tests

Tests cover the synthetic cube fixture and the vanilla oak-planks example. Run them from the project directory:

```bash
node tests/renderer.test.mjs
```

## Example fixture

`examples/test-pack` is a tiny self-contained sample resource pack with a textured cube and an item definition. Test it with:

```bash
node render-item.mjs --pack examples/test-pack --item demo:test_cube --out test-cube.html
```
