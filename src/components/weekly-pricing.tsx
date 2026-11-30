import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { BIRYANI_CATEGORIES } from "@/lib/feast";
import type { Week } from "@/components/feast-data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type PricingCategory = (typeof BIRYANI_CATEGORIES)[number];
type PricingDraft = {
  id: number;
  category: PricingCategory["label"];
  item: string;
  price: string;
};

type WeeklyPricingProps = {
  week: Week;
  onSavePrices: (prices: Record<string, number>) => Promise<boolean>;
};

export function WeeklyPricing({ week, onSavePrices }: WeeklyPricingProps) {
  const [prices, setPrices] = useState<Record<string, number>>(() => ({ ...week.prices }));
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(week.prices).map(([item, price]) => [item, String(price)])),
  );
  const [draftRows, setDraftRows] = useState<PricingDraft[]>([]);
  const nextDraftId = useRef(0);
  const pricesRef = useRef(prices);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  function applyPriceChange(update: (current: Record<string, number>) => Record<string, number>) {
    const operation = saveQueue.current.then(async () => {
      const current = pricesRef.current;
      const next = update(current);

      if (
        Object.keys(current).length === Object.keys(next).length &&
        Object.entries(current).every(([item, price]) => next[item] === price)
      ) {
        return true;
      }

      if (!(await onSavePrices(next))) return false;
      pricesRef.current = next;
      setPrices(next);
      return true;
    });

    saveQueue.current = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  function availableItems(category: PricingCategory, selectedItem: string, draftId?: number) {
    const usedItems = new Set([
      ...category.items
        .filter((item) => prices[item.value] !== undefined && item.value !== selectedItem)
        .map((item) => item.value),
      ...draftRows
        .filter((row) => row.category === category.label && row.id !== draftId && row.item)
        .map((row) => row.item),
    ]);

    return category.items.filter(
      (item) => item.value === selectedItem || !usedItems.has(item.value),
    );
  }

  async function savePrice(item: string, rawPrice: string) {
    const trimmed = rawPrice.trim();
    const value = trimmed === "" ? undefined : Number(trimmed);

    if (value !== undefined && (!Number.isFinite(value) || value < 0)) return;
    if (value === pricesRef.current[item]) return;

    const saved = await applyPriceChange((current) => {
      const next = { ...current };
      if (value === undefined) delete next[item];
      else next[item] = value;
      return next;
    });

    if (saved) {
      setPriceDrafts((current) => {
        if (value !== undefined) return { ...current, [item]: String(value) };
        const next = { ...current };
        delete next[item];
        return next;
      });
    }
  }

  async function saveDraft(row: PricingDraft) {
    if (!row.item || row.price.trim() === "") return;
    const value = Number(row.price);
    if (!Number.isFinite(value) || value < 0) return;

    let inserted = false;
    const saved = await applyPriceChange((current) => {
      if (current[row.item] !== undefined) return current;
      inserted = true;
      return { ...current, [row.item]: value };
    });

    if (saved && inserted) {
      setPriceDrafts((current) => ({ ...current, [row.item]: String(value) }));
      setDraftRows((current) => current.filter((entry) => entry.id !== row.id));
    }
  }

  async function removeSavedItem(item: string) {
    const saved = await applyPriceChange((current) => {
      if (current[item] === undefined) return current;
      const next = { ...current };
      delete next[item];
      return next;
    });

    if (saved) {
      setPriceDrafts((current) => {
        const next = { ...current };
        delete next[item];
        return next;
      });
    }
  }

  async function changeSavedItem(previousItem: string, nextItem: string) {
    if (previousItem === nextItem) return;
    if (
      pricesRef.current[nextItem] !== undefined ||
      draftRows.some((row) => row.item === nextItem)
    ) {
      return;
    }

    let movedPrice: number | undefined;
    let moved = false;
    const saved = await applyPriceChange((current) => {
      movedPrice = current[previousItem];
      if (movedPrice === undefined || current[nextItem] !== undefined) return current;

      const next = { ...current };
      delete next[previousItem];
      next[nextItem] = movedPrice;
      moved = true;
      return next;
    });

    if (saved && moved) {
      setPriceDrafts((current) => {
        const next = { ...current, [nextItem]: String(movedPrice) };
        delete next[previousItem];
        return next;
      });
    }
  }

  return (
    <section className="mt-6 rounded-xl border border-border bg-card p-3 sm:p-4">
      <h3 className="font-mono text-xs uppercase text-muted-foreground">
        This week&apos;s prices{week.vendor ? ` · ${week.vendor}` : ""}
      </h3>
      <div className="mt-3 grid gap-3 md:grid-cols-2 md:gap-4">
        {BIRYANI_CATEGORIES.map((category) => {
          const savedItems = category.items.filter((item) => prices[item.value] !== undefined);
          const categoryDrafts = draftRows.filter((row) => row.category === category.label);
          const isVeg = category.label === "Veg";
          const cardStyle = isVeg
            ? "border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/70 dark:bg-emerald-950/20"
            : "border-orange-200/80 bg-orange-50/50 dark:border-orange-900/70 dark:bg-orange-950/20";
          const headingStyle = isVeg
            ? "text-emerald-800 dark:text-emerald-300"
            : "text-orange-800 dark:text-orange-300";
          const accentStyle = isVeg ? "bg-emerald-500" : "bg-orange-500";
          const buttonStyle = isVeg
            ? "border-emerald-300/80 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
            : "border-orange-300/80 text-orange-800 hover:bg-orange-100 dark:border-orange-800 dark:text-orange-300 dark:hover:bg-orange-950/60";
          const emptyStyle = isVeg
            ? "border-emerald-200/80 dark:border-emerald-900/70"
            : "border-orange-200/80 dark:border-orange-900/70";

          return (
            <section
              key={category.label}
              className={`min-w-0 overflow-hidden rounded-xl border p-3 shadow-sm sm:p-4 ${cardStyle}`}
            >
              <div className="flex items-center justify-between gap-3">
                <h4
                  className={`flex min-w-0 items-center gap-2 font-mono text-xs font-semibold ${headingStyle}`}
                >
                  <span
                    className={`size-2 shrink-0 rounded-full ${accentStyle}`}
                    aria-hidden="true"
                  />
                  {category.label.toUpperCase()} MENU
                </h4>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={`shrink-0 whitespace-nowrap px-2 text-xs ${buttonStyle}`}
                  onClick={() =>
                    setDraftRows((current) => [
                      ...current,
                      { id: nextDraftId.current++, category: category.label, item: "", price: "" },
                    ])
                  }
                >
                  + Add Biryani
                </Button>
              </div>

              {(savedItems.length > 0 || categoryDrafts.length > 0) && (
                <div className="mt-3 space-y-2.5">
                  {savedItems.map((item, index) => (
                    <div
                      key={item.value}
                      className="grid grid-cols-[minmax(0,1fr)_6rem_2.25rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_2.25rem]"
                    >
                      <label className="min-w-0 text-sm">
                        <span className="sr-only">
                          {category.label} biryani {index + 1}
                        </span>
                        <select
                          aria-label={`${category.label} biryani ${index + 1}`}
                          className="h-9 w-full min-w-0 rounded-md border border-input bg-background/80 px-2 text-sm"
                          value={item.value}
                          onChange={(event) => void changeSavedItem(item.value, event.target.value)}
                        >
                          {availableItems(category, item.value).map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Input
                        aria-label={`${category.label} price ${index + 1}`}
                        type="number"
                        min={0}
                        placeholder="₹"
                        value={priceDrafts[item.value] ?? String(prices[item.value])}
                        onChange={(event) =>
                          setPriceDrafts((current) => ({
                            ...current,
                            [item.value]: event.target.value,
                          }))
                        }
                        onBlur={(event) => void savePrice(item.value, event.target.value)}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove ${category.label} biryani ${index + 1}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => void removeSavedItem(item.value)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  ))}

                  {categoryDrafts.map((row, index) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-[minmax(0,1fr)_6rem_2.25rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_2.25rem]"
                    >
                      <label className="min-w-0 text-sm">
                        <span className="sr-only">
                          {category.label} biryani draft {index + 1}
                        </span>
                        <select
                          aria-label={`${category.label} biryani draft ${index + 1}`}
                          className="h-9 w-full min-w-0 rounded-md border border-input bg-background/80 px-2 text-sm"
                          value={row.item}
                          onChange={(event) =>
                            setDraftRows((current) =>
                              current.map((entry) =>
                                entry.id === row.id
                                  ? { ...entry, item: event.target.value }
                                  : entry,
                              ),
                            )
                          }
                        >
                          <option value="">Select biryani</option>
                          {availableItems(category, row.item, row.id).map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Input
                        aria-label={`${category.label} price draft ${index + 1}`}
                        type="number"
                        min={0}
                        placeholder="₹"
                        value={row.price}
                        onChange={(event) =>
                          setDraftRows((current) =>
                            current.map((entry) =>
                              entry.id === row.id ? { ...entry, price: event.target.value } : entry,
                            ),
                          )
                        }
                        onBlur={() => void saveDraft(row)}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove ${category.label} biryani draft ${index + 1}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          setDraftRows((current) => current.filter((entry) => entry.id !== row.id))
                        }
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {savedItems.length === 0 && categoryDrafts.length === 0 && (
                <p
                  className={`mt-3 rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground ${emptyStyle}`}
                >
                  No {category.label.toLowerCase()} biryanis selected yet.
                </p>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}
