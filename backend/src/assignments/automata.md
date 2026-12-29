# Automata

Automata is a multiplayer factory game in a shared, persistent 3D world. You and
other players gather resources, build machines, connect them with belts, pipes
and power lines, and grow an automated factory together, phase by phase.

> The game is under construction. This version has worlds to explore,
> gathering, crafting and building; machines and belts can be built but do not
> work yet.

## Starting

Click **Play** next to _Automata_ in the assignment list. The main menu offers:

- **My worlds**: the worlds you own or have joined.
- **Public worlds**: worlds anyone can join.
- **Join with code**: enter an invite code you received for a world.
- **Create world**: start a new world; you become its owner.

The first time you start the game, you choose a display name. Other players see
only this name, never your username.

## Worlds and roles

The **owner** of a world changes its settings (name, public or private, maximum
players, building limits, items on death, world chat), appoints world admins,
can hand the world over to a world admin, and can delete the world. A deleted
world is kept for a grace period (7 days by default), during which its owner can
restore it.

**World admins** create and revoke invite codes and can kick or ban players. A
kicked player can come back with a valid invite code; a banned player cannot,
and leaves their team. The owner and admins can then also remove everything the
player built for their solo team. They can also **mute** a player, who then
reads the chat but neither writes nor pings until the mute is lifted.

Owners and admins find these in a world's menu in **My worlds** and, inside the
world, in the menu that Esc shows.

The owner and the admins of a **private** world see the usernames of its
players, so a teacher knows who is in their class world. In public worlds,
everyone sees only display names.

## Teams

What you build belongs to your team: only its members open, change or remove it.
At first you are in your **solo team**, on your own. **Team** in the world menu
shows your team and invites players who are in the same world.

- **Inviting.** An invitation lasts 5 minutes, while both of you stay in the
  world. Once the first player accepts, your solo team becomes a shared team,
  with everything you have built, and you share your unlocked recipes.
- **Joining.** An invitation shows at the top of the screen; press Esc to accept
  or decline it. Buildings of your solo team stay with it, and you cannot use
  them until you return to it. If you are in a shared team already, leave it
  first.
- **Roles.** The team's owner renames the team, appoints admins and removes
  members. Admins invite players and remove members.
- **Leaving.** You return to your solo team. What you built for the team stays
  with the team; your items and the unlocked recipes go with you. A private
  chest you leave behind is still yours to open and empty, until the team
  removes it. An owner who leaves chooses an admin as the new owner. Without an
  admin the team is disbanded, and every building goes to the solo team of the
  player who built it.

The game says what stays behind before you join or leave.

## Chat and pings

T opens the chat at the bottom left. Tab switches between your **team** and
everyone in the **world**, Enter sends the line and goes back to the game, and
Esc closes the chat without sending. New messages show for 10 seconds while you
play; the open chat shows the earlier ones too.

- Only your team reads the team chat, not even the world's owner does.
- When you enter a world, you see its last messages. They are not stored: once
  nobody is in the world, they are soon gone.
- The owner can switch the world chat off in the world settings. The team chat
  stays on.

**Pings** show your team a spot. V pings what the crosshair points at; on the
map, click the spot and then **Ping**. For 10 seconds your team sees it in the
world, on the map and on the minimap, with your name and the distance.

**Players** in the world menu shows who is in the world.

## Controls

| Action                                 | Control                  |
| -------------------------------------- | ------------------------ |
| Capture the mouse                      | click into the game view |
| Look around                            | mouse                    |
| Move                                   | W, A, S, D               |
| Sprint                                 | hold Shift               |
| Jump                                   | Space                    |
| Crouch                                 | hold C                   |
| Open or close the map                  | M                        |
| Open or close the build menu           | Q                        |
| Place the chosen building              | left click               |
| Build a belt                           | left click start and end |
| Turn a building, flip a belt's corner  | R                        |
| Height of supports and vertical belts  | mouse wheel              |
| Stop building, give up a belt's start  | right click              |
| Remove a building                      | X                        |
| Remove 1 m of a belt, a whole stretch  | tap X, hold X            |
| Open a chest, empty a pile or crate    | E                        |
| Drop the stack in hand                 | G                        |
| Open the chat                          | T                        |
| Ping a spot for your team              | V                        |
| Plant the sapling in hand              | right click              |
| Use the salve in hand                  | right click              |
| Release the mouse, show the world menu | Esc                      |

These are the default keys; the settings change them (see below). Inside a
world, this lab sheet opens from **Lab sheet** in the world menu.

The hotbar and the inventory show icons: rest the mouse on one to read its name;
the name of the item in your hand is above the hotbar. Other players see what you
hold.

## Building

Q opens the build menu: every building you can place, what it costs and how
much of each item you carry. Greyed buildings need a higher tier or more
materials. Choose one, and a see-through copy follows the crosshair up to
24 m away: green where it may stand, red where it may not, with the reason
under the crosshair. Left click places it and takes the cost from your
inventory, R turns it, right click stops building.

- Most buildings need ground that varies by at most 1 m under them, or other
  buildings underneath; foundations and ramps may sink partly into the
  ground and need nothing underneath, so they level out slopes.
- Trees and rock formations are in the way; loose stones and branches under
  a building go into your inventory, and what does not fit is lost.
- A burner extractor stands on a deposit, one extractor per deposit.
- Nothing is placed where a player stands.
- Coloured frames show where belts connect: blue goes in, red takes fuel,
  orange comes out.
- A railing stands on one edge of its strip; R turns it to the side you want.
- Lanterns light about 14 m around them at night, without power.

**Belts** take two clicks: one on the start, one on the end. Each is the
opening of a machine, a support, the end of another belt, or the ground, where
a support is added. You can walk and look around in between; right click gives
up the start. An end that is not in line with the start gives one corner, and
R flips which way the belt goes first. Supports stand at most 16 m apart and
are added on their own; the cost under the crosshair includes them. A belt
rises at most 1 m every 2 m. The mouse wheel raises a belt's free ends, and
sets the height of supports (up to 8 m) and vertical belts (up to 16 m) before
you place them. On uneven ground a machine sinks in a little and its openings
may end up in the grass; put it on foundations to avoid that. Lanterns and
railings do not sink in.

X removes the building under the crosshair and gives back its whole cost. On a
belt, a tap removes the metre you aim at, and holding X removes everything up
to the next support or machine on both sides. Belts stay when their support or
machine is removed, and connect again when it is put back.
What does not fit into your inventory is left in a dismantle crate where the
building stood; E on the crate takes as much as fits, and the empty crate
disappears. Only your team and the world's owner may remove your buildings or
take from your crates. A world has limits on how many buildings each player,
each team and the whole world may have, ground piles and planted saplings
included; the owner sets them in the world settings.

## Chests, piles and saplings

**Chests.** E opens a chest, with your inventory beside it. Drag stacks across,
or click a stack and then a slot; a double-click moves a stack across, and
holding Shift moves half of it. A new chest is open to your team. Below its
slots you set who can open it:

- **Team:** everyone in your team.
- **Private:** only you, not even the team's or the world's owner. They can
  still remove the chest, which destroys what is in it; the game asks them
  first.
- **Public:** everyone in the world, to take and to put in. Engine parts, such
  as wired frames, do not go into public chests.

If you remove a chest yourself, you get what is in it back.

**Dropping.** G drops the stack in your hand, and dragging a stack out of the
inventory window drops it too. It lies in a pile at your feet, for everyone to
take: E takes what fits, and a window shows what is left. What you gather with a
full inventory also drops into a pile, and gathering stops. Engine parts cannot
be dropped.

**Saplings.** Felled trees give saplings. Hold one, aim at natural ground within
5 m and right-click to plant it. It grows into a tree in 10 minutes, even while
nobody is in the world. X digs a sapling up again; the grown tree is felled with
an axe, by your team or the world's owner only.

## Health

You have 100 health points (HP); the bar above the hotbar shows them.

- **Falls** of up to 5 m are harmless. Beyond that, each metre costs 10 HP, so a
  fall of 15 m kills you at full health. Water at least 0.5 m deep breaks a
  fall.
- **Hazard zones**, hot caves deep under the desert and cold ones deep under the
  tundra, cost 5 HP a second. A warning at the top of the screen tells you when
  you are in one. Later in the game, a heat suit or a cold suit protects you.
- **Healing.** After 10 seconds without damage your health slowly comes back. A
  salve, made from resin at the workbench, heals 40 HP: take it in hand and
  right-click once. It works after a second, and you can keep walking. If you
  take something else in hand before that, it stops and the salve is not used
  up.

If you die, you are back at the spawn after 5 seconds, with full health. Your
hotbar and your suit stay with you; everything else is in a **death crate**
where you died. Your map marks it, and E on the crate takes the items back. Your
team and the world's owner can empty it too. The owner of a world can change
this in the world settings, so that players keep everything.

## Map

The map (M, or **Map** in the world menu) shows the area you have explored:
everything within about 160 m of where you have been. Drag to move it and scroll
to zoom. Click on the map to place a marker with an optional label, or to ping
the spot for your team; the list next to the map removes markers. Each player
has up to 100 markers per world, and only they see them. It also marks your
death crates until they are empty.
The minimap shows the area around you, in the top right corner unless the
settings put it in another one; the world menu or the settings hide or show it.

## Settings

**Settings** in the main menu or in the world menu opens your settings:

- the key for each action: click the key shown, then press the new one (Esc
  cancels; a key another action already uses is refused);
- sprint and crouch by holding the key or by pressing it once to start and
  again to stop;
- mouse sensitivity, field of view, always day, the minimap and its corner.

These follow you to every device you sign in on. View distance and graphics
quality depend on your computer, so they are kept on this device only and
apply the next time you enter a world.

## Browser

The game draws with WebGPU. Use a current Chrome, Edge, Safari or Firefox. On
Linux, WebGPU may have to be enabled in the browser settings or flags first. If
your browser has no WebGPU, the game tells you so; the main menu still works.

Firefox on Linux with Wayland drops the part of each mouse report that is
smaller than a pixel
([Firefox bug 1990345](https://bugzilla.mozilla.org/show_bug.cgi?id=1990345)):
slow mouse movements barely turn the view, and at very high polling rates (such
as 8 kHz) turning gets stuck. There, set the mouse's pointer speed in the
desktop settings to the default (not slower) with flat acceleration, and lower
the mouse's DPI instead if that is too fast. A polling rate of 1 kHz also helps.
