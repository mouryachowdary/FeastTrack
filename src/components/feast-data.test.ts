import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  weeks: { select: vi.fn(), order: vi.fn() },
  orders: { select: vi.fn(), order: vi.fn() },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from },
}));

import { loadFeast } from "@/components/feast-data";

describe("loadFeast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockImplementation((table: string) =>
      table === "weeks" ? mocks.weeks : mocks.orders,
    );
    mocks.weeks.select.mockReturnValue(mocks.weeks);
    mocks.orders.select.mockReturnValue(mocks.orders);
    mocks.weeks.order.mockResolvedValue({
      data: [
        {
          id: "week-1",
          order_date: "2026-11-26",
          bill_total: 500,
          paid_by: "Siva",
          refund_received: false,
          refund_received_on: null,
          vendor: "MFC",
          prices: {},
        },
      ],
      error: null,
    });
    mocks.orders.order.mockResolvedValue({
      data: [{ id: "order-1", week_id: "week-1", person: "Siva", item: "Kalmi", amount_paid: 200 }],
      error: null,
    });
  });

  it("requests only the fields used by the order and report views", async () => {
    await loadFeast();

    expect(mocks.from).toHaveBeenNthCalledWith(1, "weeks");
    expect(mocks.weeks.select).toHaveBeenCalledWith(
      "id,order_date,bill_total,paid_by,refund_received,refund_received_on,vendor,prices",
    );
    expect(mocks.weeks.order).toHaveBeenCalledWith("order_date", { ascending: false });
    expect(mocks.from).toHaveBeenNthCalledWith(2, "orders");
    expect(mocks.orders.select).toHaveBeenCalledWith("id,week_id,person,item,amount_paid");
    expect(mocks.orders.order).toHaveBeenCalledWith("created_at");
  });

  it("surfaces Supabase query errors instead of treating failed data as empty", async () => {
    const error = new Error("Order query failed");
    mocks.orders.order.mockResolvedValue({ data: null, error });

    await expect(loadFeast()).rejects.toBe(error);
  });
});
