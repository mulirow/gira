import { z } from "zod";
import { idSchema, multilineTextSchema } from "@/lib/schemas";
import { parseLocalInput } from "./period";

// Form values are local datetime-local strings; the API gets ISO UTC built from them.
export const bookingRequestSchema = z
  .object({
    resourceId: idSchema,
    startsAt: z.string().min(1, "Informe o início.").refine((value) => parseLocalInput(value), "Data de início inválida."),
    endsAt: z.string().min(1, "Informe o término.").refine((value) => parseLocalInput(value), "Data de término inválida."),
  })
  .superRefine((values, context) => {
    const start = parseLocalInput(values.startsAt);
    const end = parseLocalInput(values.endsAt);
    if (start && end && end <= start) {
      context.addIssue({ code: "custom", path: ["endsAt"], message: "O término deve ser posterior ao início." });
    }
  });
export type BookingRequestValues = z.infer<typeof bookingRequestSchema>;

export const rejectionSchema = z.object({ reason: multilineTextSchema(1, 300) });
export type RejectionValues = z.infer<typeof rejectionSchema>;
