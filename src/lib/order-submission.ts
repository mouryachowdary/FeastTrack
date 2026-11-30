import { supabase } from "@/integrations/supabase/client";

type SubmissionFunction = "get_week_order_submission" | "submit_week_orders";

async function callSubmissionFunction(
  name: SubmissionFunction,
  weekId: string,
): Promise<string | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("An authenticated session is required.");

  const url = import.meta.env["VITE_SUPABASE_URL"];
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Supabase environment variables are missing.");

  const response = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${data.session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_week_id: weekId }),
  });
  if (!response.ok) {
    throw new Error(`The order submission request failed (HTTP ${response.status}).`);
  }

  const result: unknown = await response.json();
  if (result !== null && typeof result !== "string") {
    throw new Error("The order submission service returned an unexpected response.");
  }
  return result;
}

export async function getWeekOrderSubmission(weekId: string): Promise<string | null> {
  return callSubmissionFunction("get_week_order_submission", weekId);
}

export async function submitWeekOrders(weekId: string): Promise<string> {
  const submittedAt = await callSubmissionFunction("submit_week_orders", weekId);
  if (submittedAt === null) {
    throw new Error("The order submission service did not return a submission time.");
  }
  return submittedAt;
}
