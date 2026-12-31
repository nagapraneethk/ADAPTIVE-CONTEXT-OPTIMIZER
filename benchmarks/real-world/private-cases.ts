import { check, type Check } from "./public-cases";

export const hiddenCases: Record<string, Check[]> = {
  "suffix-range": [
    check("range", ["bytes", [[7, 8], [0, 9]]], 10, "bytes=7-8,-19"),
    check("range", ["bytes", [[0, 9]]], 10, "bytes=1-3,-21", { combine: true }),
    check("range", -1, 0, "bytes=-21"),
    check("range", -1, 10, "bytes=-0"),
  ],
  "range-endpoint": [
    check("http", [416, "bytes */6"], "endpoint", "GET", "/range?size=6", { range: "bytes=7-10" }, "@headers", "content-range"),
    check("http", [400], "endpoint", "GET", "/range?size=9007199254740992", { range: "bytes=0-0" }, "@status"),
    check("http", [400], "endpoint", "GET", "/range?size=9", { range: "not-a-range" }, "@status"),
    check("http", [400], "endpoint", "GET", "/range?size=9", {}, "@status"),
    check("http", [400, "application/json"], "endpoint", "GET", "/range?size=abc", { range: "bytes=0-0" }, "@headers", "content-type"),
    check("http", [404], "endpoint", "GET", "/other?size=9", {}, "@status"),
    check("http", [405], "endpoint", "POST", "/range?size=9", {}, "@status"),
  ],
  "negotiation-debug": [
    check("negotiate", "utf-8", "charset", { "ACCEPT-CHARSET": "utf-8" }, ["iso-8859-1", "utf-8"]),
    check("negotiate", "text/plain", "mediaType", { accept: "text/plain", Accept: "text/html" }, ["text/html", "text/plain"]),
    check("negotiate", "X-GZIP", "encoding", { "Accept-Encoding": "gzip" }, ["X-GZIP", "identity"]),
    check("negotiate", "identity", "encoding", { "accept-encoding": "X-GZIP;q=0, *;q=0.5" }, ["gzip", "identity"]),
  ],
  "shared-ranking": [
    check("negotiate", ["application/json", "text/plain"], "mediaTypes", { accept: "application/json, text/*" }, ["text/plain", "application/json"]),
    check("negotiate", ["br", "gzip"], "encodings", { "accept-encoding": "gzip, br" }, ["br", "gzip"], { preferred: ["br"] }),
    check("negotiate", ["utf-8", "us-ascii"], "charsets", { "accept-charset": "*;q=0.2, utf-8" }, ["us-ascii", "utf-8"]),
  ],
  "strict-header": [
    check("strict", { type: "application/json", parameters: { charset: "UTF-8", profile: "a;b" } }, "APPLICATION/JSON; Charset=UTF-8; profile=\"a;b\""),
    check("strict", { type: "text/plain", parameters: {} }, { headers: { "content-type": "text/plain" } }),
    check("strict", "TypeError", "text/plain; x=one; y=two; X=one"),
    check("media", "text/plain; charset=ascii", "text/plain; charset=utf-8; Charset=ascii"),
  ],
  "negotiation-report": [
    check("report", { selected: { mediaType: null, language: "fr", encoding: "br", charset: "utf-8" },
      vary: ["Accept", "Accept-Language", "Accept-Encoding", "Accept-Charset"], acceptable: false },
      { accept: "image/*", "accept-language": "fr;q=0.8, en;q=0.1", "accept-encoding": "br", "accept-charset": "utf-8" },
      { charset: ["utf-8"], encoding: ["br"], language: ["en", "fr"], mediaType: ["text/plain"] }),
    check("invalidReport", "TypeError", {}),
    check("invalidReport", "TypeError", { locale: ["en"] }),
    check("invalidReport", "TypeError", { language: [5] }),
    check("invalidReport", "TypeError", { charset: [] }),
  ],
  "segment-recovery": [
    check("segment", "a%2fb%21%2A%E9%9B%AA", "a%2fb!*雪"),
    check("segment", "%EF%BF%BD%EF%BF%BDx%F0%9F%8E%B6%EF%BF%BD", "\udc00\udc00x🎶\ud800"),
    check("segment", "%25f", "%f"),
    check("segment", "42", 42),
  ],
  "negotiated-service": [
    check("http", [200, "Hello", "en", "5"], "service", "GET", "/representations", { accept: "text/plain" }, "content-language", "content-length"),
    check("http", [200, { message: "Hello" }, "application/json"], "service", "GET", "/representations", {}, "content-type"),
    check("http", [200, "", "fr", "7"], "service", "HEAD", "/representations", { accept: "text/plain", "accept-language": "fr" }, "content-language", "content-length"),
    check("http", [406], "service", "GET", "/representations", { accept: "image/*" }, "@status"),
    check("http", [406], "service", "GET", "/representations", { "accept-language": "de" }, "@status"),
    check("http", [405, "GET, HEAD"], "service", "PUT", "/representations", {}, "@headers", "allow"),
    check("http", [404], "service", "GET", "/wrong", {}, "@status"),
  ],
};
export const regressions: Record<string, Check[]> = {
  "range-parser": [
    check("range", ["items", [[0, 5]]], 1000, "items=0-5"),
    check("range", ["bytes", [[149, 149], [20, 120], [0, 1]]], 150, "bytes=-1,20-100,50-120,0-1", { combine: true }),
    check("range", -2, 3, "invalid"), check("range", -1, 3, "bytes=8-10"),
  ],
  negotiator: [
    check("negotiate", "en", "language", {}, ["en", "fr"]),
    check("negotiate", "image/png", "mediaType", { accept: "image/jpeg;q=0.2, image/*;q=0.5" }, ["image/jpeg", "image/png"]),
    check("negotiate", ["gzip", "identity"], "encodings", { "accept-encoding": "gzip" }, ["identity", "gzip"]),
    check("negotiate", [], "charsets", { "accept-charset": "utf-8;q=0, *;q=0" }, ["utf-8", "us-ascii"]),
  ],
  "content-type": [
    check("media", "text/plain; charset=UTF-8", "TEXT/PLAIN; CHARSET=UTF-8"),
    check("media", "multipart/form-data; boundary=\"a;b\"", "multipart/form-data;boundary=\"a;b\""),
  ],
  encodeurl: [
    check("encode", "/foo%20bar/%23", "/foo bar/%23"),
    check("encode", "/%EF%BF%BD", "/\ud800"),
    check("encode", "https://example.org/a?b=c&d=e", "https://example.org/a?b=c&d=e"),
  ],
};
