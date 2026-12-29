// The English string table (#135, #173): every text the game shows. Keys are
// reason codes (reason.<code>, from core's codes.ts), the client's own
// connection codes (client.*), preset labels, setting options, catalogue
// item ids (item.<id>, the tier 0-1 subset of Stage 3) and UI keys; the
// rest of the catalogue follows with Stage 4. Placeholders are
// written {name} and filled by t(). A German table would be another object
// of the same type, so the type checker finds every missing text.

import type {
  AMOUNT_OPTIONS,
  BIOME_SIZE_OPTIONS,
  ItemId,
  PresetLabel,
  RELIEF_OPTIONS,
  ReasonCode,
  WORLD_SIZE_OPTIONS,
} from "@learn-sdn-hub/automata-core";

type ReasonTexts = { readonly [C in ReasonCode as `reason.${C}`]: string };
type PresetTexts = { readonly [P in PresetLabel as `preset.${P}`]: string };
type ItemTexts = { readonly [I in ItemId as `item.${I}`]: string };
type OptionKey<
  S extends string,
  O extends readonly string[],
> = `option.${S}.${O[number]}`;
type OptionTexts = {
  readonly [
    K in
      | OptionKey<"worldSize", typeof WORLD_SIZE_OPTIONS>
      | OptionKey<"relief", typeof RELIEF_OPTIONS>
      | OptionKey<"biomeSize", typeof BIOME_SIZE_OPTIONS>
      | OptionKey<"deposits", typeof AMOUNT_OPTIONS>
      | OptionKey<"surfaceResources", typeof AMOUNT_OPTIONS>
  ]: string;
};

// the server and the backend proxy send only these codes (#166)
const reasons: ReasonTexts = {
  "reason.ok": "Done.",
  "reason.protocol.version":
    "The game has been updated. Reload the page to continue.",
  "reason.protocol.malformed":
    "The game and its server did not understand each other. Reload the page; if it happens again, tell your course staff.",
  "reason.server.unavailable":
    "The game server is not available right now. The game keeps trying to reconnect; if it stays unavailable, tell your course staff.",
  "reason.access.denied":
    "You do not have access to this game. It is not part of your assignments.",
  "reason.session.replaced":
    "The game was opened in another tab or window, so this one was disconnected.",
  "reason.permission.denied": "You are not allowed to do that in this world.",
  "reason.rate.limited": "Too many attempts. Wait a moment and try again.",
  "reason.world.notFound": "This world does not exist (any more).",
  "reason.world.full": "This world is full. Try again later.",
  "reason.invite.invalid":
    "This invite code is not valid. Check it for typos, or ask for a new one.",
  "reason.invite.expired": "This invite code has expired. Ask for a new one.",
  "reason.displayName.required":
    "Choose a display name before you enter a world.",
  "reason.server.busy":
    "The game server is busy right now. Try again in a few minutes.",
  "reason.world.limit":
    "The limit of owned worlds is reached. Delete a world or transfer one first; for a transfer, the new owner is at their limit.",
  "reason.world.deleted": "This world has been deleted.",
  "reason.world.banned": "You are banned from this world.",
  "reason.world.kicked": "You were removed from the world by a moderator.",
  "reason.settings.limit":
    "A setting is above what this game server allows. Choose a smaller value.",
  "reason.name.invalid":
    "Use 1 to 32 letters, digits, spaces or - _ . ' ; no space at the start or end and no two spaces in a row.",
  "reason.confirm.mismatch": "The name you typed is not the world's name.",
  "reason.member.notFound": "This person is not in the list any more.",
  "reason.member.notAdmin":
    "Ownership can only go to a world admin. Make them an admin first.",
  "reason.move.cancelled":
    "You moved, so you were not returned to the spawn. Stand still for 10 seconds.",
  "reason.marker.limit":
    "You already have 100 markers in this world. Remove one to add another.",
  "reason.marker.notFound": "This marker no longer exists.",
  "reason.invite.limit":
    "This world already has 50 active invite codes. Revoke one first.",
  "reason.inventory.empty": "There is nothing in that slot any more.",
  "reason.inventory.count": "That slot holds fewer items than that.",
  "reason.inventory.occupied":
    "That slot holds something else, or has no room left.",
  "reason.inventory.suitOnly": "Only a suit goes into the suit slot.",
  "reason.inventory.full": "Your inventory is full.",
  "reason.build.occupied": "Something is already built there.",
  "reason.build.notFound": "That is no longer there.",
  "reason.gather.notFound": "That is no longer there.",
  "reason.gather.reach": "That is out of reach. Move closer.",
  "reason.gather.tool":
    "Hold the right tool: an axe for trees, a pickaxe for rock, ore and deposits.",
  "reason.gather.tier": "Your pickaxe is not good enough for this.",
  "reason.gather.notSolid": "Only a pump or an extractor can tap this.",
  "reason.craft.locked": "Your team has not unlocked this recipe yet.",
  "reason.craft.station": "Stand within reach of your team's workbench.",
  "reason.craft.inputs": "You do not have everything this recipe needs.",
  "reason.build.notPlaceable": "This cannot be built here yet.",
  "reason.build.locked": "Your team has not reached this building's tier.",
  "reason.build.reach": "That is too far away.",
  "reason.build.bounds": "This is outside the area you can build in.",
  "reason.build.slope": "The ground is too steep here.",
  "reason.build.buried": "The ground is in the way here.",
  "reason.build.deposit": "An extractor has to stand on a deposit.",
  "reason.build.depositTaken": "This deposit already has an extractor.",
  "reason.build.blocked": "A tree or rock is in the way.",
  "reason.build.player": "Someone is standing there.",
  "reason.build.cost": "You do not have the materials for this.",
  "reason.build.config": "This building has no such setting.",
  "reason.protected": "This belongs to another team.",
  "reason.limit.player": "You have reached your building limit.",
  "reason.limit.team": "Your team has reached its building limit.",
  "reason.limit.world": "This world has reached its building limit.",
  "reason.container.notFound": "That container is no longer there.",
  "reason.container.reach": "That container is too far away.",
  "reason.build.anchor":
    "A belt connects only to a matching port, a support or the end of a belt.",
  "reason.build.taken": "This support already has a belt there.",
  "reason.build.steep": "Too steep: a belt rises at most 1 m every 2 m.",
  "reason.build.short": "There has to be at least 1 m of belt in between.",
  "reason.build.long": "One drag is at most 128 m long.",
  "reason.container.private": "This container is private.",
  "reason.container.readOnly": "You can only look into this container.",
  "reason.container.takeOnly":
    "You can only take items from this, not put any in.",
  "reason.container.full": "There is no room left in it.",
  "reason.container.bound":
    "Engine parts stay in your team: they cannot be dropped or put where others can take them.",
  "reason.container.noRoom": "There is no room on the ground here.",
  "reason.container.confirm":
    "This container is private. Removing it destroys what is in it.",
  "reason.plant.ground": "Saplings need natural ground above water.",
  "reason.plant.grown": "This tree has grown. Fell it with an axe.",
  "reason.team.notFound": "This player is no longer here.",
  "reason.team.member": "This player is already in your team.",
  "reason.team.inTeam":
    "This player is in another team. They have to leave it before they can join yours.",
  "reason.team.full": "This team is full.",
  "reason.team.noInvite": "This invitation is no longer valid.",
  "reason.team.confirm": "Check first what stays behind.",
  "reason.team.solo": "This is your solo team. You cannot leave it.",
  "reason.team.notAdmin": "Only an admin of the team can take it over.",
  "reason.team.joined": "A player joined your team.",
  "reason.team.left": "A player is no longer in your team.",
  "reason.team.owner": "Your team has a new owner.",
  "reason.team.removed": "You were removed from your team.",
  "reason.team.disbanded": "Your team was disbanded.",
  "reason.player.dead": "You died. You will be back in a moment.",
  "reason.use.nothing": "This item cannot be used like that.",
  "reason.use.locked": "This item works from a tier your team has not reached.",
  "reason.use.full": "You are at full health.",
  "reason.use.stopped": "You stopped before it worked. Nothing was used up.",
  "reason.chat.muted":
    "You are muted in this world. You can read the chat, but not write or ping.",
  "reason.chat.off": "The world chat is switched off in this world.",
  "reason.player.notFound": "This player is no longer in the world.",
  "reason.player.noRoom": "There is no free spot beside this player right now.",
};

// the catalogue's items (#173), the tier 0-1 subset of Stage 3
const items: ItemTexts = {
  "item.wood": "Wood",
  "item.resin": "Resin",
  "item.sapling": "Sapling",
  "item.stone": "Stone",
  "item.copperOre": "Copper ore",
  "item.coal": "Coal",
  "item.stoneAxe": "Stone axe",
  "item.stonePickaxe": "Stone pickaxe",
  "item.salve": "Salve",
  "item.scanner": "Scanner",
  "item.copperIngot": "Copper ingot",
  "item.stoneBrick": "Stone brick",
  "item.charcoal": "Charcoal",
  "item.copperWire": "Copper wire",
  "item.copperSheet": "Copper sheet",
  "item.woodenBeam": "Wooden beam",
  "item.wiredFrame": "Wired frame",
  "item.brickHousing": "Brick housing",
  "item.heatSuit": "Heat suit",
  "item.coldSuit": "Cold suit",
  "item.ironOre": "Iron ore",
  "item.limestone": "Limestone",
  "item.thrumite": "Thrumite",
  "item.sulfur": "Sulfur",
  "item.pyrelithOre": "Pyrelith ore",
  "item.sand": "Sand",
  "item.rimeglass": "Rimeglass",
  "item.ice": "Ice",
};

// the buildings a player can place in Stage 3 (rules/costs.ts
// placeableBuildings), belts, dismantle and death crates, ground piles and
// planted saplings; the rest of the catalogue follows with Stage 4 (strings.test.ts
// checks the list)
const buildings = {
  "building.furnace": "Furnace",
  "building.burnerExtractor": "Burner extractor",
  "building.woodenSupport": "Wooden support",
  "building.verticalBelt": "Vertical belt",
  "building.splitter": "Splitter",
  "building.merger": "Merger",
  "building.itemSink": "Item sink",
  "building.woodenChest": "Wooden chest",
  "building.workbench": "Workbench",
  "building.foundation": "Foundation",
  "building.ramp": "Ramp",
  "building.wall": "Wall",
  "building.roof": "Roof",
  "building.stairs": "Stairs",
  "building.railing": "Railing",
  "building.lantern": "Lantern",
  "building.dismantleCrate": "Dismantle crate",
  "building.deathCrate": "Death crate",
  "building.beltT1": "Belt",
  "building.groundPile": "Dropped items",
  "building.plantedTree": "Sapling",
} as const;

const presets: PresetTexts = {
  "preset.standard": "Standard",
  "preset.scarce": "Scarce",
  "preset.plentiful": "Plentiful",
  "preset.custom": "Custom",
};

const options: OptionTexts = {
  "option.worldSize.small": "Small",
  "option.worldSize.medium": "Medium",
  "option.worldSize.large": "Large",
  "option.relief.gentle": "Gentle",
  "option.relief.normal": "Normal",
  "option.relief.rugged": "Rugged",
  "option.biomeSize.small": "Small",
  "option.biomeSize.normal": "Normal",
  "option.biomeSize.large": "Large",
  "option.deposits.sparse": "Sparse",
  "option.deposits.normal": "Normal",
  "option.deposits.rich": "Rich",
  "option.surfaceResources.sparse": "Sparse",
  "option.surfaceResources.normal": "Normal",
  "option.surfaceResources.rich": "Rich",
};

const ui = {
  // the client's own codes, for what no server code covers
  "client.timeout": "The game server did not answer in time. Try again.",
  "client.disconnected":
    "There is no connection to the game server right now. Try again once it is back.",
  "client.connectionLost": "The connection to the game server was lost.",
  "client.authFailed": "Your login is no longer valid. Log in again to play.",

  "common.cancel": "Cancel",
  "common.close": "Close",
  "common.save": "Save",
  "common.create": "Create",
  "common.join": "Join",
  "common.later": "Later",
  "common.loading": "Loading…",
  "common.copy": "Copy",
  "common.refresh": "Refresh",
  "common.confirm": "Confirm",

  "connection.connecting": "Connecting to the game server…",
  "connection.title": "Not connected",
  "connection.retryIn": "Trying again in {seconds} s.",
  "connection.retryNow": "Try again now",
  "connection.reconnect": "Reconnect",
  "connection.reload": "Reload page",

  "gpu.title": "WebGPU is not available",
  "gpu.browsers":
    "The game needs a browser with WebGPU enabled, e.g. a current Chrome, Edge, Safari or Firefox. On Linux, WebGPU may have to be enabled in the browser settings or flags first.",
  "gpu.menuOnly":
    "You can still manage your worlds here; entering a world needs WebGPU.",
  "gpu.missing": "This browser does not provide WebGPU.",
  "gpu.noAdapter":
    "No suitable GPU adapter was found. WebGPU may be disabled in this browser, or the GPU or driver is not supported.",
  "gpu.deviceFailed": "Requesting a GPU device failed.",
  "gpu.noContext": "The canvas could not create a WebGPU context.",
  "gpu.deviceLost": "The GPU device was lost.",

  "menu.myWorlds": "My worlds",
  "menu.publicWorlds": "Public worlds",
  "menu.joinWithCode": "Join with code",
  "menu.createWorld": "Create world",
  "menu.displayName": "Display name",
  "menu.userSettings": "Settings",
  "menu.labSheet": "Lab sheet",
  "menu.players": "{count} / {max} players",
  "menu.enter": "Enter",
  "menu.entering": "Entering the world…",
  "menu.noWorldsMine":
    "You have no worlds yet. Create one, or join one with an invite code.",
  "menu.noWorldsPublic": "There are no public worlds right now.",
  "menu.worldActions": "Actions for {name}",
  "menu.settings": "World settings",
  "menu.details": "World details",
  "menu.members": "Members",
  "menu.invites": "Invite codes",
  "menu.quit": "Quit world",
  "menu.quitConfirm":
    "Quit {name}? It leaves your list; to come back you need an invite code, or for a public world the public list.",
  "menu.restore": "Restore",
  "menu.deleted": "Deleted; removed for good on {date}",
  "menu.joined": "You joined the world. It is now in My worlds.",
  "menu.displayNameSaved": "Your display name is saved.",

  "role.owner": "Owner",
  "role.admin": "Admin",
  "role.player": "Player",

  "visibility.label": "Visibility",
  "visibility.public": "Public",
  "visibility.private": "Private",
  "visibility.publicHint":
    "Listed for everyone who can open the game, with name, player count and preset; no usernames.",
  "visibility.privateHint": "Only reachable with an invite code.",

  "create.preset": "Preset",
  "presetHint.standard": "Normal deposits and surface resources.",
  "presetHint.scarce":
    "Sparse deposits and surface resources: resource management comes first.",
  "presetHint.plentiful":
    "Rich deposits and surface resources, for worlds with many players, since nothing respawns.",
  "presetHint.custom": "Deposits and surface resources as set in Advanced.",

  "setting.seed": "Seed",
  "setting.seedHint":
    "Text or a number; the same seed gives the same world. Leave empty for a random world.",
  "setting.seedTooLong": "A seed text may have at most {max} characters.",
  "setting.worldSize": "World size",
  "setting.worldSizeOption": "{size} (radius {radius} m)",
  "setting.relief": "Terrain relief",
  "setting.biomeSize": "Biome size",
  "setting.deposits": "Deposits",
  "setting.surfaceResources": "Surface resources",
  "setting.surfaceResourcesHint": "Trees, stones, branches and rock formations",

  "create.title": "Create world",
  "create.name": "World name",
  "create.advanced": "Advanced",

  "join.title": "Join with code",
  "join.code": "Invite code",
  "join.usernameNote":
    "The owner and admins of a private world can see your username, so a teacher knows their students. Other players only see your display name.",

  "displayName.title": "Choose a display name",
  "displayName.label": "Display name",
  "displayName.explain":
    "Other players see this name in every world. The owner and admins of private worlds also see your username.",

  "settings.fixed": "Fixed at creation",
  "settings.changeable": "Changeable by the owner",
  "settings.generatorVersion": "Generator version",
  "settings.name": "World name",
  "settings.maxPlayers": "Maximum players",
  "settings.perPlayer": "Buildings per player",
  "settings.perTeam": "Buildings per team",
  "settings.perWorld": "Buildings in the world",
  "settings.itemsOnDeath": "Items on death",
  "settings.itemsOnDeath.deathCrate": "Death crate",
  "settings.itemsOnDeath.keepEverything": "Keep everything",
  "settings.worldChat": "World chat",
  "settings.worldChat.on": "On",
  "settings.worldChat.off": "Off: players write to their team only",
  "settings.wholeNumber": "Enter a whole number from {min} to {max}.",
  "settings.saved": "Settings saved.",
  "settings.delete": "Delete world",
  "settings.deleteExplain":
    "The world is kept for a grace period; until then you can restore it from My worlds. Type its name to confirm.",
  "settings.deleteName": "Name of the world to delete",

  "members.title": "Members of {name}",
  "members.noDisplayName": "(no display name yet)",
  "members.you": "you",
  "members.since": "since {date}",
  "members.banned": "Banned",
  "members.mute": "Mute",
  "members.unmute": "Unmute",
  "members.muted": "Muted",
  "members.kick": "Kick",
  "members.ban": "Ban",
  "members.unban": "Unban",
  "members.clear": "Remove buildings",
  "members.cleared": "Buildings removed",
  "members.clearConfirm":
    "Remove everything {name} built for their solo team, with what is in it and without a refund? Chests that another player keeps private stay. This cannot be undone.",
  "members.makeAdmin": "Make admin",
  "members.makePlayer": "Make player",
  "members.transfer": "Transfer ownership",
  "members.kickConfirm":
    "Kick {name}? They leave the world and come back only with a valid invite code.",
  "members.banConfirm":
    "Ban {name}? They leave the world and invite codes no longer let them in, until they are unbanned.",
  "members.transferConfirm":
    "Make {name} the owner of this world? You become a world admin.",
  "members.more": "Show more",
  "members.count": "{shown} of {total}",

  "invites.title": "Invite codes for {name}",
  "invites.none": "No active invite codes.",
  "invites.validUntil": "valid until {date}",
  "invites.validFor": "Valid for",
  "invites.create": "Create code",
  "invites.revoke": "Revoke",
  "invites.copied": "Copied.",
  "invites.duration.1": "1 hour",
  "invites.duration.24": "1 day",
  "invites.duration.168": "7 days",
  "invites.duration.720": "30 days",

  "assignments.games": "Games",
  "assignments.play": "Play",

  "world.leave": "Leave world",
  "world.returnToSpawn": "Return to spawn",
  "world.returning":
    "Returning to the spawn in {seconds} s. Stand still: moving cancels it.",
  "world.loadingTerrain": "Loading the world…",
  "world.clickToPlay":
    "Click to look around. {forward} {left} {back} {right} moves, {sprint} sprints, {jump} jumps, {crouch} crouches, 1–8 or the wheel pick from the hotbar, {inventory} opens the inventory, {map} the map, {chat} the chat, Esc frees the mouse.",
  "world.clickToPlayFly":
    "Click to look around. {forward} {left} {back} {right} moves, {sprint} sprints, {jump} jumps, {crouch} crouches, {fly} flies ({jump} up, {crouch} down), 1–8 or the wheel pick from the hotbar, {inventory} opens the inventory, {map} the map, {chat} the chat, Esc frees the mouse.",
  "world.settings": "Settings",

  "world.map.title": "Map",
  "world.map.open": "Map ({key})",
  "world.map.close": "Close map",
  "world.map.help":
    "Drag to move the map, scroll to zoom. Click to place a marker or ping a spot for your team. {key} or Esc closes the map.",
  "world.map.centre": "Centre on me",
  "world.map.zoomIn": "Zoom in",
  "world.map.zoomOut": "Zoom out",
  "world.map.markerLabel": "Marker label (optional)",
  "world.map.addMarker": "Add marker",
  "world.map.ping": "Ping",
  "world.map.removeMarker": "Remove marker",
  "world.map.cancel": "Cancel",
  "world.map.markers": "{count} of {max} markers",
  "world.map.unnamedMarker": "Marker",
  "world.minimap.label": "Minimap",
  "world.minimap.show": "Show the minimap",

  "world.hotbar.label": "Hotbar",
  "world.inventory.title": "Inventory",
  "world.inventory.help":
    "Drag a stack onto another slot, or click it and then the slot. Drag it out of the window to drop it on the ground. Hold Shift to move half of it. {key} or Esc closes.",
  "world.inventory.slot": "Slot {slot}",
  "world.inventory.suit": "Suit",
  "world.inventory.empty": "empty",
  "world.inventory.close": "Close inventory",
  "world.health.label": "Health",
  "world.health.use": "Right mouse button: use it to heal {hp} HP",
  "world.health.using": "Healing",
  "world.death.title": "You died",
  "world.death.fall": "You fell too far.",
  "world.death.heat": "The heat down here was too much.",
  "world.death.cold": "The cold down here was too much.",
  "world.death.crate":
    "Your hotbar and suit stay with you. Everything else is in a death crate where you died, marked on your map.",
  "world.death.kept": "Your items stay with you.",
  "world.death.respawn": "Back at the spawn in {seconds} s",
  "world.hazard.heat":
    "Dangerous heat: you lose 5 HP a second. Get out of here, or wear a heat suit.",
  "world.hazard.cold":
    "Dangerous cold: you lose 5 HP a second. Get out of here, or wear a cold suit.",
  "world.hazard.locked":
    "{suit}: only protects you once your team reaches tier {tier}. You lose 5 HP a second.",
  "world.hazard.protected": "{suit}: you are safe in this hazard zone.",
  "world.aim.stone": "Loose stone",
  "world.aim.branch": "Branch",
  "world.aim.tree": "Tree",
  "world.aim.rock": "Rock formation",
  "world.aim.wall": "{item} formation",
  "world.aim.deposit": "{item} deposit",
  "world.aim.waterWell": "Water well",
  "world.aim.crudeOil": "Oil well",
  "world.aim.naturalGas": "Gas well",
  "world.aim.geothermalVent": "Geothermal vent",
  "world.aim.pickUp": "{key}: pick up",
  "world.aim.chop": "Hold the left mouse button to chop",
  "world.aim.mine": "Hold the left mouse button to mine",
  "world.aim.craft": "{key}: craft",
  "world.aim.otherTeam": "Another team's",
  "world.aim.otherPrivate": "Another team's · {key}: open, if it is yours",
  "world.aim.remove": "{key}: remove",
  "world.aim.cut": "{key}: remove 1 m · hold {key}: remove the whole stretch",
  "world.aim.take": "{key}: take the items",
  "world.aim.ownDeathCrate": "Your death crate",
  "world.aim.open": "{key}: open",
  "world.aim.openPrivate": "{key}: open (private)",
  "world.aim.openPublic": "{key}: open (public)",
  "world.aim.holding": "{name}: {items}",
  "world.aim.digUp": "{key}: dig up",
  "world.aim.plant": "Right mouse button: plant",
  "world.container.close": "Close container",
  "world.container.help":
    "Drag a stack to the other side, or click it and then the slot; a double-click moves it across. Hold Shift to move half of it. {key} or Esc closes.",
  "world.container.lookHelp": "{key} or Esc closes.",
  "world.container.slot": "Container slot {slot}",
  "world.container.takeAll": "Take all",
  "world.container.readOnly": "You can only look into this container.",
  "world.container.takeOnly": "You can only take items from this.",
  "world.container.access": "Who can open it",
  "world.container.team": "Team",
  "world.container.teamHelp": "Your whole team can open it.",
  "world.container.private": "Private",
  "world.container.privateHelp": "Only its owner can open it.",
  "world.container.public": "Public",
  "world.container.publicHelp": "Everyone in this world can open it.",
  "world.container.privateOf": "Private container of {owner}.",
  "world.container.confirmRemove":
    "This is {owner}'s private container. Removing it destroys everything in it.",
  "world.build.title": "Build",
  "world.build.help":
    "Choose a building, then aim where it should stand: left click places it, {rotate} turns it, right click stops building. The mouse wheel changes the height of supports and vertical belts. A belt takes two clicks: its start and its end. Removing a building with {remove} gives back its whole cost.",
  "world.build.cost": "{count} {item} ({held})",
  "world.build.costPerMetre": "{cost} per metre",
  "world.build.locked": "Locked until your team reaches tier {tier}.",
  "world.build.cannotPay": "Not enough materials.",
  "world.build.stop": "Stop building",
  "world.build.placeHint":
    "Left click: place · {rotate}: turn · right click: stop",
  "world.build.placeTallHint":
    "Left click: place · wheel: height ({height} m) · {rotate}: turn · right click: stop",
  "world.build.startHint":
    "Left click: start here · wheel: height ({height} m) · right click: stop",
  "world.build.endHint":
    "Left click: build {metres} m · {rotate}: corner · wheel: height ({height} m) · right click: back",
  "world.build.aimHint": "Aim at the ground within 24 m.",
  "world.build.lost": "{count} stones or branches will not fit and are lost.",
  "world.craft.title": "Crafting",
  "world.craft.hand": "By hand",
  "world.craft.workbench": "At the workbench",
  "world.craft.needWorkbench":
    "Stand within reach of your team's workbench to craft these.",
  "world.craft.input": "{count} {item} ({held})",
  "world.craft.lockedItems": "Locked: your team needs to obtain {items} first.",
  "world.craft.lockedTier": "Locked until your team reaches tier {tier}.",
  "world.craft.craft": "Craft",
  "world.craft.button": "Craft {item}",
  "world.craft.help":
    "Click to craft one, Shift-click to craft as many as you can.",

  "chat.title": "Chat",
  "chat.channel.team": "Team",
  "chat.channel.world": "World",
  "chat.to.team": "To your team",
  "chat.to.world": "To everyone in this world",
  "chat.help": "Tab: switch to {channel} · Enter: send · Esc: close",
  "chat.tooLong": "{count} of at most {max} characters",
  "ping.you": "You",
  "ping.label": "{name} · {metres} m",
  "players.open": "Players",
  "players.title": "Players in this world",
  "players.goTo": "Go to",
  "players.goToName": "Go to {name}",
  "team.open": "Team",
  "team.title": "Team {name}",
  "team.soloHelp":
    "This is your solo team. Invite someone, and once they accept, it becomes your shared team, with everything you have built. Later you can always leave it for a new solo team.",
  "team.name": "Team name",
  "team.rename": "Rename",
  "team.members": "Members",
  "team.role.owner": "Owner",
  "team.role.admin": "Admin",
  "team.role.member": "Member",
  "team.away": "not in the world",
  "team.makeAdmin": "Make admin",
  "team.makeMember": "Make member",
  "team.remove": "Remove",
  "team.removeConfirm":
    "Remove {name} from the team? They return to their solo team. What they built stays with this team.",
  "team.invitePlayers": "Invite players in this world",
  "team.nobody": "Nobody else is here right now.",
  "team.invite": "Invite",
  "team.invited": "invited, {time} left",
  "team.invite.label": "Invitation to {team}",
  "team.invite.text": "{from} invites you to the team {team} ({time} left)",
  "team.invite.esc": "Press Esc to answer.",
  "team.invite.accept": "Accept",
  "team.invite.decline": "Decline",
  "team.join.title": "Join the team {team}?",
  "team.join.shares":
    "You share everything the team has built, and each other's unlocked recipes. Your items stay with you.",
  "team.join.staying":
    "Buildings that stay with your solo team: {count}. You cannot open or change them until you return to it.",
  "team.join.phases":
    "Engine phases this team has not completed yet: {phases}. You play at the team's level until you return to your solo team.",
  "team.join.confirm": "Join team",
  "team.leave": "Leave team",
  "team.leave.title": "Leave the team {name}?",
  "team.leave.disbands":
    "This team has no admin who could take it over, so leaving disbands it: every member returns to their solo team.",
  "team.leave.returning":
    "Buildings that go to your solo team, because you built them: {count}.",
  "team.leave.others":
    "Buildings that go to the solo teams of others, who built them: {count}.",
  "team.leave.staying":
    "Buildings you built that stay with the team: {count}. You cannot open or change them any more.",
  "team.leave.chests":
    "Private chests of yours that stay behind: {count}. You can still open and empty them until they are removed.",
  "team.leave.phases":
    "Engine phases the team completed before you joined: {phases}. They do not count for your solo team.",
  "team.leave.keeps":
    "Your items and the team's unlocked recipes go with you to your solo team.",
  "team.leave.successor": "New owner",
  "team.leave.random": "A random admin",
  "team.leave.disband": "Leave and disband",
  "team.news.joined": "{name} joined your team.",
  "team.news.left": "{name} is no longer in your team.",
  "team.news.owner": "{name} is your team's owner now.",
  "team.news.removed":
    "You were removed from the team {name} and are back in your solo team.",
  "team.news.disbanded":
    "The team {name} was disbanded. You are back in your solo team.",

  "world.give.open": "Give items",
  "world.give.title": "Give items (development)",
  "world.give.explain":
    "Only on a game server started with AUTOMATA_DEV_COMMANDS=1. Given items count as obtained for your team.",
  "world.give.item": "Item",
  "world.give.count": "Count",
  "world.give.submit": "Give",
  "world.give.added": "{count} × {item} added.",

  "settings.title": "Settings",
  "settings.keys": "Keys",
  "settings.action.forward": "Move forward",
  "settings.action.back": "Move back",
  "settings.action.left": "Move left",
  "settings.action.right": "Move right",
  "settings.action.jump": "Jump",
  "settings.action.sprint": "Sprint",
  "settings.action.crouch": "Crouch",
  "settings.action.fly": "Fly (platform admins)",
  "settings.action.map": "Map",
  "settings.action.inventory": "Inventory",
  "settings.action.interact": "Pick up and use",
  "settings.action.buildMenu": "Build menu",
  "settings.action.rotate": "Turn the building",
  "settings.action.drop": "Drop items",
  "settings.action.chat": "Chat",
  "settings.action.ping": "Ping a spot for your team",
  "settings.action.remove": "Remove a building",
  "settings.rebind": "Change the key for {action}",
  "settings.pressKey": "Press a key for this action. Esc cancels.",
  "settings.keyInUse": "{key} is already used for {action}.",
  "settings.toggle.sprint": "Sprint: press once to start and again to stop",
  "settings.toggle.crouch": "Crouch: press once to start and again to stop",
  "settings.mouseSensitivity": "Mouse sensitivity",
  "settings.fieldOfView": "Field of view (degrees across)",
  "settings.alwaysDay": "Always day",
  "settings.minimap": "Show the minimap",
  "settings.minimapCorner": "Minimap corner",
  "settings.corner.top-left": "Top left",
  "settings.corner.top-right": "Top right",
  "settings.corner.bottom-left": "Bottom left",
  "settings.corner.bottom-right": "Bottom right",
  "settings.device": "On this device",
  "settings.deviceNote":
    "View distance and graphics quality are kept on this device and apply the next time you enter a world.",
  "settings.viewDistance": "View distance",
  "settings.metres": "{metres} m",
  "settings.quality": "Graphics quality",
  "settings.quality.low": "Low",
  "settings.quality.medium": "Medium",
  "settings.quality.high": "High",
  "settings.reset": "Reset to defaults",

  "labSheet.title": "Lab sheet",
  "labSheet.loadFailed": "The lab sheet could not be loaded.",
} as const satisfies Record<string, string>;

export const en = {
  ...reasons,
  ...presets,
  ...options,
  ...items,
  ...buildings,
  ...ui,
};

export type StringKey = keyof typeof en;
