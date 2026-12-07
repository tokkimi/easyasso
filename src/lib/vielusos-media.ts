// Hero media (video / photo) uploaded from the VIELUSOS admin. Files are kept
// byte-for-byte as uploaded — no re-encoding — and split into small chunks so
// each request stays under the hosting platform's body limit.
export const HERO_MEDIA_PURPOSE = "vielusos-hero";
export const HERO_MEDIA_CHUNK_SIZE = 2 * 1024 * 1024;
export const HERO_VIDEO_MAX_BYTES = 150 * 1024 * 1024;
export const HERO_IMAGE_MAX_BYTES = 30 * 1024 * 1024;

export const HERO_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
export const HERO_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
];

export function heroMediaKind(mimeType: string): "video" | "image" | null {
  if (HERO_VIDEO_TYPES.includes(mimeType)) return "video";
  if (HERO_IMAGE_TYPES.includes(mimeType)) return "image";
  return null;
}

export function heroMediaUrl(id: string) {
  return `/api/vielusos/media/${id}`;
}

export function heroMediaIdFromUrl(url: unknown): string | null {
  const match = /^\/api\/vielusos\/media\/([a-z0-9]+)$/i.exec(String(url || ""));
  return match ? match[1] : null;
}
