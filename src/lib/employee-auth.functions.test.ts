import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type MockNextOptions = { context?: Record<string, unknown> };
type MockMiddlewareContext = {
  data: unknown;
  context: Record<string, unknown>;
  next: (options?: MockNextOptions) => Promise<unknown>;
};
type MockMiddleware = {
  options?: {
    middleware?: MockMiddleware[];
    server?: (context: MockMiddlewareContext) => Promise<unknown>;
  };
};
type MockServerBuilder = {
  middleware: (middleware: MockMiddleware[]) => MockServerBuilder;
  validator: (validator: { parseAsync: (data: unknown) => Promise<unknown> }) => MockServerBuilder;
  handler: (
    handler: (context: { data: unknown; context: Record<string, unknown> }) => Promise<unknown>,
  ) => (options: { data?: unknown }) => Promise<unknown>;
};

const mocks = vi.hoisted(() => {
  const profileQuery = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(),
  };
  const supabaseAdmin = {
    from: vi.fn(),
    auth: {
      admin: {
        getUserById: vi.fn(),
        updateUserById: vi.fn(),
      },
    },
  };
  const createServerFn = (): MockServerBuilder => {
    const middleware: MockMiddleware[] = [];
    let validator: { parseAsync: (data: unknown) => Promise<unknown> } | undefined;
    const builder: MockServerBuilder = {
      middleware: (items) => {
        middleware.push(...items);
        return builder;
      },
      validator: (value) => {
        validator = value;
        return builder;
      },
      handler: (handler) => {
        return async (options) => {
          const flattened: MockMiddleware[] = [];
          const appendMiddleware = (item: MockMiddleware) => {
            item.options?.middleware?.forEach(appendMiddleware);
            if (item.options?.server) flattened.push(item);
          };
          middleware.forEach(appendMiddleware);

          const run = async (index: number, context: Record<string, unknown>): Promise<unknown> => {
            if (index === flattened.length) {
              const data = validator ? await validator.parseAsync(options.data) : options.data;
              return handler({ data, context });
            }

            const serverMiddleware = flattened[index]?.options?.server;
            if (!serverMiddleware) return run(index + 1, context);

            return serverMiddleware({
              data: options.data,
              context,
              next: async (nextOptions) => run(index + 1, { ...context, ...nextOptions?.context }),
            });
          };

          return run(0, {});
        };
      },
    };
    return builder;
  };

  return {
    userId: "f0ed808f-f473-49e7-9aaf-c8dd9d04b4c5",
    email: "employee@example.com",
    token: "mock-token",
    getUser: vi.fn(),
    rpc: vi.fn(),
    profileQuery,
    supabaseAdmin,
    createServerFn,
  };
});

vi.mock("@tanstack/react-start", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-start")>("@tanstack/react-start");
  return { ...actual, createServerFn: mocks.createServerFn };
});

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: mocks.supabaseAdmin,
}));

vi.mock("@/integrations/supabase/auth-middleware", async () => {
  const { createMiddleware } = await import("@tanstack/react-start");
  return {
    requireSupabaseAuth: createMiddleware({ type: "function" }).server(({ next }) =>
      next({
        context: {
          userId: mocks.userId,
          supabase: {
            auth: { getUser: mocks.getUser },
            rpc: mocks.rpc,
          },
        },
      }),
    ),
  };
});

vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () =>
    new Request("http://localhost", {
      headers: { authorization: `Bearer ${mocks.token}` },
    }),
}));

import {
  assertAdminRole,
  createEmployee,
  updateEmployeePassword,
} from "@/lib/employee-auth.functions";

const passwordInput = {
  userId: mocks.userId,
  email: mocks.email,
  newPassword: "A-longer-password-12",
  confirmPassword: "A-longer-password-12",
};

const invokePasswordUpdate = (data = passwordInput) =>
  updateEmployeePassword({ data } as Parameters<typeof updateEmployeePassword>[0]);

describe("createEmployee input validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: mocks.userId } },
      error: null,
    });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
  });

  it.each(["x".repeat(11), "x".repeat(73)])(
    "rejects initial passwords outside the 12–72 character range",
    async (initialPassword) => {
      await expect(
        createEmployee({
          data: {
            email: "new-employee@example.com",
            fullName: "New Employee",
            initialPassword,
          },
        } as Parameters<typeof createEmployee>[0]),
      ).rejects.toThrow();
      expect(mocks.supabaseAdmin.from).not.toHaveBeenCalled();
    },
  );
});

describe("employee activity authorization", () => {
  it("allows only a verified administrator result", () => {
    expect(() => assertAdminRole(true)).not.toThrow();
    expect(() => assertAdminRole(false)).toThrow("Forbidden");
  });
});

describe("updateEmployeePassword server function", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: mocks.userId } },
      error: null,
    });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    mocks.supabaseAdmin.from.mockReturnValue(mocks.profileQuery);
    mocks.profileQuery.select.mockReturnValue(mocks.profileQuery);
    mocks.profileQuery.eq.mockReturnValue(mocks.profileQuery);
    mocks.profileQuery.maybeSingle.mockResolvedValue({
      data: { id: mocks.userId, role: "employee" },
      error: null,
    });
    mocks.supabaseAdmin.auth.admin.getUserById.mockResolvedValue({
      data: { user: { email: mocks.email } },
      error: null,
    });
    mocks.supabaseAdmin.auth.admin.updateUserById.mockResolvedValue({
      data: { user: { id: mocks.userId } },
      error: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects callers who are not administrators before querying the target account", async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });

    await expect(invokePasswordUpdate()).rejects.toThrow("Forbidden");
    expect(mocks.supabaseAdmin.from).not.toHaveBeenCalled();
  });

  it("rejects profiles that are not employee accounts", async () => {
    mocks.profileQuery.maybeSingle.mockResolvedValue({
      data: { id: mocks.userId, role: "admin" },
      error: null,
    });

    await expect(invokePasswordUpdate()).rejects.toThrow(
      "Only employee account passwords can be updated here",
    );
    expect(mocks.supabaseAdmin.auth.admin.getUserById).not.toHaveBeenCalled();
  });

  it("rejects when the selected email does not match the Auth account", async () => {
    mocks.supabaseAdmin.auth.admin.getUserById.mockResolvedValue({
      data: { user: { email: "different@example.com" } },
      error: null,
    });

    await expect(invokePasswordUpdate()).rejects.toThrow(
      "The selected employee email does not match the account",
    );
    expect(mocks.supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it("updates the employee password by the verified user ID", async () => {
    await expect(invokePasswordUpdate()).resolves.toEqual({ updated: true });

    expect(mocks.supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledWith(mocks.userId, {
      password: passwordInput.newPassword,
    });
  });

  it.each(["12345678901", "x".repeat(73)])(
    "rejects passwords outside the 12–72 character range",
    async (password) => {
      await expect(
        invokePasswordUpdate({
          ...passwordInput,
          newPassword: password,
          confirmPassword: password,
        }),
      ).rejects.toThrow();
      expect(mocks.supabaseAdmin.from).not.toHaveBeenCalled();
    },
  );

  it("reports Supabase Admin API update failures", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.supabaseAdmin.auth.admin.updateUserById.mockResolvedValue({
      data: null,
      error: new Error("Supabase update failed"),
    });

    await expect(invokePasswordUpdate()).rejects.toThrow("Could not update employee password");
  });
});
