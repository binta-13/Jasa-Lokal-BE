import { describe, expect, it } from "vitest";
import { signAccessToken, verifyAccessToken } from "../../src/jwt";

const secret = "test-secret-with-at-least-16-chars";
const now = Math.floor(Date.now() / 1000);

describe("JWT access tokens", () => {
  it("verifies a valid HS256 token", () => {
    const token = signAccessToken({ sub: "user-1", role: "USER", exp: now + 60 }, secret);
    expect(verifyAccessToken(token, secret)).toMatchObject({ sub: "user-1", role: "USER" });
  });

  it("rejects a token signed with another secret", () => {
    const token = signAccessToken({ sub: "user-1", role: "USER", exp: now + 60 }, secret);
    expect(verifyAccessToken(token, "another-secret-with-enough-length")).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = signAccessToken({ sub: "user-1", role: "USER", exp: now - 1 }, secret);
    expect(verifyAccessToken(token, secret)).toBeNull();
  });

  it("rejects a token with an unexpected header algorithm", () => {
    const payload = Buffer.from(
      JSON.stringify({ sub: "user-1", role: "USER", exp: now + 60 }),
    ).toString("base64url");
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    expect(verifyAccessToken(`${header}.${payload}.`, secret)).toBeNull();
  });

  it("rejects missing or invalid claims", () => {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({ sub: "user-1", role: "GUEST", exp: now + 60 }),
    ).toString("base64url");
    expect(verifyAccessToken(`${header}.${payload}.signature`, secret)).toBeNull();
  });
});
