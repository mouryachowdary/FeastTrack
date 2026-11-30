function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    return typeof error.message === "string" ? error.message : "";
  }
  return "";
}

export function signInErrorMessage(error: unknown): string {
  const message = messageOf(error);
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return "Could not reach Supabase Auth. Check Vercel's VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, then redeploy.";
  }
  return message || "Unable to sign in right now. Please try again.";
}
