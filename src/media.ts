import * as ImagePicker from "expo-image-picker";
import { api } from "./api";

export type SupportedImageMime = "image/jpeg" | "image/png" | "image/webp";

export interface PickedImage {
  /** Local preview URI (file://, blob: or data:). */
  uri: string;
  base64: string;
  mimeType: SupportedImageMime;
}

export interface PickImageOptions {
  /** Crop aspect ratio; ignored when allowsEditing is false. */
  aspect?: [number, number];
  allowsEditing?: boolean;
  /** Compression quality 0..1. Lower values keep uploads under the 4 MB limit. */
  quality?: number;
}

function mimeFor(mimeType: string | undefined, uri: string): SupportedImageMime {
  const lower = (mimeType ?? "").toLowerCase();
  if (lower === "image/jpeg" || lower === "image/jpg") return "image/jpeg";
  if (lower === "image/png") return "image/png";
  if (lower === "image/webp") return "image/webp";
  const ext = uri.split("?")[0].split(".").pop()?.toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  // expo-image-picker returns JPEG base64 data by default after cropping/compression.
  return "image/jpeg";
}

function isSupportedMime(mimeType: string | undefined): mimeType is SupportedImageMime {
  const lower = (mimeType ?? "").toLowerCase();
  return lower === "image/jpeg" || lower === "image/jpg" || lower === "image/png" || lower === "image/webp";
}

/** Opens the photo library and returns the chosen image as base64, or null if cancelled. */
export async function pickImage(options: PickImageOptions = {}): Promise<PickedImage | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error("Precisas de autorizar o acesso às fotografias para escolher uma imagem.");
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: options.allowsEditing ?? true,
    aspect: options.aspect ?? [1, 1],
    quality: options.quality ?? 0.6,
    base64: true,
  });
  if (result.canceled) return null;
  const asset = result.assets?.[0];
  if (!asset) return null;
  if (!asset.base64) {
    throw new Error("Não foi possível ler a imagem escolhida. Tenta com outra fotografia.");
  }
  const declared = isSupportedMime(asset.mimeType) ? mimeFor(asset.mimeType, asset.uri) : mimeFor(undefined, asset.uri);
  return { uri: asset.uri, base64: asset.base64, mimeType: declared };
}

/** Uploads a picked image to POST /api/uploads and returns its relative /uploads/... path. */
export async function uploadPickedImage(image: PickedImage): Promise<string> {
  const result = await api.post<{ url: string }>("/api/uploads", {
    data_base64: image.base64,
    mime_type: image.mimeType,
  });
  return result.url;
}

/** Picks an image and uploads it right away, returning the relative /uploads/... path. */
export async function pickAndUploadImage(options: PickImageOptions = {}): Promise<string | null> {
  const image = await pickImage(options);
  if (!image) return null;
  return uploadPickedImage(image);
}
