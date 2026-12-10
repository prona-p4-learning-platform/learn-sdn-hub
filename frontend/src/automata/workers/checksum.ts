// A checksum of a terrain worker's result, for comparing what two clients
// generate (Stage 2 Task 8: mesh checksums from both workers). Used only by
// the development hook `automataDebug.workerChecksum`.
//
// FNV-1a (32 bits) over a canonical walk: typed arrays by their bytes,
// objects by their keys in sorted order, other values by their JSON text.
// `ms`, the worker's timing, differs between runs and is skipped.

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function mixByte(hash: number, byte: number): number {
  return Math.imul(hash ^ byte, FNV_PRIME) >>> 0;
}

function mixText(hash: number, text: string): number {
  let h = hash;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h = mixByte(h, code & 0xff);
    h = mixByte(h, code >>> 8);
  }
  return h;
}

function mix(hash: number, value: unknown): number {
  if (ArrayBuffer.isView(value)) {
    let h = mixText(hash, `${value.constructor.name}:${value.byteLength}:`);
    const bytes = new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    );
    for (const byte of bytes) h = mixByte(h, byte);
    return h;
  }
  if (Array.isArray(value)) {
    let h = mixText(hash, `[${value.length}:`);
    for (const item of value) h = mix(h, item);
    return mixText(h, "]");
  }
  if (value !== null && typeof value === "object") {
    let h = mixText(hash, "{");
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) {
      if (key === "ms") continue;
      h = mix(mixText(h, `${key}:`), record[key]);
    }
    return mixText(h, "}");
  }
  return mixText(hash, `${JSON.stringify(value) ?? "undefined"};`);
}

export function resultChecksum(value: unknown): string {
  return mix(FNV_OFFSET, value).toString(16).padStart(8, "0");
}
