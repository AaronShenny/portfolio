import test from "node:test";
import assert from "node:assert/strict";
import { describeUploadFailure, VideoValidationError } from "./screenroom-upload-errors";

test("distinguishes private source, invalid media, and missing validation tools", () => {
  assert.equal(describeUploadFailure("private_source", new Error(), false).errorCode, "PRIVATE_SOURCE_UNAVAILABLE");
  const invalid = describeUploadFailure("video_validation", new VideoValidationError(), false);
  assert.equal(invalid.errorCode, "VIDEO_OUTSIDE_LIMITS");
  assert.match(invalid.message, /five minutes/);
  assert.match(invalid.message, /did not reserve/);
  assert.equal(describeUploadFailure("video_validation", { code: "ENOENT" }, false).errorCode, "VIDEO_TOOL_UNAVAILABLE");
});

test("does not claim a reservation was retained before one is confirmed", () => {
  const unknown = describeUploadFailure("provider_reservation", new Error(), false);
  assert.match(unknown.message, /No reservation was confirmed/);
  assert.doesNotMatch(unknown.message, /reserved provider video was retained/);
  const transfer = describeUploadFailure("provider_transfer", new Error(), true);
  assert.equal(transfer.reserved, true);
  assert.match(transfer.message, /reserved provider video was retained/);
});

test("never exposes error text, file paths, signed URLs, stderr or credentials", () => {
  const secretDiagnostic = "private-name /tmp/private.mov https://storage.example?signature=secret";
  for (const stage of ["private_source", "video_validation", "provider_reservation", "provider_transfer"] as const) {
    const failure = describeUploadFailure(stage, Object.assign(new Error(secretDiagnostic), {
      stderr: secretDiagnostic, code: secretDiagnostic,
    }), stage === "provider_transfer");
    assert.ok(!JSON.stringify(failure).includes(secretDiagnostic));
    assert.ok(!JSON.stringify(failure).includes("signature"));
  }
});
