import { describe, expect, it } from "vitest";
import { createRefreshToken, hashRefreshToken } from "../../src/auth/tokens";
import { signAccessToken, verifyAccessToken } from "@jasakita/service-kit";

const secret = "test-secret-at-least-16-chars";

describe("auth tokens", () => {
  it("creates opaque refresh tokens and stores only their hash", () => {
    const token = createRefreshToken();
    expect(token).toHaveLength(64);
    expect(hashRefreshToken(token)).toHaveLength(64);
    expect(hashRefreshToken(token)).toBe(hashRefreshToken(token));
    expect(hashRefreshToken(token)).not.toBe(token);
    expect(hashRefreshToken(createRefreshToken())).not.toBe(hashRefreshToken(token));
  });

  it("signs and verifies access tokens", () => {
    const claims = {
      sub: "user-1",
      role: "USER" as const,
      exp: Math.floor(Date.now() / 1000) + 60,
    };
    const token = signAccessToken(claims, secret);
    expect(verifyAccessToken(token, secret)).toEqual(claims);
    expect(verifyAccessToken(token, "another-secret-at-least-16")).toBeNull();
    expect(verifyAccessToken(`${token}x`, secret)).toBeNull();
  });

  it("rejects expired access tokens", () => {
    const token = signAccessToken(
      { sub: "user-1", role: "ADMIN", exp: Math.floor(Date.now() / 1000) - 1 },
      secret,
    );
    expect(verifyAccessToken(token, secret)).toBeNull();
  });
});
