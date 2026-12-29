# Automata source art

The asset brief for the Automata game: what to make, at which sizes, and how models meet the grid, the ports and the wires. Source files live here and are not shipped (#51). The game loads runtime files from `frontend/src/automata/assets/`. Decisions are cited as #N from [`docs/automata/decisions.md`](../../docs/automata/decisions.md); the rules behind them are in the [game design document](../../docs/automata/game-design.md) and the [catalogue](../../docs/automata/catalogue.md).

| Path | Holds |
|---|---|
| `README.md` | this brief |
| `CREDITS.md` | author, licence and source of every file not made by the team (#51) |
| `tools/` | dev scripts, such as the blockout generator |
| `blockouts/` | generated blockouts, not in git (see *Blockouts*) |

Name files by their catalogue id. Buildings have their ids already, in [`automata/core/src/catalog/shapes.ts`](../core/src/catalog/shapes.ts); items and the rest get theirs with Stage 4 Task 1. Exports go to `frontend/src/automata/assets/models/<id>.glb` and `icons/<id>.png`, the palette to `frontend/src/automata/assets/palette.png`. The game picks a file up by its name; one it cannot read logs a warning in the browser's console. A Vitest test checks that every catalogue id has a model or a placeholder and an icon, and that every model's name is known (#51, #111). Until a model exists, a placeholder built in code stands in (`frontend/src/automata/render/`: `buildingPlaceholders.ts`, `itemPlaceholders.ts`, `avatar.ts`, `collars.ts`).

Names beyond the catalogue's ids:

| File | Shows |
|---|---|
| `<item>_held.glb` | the item in a hand, e.g. `stoneAxe_held.glb` (see *Avatar and held tools*) |
| `avatar.glb`, `avatar_crouched.glb`, `avatar_holding.glb`, `avatar_crouched_holding.glb` | the avatar's poses |
| `collar_belt_in.glb`, `collar_belt_out.glb`, `collar_pipe.glb` | the port collars; tinted swatches take the port's colour |

Not loaded yet: the pieces of belts, pipes, supports and vertical belts (#226), which are put together from several parts, and the world objects.

## Units, axes and export (#51)

- 1 unit = 1 m = 1 grid cell. +Y is up, the front faces +Z, and the origin is the bottom centre of the footprint. Looking at the front, +X is on your right.
- **Blender** works with Z up. Model in metres (unit scale 1.0) with the front facing −Y, the side the front view (numpad 1) shows. Apply all transforms before export. The glTF exporter's *+Y Up* option (on by default) turns Blender's −Y front into +Z.
- **Export** as glTF Binary (`.glb`), about 200 KB at most, without Draco or KTX2. 2D art is PNG or SVG.
- The game loads static meshes: positions, normals, palette UVs or vertex colours, indices (#174). There are no skins, morph targets or animation clips; moving parts work as described below.

## Look

- **Low-poly with flat colours** from one shared palette (#222): `palette.png`, 256 × 256 pixels in 16 × 16 swatches of 16 px. Collapse each face's UVs onto the centre of its swatch.
  - Row 14 (counting from 0 at the top of the image) is **tinted**: the game multiplies these swatches by an instance colour, which gives leaves their biome colour and ores and deposits their resource colour. Paint them light grey or white.
  - Row 15, the bottom row, is **emissive**: status lights, thrumite's hum, glowing parts.
  - The rest is plain colour. The palette file comes with the first real model.
- **Moving parts (#221):** a part that turns is a child mesh whose name starts with `spin_x`, `spin_y` or `spin_z`, e.g. `spin_y_fan`. Its node origin is the pivot, and it turns about that axis while the building works. The axes are the game's, so `spin_y` turns about the vertical, which is Blender's Z. Glow and belt scrolling come from palette rows in the shaders, not from geometry.
- **Triangle budgets (#223):**

  | What | At most |
  |---|---|
  | Item model (drawn by the thousand on belts) | 200 |
  | Building 1–2 m wide | 2 000 |
  | Building 3–5 m wide | 5 000 |
  | Landmark (resonance reactor, ancient engine, ancient seal) | 15 000 |

  No LODs in v1.

## Scale references

| | |
|---|---|
| Player | 1.8 m tall, 0.6 m wide, eyes at 1.6 m, 1.2 m crouched |
| Steps up without jumping | 0.5 m |
| Jump height | 1.25 m |
| Foundation | 4 × 4 × 1 m; walls 4 × 1 × 4 m |
| Supports | 1–8 m |

Machine tops and foundations are walkable (#104).

## Buildings

Every building's footprint, ports and wire anchors are in [`shapes.ts`](../core/src/catalog/shapes.ts) and in catalogue section 12. The blockouts show them in 3D.

- **Footprint (#215):** width × depth × height in whole metres. Width runs along X, across the front; depth along Z, the direction of flow. **The model stays inside this box**, height included, so neighbours touching it never intersect. Railings, lanterns and roofs block only where one sees them (#254, #255), so their models stay inside the smaller boxes of `shapeBoxes` in [`entities.ts`](../core/src/grid/entities.ts): a railing 0.25 m deep on the front edge, a lantern 0.375 m wide, a roof with a 0.25 m deck on top of 0.25 m wide beams along its edges.
- **Ports (#216, #217):** a port is the outer face of one edge cell of the footprint. Its **anchor** is that face's centre, 0.5 m above the bottom of the cell's row. A belt's top surface or a pipe's axis passes through the anchor.
  - Belts run through cell centres, so on a face 2 or 4 m wide a port sits at ±0.5 m, never in the middle.
  - Inputs are on the back (−Z), outputs on the front (+Z). On even faces items sit left of the centre (x = −0.5) and fluids right of it (x = +0.5). On odd faces one port takes the centre and two take −1 and +1.
- **Collars (#218):** the code places a shared collar at every port: `collar_belt_in`, `collar_belt_out` and `collar_pipe`.
  - Building models **keep the collar space free**: the port cell's outer face (1 × 1 m) and 0.25 m into the box. A flat notch there is enough.
  - A collar model has its origin at the anchor and faces +Z, out of the building. It stays within x −0.5 to +0.5, y −0.5 to +0.5 and z −0.25 to 0.
- **Profiles (#219):** belts at most 0.8 m wide, with the top surface at the anchor and the body about 0.25 m below it. Pipes at most 0.6 m across, with the axis at the anchor. Parallel belts on neighbouring cells keep 0.2 m between them.
- **Runs (#226):** belts and pipes run along the grid axes only. They turn 90° at supports and ports, and pitch up to about 27° (1 m rise per 2 m, #60). Pieces to make:
  - per belt tier (5): a straight segment that tiles every 1 m, and a corner;
  - per pipe tier (2): the same;
  - a support: a foot, a shaft that tiles every 1 m, and a head that carries the run. A support N m tall carries its run at N − 0.5 m, through the centre of its top cell;
  - vertical belts and pipes: a bottom piece with a port at the back of the bottom cell, a shaft that tiles every 1 m, and a top piece with a port at the front of the top cell.
- **Wire anchors (#220):** every building that takes wires has its anchor at the top centre of its box. Switches have two, at x = −0.25 and +0.25, one per grid. Poles and towers carry their insulator at the anchor; wooden poles are 1 × 1 × 6 m, steel poles 1 × 1 × 10 m.
- **Slopes (#57):** a building may sink up to 1 m into the higher side of the ground, so the bottom metre on one side can disappear. Keep essential detail above it where you can.
- **Status** shows as an icon plus colour in the game (GDD section 15). A status lamp on the model is welcome but optional.

## Items (#8, #219)

- **Models:** every solid item has a model that fits a 0.4 m cube, with its origin at the bottom centre. It rests on the belt surface. Ground piles show the same models (#140).
- **Fluids and gases** have no model, only an icon and a colour.

## Icons (#224)

- **Item icons** are rendered from the GLB by a script in `tools/`, which comes with the first real models: 128 × 128 PNG with transparency, one fixed camera and light, so nobody paints them by hand. Until then the game draws them itself from the models (`frontend/src/automata/render/icons.ts`).
- **Status and UI icons** are SVG on a 24 px grid.

## World objects

Their sizes are tied to colliders and placement already in code (#205); the placeholders in `placeholders.ts` show them.

| Object | Size |
|---|---|
| Tree | Trunk 0.4 m in radius and 4 m tall, which is the collider; the crown is free (the placeholder's is about 3 m wide and 7 m tall). Placed at 0.75–1.25× scale. One model for every biome, with tinted leaves (#14). |
| Rock formation | 2 m in radius, 2 m tall, same scaling |
| Loose stone · branch | about 0.5 × 0.4 × 0.3 m · about 1.2 m long; no collider; laid on slopes and sunk 3 cm |
| Wall formation (caves) | about 1 m; tinted per ore |
| Deposit | up to 3 × 3 m, the Mk2–Mk5 extractor footprint, at the centre of a flat disc 4 m in radius; tinted per resource; extractors stand on it |
| Wells and vents | not set yet; pumps (2 × 2 and 3 × 3) and the geothermal generator (4 × 4) stand on them |
| Wreck | an 8 × 8 m pad, walls 0.5 m thick and 3 m tall, a 2 m entrance (closed when sealed) |
| Vault | 6 × 6 m, 4 m tall, door on +Z |
| Ancient seal | eight pillars on a 5 m ring, about 11 m across |
| Ancient engine | the landmark at the world centre, inside a clearing about 48 m in radius (#203); size not set yet |

## Avatar and held tools (#225)

- **Avatar:** a simple model for other players, sized to the player's capsule (1.8 m tall, 0.6 m wide), origin at the feet, facing +Z. Crouched it is 1.2 m tall. Tinted swatches take the player's colour. In the two holding poses the right hand (−X) is at (−0.25, 1.14, 0.42), crouched at (−0.25, 0.68, 0.42); the game puts the held item there (#256).
- **First-person models:** the axe, the pickaxes per tier, the scanner and the healing items. The origin is the grip, the handle points up (+Y) and the front faces +Z. The same model shows in the player's own view and in the avatar's hand; an item without one is shown smaller instead.

## What to make

| Group | Count | Notes |
|---|---|---|
| Production machines | 8 | catalogue section 5 |
| Extractors and pumps | 9 | burner extractor, Mk2–Mk5, water pump, oil pump, gas extractor, tree farm |
| Logistics and storage | 13 buildings | splitter, merger, item sink, fluid vent, tank, compressor, pressure tank, three containers, support, vertical belt, vertical pipe |
| Belt and pipe pieces | 7 sets | per belt tier and pipe tier: segment and corner |
| Collars | 3 | belt in, belt out, pipe |
| Power | 13 | poles, towers, switches, generators, battery, teleport beacon |
| Building pieces | 10 | workbench, engine link, foundation, ramp, wall, roof, stairs, railing, lantern, window |
| Items | about 65 solid items | models and icons |
| Icons for fluids, gases, tools and upgrades | about 20 | |
| World | about 17 | the world objects above (four kinds of well and vent), the ruins and the engine, plus the dismantle crate, the death crate and the ground pile |
| Avatar and held tools | about 12 | |
| Audio | per #115 | the file format is still open |

## Blockouts

```sh
npx ts-node --transpile-only automata/assets/tools/blockouts.ts
```

The generator writes one GLB per building into `blockouts/`, plus `all.glb` with every building in rows for comparing sizes. Run it again whenever `shapes.ts` changes. Each building is an empty named after its id, at the bottom centre of its footprint, with these children:

- `<id>_footprint`: the box's edges and its floor cells, as lines.
- `<id>_port<n>_<kind>_<flow>`: one per port, its origin at the anchor. It shows:
  - a belt or pipe stub reaching half a cell out of the box;
  - an arrow on the stub for the direction;
  - the collar space inside the box, as lines;
  - a 0.4 m item cube on belt stubs.
- `<id>_wire<n>`: a wire anchor.
- `<id>_run`: the belt a support carries.
- `<id>_player`: a 1.8 m figure off the front right corner, with a ring at eye height.

Colours: inputs blue, outputs orange, both ways green, fuel red, wires yellow. Supports and vertical pieces are shown 4 m tall. In Blender the front faces −Y after import. The lines are loose edges, visible in the viewport but not in renders.
