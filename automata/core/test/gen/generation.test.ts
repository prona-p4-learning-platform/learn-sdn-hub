import { ONE } from "../../src/math/fixed";
import { Rng } from "../../src/math/hash";
import { objectColliders, ruinColliders } from "../../src/gen/colliders";
import {
  DEPOSIT_KINDS,
  type Deposit,
  DepositKind,
  SURFACE_DEPOSITS,
  caveDepositKind,
} from "../../src/gen/deposits";
import { ObjectKind, type WorldObject } from "../../src/gen/objects";
import { RuinKind, type Ruin } from "../../src/gen/ruins";
import { Biome, distanceQ8 } from "../../src/terrain/biomes";
import { PARAMS_V1 } from "../../src/terrain/params";
import type { Terrain } from "../../src/terrain/terrain";
import { type GoldenRow, expectGolden } from "../golden/golden";
import { terrainFor } from "../terrain/fixtures";

// deposits, world objects and ruins (catalogue sections 2 and 10, #14,
// #19, #70, #157, #158, #205)

const P = PARAMS_V1;

interface Area {
  deposits: Deposit[];
  objects: WorldObject[];
  ruins: Ruin[];
}

function area(t: Terrain, r0: number, r1: number, objects = true): Area {
  const out: Area = { deposits: [], objects: [], ruins: [] };
  for (let rx = r0; rx < r1; rx++) {
    for (let rz = r0; rz < r1; rz++) {
      out.deposits.push(...t.depositsIn(rx, rz));
      out.ruins.push(...t.ruinsIn(rx, rz));
      if (objects) out.objects.push(...t.objectsIn(rx, rz));
    }
  }
  return out;
}

describe("generation", () => {
  const terrain = terrainFor(42);
  const near = area(terrain, -8, 8);

  it("gives every thing a unique id of its region", () => {
    const ids = [
      ...near.deposits.map((d) => d.id),
      ...near.objects.map((o) => o.id),
      ...near.ruins.map((r) => r.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of near.deposits)
      expect(d.id).toMatch(/^dep:-?\d+:-?\d+:\d+$/);
    for (const o of near.objects) {
      expect(o.id).toMatch(/^(tree|stone|branch|rock|wall):-?\d+:-?\d+:\d+$/);
    }
  });

  it("generates the same regions whatever order they are asked in", () => {
    const regions: [number, number][] = [];
    for (let rx = -5; rx < 5; rx++)
      for (let rz = -5; rz < 5; rz++) regions.push([rx, rz]);
    const ask = (t: Terrain, order: [number, number][]) =>
      new Map(
        order.map(([rx, rz]) => [
          `${rx},${rz}`,
          JSON.stringify([
            t.depositsIn(rx, rz),
            t.objectsIn(rx, rz),
            t.ruinsIn(rx, rz),
          ]),
        ]),
      );
    const forward = ask(terrainFor(7, { relief: 0 }), regions);
    const backward = ask(
      terrainFor(7, { relief: 0, biomeSize: 1 }),
      [...regions].reverse(),
    );
    for (const [key, value] of forward) expect(backward.get(key)).toBe(value);
  });

  it("keeps deposits apart across region borders", () => {
    const surface = near.deposits.filter((d) => !d.cave);
    for (let i = 0; i < surface.length; i++) {
      for (let j = i + 1; j < surface.length; j++) {
        const [a, b] = [surface[i], surface[j]];
        const pair = [a.kind, b.kind].sort();
        const partners =
          pair[0] === DepositKind.sulfur &&
          pair[1] === DepositKind.geothermalVent;
        const distance = Math.hypot(a.x - b.x, a.z - b.z);
        expect(distance).toBeGreaterThanOrEqual(
          partners ? P.sulfurOffset - 1 : P.depositSpacing,
        );
      }
    }
  });

  it("places kinds by biome and depth (catalogue section 2)", () => {
    const planned = new Set(
      terrain.generation.spawnDeposits().map((d) => d.id),
    );
    const all = area(terrain, -40, 40, false).deposits;
    const vents = all.filter((d) => d.kind === DepositKind.geothermalVent);
    for (const d of all) {
      if (planned.has(d.id)) continue; // the spawn's guarantees go anywhere
      if (d.cave) {
        expect(
          caveDepositKind(
            d.biome,
            d.groundQ / ONE,
            P.thrumiteDepth,
            P.hazardDepth,
            0,
          ) ?? -1,
        ).toBe(d.kind === DepositKind.ironOre ? DepositKind.coal : d.kind);
        if (d.kind === DepositKind.pyrelithOre) {
          expect(terrain.hazardZone(d.x, d.groundQ / ONE, d.z)).toBe("heat");
        }
        if (d.kind === DepositKind.rimeglass) {
          expect(terrain.hazardZone(d.x, d.groundQ / ONE, d.z)).toBe("cold");
        }
      } else if (d.kind === DepositKind.sulfur) {
        // next to its geothermal vent, in the highlands
        const vent = vents.find(
          (v) => Math.hypot(v.x - d.x, v.z - d.z) <= P.sulfurOffset + 1,
        );
        expect(vent?.biome).toBe(Biome.highlands);
      } else {
        const rule = SURFACE_DEPOSITS.find((r) => r.kind === d.kind);
        expect(rule?.biomes).toContain(d.biome);
      }
    }
  });

  it("flattens the ground under surface deposits", () => {
    for (const d of near.deposits.filter((x) => !x.cave)) {
      for (const [dx, dz] of [
        [0, 0],
        [1, 1],
        [-1, 1],
        [3, 0],
        [0, -3],
      ]) {
        expect(terrain.surfaceHeightQ(d.x + dx, d.z + dz)).toBe(d.groundQ);
      }
    }
  });

  it("matches the catalogue's density and purities over three worlds", () => {
    const counts = new Array<number>(DEPOSIT_KINDS.length).fill(0);
    const purities = [0, 0, 0];
    const land = [0, 0, 0, 0, 0]; // m^2 of land per biome
    for (const seed of [42, 7, 1234]) {
      const t = terrainFor(seed);
      for (const d of area(t, 10, 72, false).deposits) {
        if (!d.cave) counts[d.kind]++;
        purities[d.purity]++;
      }
      for (let x = 640; x < 72 * 64; x += 16) {
        for (let z = 640; z < 72 * 64; z += 16) {
          if (t.surfaceHeightQ(x, z) >= 2 * ONE) land[t.biomeAt(x, z)] += 256;
        }
      }
    }
    for (const rule of SURFACE_DEPOSITS) {
      const biomeLand = rule.biomes.reduce<number>(
        (sum, b) => sum + land[b],
        0,
      );
      const expected =
        biomeLand / (rule.common ? P.depositCommonArea : P.depositRareArea);
      if (expected < 30) continue; // too few to judge (ice, in these worlds)
      const ratio = counts[rule.kind] / expected;
      expect([DEPOSIT_KINDS[rule.kind], ratio > 0.7 && ratio < 1.3]).toEqual([
        DEPOSIT_KINDS[rule.kind],
        true,
      ]);
    }
    const total = purities[0] + purities[1] + purities[2];
    P.purityPercent.forEach((share, index) => {
      expect(Math.abs((100 * purities[index]) / total - share)).toBeLessThan(5);
    });
  });

  it("keeps objects on land, out of the clearing, off footprints", () => {
    const deposits = near.deposits.filter((d) => !d.cave);
    const wrecks = near.ruins.filter((r) => r.kind === RuinKind.wreck);
    for (const o of near.objects.filter((x) => x.kind !== ObjectKind.wall)) {
      expect(terrain.waterDepthQ(o.x, o.z)).toBe(0);
      expect(distanceQ8(o.x, o.z)).toBeGreaterThanOrEqual(80 * 256);
      for (const d of deposits) {
        const apart = Math.max(Math.abs(d.x - o.x), Math.abs(d.z - o.z));
        expect(apart).toBeGreaterThanOrEqual(
          P.depositFlatRadius + P.depositFlatBlend,
        );
      }
      for (const w of wrecks) {
        expect(Math.hypot(w.x - o.x, w.z - o.z)).toBeGreaterThanOrEqual(10);
      }
    }
    const kinds = new Set(near.objects.map((o) => o.kind));
    for (const kind of [
      ObjectKind.tree,
      ObjectKind.stone,
      ObjectKind.branch,
      ObjectKind.rock,
    ]) {
      expect(kinds).toContain(kind);
    }
  });

  it("puts no trees in the desert", () => {
    const t = terrainFor(42);
    const desert = t.plan.sites.find((s) => s.biome === Biome.desert);
    const [rx, rz] = [t.regionOf(desert?.x ?? 0), t.regionOf(desert?.z ?? 0)];
    const trees = area(
      t,
      Math.min(rx, rz) - 1,
      Math.max(rx, rz) + 2,
    ).objects.filter(
      (o) => o.kind === ObjectKind.tree && o.biome === Biome.desert,
    );
    expect(trees).toEqual([]);
  });

  it("blocks with trunks, rocks, walls, wrecks, vaults and seals only (#205)", () => {
    for (const o of near.objects) {
      const blocks = objectColliders(o).length > 0;
      expect(blocks).toBe(
        o.kind !== ObjectKind.stone && o.kind !== ObjectKind.branch,
      );
    }
    const tree = near.objects.find(
      (o) => o.kind === ObjectKind.tree,
    ) as WorldObject;
    const box = {
      minX: tree.x,
      minY: tree.groundQ / ONE,
      minZ: tree.z,
      maxX: tree.x,
      maxY: tree.groundQ / ONE + 1,
      maxZ: tree.z,
    };
    expect(terrain.collidersIn(box).some((c) => c.kind === "cylinder")).toBe(
      true,
    );

    const wreck = {
      id: "w",
      kind: RuinKind.wreck,
      x: 0,
      z: 0,
      groundQ: 0,
      turns: 0,
      biome: Biome.forest,
      planned: false,
      sealed: false,
      relic: null,
    };
    expect(ruinColliders(wreck, P.wreckSize)).toHaveLength(5);
    expect(ruinColliders({ ...wreck, sealed: true }, P.wreckSize)).toHaveLength(
      4,
    );
    expect(
      ruinColliders({ ...wreck, kind: RuinKind.vault }, P.wreckSize),
    ).toHaveLength(1);
    expect(
      ruinColliders({ ...wreck, kind: RuinKind.seal }, P.wreckSize),
    ).toHaveLength(8);
  });

  it("matches the golden vectors of generator version 1", () => {
    const rows = (t: Terrain, seed: number): GoldenRow[] => {
      const rng = new Rng(seed);
      const out: GoldenRow[] = [];
      for (let n = 0; n < 8; n++) {
        const [rx, rz] = [rng.int(-30, 30), rng.int(-30, 30)];
        for (const d of t.depositsIn(rx, rz)) {
          out.push([
            seed,
            d.id,
            d.kind,
            d.purity,
            d.x,
            d.z,
            d.groundQ,
            d.cave ? 1 : 0,
            d.biome,
          ]);
        }
        for (const o of t.objectsIn(rx, rz)) {
          out.push([seed, o.id, o.x, o.z, o.groundQ, o.yaw, o.scale, o.biome]);
        }
        for (const r of t.ruinsIn(rx, rz)) {
          out.push([
            seed,
            r.id,
            r.x,
            r.z,
            r.groundQ,
            r.turns,
            r.sealed ? 1 : 0,
            r.relic ?? -1,
          ]);
        }
      }
      for (const d of t.generation.spawnDeposits()) {
        out.push([seed, "spawn", d.id, d.kind, d.x, d.z]);
      }
      return out;
    };
    expectGolden(1, "generation", {
      seed42: rows(terrainFor(42), 42),
      seed7: rows(terrainFor(7, { deposits: 2, surfaceResources: 0 }), 7),
    });
  });
});
