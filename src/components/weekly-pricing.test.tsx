import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WeeklyPricing } from "@/components/weekly-pricing";
import { BIRYANI_CATEGORIES } from "@/lib/feast";
import type { Week } from "@/components/feast-data";

const emptyWeek: Week = {
  id: "week-1",
  order_date: "2026-06-11",
  bill_total: 0,
  paid_by: "",
  refund_received: false,
  refund_received_on: null,
  vendor: "MFC",
  prices: {},
};

function renderPricing(
  prices: Record<string, number> = {},
  onSavePrices = vi.fn(async () => true),
) {
  return {
    onSavePrices,
    ...render(<WeeklyPricing week={{ ...emptyWeek, prices }} onSavePrices={onSavePrices} />),
  };
}

function categorySection(label: string) {
  return within(screen.getByRole("heading", { name: label }).closest("section")!);
}

describe("weekly pricing", () => {
  it("starts with separate empty category sections and add buttons", () => {
    renderPricing();

    expect(screen.getByRole("heading", { name: "This week's prices · MFC" })).toBeInTheDocument();
    expect(
      categorySection("VEG MENU").getByRole("button", { name: "+ Add Biryani" }),
    ).toBeInTheDocument();
    expect(
      categorySection("NON-VEG MENU").getByRole("button", { name: "+ Add Biryani" }),
    ).toBeInTheDocument();
    expect(screen.getByText("No veg biryanis selected yet.")).toBeInTheDocument();
    expect(screen.getByText("No non-veg biryanis selected yet.")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("shows category-specific options, excludes duplicate selections, and restores removed choices", () => {
    renderPricing();
    const veg = categorySection("VEG MENU");
    const nonVeg = categorySection("NON-VEG MENU");

    fireEvent.click(veg.getByRole("button", { name: "+ Add Biryani" }));
    const firstVegSelect = screen.getByRole("combobox", { name: "Veg biryani draft 1" });
    const vegItems = BIRYANI_CATEGORIES.find((category) => category.label === "Veg")!.items;
    expect(
      within(firstVegSelect)
        .getAllByRole("option")
        .slice(1)
        .map((option) => option.getAttribute("value")),
    ).toEqual(vegItems.map((item) => item.value));

    fireEvent.change(firstVegSelect, { target: { value: vegItems[0]!.value } });
    fireEvent.click(veg.getByRole("button", { name: "+ Add Biryani" }));
    const secondVegSelect = screen.getByRole("combobox", { name: "Veg biryani draft 2" });
    expect(
      within(secondVegSelect).queryByRole("option", { name: vegItems[0]!.label }),
    ).not.toBeInTheDocument();

    const nonVegItems = BIRYANI_CATEGORIES.find((category) => category.label === "Non-Veg")!.items;
    fireEvent.click(nonVeg.getByRole("button", { name: "+ Add Biryani" }));
    expect(
      within(screen.getByRole("combobox", { name: "Non-Veg biryani draft 1" }))
        .getAllByRole("option")
        .slice(1)
        .map((option) => option.getAttribute("value")),
    ).toEqual(nonVegItems.map((item) => item.value));

    fireEvent.click(screen.getByRole("button", { name: "Remove Veg biryani draft 1" }));
    const remainingVegSelect = screen.getByRole("combobox", { name: "Veg biryani draft 1" });
    expect(
      within(remainingVegSelect).getByRole("option", { name: vegItems[0]!.label }),
    ).toBeInTheDocument();
  });

  it("loads saved item prices and persists edits and removals without discarding other keys", async () => {
    const onSavePrices = vi.fn(async () => true);
    renderPricing({ "Chicken Dum": 250, "legacy item": 90 }, onSavePrices);

    expect(screen.getByRole("combobox", { name: "Non-Veg biryani 1" })).toHaveValue("Chicken Dum");
    expect(screen.getByRole("spinbutton", { name: "Non-Veg price 1" })).toHaveValue(250);

    fireEvent.click(screen.getByRole("button", { name: "Remove Non-Veg biryani 1" }));
    await waitFor(() => expect(onSavePrices).toHaveBeenLastCalledWith({ "legacy item": 90 }));

    fireEvent.click(categorySection("VEG MENU").getByRole("button", { name: "+ Add Biryani" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Veg biryani draft 1" }), {
      target: { value: "Veg Item" },
    });
    const priceInput = screen.getByRole("spinbutton", { name: "Veg price draft 1" });
    fireEvent.change(priceInput, { target: { value: "275" } });
    fireEvent.blur(priceInput);

    await waitFor(() =>
      expect(onSavePrices).toHaveBeenLastCalledWith({
        "legacy item": 90,
        "Veg Item": 275,
      }),
    );
    expect(await screen.findByRole("combobox", { name: "Veg biryani 1" })).toHaveValue("Veg Item");
  });
});
