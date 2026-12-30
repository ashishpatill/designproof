import { describe, expect, it } from "vitest";
import { canonicalSha256, canonicalizeJcs, JcsError, sha256Hex } from "../src/jcs";

describe("JCS canonicalization (RFC 8785)", () => {
  it("sorts object keys recursively and emits no whitespace", () => {
    const input = { b: 1, a: { z: 2, y: [3, { b: 4, a: 5 }] } };
    expect(canonicalizeJcs(input)).toBe('{"a":{"y":[3,{"a":5,"b":4}],"z":2},"b":1}');
  });

  it("matches the RFC 8785 §3.2.3 sample (numbers, escaping, literals)", () => {
    const input = {
      numbers: [333333333.33333329, 1e30, 4.5, 2e-3, 0.000000000000000000000000001],
      string: "\u20ac$\u000f\u000aA'\u0042\u0022\u005c\u002f",
      literals: [null, true, false],
    };
    expect(canonicalizeJcs(input)).toBe(
      '{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\\u000f\\nA\'B\\"\\\\/"}',
    );
  });

  it("orders keys by UTF-16 code units", () => {
    // "z" (0x7A) sorts before "é" (0xE9) in UTF-16 code-unit order.
    expect(canonicalizeJcs({ é: 1, z: 2 })).toBe('{"z":2,"é":1}');
  });

  it("normalizes -0 to 0 and drops undefined object properties", () => {
    expect(canonicalizeJcs({ a: -0, b: undefined, c: null })).toBe('{"a":0,"c":null}');
  });

  it("throws on non-JSON values instead of silently coercing", () => {
    expect(() => canonicalizeJcs({ n: Number.NaN })).toThrow(JcsError);
    expect(() => canonicalizeJcs({ n: Number.POSITIVE_INFINITY })).toThrow(JcsError);
    expect(() => canonicalizeJcs([undefined])).toThrow(JcsError);
    expect(() => canonicalizeJcs({ big: BigInt(1) })).toThrow(JcsError);
    expect(() => canonicalizeJcs(undefined)).toThrow(JcsError);
  });

  it("hashes the same value identically regardless of key order", () => {
    const a = canonicalSha256({ a: 1, b: 2 });
    const b = canonicalSha256({ b: 2, a: 1 });
    expect(a).toBe(b);
    // sha256('{"a":1,"b":2}') — independent constant.
    expect(a).toBe("43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777");
  });

  it("hashes nested canonical payloads with SHA-256", () => {
    expect(canonicalSha256({ b: [1, 2], a: { x: "y" } })).toBe(
      "666a43d1f6984fd5d3bcb484dfb63d017993b865f3ed2efb6241ebf155b989f5",
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
