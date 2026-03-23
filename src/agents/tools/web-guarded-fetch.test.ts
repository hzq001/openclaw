import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GUARDED_FETCH_MODE = {
  STRICT: "strict",
  TRUSTED_ENV_PROXY: "trusted_env_proxy",
} as const;

const fetchWithSsrFGuardMock = vi.hoisted(() => vi.fn());

vi.mock("../../infra/net/fetch-guard.js", () => {
  return {
    GUARDED_FETCH_MODE,
    fetchWithSsrFGuard: (...args: unknown[]) => fetchWithSsrFGuardMock(...args),
    withStrictGuardedFetchMode: (params: Record<string, unknown>) => ({
      ...params,
      mode: GUARDED_FETCH_MODE.STRICT,
    }),
    withTrustedEnvProxyGuardedFetchMode: (params: Record<string, unknown>) => ({
      ...params,
      mode: GUARDED_FETCH_MODE.TRUSTED_ENV_PROXY,
    }),
  };
});

type WebGuardedFetchModule = typeof import("./web-guarded-fetch.js");
let fetchWithWebToolsNetworkGuard: WebGuardedFetchModule["fetchWithWebToolsNetworkGuard"];
let withStrictWebToolsEndpoint: WebGuardedFetchModule["withStrictWebToolsEndpoint"];
let withTrustedWebToolsEndpoint: WebGuardedFetchModule["withTrustedWebToolsEndpoint"];

describe("web-guarded-fetch", () => {
  beforeEach(async () => {
    vi.resetModules();
    ({ fetchWithWebToolsNetworkGuard, withStrictWebToolsEndpoint, withTrustedWebToolsEndpoint } =
      await import("./web-guarded-fetch.js"));
    fetchWithSsrFGuardMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("uses trusted SSRF policy for trusted web tools endpoints", async () => {
    fetchWithSsrFGuardMock.mockResolvedValue({
      response: new Response("ok", { status: 200 }),
      finalUrl: "https://example.com",
      release: async () => {},
    });

    await withTrustedWebToolsEndpoint({ url: "https://example.com" }, async () => undefined);

    expect(fetchWithSsrFGuardMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://example.com",
        policy: expect.objectContaining({
          dangerouslyAllowPrivateNetwork: true,
          allowRfc2544BenchmarkRange: true,
        }),
        mode: GUARDED_FETCH_MODE.TRUSTED_ENV_PROXY,
      }),
    );
  });

  it("passes benchmark-range SSRF policy to strict web fetch calls", async () => {
    fetchWithSsrFGuardMock.mockResolvedValue({
      response: new Response("ok", { status: 200 }),
      finalUrl: "https://example.com",
      release: async () => {},
    });

    await fetchWithWebToolsNetworkGuard({ url: "https://example.com" });

    expect(fetchWithSsrFGuardMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://example.com",
        policy: expect.objectContaining({
          allowRfc2544BenchmarkRange: true,
        }),
      }),
    );
    const call = fetchWithSsrFGuardMock.mock.calls[0]?.[0];
    expect(call?.policy).not.toMatchObject({
      dangerouslyAllowPrivateNetwork: true,
      allowPrivateNetwork: true,
    });
    expect(call?.mode).toBe(GUARDED_FETCH_MODE.STRICT);
  });

  it("keeps strict helper endpoint policy aligned", async () => {
    fetchWithSsrFGuardMock.mockResolvedValue({
      response: new Response("ok", { status: 200 }),
      finalUrl: "https://example.com",
      release: async () => {},
    });

    await withStrictWebToolsEndpoint({ url: "https://example.com" }, async () => undefined);

    const call = fetchWithSsrFGuardMock.mock.calls[0]?.[0];
    expect(call?.policy).toMatchObject({
      allowRfc2544BenchmarkRange: true,
    });
    expect(call?.mode).toBe(GUARDED_FETCH_MODE.STRICT);
  });
});
