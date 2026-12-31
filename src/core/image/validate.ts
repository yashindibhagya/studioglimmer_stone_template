/** Recognises supported image files from their first bytes, not from the file name. */
export type ImageKind = "png" | "jpeg" | "webp" | "svg";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const IMAGE_MIME: Record<ImageKind, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
};

export function detectImageKind(bytes: Uint8Array): ImageKind | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, 2048)));
  if (/<svg[\s>]/i.test(head) && !head.includes("\u0000")) return "svg";
  return null;
}

/** Returns the image kind, or throws an error the user can act on. */
export function validateImageFile(bytes: Uint8Array): ImageKind {
  if (bytes.length === 0) throw new Error("The file is empty.");
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error("The image is larger than 25 MB. Please upload a smaller file.");
  const kind = detectImageKind(bytes);
  if (!kind) throw new Error("This file is not a PNG, JPG, WebP or SVG image.");
  return kind;
}
