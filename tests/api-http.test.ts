import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../apps/api/src/app.js";

describe("HTTP API boundary", () => {
  it("exposes a health response", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("returns a consistent not found response", async () => {
    const response = await request(app).get("/api/not-a-route");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("rejects registration role escalation before accessing the database", async () => {
    const response = await request(app).post("/api/auth/register").send({
      email: "admin@example.com",
      name: "Admin",
      password: "long-enough-password",
      role: "ADMIN",
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("protects booking routes", async () => {
    const response = await request(app)
      .post("/api/events/00000000-0000-4000-8000-000000000001/book")
      .send({ tickets: 1 });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("protects the full admin event inventory", async () => {
    const response = await request(app).get("/api/admin/events");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("requires an access cookie for the current user endpoint", async () => {
    const response = await request(app).get("/api/auth/me");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("clears the HttpOnly access cookie on logout", async () => {
    const response = await request(app).post("/api/auth/logout");
    expect(response.status).toBe(204);
    expect(response.headers["set-cookie"]).toEqual(expect.arrayContaining([expect.stringContaining("tickora_access=;")]));
  });
});
