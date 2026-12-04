// Expected outcomes are values, not exceptions: the service turns the reasons into DomainErrors.
export type Outcome<T, Reason extends string> = { ok: true; value: T } | { ok: false; reason: Reason };

export const ok = <T>(value: T) => ({ ok: true, value }) as const;
export const fail = <Reason extends string>(reason: Reason) => ({ ok: false, reason }) as const;
