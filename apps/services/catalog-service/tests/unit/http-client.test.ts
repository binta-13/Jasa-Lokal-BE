import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson, UpstreamError } from "@jasakita/service-kit";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("catalog http client", () => {
  it("parses a successful JSON response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ data: { id: "svc-1" } }), { status: 200 })),
    );

    await expect(
      fetchJson<{ data: { id: string } }>("http://catalog/services/svc-1"),
    ).resolves.toEqual({
      data: { id: "svc-1" },
    });
  });

  it("maps upstream failures to UpstreamError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { code: "SERVICE_NOT_FOUND", message: "missing" } }),
            {
              status: 404,
            },
          ),
      ),
    );

    await expect(fetchJson("http://catalog/services/missing")).rejects.toMatchObject({
      status: 404,
      code: "SERVICE_NOT_FOUND",
    });
    await expect(fetchJson("http://catalog/services/missing")).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });

  it("retries transient 5xx responses for GET requests", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchJson("http://catalog/services/svc-1", { retries: 1 })).resolves.toEqual({
      ok: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
