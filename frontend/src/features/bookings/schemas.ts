import { z } from "zod";
import { idSchema, multilineTextSchema } from "@/lib/schemas";
import { MAX_RANGE_DAYS } from "./date-range";
import { validateDayTimes } from "./time-of-day";

export const NO_PERIOD_ERROR = "Escolha o período no calendário.";

const dayPattern = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

// One entry per day of the period: the calendar day and its typed times ("HH:mm", end may be "24:00").
export const bookingRequestSchema = z
  .object({
    resourceId: idSchema,
    days: z
      .array(z.object({ date: z.string().regex(dayPattern), start: z.string(), end: z.string() }))
      .min(1, NO_PERIOD_ERROR)
      .max(MAX_RANGE_DAYS, NO_PERIOD_ERROR),
  })
  .superRefine((values, context) => {
    const now = new Date();
    values.days.forEach((day, index) => {
      const errors = validateDayTimes(day.date, day.start, day.end, now);
      if (errors.start) context.addIssue({ code: "custom", path: ["days", index, "start"], message: errors.start });
      if (errors.end) context.addIssue({ code: "custom", path: ["days", index, "end"], message: errors.end });
    });
  });
export type BookingRequestValues = z.infer<typeof bookingRequestSchema>;

export const rejectionSchema = z.object({ reason: multilineTextSchema(1, 300) });
export type RejectionValues = z.infer<typeof rejectionSchema>;
