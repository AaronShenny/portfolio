import test from "node:test";
import assert from "node:assert/strict";
import { encryptProviderSecret, decryptProviderSecret } from "./screenroom-secrets";

const testMasterKey = "test-session-secret-material-for-unit-tests";

test("encrypts and decrypts a provider API secret round-trip with unique IVs", () => {
  const secret = "vdo_test_secret_1234567890abcdef";
  const enc1 = encryptProviderSecret(secret, testMasterKey);
  const enc2 = encryptProviderSecret(secret, testMasterKey);
  assert.notEqual(enc1, enc2, "each encryption should use a fresh random IV");
  assert.equal(enc1.includes(secret), false, "ciphertext must not contain plaintext");
  assert.equal(decryptProviderSecret(enc1, testMasterKey), secret);
  assert.equal(decryptProviderSecret(enc2, testMasterKey), secret);
});

test("rejects tampered ciphertext or wrong key", () => {
  const enc = encryptProviderSecret("my-api-secret", testMasterKey);
  assert.throws(() => decryptProviderSecret(enc, "wrong-master-key-12345"));
  assert.throws(() => decryptProviderSecret(`${enc.slice(0, -2)}AA`, testMasterKey));
});
