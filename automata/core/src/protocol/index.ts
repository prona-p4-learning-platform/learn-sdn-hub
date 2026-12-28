import { type BinaryMessage, decodeBinary, encodeBinary } from "./binary";
import { type ControlMessage, decodeControl, encodeControl } from "./control";
import { type MessageType, Tag, decodeFrame, isControlTag } from "./framing";

export * from "./binary";
export * from "./codes";
export * from "./control";
export * from "./fields";
export * from "./framing";
export * from "./lobbyData";

export type Message = ControlMessage | BinaryMessage;

function isBinaryMessage(message: Message): message is BinaryMessage {
  return !isControlTag(Tag[message.type]);
}

export function encodeMessage(message: Message): Uint8Array {
  return isBinaryMessage(message)
    ? encodeBinary(message)
    : encodeControl(message);
}

// throws a ProtocolError for anything that is not a valid frame and message
export function decodeMessage(bytes: Uint8Array): Message {
  const { tag, payload } = decodeFrame(bytes);
  return isControlTag(tag)
    ? decodeControl(tag, payload)
    : decodeBinary(tag, payload);
}

// who sends what; a receiver treats a message from the wrong side as
// malformed (Hello goes both ways)
const fromClient: ReadonlySet<MessageType> = new Set<MessageType>([
  "Hello",
  "ListWorlds",
  "CreateWorld",
  "JoinWithCode",
  "EnterWorld",
  "LeaveWorld",
  "UpdateWorldSettings",
  "CreateInvite",
  "RevokeInvite",
  "ListInvites",
  "ListMembers",
  "SetWorldRole",
  "Kick",
  "Ban",
  "Unban",
  "TransferOwnership",
  "DeleteWorld",
  "RestoreWorld",
  "SetDisplayName",
  "QuitWorld",
  "GetWorld",
  "GetProfile",
  "SaveSettings",
  "RemoveBuildings",
  "Mute",
  "Unmute",
  "ReturnToSpawn",
  "AddMapMarker",
  "RemoveMapMarker",
  "Inventory",
  "Build",
  "Container",
  "Gather",
  "Craft",
  "Team",
  "Chat",
  "Player",
  "Move",
  "SubscribeRegions",
]);

const fromServer: ReadonlySet<MessageType> = new Set<MessageType>([
  "Hello",
  "Notice",
  "Result",
  "WorldList",
  "Welcome",
  "PlayerStates",
  "PlayerJoined",
  "PlayerLeft",
  "PositionCorrection",
  "MapMarkers",
  "ExploredTiles",
  "InventoryView",
  "RegionSnapshot",
  "EntityAdded",
  "EntityRemoved",
  "EntityUpdated",
  "Unlocks",
  "GatherProgress",
  "ObjectHarvested",
  "ContainerView",
  "TeamView",
  "Health",
  "ChatMessage",
  "Ping",
]);

export function isClientMessage(message: Message): boolean {
  return fromClient.has(message.type);
}

export function isServerMessage(message: Message): boolean {
  return fromServer.has(message.type);
}
