import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "./apiClient";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("simulation API failure handling", () => {
  it("retains a plain text server error after a non-JSON failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Server warming up", { status: 503 })));
    await expect(apiRequest("POST", "/simulate", { body: {} })).rejects.toMatchObject({
      status: 503, body: "Server warming up", isNetworkError: false,
    });
  });
  it("keeps the timeout active until a response body finishes", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async (_url, options) => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: () => new Promise((_resolve, reject) =>
        options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))),
    })));
    const request = apiRequest("GET", "/health", { timeout: 10 });
    const check = expect(request).rejects.toMatchObject({ message: "Request timed out", isNetworkError: true });
    await vi.advanceTimersByTimeAsync(10);
    await check;
    expect(vi.getTimerCount()).toBe(0);
  });
});
