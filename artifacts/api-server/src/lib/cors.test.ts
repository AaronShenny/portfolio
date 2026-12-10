import test from "node:test";
import assert from "node:assert/strict";
import { buildAllowedOrigins, isOriginAllowed } from "./cors";

test("allows deployed app origins and configured ALLOWED_ORIGINS", () => {
  const allowed = buildAllowedOrigins({
    ALLOWED_ORIGINS: "https://custom.example.com/, https://staging.example.com",
    REPLIT_DEV_DOMAIN: "my-repl.sisko.replit.dev",
  });

  assert.equal(isOriginAllowed("https://extapano.tech", allowed), true);
  assert.equal(isOriginAllowed("https://www.extapano.tech", allowed), true);
  assert.equal(
    isOriginAllowed("https://ews-studio-website.replit.app", allowed),
    true,
  );
  assert.equal(isOriginAllowed("https://custom.example.com", allowed), true);
  assert.equal(isOriginAllowed("https://staging.example.com", allowed), true);
  assert.equal(
    isOriginAllowed("https://my-repl.sisko.replit.dev", allowed),
    true,
  );
});

test("rejects arbitrary, wildcard, spoofed-prefix, and protocol-downgraded origins", () => {
  const allowed = buildAllowedOrigins({
    ALLOWED_ORIGINS: "*, javascript:alert(1), https://valid.example.com",
  });

  assert.equal(isOriginAllowed("https://evil.example.com", allowed), false);
  assert.equal(
    isOriginAllowed("https://extapano.tech.evil.com", allowed),
    false,
  );
  assert.equal(isOriginAllowed("http://extapano.tech", allowed), false);
  assert.equal(isOriginAllowed("null", allowed), false);
  assert.equal(isOriginAllowed("*", allowed), false);
  assert.equal(isOriginAllowed(undefined, allowed), false);
  assert.equal(isOriginAllowed("https://valid.example.com", allowed), true);
});
