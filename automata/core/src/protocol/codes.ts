// Reason codes: the server and the backend proxy never send display text,
// only these codes; the frontend's string table gives each one its text
// (#166, #173). GatherProgress sends a code as its index here, so the
// order is part of the wire protocol: append only.
export const REASON_CODES = [
  "ok",

  // connection
  "protocol.version", // Hello with a different protocol version
  "protocol.malformed", // a frame or message the receiver cannot accept
  "server.unavailable", // no world server configured or reachable (proxy), or its store fails
  "access.denied", // the game assignment is not in the user's list (proxy, review A4)
  "session.replaced", // the same user opened a newer session (#181)

  // requests
  "permission.denied",
  "rate.limited",
  "world.notFound",
  "world.full",
  "invite.invalid",
  "invite.expired",
  "displayName.required", // EnterWorld before the user chose a display name (#182)
  "server.busy", // the loaded-world cap is reached and no world is empty (#183)
  "world.limit", // the (new) owner already owns AUTOMATA_MAX_WORLDS_PER_USER worlds (#44)
  "world.deleted", // the world waits for its purge (#44, #188); as a Notice: the session's world was deleted (#187)
  "world.banned", // the caller is banned from the world; as a Notice: banned while inside it (#187)
  "world.kicked", // Notice: the session was kicked out of its world (#187)
  "settings.limit", // a setting is above this server's cap (#23, #87)
  "name.invalid", // a world or display name breaks the character rules (#190)
  "confirm.mismatch", // DeleteWorld's confirmName is not the world's name (#44)
  "member.notFound", // no member, or for Unban no banned user, with this memberId
  "member.notAdmin", // ownership goes only to a world admin (#44)
  "invite.limit", // the world already has 50 active invite codes (#191)

  // in world
  "move.cancelled", // ReturnToSpawn: the player moved while waiting (#210)
  "marker.limit", // AddMapMarker: the player already has 100 markers in this world
  "marker.notFound", // RemoveMapMarker: the player has no marker with this id
  "inventory.empty", // Inventory: the slot to move from holds nothing
  "inventory.count", // Inventory: more items than the slot holds
  "inventory.occupied", // Inventory: another item, or no room, in the slot to split onto
  "inventory.suitOnly", // Inventory: only a suit goes into the suit slot (#145)
  "inventory.full", // nothing fits into the inventory (give; Task 3: picking up)
  "build.occupied", // Build: a cell of the footprint is taken (Task 4: also players and terrain)
  "build.notFound", // Build: no entity with this id
  "gather.notFound", // Gather: no such object or deposit, or it is gone (#20)
  "gather.reach", // Gather: the target is out of reach (rules/reach.ts)
  "gather.tool", // Gather: the item in hand is not the tool the target needs
  "gather.tier", // Gather: the pickaxe is below the target's tier (#17)
  "gather.notSolid", // Gather: wells and vents need their machines (#84, #93)
  "craft.locked", // Craft: the team has not unlocked the recipe (#18, #64)
  "craft.station", // Craft: no workbench of the team within reach (#110)
  "craft.inputs", // Craft: the inventory lacks inputs
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];

const knownCodes: ReadonlySet<string> = new Set(REASON_CODES);

export function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === "string" && knownCodes.has(value);
}
