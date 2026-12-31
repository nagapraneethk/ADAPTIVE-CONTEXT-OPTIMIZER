export type Check = { op: string; args: unknown[]; expected: unknown };
export const check = (op: string, expected: unknown, ...args: unknown[]): Check => ({ op, args, expected });
export const publicCases: Record<string, Check[]> = {
  "suffix-range": [check("range", ["bytes", [[0, 9]]], 10, "bytes=-50")],
  "range-endpoint": [check("http", [200, { type: "bytes", ranges: [{ start: 2, end: 3 }] }], "endpoint", "GET", "/range?size=10", { range: "bytes=2-3" })],
  "negotiation-debug": [
    check("negotiate", "fr", "language", { "Accept-Language": "fr" }, ["en", "fr"]),
    check("negotiate", "gzip", "encoding", { "accept-encoding": "x-gzip" }, ["gzip", "identity"]),
  ],
  "shared-ranking": [
    check("sharedRank", true),
    check("negotiate", "en", "language", { "accept-language": "fr;q=0.2, en" }, ["fr", "en"]),
  ],
  "strict-header": [check("strict", "TypeError", "text/plain; charset=utf-8; Charset=ascii")],
  "negotiation-report": [check("report", { selected: { mediaType: "text/plain" }, vary: ["Accept"], acceptable: true }, { accept: "text/plain" }, { mediaType: ["application/json", "text/plain"] })],
  "segment-recovery": [check("segment", "one%2Ftwo%20%3F", "one/two ?")],
  "negotiated-service": [check("http", [200, { message: "Bonjour" }, "fr", "Accept, Accept-Language"], "service", "GET", "/representations", { "accept-language": "fr" }, "content-language", "vary")],
};
