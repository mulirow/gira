import { z } from "zod";

// Must run before any schema is used. Zod probes for runtime code generation, which a strict CSP
// (no unsafe-eval) reports as a violation even though its error is caught.
z.config({ jitless: true });
