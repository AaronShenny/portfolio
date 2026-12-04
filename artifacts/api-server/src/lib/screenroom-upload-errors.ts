export type UploadStage = "private_source" | "video_validation" | "provider_reservation" | "provider_transfer";

export class VideoValidationError extends Error {
  override name = "VideoValidationError";
}

/** Only fixed messages and allowlisted codes leave the private processing job. */
export function describeUploadFailure(stage: UploadStage, error: unknown, reserved: boolean) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  let reason: string;
  let errorCode: string;
  if (stage === "private_source") {
    errorCode = "PRIVATE_SOURCE_UNAVAILABLE";
    reason = "The private source could not be read or its size did not match. Select the file again and upload it.";
  } else if (stage === "video_validation" && code === "ENOENT") {
    errorCode = "VIDEO_TOOL_UNAVAILABLE";
    reason = "The server's video validator is unavailable. The server needs ffprobe before uploads can be processed.";
  } else if (stage === "video_validation" && error instanceof VideoValidationError) {
    errorCode = "VIDEO_OUTSIDE_LIMITS";
    reason = "The file must contain video, be at most five minutes long, and measure between 160×90 and 1920×1080 pixels. Export a compatible MP4, MOV or WebM and upload it again.";
  } else if (stage === "video_validation") {
    errorCode = "VIDEO_COULD_NOT_BE_READ";
    reason = "The server could not validate this video. It may be unreadable, unsupported or have taken too long to inspect. Export an MP4 under 100 MB, five minutes and 1920×1080, then try again.";
  } else if (stage === "provider_reservation") {
    errorCode = "PROVIDER_RESERVATION_FAILED";
    reason = "VdoCipher did not return a usable upload reservation. Check its connection, upload permissions and capacity before retrying.";
  } else {
    errorCode = "PROVIDER_TRANSFER_FAILED";
    reason = "The video was reserved at VdoCipher, but transfer could not finish. Check provider status before retrying; do not create another copy blindly.";
  }
  return {
    stage, errorCode, reserved,
    message: `${reason} ${reserved
      ? "The reserved provider video was retained; no provider videos were deleted."
      : stage === "provider_reservation"
        ? "No reservation was confirmed; check VdoCipher before retrying."
        : "This job did not reserve a provider video or replace the selected video."}`,
  };
}
