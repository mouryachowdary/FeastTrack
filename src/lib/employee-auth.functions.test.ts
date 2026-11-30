import { describe, expect, it } from "vitest";
import { assertAdminRole } from "@/lib/employee-auth.functions";

describe("employee activity authorization", () => {
  it("allows only a verified administrator result", () => {
    expect(() => assertAdminRole(true)).not.toThrow();
    expect(() => assertAdminRole(false)).toThrow("Forbidden");
  });
});
