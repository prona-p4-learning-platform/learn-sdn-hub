# Golden vectors

World generation depends only on a world's stored settings, its seed and its `generatorVersion` (spec section 8.3, review B5). Terrain, biomes, deposits, objects and ruins are never stored, so the generator must produce the same output for a version forever. The files under `v<N>/` pin that output for generator version N: inputs and outputs of noise, heights, biomes, density, caves, chunk meshes, deposits, objects and ruins.

- A test computes the rows and compares them with the file (`golden.ts`). A missing or different file fails the test. CI never writes these files.
- `AUTOMATA_GOLDEN=write npm test` writes the files instead. Run it only when generation is meant to change, and review the diff.
- **When a change is a version bump:** once a version is released, any change to its files is a deliberate bump of `GENERATOR_VERSION`. Worlds keep generating with their own version's code path, or are migrated by a documented step (spec section 8.3). Version 1 stays open until Stage 2's last commit, while Stage 2's tasks add to the generator (Stage 2 plan, global constraints).
