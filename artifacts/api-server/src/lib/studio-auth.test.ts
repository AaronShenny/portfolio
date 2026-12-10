import test from "node:test";
import assert from "node:assert/strict";
import { getVerifiedPrimaryEmail, isVerifiedStudioAdmin } from "./studio-auth";

test("rejects unverified secondary email matching studio admin", () => {
  const attacker = {
    primaryEmailAddressId: "email_attacker",
    emailAddresses: [
      {
        id: "email_attacker",
        emailAddress: "attacker@example.com",
        verification: { status: "verified" },
      },
      {
        id: "email_spoof",
        emailAddress: "extapano@gmail.com",
        verification: { status: "unverified" },
      },
    ],
  };

  assert.equal(getVerifiedPrimaryEmail(attacker), "attacker@example.com");
  assert.equal(isVerifiedStudioAdmin(attacker, "extapano@gmail.com"), false);
});

test("rejects unverified primary email matching studio admin", () => {
  const unverifiedPrimary = {
    primaryEmailAddressId: "email_admin",
    emailAddresses: [
      {
        id: "email_admin",
        emailAddress: "extapano@gmail.com",
        verification: { status: "unverified" },
      },
    ],
  };

  assert.equal(getVerifiedPrimaryEmail(unverifiedPrimary), null);
  assert.equal(
    isVerifiedStudioAdmin(unverifiedPrimary, "extapano@gmail.com"),
    false,
  );
});

test("rejects verified secondary email that is not primary", () => {
  const secondaryVerified = {
    primaryEmailAddressId: "email_other",
    emailAddresses: [
      {
        id: "email_other",
        emailAddress: "other@example.com",
        verification: { status: "verified" },
      },
      {
        id: "email_admin",
        emailAddress: "extapano@gmail.com",
        verification: { status: "verified" },
      },
    ],
  };

  assert.equal(
    isVerifiedStudioAdmin(secondaryVerified, "extapano@gmail.com"),
    false,
  );
});

test("accepts verified primary email matching configured admin case-insensitively", () => {
  const admin = {
    primaryEmailAddressId: "email_admin",
    emailAddresses: [
      {
        id: "email_admin",
        emailAddress: "Extapano@Gmail.com",
        verification: { status: "verified" },
      },
    ],
  };

  assert.equal(getVerifiedPrimaryEmail(admin), "extapano@gmail.com");
  assert.equal(isVerifiedStudioAdmin(admin, "  extapano@gmail.com "), true);
});

test("fails closed when STUDIO_ADMIN_EMAIL is not configured", () => {
  const admin = {
    primaryEmailAddressId: "email_admin",
    emailAddresses: [
      {
        id: "email_admin",
        emailAddress: "extapano@gmail.com",
        verification: { status: "verified" },
      },
    ],
  };

  assert.equal(isVerifiedStudioAdmin(admin, ""), false);
  assert.equal(isVerifiedStudioAdmin(admin, null), false);

  const previous = process.env.STUDIO_ADMIN_EMAIL;
  delete process.env.STUDIO_ADMIN_EMAIL;
  try {
    assert.equal(isVerifiedStudioAdmin(admin), false);
  } finally {
    if (previous !== undefined) {
      process.env.STUDIO_ADMIN_EMAIL = previous;
    }
  }
});
