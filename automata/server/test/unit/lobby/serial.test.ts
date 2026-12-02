import { KeyedSerial } from "../../../src/lobby/serial";

describe("KeyedSerial", () => {
  function gate(): { open: () => void; wait: Promise<void> } {
    let open: () => void = () => {};
    const wait = new Promise<void>((resolve) => (open = resolve));
    return { open, wait };
  }

  it("runs operations on one key one after another, in arrival order", async () => {
    const serial = new KeyedSerial();
    const order: string[] = [];
    const first = gate();

    const a = serial.run("w1", async () => {
      order.push("a start");
      await first.wait;
      order.push("a end");
    });
    const b = serial.run("w1", () => {
      order.push("b");
      return Promise.resolve();
    });
    await Promise.resolve();
    expect(order).toEqual(["a start"]);

    first.open();
    await Promise.all([a, b]);
    expect(order).toEqual(["a start", "a end", "b"]);
  });

  it("runs different keys side by side", async () => {
    const serial = new KeyedSerial();
    const blocked = gate();
    const a = serial.run("w1", () => blocked.wait);
    await serial.run("w2", () => Promise.resolve());
    blocked.open();
    await a;
  });

  it("goes on after a failure, which only its caller sees", async () => {
    const serial = new KeyedSerial();
    await expect(
      serial.run("w1", () => Promise.reject(new Error("store down"))),
    ).rejects.toThrow("store down");
    expect(await serial.run("w1", () => Promise.resolve(7))).toBe(7);
  });
});
