# Automata

Automata is a multiplayer factory game in a shared, persistent 3D world. You and
other players gather resources, build machines, connect them with belts, pipes
and power lines, and grow an automated factory together, phase by phase.

> The game is under construction. This version has the main menu and worlds in
> which players see each other move; terrain, building and machines follow.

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
players, building limits), appoints world admins, can hand the world over to a
world admin, and can delete the world. A deleted world is kept for a grace
period (7 days by default), during which its owner can restore it.

**World admins** create and revoke invite codes and can kick or ban players. A
kicked player can come back with a valid invite code; a banned player cannot.

Owners and admins find these in a world's menu in **My worlds** and, inside the
world, in the menu that Esc shows.

The owner and the admins of a **private** world see the usernames of its
players, so a teacher knows who is in their class world. In public worlds,
everyone sees only display names.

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
| Turn the building                      | R                        |
| Stop building                          | right click              |
| Remove a building                      | X                        |
| Take the items from a dismantle crate  | E                        |
| Release the mouse, show the world menu | Esc                      |

These are the default keys; the settings change them (see below). Inside a
world, this lab sheet opens from **Lab sheet** in the world menu.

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

X removes the building under the crosshair and gives back its whole cost.
What does not fit into your inventory is left in a dismantle crate where the
building stood; E on the crate takes as much as fits, and the empty crate
disappears. Only your team and the world's owner may remove your buildings or
take from your crates. A world has limits on how many buildings each player,
each team and the whole world may have; the owner sets them in the world
settings.

## Map

The map (M, or **Map** in the world menu) shows the area you have explored:
everything within about 160 m of where you have been. Drag to move it and scroll
to zoom. Click on the map to place a marker with an optional label; the list
next to the map removes markers. Each player has up to 100 markers per world,
and only they see them. The minimap shows the area around you, in the top
right corner unless the settings put it in another one; the world menu or the
settings hide or show it.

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
