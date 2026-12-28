// Every WebSocket frame between the frontend and the world server is binary:
// a u8 tag naming the message, then its payload (#166, spec section 7).
// Tags 0x00-0x3F are control messages with a UTF-8 JSON payload (control.ts),
// tags 0x40-0xFF binary messages with little-endian fields (binary.ts).

export const MAX_FRAME_BYTES = 64 * 1024;

// thrown for every frame or message that breaks the protocol, on encode
// (a bug on this side) and on decode (the peer sent something invalid; the
// receiver closes the connection, spec section 19)
export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProtocolError";
  }
}

export const Tag = {
  // session; the backend proxy writes Notice frames itself, since it does
  // not import core (#162): keep Notice at 0x02 with a JSON { code } payload
  Hello: 0x01,
  Notice: 0x02,
  Result: 0x03,

  // lobby (main menu)
  ListWorlds: 0x10,
  WorldList: 0x11,
  CreateWorld: 0x12,
  JoinWithCode: 0x13,
  EnterWorld: 0x14,
  LeaveWorld: 0x15,
  UpdateWorldSettings: 0x16,
  CreateInvite: 0x17,
  RevokeInvite: 0x18,
  ListInvites: 0x19,
  ListMembers: 0x1a,
  SetWorldRole: 0x1b,
  Kick: 0x1c,
  Ban: 0x1d,
  Unban: 0x1e,
  TransferOwnership: 0x1f,
  DeleteWorld: 0x20,
  RestoreWorld: 0x21,
  SetDisplayName: 0x22,
  QuitWorld: 0x23,
  GetWorld: 0x24,
  GetProfile: 0x25,
  SaveSettings: 0x26,
  RemoveBuildings: 0x27,
  Mute: 0x28,
  Unmute: 0x29,

  // in world, control (0x30-0x3F): the backend and the world server's host
  // hand these to the session's world worker undecoded, like binary frames
  ReturnToSpawn: 0x30,
  AddMapMarker: 0x31,
  RemoveMapMarker: 0x32,
  MapMarkers: 0x33, // server → client, written by the world worker
  // from Stage 3 on, one tag per subject with an op field (2026-12-10
  // refinement entry); 0x3f is the last free one
  Inventory: 0x34,
  Gather: 0x35,
  Craft: 0x36,
  Build: 0x37,
  Container: 0x38,
  Team: 0x39,
  Chat: 0x3a,
  Player: 0x3b,
  Unlocks: 0x3c, // server → client, written by the world worker
  TeamView: 0x3d, // server → client, written by the world worker
  ChatMessage: 0x3e, // server → client, written by the world worker

  // in world, binary
  Welcome: 0x40,
  Move: 0x41,
  PlayerStates: 0x42,
  PlayerJoined: 0x43,
  PlayerLeft: 0x44,
  PositionCorrection: 0x45,
  ExploredTiles: 0x46,
  InventoryView: 0x47,
  SubscribeRegions: 0x48,
  RegionSnapshot: 0x49,
  EntityAdded: 0x4a,
  EntityRemoved: 0x4b,
  EntityUpdated: 0x4c,
  GatherProgress: 0x4d,
  ContainerView: 0x4e,
  Health: 0x4f,
  ObjectHarvested: 0x50,
  Ping: 0x51,
} as const;

// in-world control tags, for routing
export function isWorldControlTag(tag: number): boolean {
  return tag >= 0x30 && tag <= 0x3f;
}

export type MessageType = keyof typeof Tag;

const typeByTag = new Map<number, MessageType>(
  (Object.keys(Tag) as MessageType[]).map((type) => [Tag[type], type]),
);

export function messageTypeOf(tag: number): MessageType | undefined {
  return typeByTag.get(tag);
}

export function isControlTag(tag: number): boolean {
  return tag <= 0x3f;
}

function hex(tag: number): string {
  return `0x${tag.toString(16).padStart(2, "0")}`;
}

export function encodeFrame(tag: number, payload: Uint8Array): Uint8Array {
  if (!typeByTag.has(tag)) {
    throw new ProtocolError(`unknown tag ${hex(tag)}`);
  }
  if (1 + payload.length > MAX_FRAME_BYTES) {
    throw new ProtocolError(
      `frame of ${1 + payload.length} bytes exceeds ${MAX_FRAME_BYTES}`,
    );
  }

  const frame = new Uint8Array(1 + payload.length);
  frame[0] = tag;
  frame.set(payload, 1);
  return frame;
}

// the payload is a view into the given bytes, not a copy
export function decodeFrame(bytes: Uint8Array): {
  tag: number;
  payload: Uint8Array;
} {
  if (bytes.length === 0) {
    throw new ProtocolError("empty frame");
  }
  if (bytes.length > MAX_FRAME_BYTES) {
    throw new ProtocolError(
      `frame of ${bytes.length} bytes exceeds ${MAX_FRAME_BYTES}`,
    );
  }

  const tag = bytes[0];
  if (!typeByTag.has(tag)) {
    throw new ProtocolError(`unknown tag ${hex(tag)}`);
  }
  return { tag, payload: bytes.subarray(1) };
}
