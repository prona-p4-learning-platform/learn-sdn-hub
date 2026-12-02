import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";

import Environment from "../../src/Environment";
import environmentRoutes from "../../src/routes/environment";
import type { Persister } from "../../src/database/Persister";
import type { InstanceProvider } from "../../src/providers/Provider";

// the environment routes for a game assignment (spec section 5)
const app = express();
app.use("/", environmentRoutes({} as Persister, {} as InstanceProvider));

const token = jwt.sign(
  { username: "testuser", id: "testid", groupNumber: 1, sessionId: "s1" },
  process.env.JWT_TOKENSECRET ?? "some-secret",
);

describe("GET /:environment/assignment", () => {
  it("serves the game assignment's lab sheet", async () => {
    const response = await request(app)
      .get("/Automata/assignment")
      .set("authorization", token);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      content: expect.stringMatching(/^# Automata/) as unknown,
    });
  });
});

// POST /api/environment/create deploys an instance; a game assignment has
// none to deploy (#163)
describe("POST /create", () => {
  let createEnvironment: jest.SpiedFunction<
    typeof Environment.createEnvironment
  >;

  beforeEach(() => {
    createEnvironment = jest
      .spyOn(Environment, "createEnvironment")
      .mockResolvedValue({} as Environment);
  });

  afterEach(() => {
    createEnvironment.mockRestore();
  });

  it("refuses a game assignment with 400 and deploys nothing", async () => {
    const response = await request(app)
      .post("/create")
      .query({ environment: "Automata" })
      .set("authorization", token);

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      status: "error",
      message: expect.stringMatching(/game/i) as unknown,
    });
    expect(createEnvironment).not.toHaveBeenCalled();
  });

  it("still deploys a lab assignment", async () => {
    const response = await request(app)
      .post("/create")
      .query({ environment: "Network-Basics" })
      .set("authorization", token);

    expect(response.status).toBe(200);
    expect(createEnvironment).toHaveBeenCalledTimes(1);
    expect(createEnvironment.mock.calls[0][3]).toBe("Network-Basics");
  });
});
