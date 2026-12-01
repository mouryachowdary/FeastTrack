export const REFUND_PER_PERSON = 160;
export const BIRYANI_CATEGORIES = [
  {
    label: "Veg",
    items: [
      { value: "Veg Item", label: "Vegetable Biryani" },
      { value: "Hyderabadi Veg Dum Biryani", label: "Hyderabadi Veg Dum Biryani" },
      { value: "Paneer Biryani", label: "Paneer Biryani" },
      { value: "Mushroom Biryani", label: "Mushroom Biryani" },
      { value: "Soya Chaap Biryani", label: "Soya Chaap Biryani" },
      { value: "Kathal Biryani", label: "Kathal (Jackfruit) Biryani" },
      { value: "Mixed Vegetable Biryani", label: "Mixed Vegetable Biryani" },
      { value: "Aloo Dum Biryani", label: "Aloo Dum Biryani" },
      { value: "Lucknowi Veg Biryani", label: "Lucknowi Veg Biryani" },
      { value: "Kolkata Veg Biryani", label: "Kolkata Veg Biryani" },
    ],
  },
  {
    label: "Non-Veg",
    items: [
      { value: "Chicken Dum", label: "Chicken Dum Biryani" },
      { value: "ChickenFry Piece", label: "Chicken Fry Piece Biryani" },
      { value: "Kalmi", label: "Chicken Kalmi Biryani" },
      { value: "Mughalai", label: "Mughlai Chicken Biryani" },
      { value: "Hyderabadi Chicken Biryani", label: "Hyderabadi Chicken Biryani" },
      { value: "Chicken 65 Biryani", label: "Chicken 65 Biryani" },
      { value: "Chicken Tikka Biryani", label: "Chicken Tikka Biryani" },
      { value: "Boneless Chicken Biryani", label: "Boneless Chicken Biryani" },
      { value: "Andhra Chicken Biryani", label: "Andhra Chicken Biryani" },
      { value: "Ambur Chicken Biryani", label: "Ambur Chicken Biryani" },
      { value: "Dindigul Chicken Biryani", label: "Dindigul Chicken Biryani" },
      { value: "Thalassery Chicken Biryani", label: "Thalassery Chicken Biryani" },
      { value: "Mutton Dum Biryani", label: "Mutton Dum Biryani" },
      { value: "Mutton Gosht Biryani", label: "Mutton Gosht Biryani" },
      { value: "Lucknowi Mutton Biryani", label: "Lucknowi Mutton Biryani" },
      { value: "Kolkata Chicken Biryani", label: "Kolkata Chicken Biryani" },
      { value: "Keema Biryani", label: "Keema Biryani" },
      { value: "Egg Biryani", label: "Egg Biryani" },
      { value: "Fish Biryani", label: "Fish Biryani" },
      { value: "Prawn Biryani", label: "Prawn Biryani" },
    ],
  },
] as const;
export type BiryaniChoice = { value: string; label: string; category: "Veg" | "Non-Veg" };
export const ITEMS: BiryaniChoice[] = BIRYANI_CATEGORIES.flatMap((category) =>
  category.items.map((item) => ({ ...item, category: category.label })),
);
export const CREW = [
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
];

export type Order = { person: string; item: string; amount_paid: number };
export type WeekOrderSummary = { people: number; paid: number; due: number };
export type OrderProgressSummary = { orderedPeople: number; biryaniCount: number };
export type BiryaniOrderSummary = { item: string; label: string; count: number };
export type PersonOrderSummary = {
  orders: number;
  paid: number;
  refunded: number;
  pending: number;
};

export function canEditWeekOrders(isSubmitted: boolean, isAdmin: boolean): boolean {
  return !isSubmitted || isAdmin;
}

export function isThursdayDate(date: string): boolean {
  const parsed = new Date(`${date}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date &&
    parsed.getUTCDay() === 4
  );
}

export function summarizeOrderProgress(
  orders: readonly Pick<Order, "person">[],
): OrderProgressSummary {
  return {
    orderedPeople: new Set(orders.map((order) => order.person)).size,
    biryaniCount: orders.length,
  };
}

export function groupOrdersByPerson<T extends Pick<Order, "person">>(
  orders: readonly T[],
  roster: readonly string[] = [],
): [string, T[]][] {
  const grouped = new Map<string, T[]>();
  for (const order of orders) {
    const personOrders = grouped.get(order.person) ?? [];
    personOrders.push(order);
    grouped.set(order.person, personOrders);
  }

  const rosterPeople = roster.filter((person) => grouped.has(person));
  const additionalPeople = Array.from(grouped.keys()).filter((person) => !roster.includes(person));
  return [...rosterPeople, ...additionalPeople].flatMap((person) => {
    const personOrders = grouped.get(person);
    return personOrders ? [[person, personOrders]] : [];
  });
}

export function summarizeOrdersByItem(
  orders: readonly Pick<Order, "item">[],
): BiryaniOrderSummary[] {
  const counts = new Map<string, number>();
  for (const order of orders) {
    counts.set(order.item, (counts.get(order.item) ?? 0) + 1);
  }
  return Array.from(counts, ([item, count]) => ({
    item,
    label: ITEMS.find((choice) => choice.value === item)?.label ?? item,
    count,
  }));
}

export function summarizeOrdersByWeek(orders: (Order & { week_id: string })[]) {
  const paidByWeek = new Map<string, { paid: number; people: Map<string, number> }>();
  for (const order of orders) {
    const amount = Number(order.amount_paid);
    const week = paidByWeek.get(order.week_id) ?? { paid: 0, people: new Map<string, number>() };
    week.paid += amount;
    week.people.set(order.person, (week.people.get(order.person) ?? 0) + amount);
    paidByWeek.set(order.week_id, week);
  }

  return new Map(
    Array.from(paidByWeek, ([weekId, week]) => [
      weekId,
      {
        people: week.people.size,
        paid: week.paid,
        due: Array.from(week.people.values()).reduce(
          (sum, amount) => sum + personRefund(amount),
          0,
        ),
      },
    ]),
  );
}

export function summarizeOrdersByPerson(
  orders: readonly (Order & { week_id: string })[],
  refundedWeekIds: ReadonlySet<string>,
): Map<string, PersonOrderSummary> {
  const people = new Map<string, PersonOrderSummary & { paidByWeek: Map<string, number> }>();

  for (const order of orders) {
    const amount = Number(order.amount_paid);
    const person = people.get(order.person) ?? {
      orders: 0,
      paid: 0,
      refunded: 0,
      pending: 0,
      paidByWeek: new Map<string, number>(),
    };
    person.orders++;
    person.paid += amount;
    person.paidByWeek.set(order.week_id, (person.paidByWeek.get(order.week_id) ?? 0) + amount);
    people.set(order.person, person);
  }

  return new Map(
    Array.from(people, ([name, person]) => {
      for (const [weekId, paid] of person.paidByWeek) {
        if (refundedWeekIds.has(weekId)) person.refunded += personRefund(paid);
        else person.pending += personRefund(paid);
      }

      return [
        name,
        {
          orders: person.orders,
          paid: person.paid,
          refunded: person.refunded,
          pending: person.pending,
        },
      ];
    }),
  );
}

/** Office refunds only ₹160 of each person's full amount. */
export function personRefund(amountPaid: number) {
  return Math.min(REFUND_PER_PERSON, Math.max(0, amountPaid));
}
export function officeDue(orders: readonly Order[]) {
  const paidByPerson = new Map<string, number>();
  for (const order of orders) {
    paidByPerson.set(
      order.person,
      (paidByPerson.get(order.person) ?? 0) + Number(order.amount_paid),
    );
  }
  return Array.from(paidByPerson.values()).reduce((sum, amount) => sum + personRefund(amount), 0);
}
/** Refund arrives in the 3rd week after the order (order date + 14 days). */
export function expectedRefundDate(orderDate: string) {
  const d = new Date(orderDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 14);
  return d.toISOString().slice(0, 10);
}
export const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
export const fmtDate = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
