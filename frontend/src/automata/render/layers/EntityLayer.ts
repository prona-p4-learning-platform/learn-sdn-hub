// Placed entities (Stage 3 Task 2), instanced per model (ModelBatch.ts): one
// instance per entity of the model of its kind and height, or a belt's
// geometry (entityModels.ts). The instances are rebuilt when the entities
// change. Entities in caves are dark like the rock around them.

import type { Entity } from "@learn-sdn-hub/automata-core";

import type { EntityState } from "../../world/entities";
import type { Camera } from "../camera";
import { entityInstances } from "../entityModels";
import type { FrameUniforms } from "../frameUniforms";
import type { RenderLayer } from "../Renderer";
import type { Underground } from "../underground";
import { ModelBatch } from "./ModelBatch";

export class EntityLayer implements RenderLayer {
  private readonly batch: ModelBatch;
  // per entity, since finding the surface above it takes a while; a changed
  // entity is another object
  private readonly dark = new WeakMap<Entity, number>();
  private builtVersion = -1;

  constructor(
    device: GPUDevice,
    format: GPUTextureFormat,
    camera: Camera,
    frame: FrameUniforms,
    private readonly entities: EntityState,
    private readonly underground: Underground,
  ) {
    this.batch = new ModelBatch(device, format, camera, frame, "entities");
  }

  get instances(): number {
    return this.batch.instances;
  }

  draw(pass: GPURenderPassEncoder): void {
    const moved = this.batch.follow();
    if (moved || this.builtVersion !== this.entities.version) {
      this.builtVersion = this.entities.version;
      this.batch.upload(
        entityInstances(
          this.entities.set.values(),
          this.batch.anchorX,
          this.batch.anchorZ,
          (entity) => this.darkOf(entity),
        ),
      );
    }
    this.batch.draw(pass);
  }

  destroy(): void {
    this.batch.destroy();
  }

  private darkOf(entity: Entity): number {
    let dark = this.dark.get(entity);
    if (dark === undefined) {
      const { x, y, z } = entity.cell;
      dark = this.underground(x, y, z);
      this.dark.set(entity, dark);
    }
    return dark;
  }
}
