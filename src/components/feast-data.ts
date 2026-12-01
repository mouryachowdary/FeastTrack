import { supabase } from "@/integrations/supabase/client";
export type Week = {
  id: string;
  order_date: string;
  bill_total: number;
  paid_by: string;
  refund_received: boolean;
  refund_received_on: string | null;
  vendor: string;
  prices: Record<string, number>;
};
export type OrderRow = {
  id: string;
  week_id: string;
  person: string;
  item: string;
  amount_paid: number;
};
export const feastKey = ["feast"] as const;
export async function loadFeast() {
  const [w, o] = await Promise.all([
    supabase
      .from("weeks")
      .select("id,order_date,bill_total,paid_by,refund_received,refund_received_on,vendor,prices")
      .order("order_date", { ascending: false }),
    supabase.from("orders").select("id,week_id,person,item,amount_paid").order("created_at"),
  ]);
  if (w.error) throw w.error;
  if (o.error) throw o.error;
  return { weeks: w.data as Week[], orders: o.data as OrderRow[] };
}

export const feastQueryOptions = {
  queryKey: feastKey,
  queryFn: loadFeast,
  staleTime: 15_000,
};
