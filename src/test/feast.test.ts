import { describe, it, expect } from "vitest";
import {
  BIRYANI_CATEGORIES,
  CREW,
  ITEMS,
  canEditWeekOrders,
  expectedRefundDate,
  groupOrdersByPerson,
  isThursdayDate,
  officeDue,
  personRefund,
  summarizeOrderProgress,
  summarizeOrdersByItem,
  summarizeOrdersByWeek,
} from "@/lib/feast";

describe("order choices", () => {
  it("uses the supplied team roster", () => {
    expect(CREW).toEqual([
      "Mani Bobby",
      "Siva",
      "Mohan",
      "Sujith",
      "Bharath",
      "Mahesh",
      "Govind",
      "Mourya",
      "Midhin",
      "Eswar",
      "Aravind",
      "Ahamad",
      "Naveen",
    ]);
  });

  it("groups every unique biryani choice as veg or non-veg", () => {
    expect(BIRYANI_CATEGORIES.map((category) => category.label)).toEqual(["Veg", "Non-Veg"]);
    expect(new Set(ITEMS.map((item) => item.value)).size).toBe(ITEMS.length);
    expect(ITEMS.every((item) => item.category === "Veg" || item.category === "Non-Veg")).toBe(true);
  });
});

describe("refund rules", () => {
  it("refunds only ₹160 of a ₹250 meal", () => expect(personRefund(250)).toBe(160));
  it("never refunds more than was paid", () => expect(personRefund(100)).toBe(100));
  it("office due is ₹160 × 10 people = ₹1600", () =>
    expect(officeDue(Array.from({ length: 10 }, () => ({ person: "x", item: "Kalmi", amount_paid: 200 })))).toBe(1600));
  it("refund for 12 Nov order expected in 3rd week, 26 Nov", () => expect(expectedRefundDate("2026-11-12")).toBe("2026-11-26"));
  it("summarizes weekly paid totals and refunds in a single pass", () => {
    expect(
      summarizeOrdersByWeek([
        { week_id: "week-1", person: "Siva", item: "Kalmi", amount_paid: 200 },
        { week_id: "week-1", person: "Mohan", item: "Veg Item", amount_paid: 100 },
        { week_id: "week-2", person: "Sujith", item: "Chicken Dum", amount_paid: 400 },
      ]),
    ).toEqual(
      new Map([
        ["week-1", { people: 2, paid: 300, due: 260 }],
        ["week-2", { people: 1, paid: 400, due: 160 }],
      ]),
    );
  });
});

describe("order progress", () => {
  it("accepts only valid Thursday dates", () => {
    expect(isThursdayDate("2026-11-26")).toBe(true);
    expect(isThursdayDate("2026-11-25")).toBe(false);
    expect(isThursdayDate("2026-02-31")).toBe(false);
    expect(isThursdayDate("")).toBe(false);
  });

  it("allows only admins to edit submitted orders", () => {
    expect(canEditWeekOrders(false, false)).toBe(true);
    expect(canEditWeekOrders(true, false)).toBe(false);
    expect(canEditWeekOrders(true, true)).toBe(true);
  });

  it("counts actual order rows without requiring every roster member to order", () => {
    expect(summarizeOrderProgress([{ person: "Siva" }])).toEqual({
      orderedPeople: 1,
      biryaniCount: 1,
    });

    expect(
      summarizeOrderProgress([{ person: "Siva" }, { person: "Mohan" }, { person: "Siva" }]),
    ).toEqual({
      orderedPeople: 2,
      biryaniCount: 3,
    });
  });

  it("groups only people with orders, in roster order, including added people", () => {
    expect(
      groupOrdersByPerson(
        [
          { person: "Mohan", item: "Kalmi" },
          { person: "New teammate", item: "Veg Item" },
          { person: "Mohan", item: "Chicken Dum" },
        ],
        ["Siva", "Mohan", "Mourya"],
      ),
    ).toEqual([
      [
        "Mohan",
        [
          { person: "Mohan", item: "Kalmi" },
          { person: "Mohan", item: "Chicken Dum" },
        ],
      ],
      ["New teammate", [{ person: "New teammate", item: "Veg Item" }]],
    ]);
  });

  it("summarizes each biryani type and counts every order row", () => {
    expect(
      summarizeOrdersByItem([
        { item: "Kalmi" },
        { item: "Kalmi" },
        { item: "Veg Item" },
        { item: "Legacy special" },
      ]),
    ).toEqual([
      { item: "Kalmi", label: "Chicken Kalmi Biryani", count: 2 },
      { item: "Veg Item", label: "Vegetable Biryani", count: 1 },
      { item: "Legacy special", label: "Legacy special", count: 1 },
    ]);
  });
});
