import {longWorkloads} from "./workloads";
import {check,type Check} from "./public-cases";
export const hiddenCases=Object.fromEntries(longWorkloads.map(w=>[w.id,w.hidden]));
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
