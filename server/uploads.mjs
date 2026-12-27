import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AppError, badRequest, payloadTooLarge } from "./errors.mjs";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MIME_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const UPLOAD_PATH_PATTERN = /^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/;
export const UPLOAD_FILENAME_PATTERN = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

/** Stores validated image uploads on disk and serves them from /uploads. */
export function createUploads({ dir }) {
  const uploadsDir = path.resolve(dir);
  fs.mkdirSync(uploadsDir, { recursive: true });

  function saveBase64(dataBase64, mimeType) {
    const declared = String(mimeType ?? "").toLowerCase().trim();
    const cleaned = String(dataBase64 ?? "").replace(/^data:[^;]+;base64,/, "");
    if (!MIME_EXT[declared]) throw new AppError(415, "Formato de imagem não suportado. Usa JPG, PNG ou WebP.", "unsupported_image");
    if (!cleaned || !/^[A-Za-z0-9+/=\s]+$/.test(cleaned)) throw badRequest("Imagem inválida.", "invalid_image");

    const buffer = Buffer.from(cleaned, "base64");
    if (buffer.length < 32) throw badRequest("Imagem inválida.", "invalid_image");
    if (buffer.length > MAX_IMAGE_BYTES) throw payloadTooLarge("A imagem é demasiado grande (máximo 4 MB).");

    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isWebp =
      buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
    const actual = isJpeg ? "image/jpeg" : isPng ? "image/png" : isWebp ? "image/webp" : null;
    if (!actual) throw new AppError(415, "O ficheiro enviado não é uma imagem válida.", "invalid_image");

    const filename = `${crypto.randomBytes(16).toString("hex")}.${MIME_EXT[actual]}`;
    fs.writeFileSync(path.join(uploadsDir, filename), buffer);
    return { url: `/uploads/${filename}`, mimeType: actual, size: buffer.length };
  }

  function exists(relativeUrl) {
    if (typeof relativeUrl !== "string" || !UPLOAD_PATH_PATTERN.test(relativeUrl)) return false;
    return fs.existsSync(path.join(uploadsDir, relativeUrl.slice("/uploads/".length)));
  }

  function resolveFile(filename) {
    if (!UPLOAD_FILENAME_PATTERN.test(filename)) return null;
    const full = path.join(uploadsDir, filename);
    if (!fs.existsSync(full)) return null;
    return full;
  }

  function contentTypeFor(filename) {
    const ext = filename.split(".").pop();
    return ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  }

  return { dir: uploadsDir, saveBase64, exists, resolveFile, contentTypeFor };
}
