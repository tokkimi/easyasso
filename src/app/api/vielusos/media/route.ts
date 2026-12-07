import { NextResponse } from "next/server";
import { requireApiPermission, handleApiError, ApiError } from "@/lib/api";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { isVielusosSite } from "@/lib/vielusos";
import {
  HERO_IMAGE_MAX_BYTES,
  HERO_MEDIA_CHUNK_SIZE,
  HERO_MEDIA_PURPOSE,
  HERO_VIDEO_MAX_BYTES,
  heroMediaIdFromUrl,
  heroMediaKind,
  heroMediaUrl,
} from "@/lib/vielusos-media";

export const dynamic = "force-dynamic";

// Start an upload: declares the file, returns where to send its chunks.
export async function POST(req: Request) {
  try {
    const ctx = await requireApiPermission(PERMISSIONS.SITE_EDIT);
    const site = await prisma.site.findUniqueOrThrow({
      where: { organizationId: ctx.org.id },
      select: { subdomain: true, header: true },
    });
    if (!isVielusosSite(site))
      throw new ApiError(404, "Réglage réservé à VIELUSOS.");

    const body = await req.json().catch(() => ({}));
    const mimeType = String(body.mimeType || "").toLowerCase();
    const size = Number(body.size);
    const kind = heroMediaKind(mimeType);
    if (!kind)
      throw new ApiError(
        400,
        "Format non accepté. Utilisez une vidéo MP4 / WebM / MOV ou une photo JPG / PNG / WebP.",
      );
    if (!Number.isInteger(size) || size <= 0)
      throw new ApiError(400, "Fichier vide.");
    const max = kind === "video" ? HERO_VIDEO_MAX_BYTES : HERO_IMAGE_MAX_BYTES;
    if (size > max)
      throw new ApiError(
        413,
        `Fichier trop lourd (maximum ${Math.round(max / 1024 / 1024)} Mo).`,
      );

    // Drop earlier uploads that the saved site no longer points to (replaced
    // media, abandoned uploads). Recent ones are kept: they may belong to an
    // edit that has not been saved yet.
    const hero = ((site.header as any) || {}).vielusosHero || {};
    const keep = [hero.videoUrl, hero.imageUrl, hero.posterUrl]
      .map(heroMediaIdFromUrl)
      .filter((id): id is string => !!id);
    await prisma.mediaAsset.deleteMany({
      where: {
        organizationId: ctx.org.id,
        purpose: HERO_MEDIA_PURPOSE,
        id: { notIn: keep },
        createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    });

    const asset = await prisma.mediaAsset.create({
      data: {
        organizationId: ctx.org.id,
        purpose: HERO_MEDIA_PURPOSE,
        mimeType,
        size,
        chunkSize: HERO_MEDIA_CHUNK_SIZE,
      },
    });
    return NextResponse.json({
      id: asset.id,
      url: heroMediaUrl(asset.id),
      chunkSize: asset.chunkSize,
      chunks: Math.ceil(size / asset.chunkSize),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
