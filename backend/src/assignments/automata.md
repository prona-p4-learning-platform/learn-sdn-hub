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
| Release the mouse, show the world menu | Esc                      |

## Browser

The game draws with WebGPU. Use a current Chrome, Edge, Safari or Firefox. On
Linux, WebGPU may have to be enabled in the browser settings or flags first. If
your browser has no WebGPU, the game tells you so; the main menu still works.

If looking around gets stuck, lower your mouse's polling rate: at very high
rates (such as 8 kHz), some browsers lose mouse movement. 1 kHz works.
