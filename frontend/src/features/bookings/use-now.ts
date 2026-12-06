import { useEffect, useState } from "react";

// Current time in ms, refreshed every minute so "upcoming" and "cancelable" stay right on a long-open page.
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
