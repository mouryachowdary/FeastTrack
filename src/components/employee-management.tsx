import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  createEmployee,
  listEmployeeActivity,
  listEmployees,
  setEmployeeAccess,
  updateEmployeePassword,
  updateEmployeeProfile,
  updateEmployeeRole,
  type EmployeeAccount,
  type EmployeeActivity,
} from "@/lib/employee-auth.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function formatTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "Not recorded (open or interrupted)";
}

type EmployeeCreateForm = {
  email: string;
  fullName: string;
  initialPassword: string;
};

const employeeFormDraftKey = "feasttrack.employee-create-draft";

function readEmployeeFormDraft(): {
  values: Pick<EmployeeCreateForm, "email" | "fullName">;
  error: unknown | null;
} {
  const emptyDraft = { email: "", fullName: "" };
  if (typeof window === "undefined") return { values: emptyDraft, error: null };

  try {
    const storedDraft = window.sessionStorage.getItem(employeeFormDraftKey);
    if (!storedDraft) return { values: emptyDraft, error: null };

    const parsed: unknown = JSON.parse(storedDraft);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("Saved employee form draft is invalid");
    }

    const draft = parsed as Record<string, unknown>;
    if (typeof draft["email"] !== "string" || typeof draft["fullName"] !== "string") {
      throw new Error("Saved employee form draft is incomplete");
    }

    return {
      values: { email: draft["email"], fullName: draft["fullName"] },
      error: null,
    };
  } catch (error) {
    return { values: emptyDraft, error };
  }
}

export function EmployeeManagement() {
  const [employees, setEmployees] = useState<EmployeeAccount[]>([]);
  const [activity, setActivity] = useState<EmployeeActivity[]>([]);
  const [activityUserId, setActivityUserId] = useState("");
  const [isLoadingEmployees, setIsLoadingEmployees] = useState(true);
  const [isLoadingActivity, setIsLoadingActivity] = useState(true);
  const [isActivityOpen, setIsActivityOpen] = useState(false);
  const [activityError, setActivityError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyUserId, setBusyUserId] = useState("");
  const [editedNames, setEditedNames] = useState<Record<string, string>>({});
  const [passwordTargetUserId, setPasswordTargetUserId] = useState("");
  const [passwordFields, setPasswordFields] = useState({ newPassword: "", confirmPassword: "" });
  const [employeeFormDraft] = useState(readEmployeeFormDraft);
  const [form, setForm] = useState<EmployeeCreateForm>(() => ({
    ...employeeFormDraft.values,
    initialPassword: "",
  }));
  const hasReportedDraftStorageError = useRef(false);

  useEffect(() => {
    if (employeeFormDraft.error) {
      console.error("Could not restore employee form draft", employeeFormDraft.error);
      toast.error("Couldn't restore the employee name and email. Please re-enter them.");
      hasReportedDraftStorageError.current = true;
    }
  }, [employeeFormDraft.error]);

  function saveEmployeeFormDraft(values: Pick<EmployeeCreateForm, "email" | "fullName">) {
    try {
      window.sessionStorage.setItem(employeeFormDraftKey, JSON.stringify(values));
      hasReportedDraftStorageError.current = false;
    } catch (error) {
      console.error("Could not save employee form draft", error);
      if (!hasReportedDraftStorageError.current) {
        toast.error("This tab couldn't save your name and email draft.");
        hasReportedDraftStorageError.current = true;
      }
    }
  }

  function updateCreateForm(field: keyof EmployeeCreateForm, value: string) {
    const next = { ...form, [field]: value };
    setForm(next);
    if (field === "initialPassword") return;

    saveEmployeeFormDraft({ email: next.email, fullName: next.fullName });
  }

  const loadEmployees = useCallback(async () => {
    setIsLoadingEmployees(true);
    try {
      setEmployees(await listEmployees());
    } catch (error) {
      console.error("Could not load employee management data", error);
      toast.error(errorMessage(error));
    } finally {
      setIsLoadingEmployees(false);
    }
  }, []);

  const loadActivity = useCallback(async () => {
    setIsLoadingActivity(true);
    try {
      setActivity(
        await listEmployeeActivity({
          data: { userId: activityUserId || undefined },
        }),
      );
      setActivityError("");
    } catch (error) {
      console.error("Could not load employee activity", error);
      setActivityError(errorMessage(error));
    } finally {
      setIsLoadingActivity(false);
    }
  }, [activityUserId]);

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  useEffect(() => {
    if (isActivityOpen) void loadActivity();
  }, [isActivityOpen, loadActivity]);

  async function submitEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await createEmployee({ data: form });
      toast.success("Employee account created.");
      setForm({ email: "", fullName: "", initialPassword: "" });
      saveEmployeeFormDraft({ email: "", fullName: "" });
      await loadEmployees();
    } catch (error) {
      console.error("Could not create employee account", error);
      toast.error(errorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function changeRole(employee: EmployeeAccount, role: "admin" | "employee") {
    if (employee.role === role) return;
    setBusyUserId(employee.id);
    try {
      await updateEmployeeRole({ data: { userId: employee.id, role } });
      toast.success("Employee role updated.");
      await loadEmployees();
    } catch (error) {
      console.error("Could not update employee role", error);
      toast.error(errorMessage(error));
    } finally {
      setBusyUserId("");
    }
  }

  async function saveName(employee: EmployeeAccount) {
    const fullName = (editedNames[employee.id] ?? employee.fullName).trim();
    if (!fullName || fullName === employee.fullName) return;
    setBusyUserId(employee.id);
    try {
      await updateEmployeeProfile({ data: { userId: employee.id, fullName } });
      toast.success("Employee name updated.");
      setEditedNames((current) => {
        const next = { ...current };
        delete next[employee.id];
        return next;
      });
      await loadEmployees();
    } catch (error) {
      console.error("Could not update employee name", error);
      toast.error(errorMessage(error));
    } finally {
      setBusyUserId("");
    }
  }

  async function changeAccess(employee: EmployeeAccount) {
    setBusyUserId(employee.id);
    try {
      await setEmployeeAccess({
        data: { userId: employee.id, active: !employee.active },
      });
      toast.success(employee.active ? "Employee access deactivated." : "Employee access restored.");
      await loadEmployees();
    } catch (error) {
      console.error("Could not change employee access", error);
      toast.error(errorMessage(error));
    } finally {
      setBusyUserId("");
    }
  }

  function togglePasswordUpdate(employee: EmployeeAccount) {
    if (passwordTargetUserId === employee.id) {
      setPasswordTargetUserId("");
      setPasswordFields({ newPassword: "", confirmPassword: "" });
      return;
    }

    setPasswordTargetUserId(employee.id);
    setPasswordFields({ newPassword: "", confirmPassword: "" });
  }

  async function submitPasswordUpdate(
    event: FormEvent<HTMLFormElement>,
    employee: EmployeeAccount,
  ) {
    event.preventDefault();
    if (busyUserId) return;
    if (passwordFields.newPassword.length < 12 || passwordFields.newPassword.length > 72) {
      toast.error("Password must be between 12 and 72 characters.");
      return;
    }
    if (passwordFields.newPassword !== passwordFields.confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }

    setBusyUserId(employee.id);
    try {
      await updateEmployeePassword({
        data: {
          userId: employee.id,
          email: employee.email,
          newPassword: passwordFields.newPassword,
          confirmPassword: passwordFields.confirmPassword,
        },
      });
      toast.success("Employee password updated.");
      setPasswordTargetUserId("");
      setPasswordFields({ newPassword: "", confirmPassword: "" });
    } catch (error) {
      console.error("Could not update employee password", error);
      toast.error(errorMessage(error));
    } finally {
      setBusyUserId("");
    }
  }

  return (
    <section
      id="employee-management"
      className="mt-10 scroll-mt-6 rounded-xl border border-border bg-card p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase text-muted-foreground">Administrator tools</p>
          <h2 className="font-display text-4xl text-primary">Employees</h2>
        </div>
        <p className="text-xs text-muted-foreground">
          Activity shown in {Intl.DateTimeFormat().resolvedOptions().timeZone}.
        </p>
      </div>

      <form
        className="mt-5 grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={submitEmployee}
      >
        <Input
          type="text"
          placeholder="Full name"
          autoComplete="name"
          maxLength={150}
          value={form.fullName}
          onChange={(event) => updateCreateForm("fullName", event.target.value)}
          disabled={isSubmitting}
          required
        />
        <Input
          type="email"
          placeholder="Actual email address"
          autoComplete="email"
          maxLength={254}
          value={form.email}
          onChange={(event) => updateCreateForm("email", event.target.value)}
          disabled={isSubmitting}
          required
        />
        <Input
          type="password"
          placeholder="Initial password (12–72 characters)"
          autoComplete="new-password"
          minLength={12}
          maxLength={72}
          value={form.initialPassword}
          onChange={(event) => updateCreateForm("initialPassword", event.target.value)}
          disabled={isSubmitting}
          required
        />
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Creating…" : "Create employee"}
        </Button>
        <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
          Name and email drafts stay in this tab if the app reloads. Passwords are never saved.
        </p>
      </form>

      <h3 className="mt-8 font-display text-3xl">Accounts</h3>
      {isLoadingEmployees ? (
        <p className="mt-3 text-sm text-muted-foreground">Loading employee accounts…</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted font-mono text-xs uppercase text-muted-foreground">
              <tr>
                {["Name", "Email", "Role", "Created", "Access", "Actions"].map((heading) => (
                  <th key={heading} className="px-3 py-3 text-left">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {employees.map((employee) => (
                <Fragment key={employee.id}>
                  <tr className="border-t border-border">
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <Input
                          aria-label={`Full name for ${employee.email}`}
                          className="min-w-36"
                          maxLength={150}
                          value={editedNames[employee.id] ?? employee.fullName}
                          onChange={(event) =>
                            setEditedNames((current) => ({
                              ...current,
                              [employee.id]: event.target.value,
                            }))
                          }
                          disabled={busyUserId === employee.id}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            busyUserId === employee.id ||
                            !(editedNames[employee.id] ?? employee.fullName).trim() ||
                            (editedNames[employee.id] ?? employee.fullName).trim() ===
                              employee.fullName
                          }
                          onClick={() => void saveName(employee)}
                        >
                          Save
                        </Button>
                      </div>
                    </td>
                    <td className="px-3 py-3">{employee.email || "Email unavailable"}</td>
                    <td className="px-3 py-3">
                      <select
                        aria-label={`Role for ${employee.fullName || employee.email}`}
                        className="h-9 rounded-md border border-input bg-card px-2"
                        value={employee.role}
                        disabled={
                          busyUserId === employee.id ||
                          !["admin", "employee"].includes(employee.role)
                        }
                        onChange={(event) => {
                          if (event.target.value === "admin" || event.target.value === "employee") {
                            void changeRole(employee, event.target.value);
                          }
                        }}
                      >
                        <option value="employee">Employee</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="px-3 py-3">{formatTime(employee.createdAt)}</td>
                    <td className="px-3 py-3">{employee.active ? "Active" : "Deactivated"}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-2">
                        {employee.role === "employee" && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={
                                passwordTargetUserId === employee.id
                                  ? `Cancel password update for ${employee.email}`
                                  : `Change password for ${employee.email}`
                              }
                              disabled={
                                !employee.email ||
                                (Boolean(busyUserId) && busyUserId !== employee.id)
                              }
                              onClick={() => togglePasswordUpdate(employee)}
                            >
                              {passwordTargetUserId === employee.id ? "Cancel" : "Change password"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busyUserId === employee.id}
                              onClick={() => void changeAccess(employee)}
                            >
                              {employee.active ? "Deactivate" : "Reactivate"}
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  {passwordTargetUserId === employee.id && (
                    <tr className="border-t border-border bg-muted/30">
                      <td colSpan={6} className="px-3 py-4">
                        <form
                          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                          onSubmit={(event) => void submitPasswordUpdate(event, employee)}
                        >
                          <Input
                            type="password"
                            aria-label={`New password for ${employee.email}`}
                            placeholder="New password (12–72 characters)"
                            autoComplete="new-password"
                            minLength={12}
                            maxLength={72}
                            value={passwordFields.newPassword}
                            onChange={(event) =>
                              setPasswordFields((current) => ({
                                ...current,
                                newPassword: event.target.value,
                              }))
                            }
                            disabled={busyUserId === employee.id}
                            required
                          />
                          <Input
                            type="password"
                            aria-label={`Confirm password for ${employee.email}`}
                            placeholder="Confirm new password"
                            autoComplete="new-password"
                            minLength={12}
                            maxLength={72}
                            value={passwordFields.confirmPassword}
                            onChange={(event) =>
                              setPasswordFields((current) => ({
                                ...current,
                                confirmPassword: event.target.value,
                              }))
                            }
                            disabled={busyUserId === employee.id}
                            required
                          />
                          <Button type="submit" disabled={busyUserId === employee.id}>
                            {busyUserId === employee.id ? "Updating…" : "Update password"}
                          </Button>
                        </form>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Change the password directly for {employee.fullName || employee.email}. No
                          reset email is sent.
                        </p>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {employees.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                    No employee profiles found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <details className="mt-8" onToggle={(event) => setIsActivityOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer font-display text-3xl">Login activity</summary>
        {activityError ? (
          <p className="mt-3 text-sm text-destructive">
            Activity is unavailable. Apply the standalone employee activity SQL script to enable it.
          </p>
        ) : (
          <>
            <label className="mt-3 flex w-fit flex-col gap-1 text-sm">
              <span className="font-mono text-xs uppercase text-muted-foreground">
                Filter by employee
              </span>
              <select
                aria-label="Filter login activity by employee"
                className="h-9 rounded-md border border-input bg-card px-3"
                value={activityUserId}
                disabled={isLoadingEmployees}
                onChange={(event) => setActivityUserId(event.target.value)}
              >
                <option value="">All employees</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {`${employee.fullName || "Unnamed employee"} — ${employee.email || employee.id}`}
                  </option>
                ))}
              </select>
            </label>
            {isLoadingActivity ? (
              <p className="mt-3 text-sm text-muted-foreground">Loading activity…</p>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted font-mono text-xs uppercase text-muted-foreground">
                    <tr>
                      {["Employee", "Email", "Login", "Logout"].map((heading) => (
                        <th key={heading} className="px-3 py-3 text-left">
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activity.map((entry) => (
                      <tr key={entry.id} className="border-t border-border">
                        <td className="px-3 py-3">{entry.fullName}</td>
                        <td className="px-3 py-3">{entry.email || "Email unavailable"}</td>
                        <td className="px-3 py-3">{formatTime(entry.loginAt)}</td>
                        <td className="px-3 py-3">{formatTime(entry.logoutAt)}</td>
                      </tr>
                    ))}
                    {activity.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
                          No recorded login sessions.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </details>
    </section>
  );
}
