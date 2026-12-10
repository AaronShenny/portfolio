export interface ClerkEmailLike {
  id: string;
  emailAddress: string;
  verification?: { status?: string | null } | null;
}

export interface ClerkUserLike {
  primaryEmailAddressId?: string | null;
  emailAddresses: ClerkEmailLike[];
}

export function getVerifiedPrimaryEmail(user: ClerkUserLike): string | null {
  if (!user.primaryEmailAddressId) {
    return null;
  }

  const primary = user.emailAddresses.find(
    (email) =>
      email.id === user.primaryEmailAddressId &&
      email.verification?.status === "verified",
  );

  return primary ? primary.emailAddress.trim().toLowerCase() : null;
}

export function isVerifiedStudioAdmin(
  user: ClerkUserLike,
  configuredAdminEmail: string | null | undefined = process.env
    .STUDIO_ADMIN_EMAIL,
): boolean {
  const allowedAdmins = (configuredAdminEmail ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  if (allowedAdmins.length === 0) {
    return false;
  }

  const verifiedPrimary = getVerifiedPrimaryEmail(user);
  return verifiedPrimary !== null && allowedAdmins.includes(verifiedPrimary);
}
