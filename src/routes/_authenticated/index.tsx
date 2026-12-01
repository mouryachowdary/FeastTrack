import { createFileRoute } from "@tanstack/react-router";
import type React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SiteHeader } from "@/components/site-header";
import { feastKey, feastQueryOptions } from "@/components/feast-data";
import {
  BIRYANI_CATEGORIES,
  CREW,
  ITEMS,
  REFUND_PER_PERSON,
  canEditWeekOrders,
  expectedRefundDate,
  fmtDate,
  groupOrdersByPerson,
  isThursdayDate,
  officeDue,
  personRefund,
  rs,
  summarizeOrderProgress,
  summarizeOrdersByItem,
} from "@/lib/feast";
import { getWeekOrderSubmission, submitWeekOrders } from "@/lib/order-submission";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/components/auth-context";
import { EmployeeManagement } from "@/components/employee-management";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "FeastTrack — This week's order" },
      {
        name: "description",
        content: "Add and edit this Thursday's biryani order and track the ₹160 office refund.",
      },
      { property: "og:title", content: "FeastTrack — This week's order" },
      {
        property: "og:description",
        content: "Who's eating what this Thursday, and what's coming back from the office.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function nextThursday() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((4 - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}

function Index() {
  const qc = useQueryClient();
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const { data, isLoading, error } = useQuery(feastQueryOptions);
  const [weekId, setWeekId] = useState<string>("");
  const [isCreatingWeek, setIsCreatingWeek] = useState(false);
  const [isAddingOrder, setIsAddingOrder] = useState(false);
  const [isSubmittingWeek, setIsSubmittingWeek] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: feastKey });
  const submissionQuery = useQuery({
    queryKey: ["week-order-submission", weekId],
    queryFn: () => getWeekOrderSubmission(weekId),
    enabled: Boolean(weekId),
  });
  const isWeekSubmitted = submissionQuery.data != null;
  const canEditOrders = canEditWeekOrders(isWeekSubmitted, isAdmin);
  const canSubmitOrders = submissionQuery.isSuccess && canEditOrders;
  const orders = useMemo(
    () => data?.orders.filter((order) => order.week_id === weekId) ?? [],
    [data?.orders, weekId],
  );
  const ordersByPerson = useMemo(() => groupOrdersByPerson(orders, CREW), [orders]);
  const orderProgress = useMemo(() => summarizeOrderProgress(orders), [orders]);
  const orderSummary = useMemo(() => summarizeOrdersByItem(orders), [orders]);
  const paidTotal = useMemo(
    () => orders.reduce((sum, order) => sum + Number(order.amount_paid), 0),
    [orders],
  );
  const due = useMemo(() => officeDue(orders), [orders]);

  useEffect(() => {
    if (data && !data.weeks.find((w) => w.id === weekId) && data.weeks[0])
      setWeekId(data.weeks[0].id);
  }, [data, weekId]);

  useEffect(() => {
    setEditingOrderId(null);
  }, [weekId]);

  const [form, setForm] = useState({ person: CREW[0]!, item: ITEMS[0]!.value, amount: "200" });
  const [newDate, setNewDate] = useState(nextThursday());
  const isNewDateThursday = isThursdayDate(newDate);

  if (isLoading)
    return (
      <Shell>
        <p className="text-muted-foreground">Loading…</p>
      </Shell>
    );
  if (error || !data)
    return (
      <Shell>
        <p className="text-destructive">Couldn't load orders. Try refreshing.</p>
      </Shell>
    );

  const week = data.weeks.find((w) => w.id === weekId);

  async function run(p: PromiseLike<{ error: unknown }>, ok?: string) {
    try {
      const { error } = await p;
      if (error) {
        console.error("Could not save FeastTrack data", error);
        toast.error("Couldn't save. Check your connection and try again.");
        return false;
      }
      if (ok) toast.success(ok);
      refresh();
      return true;
    } catch (error) {
      console.error("Could not save FeastTrack data", error);
      toast.error("Couldn't save. Check your connection and try again.");
      return false;
    }
  }

  async function createWeek() {
    if (isCreatingWeek) return;
    if (!isNewDateThursday) {
      toast.error("Choose a Thursday to add a new week.");
      return;
    }
    setIsCreatingWeek(true);
    try {
      const { data: newWeek, error } = await supabase
        .from("weeks")
        .insert({ order_date: newDate })
        .select()
        .single();
      if (error || !newWeek) {
        if (error) console.error("Could not create week", error);
        toast.error("That date already exists or couldn't be added.");
        return;
      }

      toast.success("New Thursday added");
      setWeekId(newWeek.id);
      refresh();
    } catch (error) {
      console.error("Could not create week", error);
      toast.error("Couldn't add Thursday. Check your connection and try again.");
    } finally {
      setIsCreatingWeek(false);
    }
  }

  async function addOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isAddingOrder || !week || !canEditOrders) return;
    setIsAddingOrder(true);
    try {
      await run(
        supabase.from("orders").insert({
          week_id: week.id,
          person: form.person.trim(),
          item: form.item,
          amount_paid: Number(form.amount) || 0,
        }),
        "Order added",
      );
    } catch (error) {
      console.error("Could not add order", error);
      toast.error("Couldn't add order. Check your connection and try again.");
    } finally {
      setIsAddingOrder(false);
    }
  }

  async function submitOrders() {
    if (!week || !orders.length || isSubmittingWeek || !canSubmitOrders) return;
    setIsSubmittingWeek(true);
    try {
      const submittedAt = await submitWeekOrders(week.id);
      qc.setQueryData(["week-order-submission", week.id], submittedAt);
      toast.success(isWeekSubmitted ? "Orders resubmitted" : "Orders submitted and locked");
    } catch (error) {
      console.error("Could not submit FeastTrack orders", error);
      toast.error(
        error instanceof Error
          ? `Couldn't submit orders: ${error.message}`
          : "Couldn't submit orders. Check your connection and try again.",
      );
    } finally {
      setIsSubmittingWeek(false);
    }
  }

  return (
    <Shell>
      <section className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block font-mono text-xs uppercase text-muted-foreground">
            Thursday
          </span>
          <select
            className="h-9 rounded-md border border-input bg-card px-3"
            value={weekId}
            onChange={(e) => setWeekId(e.target.value)}
          >
            {data.weeks.map((w) => (
              <option key={w.id} value={w.id}>
                {fmtDate(w.order_date)}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="mb-1 block font-mono text-xs uppercase text-muted-foreground">
              New Thursday
            </span>
            <Input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="w-auto bg-card"
              aria-invalid={!isNewDateThursday}
              aria-describedby={isNewDateThursday ? undefined : "new-week-date-warning"}
            />
          </label>
          <Button onClick={() => void createWeek()} disabled={isCreatingWeek || !isNewDateThursday}>
            {isCreatingWeek ? "Adding…" : "+ New Thursday"}
          </Button>
          {!isNewDateThursday && (
            <p
              id="new-week-date-warning"
              className="w-full text-right text-sm text-destructive"
              role="alert"
            >
              Choose a Thursday. Other weekdays cannot be added.
            </p>
          )}
        </div>
      </section>

      {week && (
        <>
          <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="People with orders" value={String(orderProgress.orderedPeople)} />
            <Stat label="Paid by everyone" value={rs(paidTotal)} />
            <Stat label={`Office refund (${rs(REFUND_PER_PERSON)}/person)`} value={rs(due)} />
            <Stat
              label={week.refund_received ? "Refund received" : "Refund expected by"}
              value={fmtDate(week.refund_received_on ?? expectedRefundDate(week.order_date))}
              accent={!week.refund_received}
            />
          </section>

          <section className="mt-6 flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
            <label className="text-sm">
              <span className="mb-1 block font-mono text-xs uppercase text-muted-foreground">
                Vendor
              </span>
              <Input
                key={week.id + "v"}
                defaultValue={week.vendor}
                placeholder="Restaurant name"
                className="w-44"
                onBlur={(e) =>
                  e.target.value !== week.vendor &&
                  run(supabase.from("weeks").update({ vendor: e.target.value }).eq("id", week.id))
                }
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block font-mono text-xs uppercase text-muted-foreground">
                Total bill
              </span>
              <Input
                key={week.id + "b"}
                type="number"
                defaultValue={week.bill_total}
                className="w-32"
                onBlur={(e) =>
                  run(
                    supabase
                      .from("weeks")
                      .update({ bill_total: Number(e.target.value) })
                      .eq("id", week.id),
                  )
                }
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block font-mono text-xs uppercase text-muted-foreground">
                Paid upfront by
              </span>
              <Input
                key={week.id + "p"}
                defaultValue={week.paid_by}
                className="w-40"
                onBlur={(e) =>
                  run(supabase.from("weeks").update({ paid_by: e.target.value }).eq("id", week.id))
                }
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={week.refund_received}
                onChange={(e) =>
                  run(
                    supabase
                      .from("weeks")
                      .update({
                        refund_received: e.target.checked,
                        refund_received_on: e.target.checked
                          ? new Date().toISOString().slice(0, 10)
                          : null,
                      })
                      .eq("id", week.id),
                    e.target.checked ? "Marked refund as received" : undefined,
                  )
                }
                className="size-4 accent-[var(--primary)]"
              />
              Office refund received
            </label>
            {week.bill_total > 0 && (
              <p className="ml-auto text-sm text-muted-foreground">
                Bill vs collected:{" "}
                <b className="text-foreground">{rs(paidTotal - Number(week.bill_total))}</b>
              </p>
            )}
          </section>

          <section className="mt-6 rounded-xl border border-border bg-card">
            <form
              className="flex flex-wrap items-end gap-3 border-b border-border p-4"
              onSubmit={(event) => void addOrder(event)}
            >
              <label className="text-sm">
                <span className="mb-1 block font-mono text-xs uppercase text-muted-foreground">
                  Person
                </span>
                <select
                  className="h-9 rounded-md border border-input bg-card px-3"
                  value={form.person}
                  onChange={(e) => setForm({ ...form, person: e.target.value })}
                  disabled={!canEditOrders}
                >
                  {CREW.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-mono text-xs uppercase text-muted-foreground">
                  Biryani
                </span>
                <select
                  className="h-9 rounded-md border border-input bg-card px-3"
                  value={form.item}
                  onChange={(e) => {
                    const item = e.target.value;
                    const pr = week.prices?.[item];
                    setForm({ ...form, item, amount: pr != null ? String(pr) : form.amount });
                  }}
                  disabled={!canEditOrders}
                >
                  {BIRYANI_CATEGORIES.map((category) => (
                    <optgroup key={category.label} label={category.label}>
                      {category.items.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-mono text-xs uppercase text-muted-foreground">
                  Paid (₹)
                </span>
                <Input
                  type="number"
                  min={0}
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="w-28"
                  disabled={!canEditOrders}
                />
              </label>
              <Button type="submit" disabled={isAddingOrder || !canEditOrders}>
                {isAddingOrder ? "Adding…" : "Add order"}
              </Button>
            </form>
            {submissionQuery.isError && (
              <div
                className="flex flex-wrap items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/5 px-4 py-3 text-sm"
                role="alert"
              >
                <span>
                  {submissionQuery.error instanceof Error &&
                  submissionQuery.error.message.includes("(HTTP 404)")
                    ? "Order-submission setup is missing. Run supabase/sql/order_submission_setup.sql in Supabase, then retry."
                    : "Could not verify this week's submission status. Submitting is unavailable; check the connection and retry."}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void submissionQuery.refetch()}
                >
                  Retry status check
                </Button>
              </div>
            )}
            {isWeekSubmitted && (
              <p
                className="border-b border-border bg-muted/30 px-4 py-3 text-sm font-medium text-primary"
                role="status"
              >
                Orders submitted for {fmtDate(week.order_date)}.
                {isAdmin && " Admins can edit and resubmit."}
                {!isAdmin && " Orders are locked."}
              </p>
            )}
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 px-4 py-3"
              role="status"
              aria-live="polite"
            >
              <div>
                <p className="font-medium">Person-wise order progress</p>
                <p className="text-sm text-muted-foreground">
                  {orderProgress.orderedPeople}{" "}
                  {orderProgress.orderedPeople === 1 ? "person" : "people"} with orders
                </p>
              </div>
              <p className="font-semibold text-primary">
                Current biryani count: {orderProgress.biryaniCount}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted font-mono text-xs uppercase text-muted-foreground">
                  <tr>
                    {["Person", "Biryani", "Paid", "Refund", "Own cost", ""].map((h) => (
                      <th key={h} className="px-4 py-3 text-left">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ordersByPerson.length === 0 && (
                    <tr className="border-t border-border">
                      <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                        No orders added yet.
                      </td>
                    </tr>
                  )}
                  {ordersByPerson.map(([person, personOrders]) => {
                    return personOrders.map((o) => {
                      const menuItem = ITEMS.find((item) => item.value === o.item);
                      return (
                        <tr key={o.id} className="border-t border-border">
                          <td className="px-4 py-2 font-medium">{person}</td>
                          <td className="px-4 py-2">
                            <span className="mr-2">{menuItem?.label ?? o.item}</span>
                            {menuItem && (
                              <span className="text-xs text-muted-foreground">
                                ({menuItem.category})
                              </span>
                            )}
                            {canEditOrders &&
                              (editingOrderId === o.id ? (
                                <>
                                  <select
                                    aria-label={`Choose biryani for ${o.person}`}
                                    className="ml-2 rounded-md border border-input bg-card px-2 py-1"
                                    value={o.item}
                                    onChange={(e) => {
                                      const item = e.target.value;
                                      const price = week.prices?.[item];
                                      void run(
                                        supabase
                                          .from("orders")
                                          .update(
                                            price != null ? { item, amount_paid: price } : { item },
                                          )
                                          .eq("id", o.id),
                                      ).then((saved) => {
                                        if (saved) setEditingOrderId(null);
                                      });
                                    }}
                                  >
                                    {!ITEMS.some((item) => item.value === o.item) && (
                                      <option value={o.item}>{o.item} (legacy)</option>
                                    )}
                                    {BIRYANI_CATEGORIES.map((category) => (
                                      <optgroup key={category.label} label={category.label}>
                                        {category.items.map((item) => (
                                          <option key={item.value} value={item.value}>
                                            {item.label}
                                          </option>
                                        ))}
                                      </optgroup>
                                    ))}
                                  </select>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="ml-2"
                                    onClick={() => setEditingOrderId(null)}
                                  >
                                    Cancel
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="ml-2"
                                  onClick={() => setEditingOrderId(o.id)}
                                >
                                  Change
                                </Button>
                              ))}
                          </td>
                          <td className="px-4 py-2">
                            <Input
                              key={o.id + o.amount_paid}
                              type="number"
                              defaultValue={o.amount_paid}
                              className="h-8 w-24"
                              disabled={!canEditOrders}
                              onBlur={(e) =>
                                Number(e.target.value) !== Number(o.amount_paid) &&
                                run(
                                  supabase
                                    .from("orders")
                                    .update({ amount_paid: Number(e.target.value) })
                                    .eq("id", o.id),
                                )
                              }
                            />
                          </td>
                          <td className="px-4 py-2 text-primary">
                            {rs(personRefund(Number(o.amount_paid)))}
                          </td>
                          <td className="px-4 py-2">
                            {rs(Number(o.amount_paid) - personRefund(Number(o.amount_paid)))}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove ${o.person}`}
                              disabled={!canEditOrders}
                              onClick={() =>
                                run(supabase.from("orders").delete().eq("id", o.id), "Removed")
                              }
                            >
                              <Trash2 />
                            </Button>
                          </td>
                        </tr>
                      );
                    });
                  })}
                </tbody>
              </table>
            </div>
            {isWeekSubmitted && (
              <section
                className="border-t border-border p-4"
                aria-labelledby="submitted-order-summary"
              >
                <h3 id="submitted-order-summary" className="font-display text-xl">
                  Order summary for {fmtDate(week.order_date)}
                </h3>
                <ul className="mt-3 space-y-2 text-sm" aria-live="polite">
                  {orderSummary.map((summary) => (
                    <li key={summary.item} className="flex justify-between gap-4">
                      <span>{summary.label}</span>
                      <span className="font-semibold">{summary.count}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex justify-between border-t border-border pt-3 font-semibold">
                  <span>Total biryanis</span>
                  <span>{orderProgress.biryaniCount}</span>
                </p>
              </section>
            )}
            {(!isWeekSubmitted || isAdmin) && (
              <div className="flex justify-end border-t border-border p-4">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      disabled={!orders.length || !canSubmitOrders || isSubmittingWeek}
                    >
                      {isSubmittingWeek
                        ? "Submitting…"
                        : isWeekSubmitted
                          ? "Resubmit order"
                          : "Submit order"}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {isWeekSubmitted
                          ? "Resubmit this week's orders?"
                          : "Submit this week's orders?"}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        Make sure all orders have been added before submitting. Employees cannot
                        change submitted orders, but admins can still edit and resubmit them.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => void submitOrders()}>
                        {isWeekSubmitted ? "Resubmit order" : "Submit order"}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
          </section>
          <p className="mt-4 text-sm text-muted-foreground">
            Everyone pays the full amount upfront. The office refunds only {rs(REFUND_PER_PERSON)}{" "}
            per person, paid every two weeks — it arrives in the 3rd week after the order.
          </p>
        </>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  return (
    <main className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-6 py-8">
        {children}
        {profile?.role === "admin" && <EmployeeManagement />}
      </div>
    </main>
  );
}
function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className={`font-display text-4xl ${accent ? "text-primary" : ""}`}>{value}</div>
      <div className="font-mono text-xs uppercase text-muted-foreground">{label}</div>
    </div>
  );
}
