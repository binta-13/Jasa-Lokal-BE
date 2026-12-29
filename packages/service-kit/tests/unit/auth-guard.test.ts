import type { FastifyReply, FastifyRequest } from "fastify";
import { describe, expect, it, vi } from "vitest";
import { createAuthGuard, getAuthContext } from "../../src/auth";
import { signAccessToken } from "../../src/jwt";

const secret = "test-secret-at-least-16-chars";
const sign = (sub: string) =>
  signAccessToken({ sub, role: "USER", exp: Math.floor(Date.now() / 1000) + 60 }, secret);

async function run(headers: Record<string, string>) {
  const request = { id: "req-1", headers } as unknown as FastifyRequest;
  const reply = { code: vi.fn().mockReturnThis(), send: vi.fn().mockReturnThis() };
  await createAuthGuard(secret)(request, reply as unknown as FastifyReply);
  return { context: getAuthContext(request), reply };
}

describe("createAuthGuard", () => {
  it("meneruskan token dari cookie sebagai header Bearer untuk panggilan antar-service", async () => {
    const token = sign("user-cookie");
    const { context } = await run({ cookie: `lain=1; jk_access_token=${token}` });
    expect(context).toEqual({
      userId: "user-cookie",
      role: "USER",
      authorization: `Bearer ${token}`,
    });
  });

  it("tetap mendahulukan header Authorization daripada cookie", async () => {
    const token = sign("user-header");
    const { context } = await run({
      authorization: `Bearer ${token}`,
      cookie: `jk_access_token=${sign("user-cookie")}`,
    });
    expect(context).toMatchObject({ userId: "user-header", authorization: `Bearer ${token}` });
  });

  it("menolak request tanpa token atau dengan cookie tidak valid", async () => {
    for (const headers of [{}, { cookie: "jk_access_token=rusak" }]) {
      const { context, reply } = await run(headers as Record<string, string>);
      expect(context).toBeNull();
      expect(reply.code).toHaveBeenCalledWith(401);
    }
  });
});
