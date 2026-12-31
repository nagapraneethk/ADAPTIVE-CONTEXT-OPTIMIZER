// Conservative opt-in; estimates are not provider accounting.
export type Activation = { stages?: number; operations?: number; contextTokens?: number; windowTokens?: number; boundary?: boolean };
export function activation(x: Activation) {
  const pressure = Number.isFinite(x.contextTokens) && Number.isFinite(x.windowTokens) && x.windowTokens! > 0
    ? Math.max(0, x.contextTokens! / x.windowTokens!) : 0;
  if (x.boundary) return { enabled: true, reason: "known-boundary" } as const;
  if (pressure >= .65) return { enabled: true, reason: "context-pressure" } as const;
  if ((x.operations ?? 0) >= 40 || (x.stages ?? 0) >= 4) return { enabled: true, reason: "long-task" } as const;
  return { enabled: false, reason: "native-only" } as const;
}
export function retrievalWorthwhile(packetBytes: number, estimatedRereadBytes: number, boundary: boolean) {
  // At a real context boundary, recovery takes precedence over estimated savings.
  return boundary || estimatedRereadBytes >= packetBytes + 512;
}
