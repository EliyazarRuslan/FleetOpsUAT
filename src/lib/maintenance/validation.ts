import { z } from "zod";
import { MAINTENANCE_CATEGORIES } from "./types";
import { singaporeToday } from "./rules";

const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value &&
      value >= "0001-01-01"
    );
  }, "Enter a valid calendar date");
const pastOrToday = calendarDate.refine(
  (value) => value <= singaporeToday(),
  "Date cannot be in the future",
);
const km = z.number().int().min(0).max(9_999_999);
const planFields = {
  requestId: z.uuid(),
  category: z.enum(MAINTENANCE_CATEGORIES),
  revision: z.number().int().min(0),
};

const configureSchema = z
  .object({
    ...planFields,
    action: z.literal("configure"),
    intervalMonths: z.number().int().positive().max(120).nullable(),
    intervalKm: km
      .refine((value) => value > 0, "Interval must be positive")
      .nullable(),
    lastDate: pastOrToday.nullable(),
    lastKm: km.nullable(),
    nextDate: calendarDate.nullable(),
    nextKm: km.nullable(),
    warningDays: z.number().int().min(0).max(365),
    warningKm: km,
  })
  .superRefine((value, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    if (value.intervalMonths === null && value.intervalKm === null)
      issue("intervalMonths", "Configure at least one maintenance interval");
    if (
      value.intervalMonths !== null &&
      value.lastDate === null &&
      value.nextDate === null
    )
      issue("lastDate", "Enter a last service date or next due date");
    if (
      value.intervalKm !== null &&
      value.lastKm === null &&
      value.nextKm === null
    )
      issue("lastKm", "Enter a last service mileage or next due mileage");
    if (
      value.lastDate !== null &&
      value.nextDate !== null &&
      value.nextDate <= value.lastDate
    )
      issue("nextDate", "Next due date must be after the last service date");
    if (
      value.lastKm !== null &&
      value.nextKm !== null &&
      value.nextKm <= value.lastKm
    )
      issue("nextKm", "Next due mileage must exceed the last service mileage");
  });

export const mutationSchema = z.discriminatedUnion("action", [
  configureSchema,
  z.object({
    ...planFields,
    action: z.literal("schedule"),
    date: calendarDate.nullable(),
    workshop: z.string().trim().max(255),
  }),
  z.object({
    requestId: planFields.requestId,
    action: z.literal("mileage"),
    date: pastOrToday,
    km,
  }),
  z
    .object({
      ...planFields,
      action: z.literal("complete"),
      date: pastOrToday,
      km,
      outcome: z.enum(["SERVICE", "INSPECTION", "REPLACEMENT"]),
      notes: z.string().trim().max(2000),
    })
    .superRefine((value, context) => {
      const validOutcome =
        value.category === "SERVICING"
          ? value.outcome === "SERVICE"
          : value.outcome === "INSPECTION" || value.outcome === "REPLACEMENT";
      if (!validOutcome)
        context.addIssue({
          code: "custom",
          path: ["outcome"],
          message:
            "Routine servicing requires a service outcome; other plans require inspection or replacement",
        });
    }),
]);
export type MaintenanceMutation = z.infer<typeof mutationSchema>;
export const listQuerySchema = z.object({
  q: z.string().trim().max(100).default(""),
  category: z.enum(MAINTENANCE_CATEGORIES).optional(),
  status: z
    .enum([
      "NOT_CONFIGURED",
      "NOT_DUE",
      "DUE_SOON",
      "DUE",
      "OVERDUE",
      "NEEDS_DATA",
    ])
    .optional(),
  page: z.coerce
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER)
    .default(1),
});
export type ListQuery = z.infer<typeof listQuerySchema>;
