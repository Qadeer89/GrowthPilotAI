import { describe, expect, it } from "vitest";
import { validateUrlSyntax, safeFetchText, SafeFetchError } from "../safe-fetch";

describe("safe-fetch SSRF protection", () => {
  it("allows well-formed public http(s) URLs", () => {
    expect(() => validateUrlSyntax("https://example.com/about")).not.toThrow();
    expect(() => validateUrlSyntax("http://example.com")).not.toThrow();
  });

  it("rejects non-http(s) protocols", () => {
    expect(() => validateUrlSyntax("ftp://example.com")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("file:///etc/passwd")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("gopher://example.com")).toThrow(SafeFetchError);
  });

  it("rejects malformed URLs", () => {
    expect(() => validateUrlSyntax("not a url")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("")).toThrow(SafeFetchError);
  });

  it("rejects localhost and internal-looking hostnames", () => {
    expect(() => validateUrlSyntax("http://localhost/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://localhost:8080/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://myservice.local/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://printer.internal/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://box.localhost/")).toThrow(SafeFetchError);
  });

  it("rejects loopback and private IPv4 literals", () => {
    expect(() => validateUrlSyntax("http://127.0.0.1/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://127.0.0.1:3000/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://10.0.0.5/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://172.16.4.4/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://192.168.1.1/")).toThrow(SafeFetchError);
  });

  it("rejects the cloud metadata endpoint", () => {
    expect(() => validateUrlSyntax("http://169.254.169.254/latest/meta-data/")).toThrow(SafeFetchError);
  });

  it("rejects IPv6 loopback and unique-local literals", () => {
    expect(() => validateUrlSyntax("http://[::1]/")).toThrow(SafeFetchError);
    expect(() => validateUrlSyntax("http://[fd00::1]/")).toThrow(SafeFetchError);
  });

  it("rejects an IPv4-mapped-IPv6 private address", () => {
    expect(() => validateUrlSyntax("http://[::ffff:127.0.0.1]/")).toThrow(SafeFetchError);
  });

  it("allows a public IP literal at the syntax layer (DNS/connect-time checks still apply)", () => {
    expect(() => validateUrlSyntax("http://8.8.8.8/")).not.toThrow();
  });

  it("rejects a hostname that resolves nowhere real", async () => {
    await expect(safeFetchText("https://this-domain-should-not-exist-ssrf-test-ab12cd34.invalid/")).rejects.toThrow(
      SafeFetchError,
    );
  });
});
