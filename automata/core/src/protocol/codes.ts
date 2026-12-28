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
  "build.notPlaceable", // Build: players do not place this kind: runs (dragged instead), the engine link (yet), crates
  "build.locked", // Build: the building is above the team's tier (#64)
  "build.reach", // Build: the footprint or the entity is beyond the build reach (#52)
  "build.bounds", // Build: beyond the world's radius, the build ceiling or bedrock (#132)
  "build.slope", // Build: the ground under the footprint varies by more than 1 m (#58)
  "build.buried", // Build: a foundation or ramp completely inside the terrain (#59)
  "build.deposit", // Build: an extractor needs a solid deposit under it (#72, #230)
  "build.depositTaken", // Build: the deposit has its extractor (#72)
  "build.blocked", // Build: a tree or formation stands in the footprint (#39)
  "build.player", // Build: a player stands in the footprint (#104)
  "build.cost", // Build: the inventory cannot pay the cost (#1, #56)
  "build.config", // Build: a setting this kind does not have
  "protected", // another team's building: only its team and the world owner change it (#24, #72)
  "limit.player", // Build: the player's building limit is reached (#87)
  "limit.team", // Build: the team's building limit is reached (#87)
  "limit.world", // Build: the world's building limit is reached (#87)
  "container.notFound", // Container: no container with this id
  "container.reach", // Container: the container is out of reach
  "build.anchor", // Build{drag}: no port, support or belt end to connect to there, or its flow is the wrong way (#98, #217)
  "build.taken", // Build{drag}: the support already has a belt in or out
  "build.steep", // Build{drag}: a belt would rise more than 1 m per 2 m (#60)
  "build.short", // Build{drag}: less than a metre of belt between two anchors
  "build.long", // Build{drag}: longer than one drag may be (MAX_DRAG)
  "container.private", // Container, Build{remove}: another player's private container (#28)
  "container.readOnly", // Container: a platform admin looks, but takes and puts nothing (#31)
  "container.takeOnly", // Container{put}: a dismantle crate only gives, and a private container after its owner left the team (#93)
  "container.full", // Container{put}: nothing fits
  "container.bound", // Container, Inventory{drop}: engine parts and relics stay in the team (#141)
  "container.noRoom", // Inventory{drop}, Gather: no free spot for a pile near the player
  "container.confirm", // Build{remove}: destroys what is in another player's private container; ask first (#32)
  "plant.ground", // Build{plant}: saplings need natural ground above water (#41)
  "plant.grown", // Build{remove}: a planted tree is felled, not dug up
  "team.notFound", // Team: no such player in the world, or no such member of the team
  "team.member", // Team{invite}: the player is in this team already
  "team.inTeam", // Team{invite}: the player is in another shared team and has to leave it first (#243)
  "team.full", // Team{invite, accept}: the team has MAX_TEAM_MEMBERS members
  "team.noInvite", // Team{accept, decline}: no such invitation, or it has ended
  "team.confirm", // Team{accept, leave}: says what stays behind; ask first (#68)
  "team.solo", // Team{leave}: a solo team cannot be left (#29)
  "team.notAdmin", // Team{leave}: only an admin of the team takes over (#33)
  "team.joined", // TeamView note: this player joined the team
  "team.left", // TeamView note: this player is no longer in the team
  "team.owner", // TeamView note: this player owns the team now (#33)
  "team.removed", // TeamView note: you were removed from this team (#97)
  "team.disbanded", // TeamView note: this team was disbanded (#37)
  "player.dead", // any in-world action but map markers and Team: the player is dead and comes back soon (#146)
  "use.nothing", // Player{useItem}: the item in hand does not heal
  "use.locked", // Player{useItem}: the item is above the team's tier (#141)
  "use.full", // Player{useItem}: health is full, so nothing is used up
  "use.stopped", // Player{useItem}: another item in hand, or death, before the second was over (#247)
  "chat.muted", // Chat: a world admin muted the player (#107, #250)
  "chat.off", // Chat{say}: the world's owner switched the world chat off (#107)
  "player.notFound", // Player{goTo}: no other player with this id in the world
  "player.noRoom", // Player{goTo}: nowhere to stand beside them (#228)
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];

const knownCodes: ReadonlySet<string> = new Set(REASON_CODES);

export function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === "string" && knownCodes.has(value);
}
