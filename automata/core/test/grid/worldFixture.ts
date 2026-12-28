import { type Deposit, depositId } from "../../src/gen/deposits";
import { type WorldObject, objectId } from "../../src/gen/objects";
import { REGION_SIZE } from "../../src/grid/cells";
import type { PlacementWorld } from "../../src/grid/placement";
import { ONE } from "../../src/math/fixed";

const region = (metre: number) => Math.floor(metre / REGION_SIZE);

// a world with a height function (metres, may be fractional) and the
// objects and deposits placed by hand
export class Fixture implements PlacementWorld {
  radius = 4096;
  objects: WorldObject[] = [];
  deposits: Deposit[] = [];
  constructor(public height: (x: number, z: number) => number = () => 10) {}

  surfaceHeightQ(x: number, z: number): number {
    return Math.round(this.height(x, z) * ONE);
  }

  depositsIn(rx: number, rz: number): Deposit[] {
    return this.deposits.filter(
      (d) => region(d.x) === rx && region(d.z) === rz,
    );
  }

  objectsIn(rx: number, rz: number): WorldObject[] {
    return this.objects.filter((o) => region(o.x) === rx && region(o.z) === rz);
  }

  object(kind: number, x: number, z: number): WorldObject {
    const o: WorldObject = {
      id: objectId(kind, region(x), region(z), this.objects.length),
      kind,
      x,
      z,
      groundQ: this.surfaceHeightQ(x, z),
      yaw: 0,
      scale: ONE,
      biome: 0,
      ore: null,
    };
    this.objects.push(o);
    return o;
  }

  deposit(kind: number, x: number, z: number): Deposit {
    const d: Deposit = {
      id: depositId(region(x), region(z), this.deposits.length),
      kind,
      purity: 0,
      x,
      z,
      groundQ: this.surfaceHeightQ(x, z),
      cave: false,
      biome: 0,
    };
    this.deposits.push(d);
    return d;
  }
}
