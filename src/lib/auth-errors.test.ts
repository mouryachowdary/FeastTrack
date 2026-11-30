import { describe, expect, it } from "vitest";
import { signInErrorMessage } from "@/lib/auth-errors";

describe("sign-in errors", () => {
  it("explains how to resolve a Supabase network failure", () => {
    expect(signInErrorMessage(new Error("Failed to fetch"))).toContain(
      "VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY",
    );
  });

  it("preserves Supabase authentication errors", () => {
    expect(signInErrorMessage(new Error("Invalid login credentials"))).toBe(
      "Invalid login credentials",
    );
  });
});
