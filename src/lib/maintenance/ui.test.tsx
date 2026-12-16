/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import MaintenanceActionForm from "@/components/maintenance/MaintenanceActionForm";
import type { MaintenancePlan } from "./types";
import PlanCard from "@/components/maintenance/PlanCard";
import MaintenanceDialog from "@/components/maintenance/MaintenanceDialog";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});
const plan: MaintenancePlan = {
  category: "TYRES",
  revision: 2,
  intervalMonths: null,
  intervalKm: null,
  lastDate: null,
  lastKm: null,
  nextDate: null,
  nextKm: null,
  warningDays: 21,
  warningKm: 500,
  scheduledDate: null,
  workshop: null,
  source: "MANUAL",
};
function mount(
  action: "configure" | "mileage" | "schedule" | "complete",
  onSaved = vi.fn(),
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MaintenanceActionForm
        vehicleId="vehicle-1"
        action={action}
        plan={plan}
        onSaved={onSaved}
        onCancel={vi.fn()}
      />
    </QueryClientProvider>,
  );
}
describe("Maintenance capture", () => {
  it("blocks dialog close and Escape during a save", () => {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
    const close = vi.fn();
    render(<MaintenanceDialog title="Save in progress" saving onClose={close}><p>Saving</p></MaintenanceDialog>);
    expect(screen.getByRole("button", { name: "Close maintenance form" })).toBeDisabled();
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true, bubbles: true }));
    expect(close).not.toHaveBeenCalled();
  });
  it("allows scheduling an imported due threshold before a repeat interval is set", () => {
    render(
      <PlanCard
        plan={{
          ...plan,
          nextKm: 70000,
          assessment: {
            status: "NOT_DUE",
            daysRemaining: null,
            kmRemaining: 10000,
            mileageNeedsUpdate: false,
            reasons: [],
          },
        }}
        canDo={() => true}
        onAction={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Schedule" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Complete" })).toBeDisabled();
  });
  it("hides plan mutations when the user has only view permission", () => {
    render(
      <PlanCard
        plan={{
          ...plan,
          assessment: {
            status: "NOT_CONFIGURED",
            daysRemaining: null,
            kmRemaining: null,
            mileageNeedsUpdate: true,
            reasons: [],
          },
        }}
        canDo={() => false}
        onAction={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("Mileage update needed")).toBeInTheDocument();
  });
  it("leaves intervals blank and submits only explicitly configured values", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal("fetch", fetcher);
    mount("configure");
    expect(screen.getByLabelText("Interval (months)")).toHaveValue(null);
    fireEvent.change(screen.getByLabelText("Interval (km)"), {
      target: { value: "15000" },
    });
    fireEvent.change(screen.getByLabelText("Next due mileage (km)"), {
      target: { value: "75000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body).toMatchObject({
      action: "configure",
      category: "TYRES",
      revision: 2,
      intervalMonths: null,
      intervalKm: 15000,
      nextKm: 75000,
    });
  });
  it("keeps the same request identity after an uncertain network failure", async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true }),
      });
    vi.stubGlobal("fetch", fetcher);
    mount("mileage");
    fireEvent.change(screen.getByLabelText("Odometer (km)"), {
      target: { value: "55000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save mileage" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Save mileage" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetcher.mock.calls[0][1].body).requestId).toBe(
      JSON.parse(fetcher.mock.calls[1][1].body).requestId,
    );
  });
  it("defaults tyre completion to inspection and preserves a server conflict", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({
          ok: false,
          json: async () => ({
            success: false,
            error: "Plan changed. Reload before saving.",
          }),
        }),
    );
    const saved = vi.fn();
    mount("complete", saved);
    expect(screen.getByLabelText("Work performed")).toHaveTextContent("Inspection");
    expect(document.querySelector("input[name=outcome]")).toHaveValue("INSPECTION");
    fireEvent.change(screen.getByLabelText("Odometer (km)"), {
      target: { value: "55000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record completion" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Plan changed");
    expect(saved).not.toHaveBeenCalled();
  });
});

it("shows the inherited fieldset lock on pending maintenance controls", async () => {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  mount("complete");
  const km = screen.getByLabelText("Odometer (km)");
  fireEvent.change(km, { target: { value: "55000" } });
  fireEvent.click(screen.getByRole("button", { name: "Record completion" }));
  await waitFor(() => expect(km).toBeDisabled());
  for (const field of [km, screen.getByLabelText("Completion date"), screen.getByLabelText("Completion notes")]) {
    expect(field.parentElement).toHaveAttribute("data-locked", "true");
    expect(field.parentElement?.querySelector("[data-locked-adornment]")).toBeTruthy();
  }
});
