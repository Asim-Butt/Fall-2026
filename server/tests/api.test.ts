import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/index.js";
import { pool } from "../src/db.js";

/* A tiny fake MP3: enough bytes for multer to accept the upload */

const fakeMp3 = Buffer.from([
  0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ...new Array(2000).fill(0),
]);

const owner = { username: "testowner", email: "owner@test.com", password: "Password123" };
const remixer = { username: "testremixer", email: "remixer@test.com", password: "Password123" };

let ownerToken = "";
let remixerToken = "";
let trackId = 0;
let remixId = 0;

async function registerAndLogin(user: typeof owner) {
  await request(app).post("/api/auth/register").send(user);
  const login = await request(app).post("/api/auth/login").send({
    email: user.email,
    password: user.password,
  });
  return login.body.token as string;
}

beforeAll(async () => {
  ownerToken = await registerAndLogin(owner);
  remixerToken = await registerAndLogin(remixer);
});

afterAll(async () => {
  await pool.end();
});

describe("Authentication", () => {
  it("rejects login with a wrong password", async () => {
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: owner.email, password: "WrongPassword" });

    expect(response.status).toBe(401);
  });

  it("rejects duplicate registration", async () => {
    const response = await request(app)
      .post("/api/auth/register")
      .send(owner);

    expect(response.status).toBe(409);
  });
});

describe("Track security", () => {
  it("blocks track creation without a token", async () => {
    const response = await request(app)
      .post("/api/tracks")
      .send({ title: "Sneaky", artistName: "Nope", genre: "Pop" });

    expect(response.status).toBe(401);
  });

  it("lets the owner create a track", async () => {
    const response = await request(app)
      .post("/api/tracks")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ title: "Test Track", artistName: "Test Artist", genre: "Pop" });

    expect(response.status).toBe(201);
    trackId = response.body.track.id;
  });

  it("blocks a non-owner from editing the track", async () => {
    const response = await request(app)
      .put(`/api/tracks/${trackId}`)
      .set("Authorization", `Bearer ${remixerToken}`)
      .send({ title: "Hacked", artistName: "Hacker", genre: "Rock" });

    expect(response.status).toBe(403);
  });
});

describe("Remix approval workflow", () => {
  it("creates a pending remix when a non-owner submits one", async () => {
    const response = await request(app)
      .post(`/api/tracks/${trackId}/remixes`)
      .set("Authorization", `Bearer ${remixerToken}`)
      .field("remixTitle", "Test Remix")
      .field("remixerName", "Test Remixer")
      .field("sectionLabel", "Chorus")
      .attach("audioFile", fakeMp3, "remix.mp3");

    expect(response.status).toBe(201);
    expect(response.body.remix.status).toBe("pending");
    remixId = response.body.remix.id;
  });

  it("notifies the track owner about the pending remix", async () => {
    const response = await request(app)
      .get("/api/notifications")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);
    expect(response.body.unreadCount).toBeGreaterThan(0);
    expect(
      response.body.notifications.some((n: { type: string }) => n.type === "remix_submitted")
    ).toBe(true);
  });

  it("blocks the remixer from approving their own remix", async () => {
    const response = await request(app)
      .put(`/api/remixes/${remixId}/status`)
      .set("Authorization", `Bearer ${remixerToken}`)
      .send({ status: "approved" });

    expect(response.status).toBe(403);
  });

  it("lets the track owner approve the remix", async () => {
    const response = await request(app)
      .put(`/api/remixes/${remixId}/status`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ status: "approved" });

    expect(response.status).toBe(200);
    expect(response.body.remix.status).toBe("approved");
  });

  it("notifies the remixer about the approval", async () => {
    const response = await request(app)
      .get("/api/notifications")
      .set("Authorization", `Bearer ${remixerToken}`);

    expect(
      response.body.notifications.some((n: { type: string }) => n.type === "remix_approved")
    ).toBe(true);
  });
});

describe("Validation", () => {
  it("rejects an invalid stem type", async () => {
    const response = await request(app)
      .post(`/api/tracks/${trackId}/stems`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .field("stemType", "Triangle")
      .attach("audioFile", fakeMp3, "stem.mp3");

    expect(response.status).toBe(400);
  });
});

describe("Voting security", () => {
  it("blocks voting when not logged in", async () => {
    const response = await request(app)
      .post(`/api/remixes/${remixId}/votes`)
      .send({});

    expect(response.status).toBe(401);
  });

  it("rejects votes on a pending remix", async () => {
    const pending = await request(app)
      .post(`/api/tracks/${trackId}/remixes`)
      .set("Authorization", `Bearer ${remixerToken}`)
      .field("remixTitle", "Pending Remix")
      .field("remixerName", "Test Remixer")
      .attach("audioFile", fakeMp3, "pending.mp3");

    const response = await request(app)
      .post(`/api/remixes/${pending.body.remix.id}/votes`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({});

    expect(response.status).toBe(400);
  });

  it("allows one vote per user", async () => {
    const response = await request(app)
      .post(`/api/remixes/${remixId}/votes`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({});

    expect(response.status).toBe(201);
    expect(response.body.voteCount).toBe(1);
  });

  it("blocks a second vote from the same user", async () => {
    const response = await request(app)
      .post(`/api/remixes/${remixId}/votes`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({});

    expect(response.status).toBe(409);
  });

  it("reports hasVoted for the logged-in voter only", async () => {
    const voter = await request(app)
      .get(`/api/remixes/${remixId}/votes`)
      .set("Authorization", `Bearer ${ownerToken}`);

    const other = await request(app)
      .get(`/api/remixes/${remixId}/votes`)
      .set("Authorization", `Bearer ${remixerToken}`);

    expect(voter.body.hasVoted).toBe(true);
    expect(other.body.hasVoted).toBe(false);
  });

  it("lets a user remove their own vote", async () => {
    const response = await request(app)
      .delete(`/api/remixes/${remixId}/votes`)
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);
    expect(response.body.voteCount).toBe(0);
  });
});