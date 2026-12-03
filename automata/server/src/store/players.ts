// A player's state in a world (#169, #204): where they stood when they
// left, so they come back there on their next visit. Task 7 adds the
// explored area and the map markers. The world's worker writes it (#175).
export interface PlayerRecord {
  worldId: string;
  userId: string; // platform user id (#179); never leaves the server
  x: number; // the feet, 1/256 m
  y: number;
  z: number;
  yaw: number; // u16: a full turn is 65 536
  updatedAt: Date;
}
