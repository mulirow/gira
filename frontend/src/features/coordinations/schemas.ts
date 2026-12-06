import { z } from "zod";
import { singleLineTextSchema } from "@/lib/schemas";

export const coordinationNameSchema = z.object({ name: singleLineTextSchema(2, 100) });
export type CoordinationNameValues = z.infer<typeof coordinationNameSchema>;

// Same limits as the backend (2-100 after trim); the term is only sent on submit.
export const candidateSearchSchema = z.object({ q: singleLineTextSchema(2, 100) });
export type CandidateSearchValues = z.infer<typeof candidateSearchSchema>;
