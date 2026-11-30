import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { auth } = vi.hoisted(() => ({ auth: { getSession: vi.fn() } }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth },
}));

import { getWeekOrderSubmission, submitWeekOrders } from "@/lib/order-submission";

describe("order submission requests", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://feasttrack.supabase.co/");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_key");
    auth.getSession.mockResolvedValue({
      data: { session: { access_token: "user-access-token" } },
      error: null,
    });
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reads submission status with the authenticated user's token", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => null,
    });

    await expect(getWeekOrderSubmission("week-1")).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://feasttrack.supabase.co/rest/v1/rpc/get_week_order_submission",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: "sb_publishable_test_key",
          Authorization: "Bearer user-access-token",
        }),
        body: JSON.stringify({ p_week_id: "week-1" }),
      }),
    );
  });

  it("returns the server timestamp after a successful submission", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => "2026-11-26T12:00:00Z",
    });

    await expect(submitWeekOrders("week-1")).resolves.toBe("2026-11-26T12:00:00Z");
  });

  it("does not call the RPC without an authenticated session", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });

    await expect(submitWeekOrders("week-1")).rejects.toThrow(
      "An authenticated session is required.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces API failures and requires a submission timestamp", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    await expect(submitWeekOrders("week-1")).rejects.toThrow(
      "The order submission request failed (HTTP 403).",
    );

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => null,
    });
    await expect(submitWeekOrders("week-1")).rejects.toThrow(
      "The order submission service did not return a submission time.",
    );
  });
});
