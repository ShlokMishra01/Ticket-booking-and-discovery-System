import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthService, type AuthRepository } from "./auth-service.js";

describe("AuthService", () => {
  const createUser = vi.fn<AuthRepository["createUser"]>();
  const findUserByEmail = vi.fn<AuthRepository["findUserByEmail"]>();
  const hash = vi.fn(async (password: string) => `hashed:${password}`);
  const compare = vi.fn(async (password: string, digest: string) => digest === `hashed:${password}`);
  const issueToken = vi.fn((userId: string) => `token:${userId}`);
  const service = new AuthService(
    { createUser, findUserByEmail },
    { hash, compare },
    { issue: issueToken },
  );

  beforeEach(() => {
    createUser.mockReset();
    findUserByEmail.mockReset();
    hash.mockClear();
    compare.mockClear();
    issueToken.mockClear();
  });

  it("normalizes email and stores only the password digest", async () => {
    createUser.mockImplementation(async (input) => ({
      id: "user-1",
      email: input.email,
      name: input.name,
      passwordHash: input.passwordHash,
      role: "USER",
    }));

    const result = await service.register({ email: "  USER@Example.com ", name: "Rae", password: "long-password" });

    expect(result).toEqual({
      user: { id: "user-1", email: "user@example.com", name: "Rae", role: "USER" },
      token: "token:user-1",
    });
    expect(hash).toHaveBeenCalledWith("long-password");
    expect(createUser).toHaveBeenCalledWith({
      email: "user@example.com",
      name: "Rae",
      passwordHash: "hashed:long-password",
    });
    expect(issueToken).toHaveBeenCalledWith("user-1");
  });

  it("does not issue a token for invalid credentials", async () => {
    findUserByEmail.mockResolvedValue({
      id: "user-1",
      email: "user@example.com",
      name: "Rae",
      passwordHash: "hashed:correct-password",
      role: "USER",
    });

    await expect(service.login("user@example.com", "wrong-password")).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    expect(issueToken).not.toHaveBeenCalled();
  });

  it("does not reveal whether an email exists during login", async () => {
    findUserByEmail.mockResolvedValue(null);
    await expect(service.login("missing@example.com", "secret-password")).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    expect(compare).not.toHaveBeenCalled();
  });
});
