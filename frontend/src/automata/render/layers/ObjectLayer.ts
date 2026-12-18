// World objects, deposits and ruins (shaders/objects.wgsl), instanced per
// placeholder model (#111): trees with leaves by biome (#14), stones,
// branches, rock and wall formations, deposits by kind, wrecks, vaults and
// seals. Instance positions are relative to an anchor near the eye, moved
// when the eye wanders off, so float32 stays exact (#91). Loose stones and
// branches lie on the ground: turned onto its normal and sunk a little,
// so they neither hover nor dig into slopes; everything else stands
// upright. Harvested objects (Stage 3 Task 2: from the region snapshots;
// Task 3: as soon as one is picked up, felled or mined out) are left out.

import {
  DepositKind,
  LEAF_COLOURS,
  ONE,
  ObjectKind,
  RuinKind,
} from "@learn-sdn-hub/automata-core";

import type { Camera } from "../camera";
import type { EntityState } from "../../world/entities";
import type { ChunkManager } from "../ChunkManager";
import { DEPTH_FORMAT } from "../depth";
import type { FrameUniforms } from "../frameUniforms";
import {
  PLACEHOLDER_FLOATS,
  type PlaceholderName,
  placeholders,
} from "../placeholders";
import type { RenderLayer } from "../Renderer";
import frameSource from "../shaders/frame.wgsl?raw";
import objectsSource from "../shaders/objects.wgsl?raw";

const INSTANCE_FLOATS = 12; // place (xyz, yaw), look (rgb, scale), flags
const REANCHOR = 1024; // metres from the anchor before moving it
const LYING_SINK = 0.03; // metres a lying object sinks into the ground

type Rgb = [number, number, number];

// the ground's unit normal from its slope (metres up per metre east and
// south): its x and z, which the shader completes
function groundNormal(slopeX: number, slopeZ: number): [number, number] {
  const length = Math.hypot(slopeX, 1, slopeZ);
  return [-slopeX / length, -slopeZ / length];
}

// deposits by kind (DepositKind order)
export const DEPOSIT_COLOURS: readonly Rgb[] = [
  [0.6, 0.6, 0.58], // stone
  [0.15, 0.15, 0.16], // coal
  [0.85, 0.5, 0.25], // copper ore
  [0.6, 0.32, 0.25], // iron ore
  [0.88, 0.86, 0.78], // limestone
  [0.93, 0.83, 0.55], // sand
  [0.78, 0.9, 0.98], // ice
  [0.6, 0.35, 0.85], // thrumite
  [0.85, 0.85, 0.2], // sulfur
  [0.95, 0.35, 0.15], // pyrelith ore
  [0.45, 0.9, 0.95], // rimeglass
  [0.25, 0.5, 0.9], // water well
  [0.2, 0.14, 0.1], // crude oil
  [0.65, 0.85, 0.65], // natural gas
  [0.95, 0.45, 0.2], // geothermal vent
];

const RELIC_COLOURS: readonly Rgb[] = [
  [0.5, 0.9, 0.6], // humming
  [1.0, 0.5, 0.2], // ember
  [0.6, 0.85, 1.0], // frost
  [1.0, 0.95, 0.7], // concord
];

interface Model {
  name: PlaceholderName;
  vertices: GPUBuffer;
  vertexCount: number;
  instances: GPUBuffer | null;
  capacity: number;
  count: number;
  data: number[];
}

export class ObjectLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly frameGroup: GPUBindGroup;
  private readonly anchorGroup: GPUBindGroup;
  private readonly anchorBuffer: GPUBuffer;
  private readonly models = new Map<PlaceholderName, Model>();
  private anchorX = Number.NaN;
  private anchorZ = Number.NaN;
  private builtStamp = -1;
  private builtHarvested = -1;
  instances = 0;

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
    frame: FrameUniforms,
    private readonly chunks: ChunkManager,
    // which generated objects were harvested, if known
    private readonly harvested: Pick<
      EntityState,
      "set" | "harvestedVersion"
    > | null = null,
  ) {
    const module = device.createShaderModule({
      label: "objects shader",
      code: frameSource + objectsSource,
    });
    this.pipeline = device.createRenderPipeline({
      label: "objects pipeline",
      layout: "auto",
      vertex: {
        module,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: PLACEHOLDER_FLOATS * 4,
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x3" },
              { shaderLocation: 1, offset: 12, format: "float32x3" },
              { shaderLocation: 2, offset: 24, format: "float32x3" },
              { shaderLocation: 3, offset: 36, format: "float32" },
            ],
          },
          {
            arrayStride: INSTANCE_FLOATS * 4,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 4, offset: 0, format: "float32x4" },
              { shaderLocation: 5, offset: 16, format: "float32x4" },
              { shaderLocation: 6, offset: 32, format: "float32x4" },
            ],
          },
        ],
      },
      fragment: { module, entryPoint: "fs_main", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back" },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "less",
      },
    });

    for (const [name, vertices] of Object.entries(placeholders()) as [
      PlaceholderName,
      Float32Array,
    ][]) {
      const buffer = device.createBuffer({
        label: `placeholder ${name}`,
        size: vertices.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(buffer, 0, vertices);
      this.models.set(name, {
        name,
        vertices: buffer,
        vertexCount: vertices.length / PLACEHOLDER_FLOATS,
        instances: null,
        capacity: 0,
        count: 0,
        data: [],
      });
    }

    this.anchorBuffer = device.createBuffer({
      label: "objects anchor",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.frameGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: frame.buffer } }],
    });
    this.anchorGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: { buffer: this.anchorBuffer } }],
    });
  }

  draw(pass: GPURenderPassEncoder): void {
    const { camera } = this;
    const moved =
      Number.isNaN(this.anchorX) ||
      Math.hypot(camera.x - this.anchorX, camera.z - this.anchorZ) > REANCHOR;
    if (moved) {
      this.anchorX = Math.round(camera.x);
      this.anchorZ = Math.round(camera.z);
    }
    if (
      moved ||
      this.builtStamp !== this.chunks.regionStamp ||
      this.builtHarvested !== (this.harvested?.harvestedVersion ?? -1)
    ) {
      this.rebuild();
    }

    this.device.queue.writeBuffer(
      this.anchorBuffer,
      0,
      Float32Array.from([
        this.anchorX - camera.x,
        -camera.y,
        this.anchorZ - camera.z,
        0,
      ]),
    );
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.frameGroup);
    pass.setBindGroup(1, this.anchorGroup);
    for (const model of this.models.values()) {
      if (model.count === 0 || !model.instances) continue;
      pass.setVertexBuffer(0, model.vertices);
      pass.setVertexBuffer(1, model.instances);
      pass.draw(model.vertexCount, model.count);
    }
  }

  destroy(): void {
    for (const model of this.models.values()) {
      model.vertices.destroy();
      model.instances?.destroy();
    }
    this.anchorBuffer.destroy();
  }

  // gathers the instances of every loaded region per model
  private rebuild(): void {
    this.builtStamp = this.chunks.regionStamp;
    this.builtHarvested = this.harvested?.harvestedVersion ?? -1;
    const set = this.harvested?.set;
    for (const model of this.models.values()) model.data = [];
    const add = (
      name: PlaceholderName,
      x: number,
      y: number,
      z: number,
      yaw: number,
      colour: Rgb,
      scale: number,
      underground: boolean,
      up: [number, number] = [0, 0], // the normal's x and z to turn onto
    ) => {
      (this.models.get(name) as Model).data.push(
        x - this.anchorX,
        y,
        z - this.anchorZ,
        yaw,
        ...colour,
        scale,
        underground ? 1 : 0,
        up[0],
        up[1],
        0,
      );
    };
    const toRadians = (yaw: number) => (yaw / 65_536) * 2 * Math.PI;

    for (const region of this.chunks.loadedRegions()) {
      for (const o of region.objects) {
        if (set?.isHarvested(o.id)) continue;
        const y = o.groundQ / ONE;
        const scale = o.scale / ONE;
        switch (o.kind) {
          case ObjectKind.tree: {
            const [r, g, b] = LEAF_COLOURS[o.biome];
            add(
              "tree",
              o.x,
              y,
              o.z,
              toRadians(o.yaw),
              [r / 255, g / 255, b / 255],
              scale,
              false,
            );
            break;
          }
          case ObjectKind.stone:
          case ObjectKind.branch:
            add(
              o.kind === ObjectKind.stone ? "stone" : "branch",
              o.x,
              y - LYING_SINK,
              o.z,
              toRadians(o.yaw),
              [1, 1, 1],
              scale,
              false,
              groundNormal(o.slopeX, o.slopeZ),
            );
            break;
          case ObjectKind.rock:
            add("rock", o.x, y, o.z, toRadians(o.yaw), [1, 1, 1], scale, false);
            break;
          case ObjectKind.wall:
            add(
              "wall",
              o.x,
              y,
              o.z,
              toRadians(o.yaw),
              DEPOSIT_COLOURS[o.ore ?? DepositKind.thrumite],
              scale,
              true,
            );
            break;
        }
      }
      for (const d of region.deposits) {
        add(
          "deposit",
          d.x,
          d.groundQ / ONE,
          d.z,
          0,
          DEPOSIT_COLOURS[d.kind],
          1,
          d.cave,
        );
      }
      for (const r of region.ruins) {
        const yaw = (r.turns * Math.PI) / 2;
        const y = r.groundQ / ONE;
        const relic =
          r.relic === null ? ([0.4, 0.4, 0.45] as Rgb) : RELIC_COLOURS[r.relic];
        if (r.kind === RuinKind.wreck) {
          add(
            r.sealed ? "sealedWreck" : "wreck",
            r.x,
            y,
            r.z,
            yaw,
            [1, 1, 1],
            1,
            false,
          );
        } else if (r.kind === RuinKind.vault) {
          add("vault", r.x, y, r.z, yaw, relic, 1, true);
        } else {
          add("seal", r.x, y, r.z, yaw, relic, 1, true);
        }
      }
    }

    let total = 0;
    for (const model of this.models.values()) {
      model.count = model.data.length / INSTANCE_FLOATS;
      total += model.count;
      if (model.count === 0) continue;
      if (model.count > model.capacity || !model.instances) {
        model.instances?.destroy();
        model.capacity = Math.max(64, model.count * 2);
        model.instances = this.device.createBuffer({
          label: `instances ${model.name}`,
          size: model.capacity * INSTANCE_FLOATS * 4,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
      }
      this.device.queue.writeBuffer(
        model.instances,
        0,
        Float32Array.from(model.data),
      );
    }
    this.instances = total;
  }
}
