import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  type Employee = {
    id: string;
    email: string;
    fullName: string;
    role: string;
    createdAt: string;
    active: boolean;
  };
  type Activity = {
    id: string;
    userId: string;
    fullName: string;
    email: string;
    loginAt: string;
    logoutAt: string | null;
  };

  return {
    listEmployees: vi.fn(async (): Promise<Employee[]> => []),
    listEmployeeActivity: vi.fn(
      async (_input: { data: { userId?: string } }): Promise<Activity[]> => [],
    ),
    createEmployee: vi.fn(),
    updateEmployeePassword: vi.fn(),
    setEmployeeAccess: vi.fn(),
    updateEmployeeProfile: vi.fn(),
    updateEmployeeRole: vi.fn(),
  };
});

vi.mock("@/lib/employee-auth.functions", () => mocks);

import { EmployeeManagement } from "@/components/employee-management";

const duplicateNameEmployees = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    email: "first@example.com",
    fullName: "Alex Smith",
    role: "employee",
    createdAt: "2026-01-01T00:00:00Z",
    active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    email: "second@example.com",
    fullName: "Alex Smith",
    role: "employee",
    createdAt: "2026-01-01T00:00:00Z",
    active: true,
  },
];

const duplicateNameActivity = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    userId: duplicateNameEmployees[0]!.id,
    fullName: "Alex Smith",
    email: duplicateNameEmployees[0]!.email,
    loginAt: "2026-01-01T01:00:00Z",
    logoutAt: "2026-01-01T02:00:00Z",
  },
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    userId: duplicateNameEmployees[1]!.id,
    fullName: "Alex Smith",
    email: duplicateNameEmployees[1]!.email,
    loginAt: "2026-01-02T01:00:00Z",
    logoutAt: null,
  },
];

function activityTable() {
  return within(screen.getAllByRole("table")[1]!);
}

describe("employee login activity filter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listEmployees.mockResolvedValue(duplicateNameEmployees);
    mocks.listEmployeeActivity.mockImplementation(async ({ data }) =>
      duplicateNameActivity.filter((entry) => !data.userId || entry.userId === data.userId),
    );
  });

  it("loads all activity for the All employees option", async () => {
    render(<EmployeeManagement />);

    expect(mocks.listEmployeeActivity).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Login activity"));
    await screen.findByRole("option", { name: "All employees" });
    await waitFor(() => {
      expect(activityTable().getByText("first@example.com")).toBeInTheDocument();
      expect(activityTable().getByText("second@example.com")).toBeInTheDocument();
    });

    expect(screen.getByRole("option", { name: "All employees" })).toHaveValue("");
    expect(mocks.listEmployeeActivity).toHaveBeenCalledWith({
      data: { userId: undefined },
    });
  });

  it("filters activity by the selected employee UUID", async () => {
    render(<EmployeeManagement />);
    fireEvent.click(screen.getByText("Login activity"));
    const filter = await screen.findByRole("combobox", {
      name: "Filter login activity by employee",
    });
    await waitFor(() =>
      expect(activityTable().getByText("second@example.com")).toBeInTheDocument(),
    );

    fireEvent.change(filter, {
      target: { value: duplicateNameEmployees[1]!.id },
    });

    await waitFor(() =>
      expect(mocks.listEmployeeActivity).toHaveBeenLastCalledWith({
        data: { userId: duplicateNameEmployees[1]!.id },
      }),
    );
    await waitFor(() =>
      expect(activityTable().getByText("second@example.com")).toBeInTheDocument(),
    );
    expect(activityTable().queryByText("first@example.com")).not.toBeInTheDocument();
  });

  it("keeps duplicate employee names distinct by their UUID option values", async () => {
    render(<EmployeeManagement />);
    fireEvent.click(screen.getByText("Login activity"));
    const filter = await screen.findByRole("combobox", {
      name: "Filter login activity by employee",
    });

    expect(
      screen.getByRole("option", {
        name: "Alex Smith — first@example.com",
      }),
    ).toHaveValue(duplicateNameEmployees[0]!.id);
    expect(
      screen.getByRole("option", {
        name: "Alex Smith — second@example.com",
      }),
    ).toHaveValue(duplicateNameEmployees[1]!.id);

    fireEvent.change(filter, {
      target: { value: duplicateNameEmployees[0]!.id },
    });
    await waitFor(() =>
      expect(mocks.listEmployeeActivity).toHaveBeenLastCalledWith({
        data: { userId: duplicateNameEmployees[0]!.id },
      }),
    );
    await waitFor(() => expect(activityTable().getByText("first@example.com")).toBeInTheDocument());
    expect(activityTable().queryByText("second@example.com")).not.toBeInTheDocument();
  });

  it("shows the empty activity state when the selected employee has no sessions", async () => {
    mocks.listEmployeeActivity.mockResolvedValue([]);

    render(<EmployeeManagement />);
    fireEvent.click(screen.getByText("Login activity"));

    await screen.findByText("No recorded login sessions.");
    expect(activityTable().getByText("No recorded login sessions.")).toBeInTheDocument();
  });
});

describe("employee password updates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listEmployees.mockResolvedValue(duplicateNameEmployees);
    mocks.listEmployeeActivity.mockResolvedValue([]);
    mocks.updateEmployeePassword.mockResolvedValue({ updated: true });
  });

  it("requires matching confirmation before sending the selected employee credentials", async () => {
    const employee = duplicateNameEmployees[0]!;
    render(<EmployeeManagement />);

    expect(screen.queryByRole("button", { name: "Reset password" })).not.toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: `Change password for ${employee.email}` }),
    );

    const newPassword = screen.getByLabelText(`New password for ${employee.email}`);
    const confirmPassword = screen.getByLabelText(`Confirm password for ${employee.email}`);
    expect(newPassword).toHaveProperty("minLength", 12);
    expect(newPassword).toHaveProperty("maxLength", 72);
    expect(confirmPassword).toHaveProperty("minLength", 12);
    expect(confirmPassword).toHaveProperty("maxLength", 72);

    fireEvent.change(newPassword, { target: { value: "A-longer-password-12" } });
    fireEvent.change(confirmPassword, { target: { value: "differentpass" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(mocks.updateEmployeePassword).not.toHaveBeenCalled();

    fireEvent.change(confirmPassword, { target: { value: "A-longer-password-12" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() =>
      expect(mocks.updateEmployeePassword).toHaveBeenCalledWith({
        data: {
          userId: employee.id,
          email: employee.email,
          newPassword: "A-longer-password-12",
          confirmPassword: "A-longer-password-12",
        },
      }),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText(`New password for ${employee.email}`)).not.toBeInTheDocument(),
    );
  });
});

describe("employee creation form draft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mocks.listEmployees.mockResolvedValue([]);
    mocks.listEmployeeActivity.mockResolvedValue([]);
  });

  it("restores the full name and email after remount without saving the password", async () => {
    const firstRender = render(<EmployeeManagement />);
    fireEvent.change(await screen.findByPlaceholderText("Full name"), {
      target: { value: "Alex Example" },
    });
    fireEvent.change(screen.getByPlaceholderText("Actual email address"), {
      target: { value: "alex@example.test" },
    });
    const initialPassword = screen.getByPlaceholderText("Initial password (12–72 characters)");
    expect(initialPassword).toHaveProperty("minLength", 12);
    expect(initialPassword).toHaveProperty("maxLength", 72);
    fireEvent.change(initialPassword, {
      target: { value: "testpassword12" },
    });

    firstRender.unmount();
    render(<EmployeeManagement />);

    expect(await screen.findByPlaceholderText("Full name")).toHaveValue("Alex Example");
    expect(screen.getByPlaceholderText("Actual email address")).toHaveValue("alex@example.test");
    expect(screen.getByPlaceholderText("Initial password (12–72 characters)")).toHaveValue("");
  });
});
