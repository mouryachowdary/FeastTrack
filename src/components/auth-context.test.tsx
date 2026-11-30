import { act, render, screen, waitFor } from "@testing-library/react";
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const supabaseMocks = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(),
  getUser: vi.fn(),
  signOut: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      onAuthStateChange: supabaseMocks.onAuthStateChange,
      getUser: supabaseMocks.getUser,
      signOut: supabaseMocks.signOut,
    },
    from: supabaseMocks.from,
  },
}));

import { AuthProvider, useAuth } from "@/components/auth-context";

const testUser: User = {
  id: "employee-1",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  aud: "authenticated",
  created_at: "2026-01-01T00:00:00Z",
  email: "employee@example.com",
};

const initialSession: Session = {
  access_token: "initial-access-token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: 1893456000,
  refresh_token: "initial-refresh-token",
  user: testUser,
};

let authListener: ((event: AuthChangeEvent, session: Session | null) => void) | undefined;

function AuthStatus() {
  const { status, profile } = useAuth();
  return <p>{profile ? `${status}:${profile.role}` : status}</p>;
}

describe("AuthProvider session refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authListener = undefined;

    supabaseMocks.onAuthStateChange.mockImplementation(
      (listener: (event: AuthChangeEvent, session: Session | null) => void) => {
        authListener = listener;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    );
    supabaseMocks.getUser.mockResolvedValue({ data: { user: testUser }, error: null });

    const profileQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id: testUser.id, role: "employee" },
        error: null,
      }),
    };
    profileQuery.select.mockReturnValue(profileQuery);
    profileQuery.eq.mockReturnValue(profileQuery);
    supabaseMocks.from.mockReturnValue(profileQuery);
  });

  it("keeps the loaded profile ready when the same user's access token refreshes", async () => {
    render(
      <AuthProvider>
        <AuthStatus />
      </AuthProvider>,
    );

    await act(async () => {
      authListener?.("INITIAL_SESSION", initialSession);
      await new Promise((resolve) => window.setTimeout(resolve, 10));
    });

    await waitFor(() => expect(screen.getByText("ready:employee")).toBeInTheDocument());
    expect(supabaseMocks.from).toHaveBeenCalledTimes(1);
    expect(supabaseMocks.getUser).toHaveBeenCalledTimes(1);

    await act(async () => {
      authListener?.("TOKEN_REFRESHED", {
        ...initialSession,
        access_token: "refreshed-access-token",
        refresh_token: "refreshed-refresh-token",
      });
      await new Promise((resolve) => window.setTimeout(resolve, 10));
    });

    expect(screen.getByText("ready:employee")).toBeInTheDocument();
    expect(supabaseMocks.from).toHaveBeenCalledTimes(1);
    expect(supabaseMocks.getUser).toHaveBeenCalledTimes(1);
  });

  it("ends password recovery sessions instead of loading them as signed-in users", async () => {
    supabaseMocks.signOut.mockResolvedValue({ error: null });
    render(
      <AuthProvider>
        <AuthStatus />
      </AuthProvider>,
    );

    await act(async () => {
      authListener?.("PASSWORD_RECOVERY", initialSession);
      await new Promise((resolve) => window.setTimeout(resolve, 10));
    });

    expect(supabaseMocks.signOut).toHaveBeenCalledTimes(1);
    expect(supabaseMocks.from).not.toHaveBeenCalled();
    expect(screen.getByText("signed_out")).toBeInTheDocument();
  });
});
