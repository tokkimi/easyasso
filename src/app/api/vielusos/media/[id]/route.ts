import { NextResponse } from "next/server";
import { requireApiPermission, handleApiError, ApiError } from "@/lib/api";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { HERO_MEDIA_PURPOSE } from "@/lib/vielusos-media";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

async function ownedAsset(id: string) {
  const ctx = await requireApiPermission(PERMISSIONS.SITE_EDIT);
  const asset = await prisma.mediaAsset.findUnique({ where: { id } });
  if (
    !asset ||
    asset.organizationId !== ctx.org.id ||
    asset.purpose !== HERO_MEDIA_PURPOSE
  )
    throw new ApiError(404, "Fichier introuvable.");
  return asset;
}

// Receive one raw chunk: PUT /api/vielusos/media/<id>?index=<n>
export async function PUT(req: Request, { params }: Params) {
  try {
    const asset = await ownedAsset((await params).id);
    if (asset.complete) throw new ApiError(409, "Fichier déjà enregistré.");
    const index = Number(new URL(req.url).searchParams.get("index"));
    const total = Math.ceil(asset.size / asset.chunkSize);
    if (!Number.isInteger(index) || index < 0 || index >= total)
      throw new ApiError(400, "Morceau invalide.");
    const expected =
      index === total - 1
        ? asset.size - asset.chunkSize * (total - 1)
        : asset.chunkSize;
    const data = Buffer.from(await req.arrayBuffer());
    if (data.length !== expected)
      throw new ApiError(400, "Morceau incomplet, réessayez.");
    await prisma.mediaAssetChunk.upsert({
      where: { assetId_index: { assetId: asset.id, index } },
      create: { assetId: asset.id, index, data },
      update: { data },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}

// Finish the upload once every chunk has arrived.
export async function POST(_req: Request, { params }: Params) {
  try {
    const asset = await ownedAsset((await params).id);
    const total = Math.ceil(asset.size / asset.chunkSize);
    const received = await prisma.mediaAssetChunk.count({
      where: { assetId: asset.id },
    });
    if (received !== total)
      throw new ApiError(400, "Envoi incomplet, réessayez.");
    await prisma.mediaAsset.update({
      where: { id: asset.id },
      data: { complete: true },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}

function parseRange(header: string | null, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec((header || "").trim());
  if (!match || (!match[1] && !match[2])) return null;
  let start: number;
  let end: number;
  if (!match[1]) {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (start > end || start >= size) return "invalid" as const;
  return { start, end };
}

// Public delivery. The id changes with every upload, so the response can be
// cached forever. Byte ranges are supported so browsers can seek and loop the
// video (Safari refuses to play a video served without them).
export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  const asset = await prisma.mediaAsset.findUnique({ where: { id } });
  if (!asset || !asset.complete || asset.purpose !== HERO_MEDIA_PURPOSE)
    return new NextResponse("Not found", { status: 404 });

  const baseHeaders: Record<string, string> = {
    "Content-Type": asset.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  };

  const range = parseRange(req.headers.get("range"), asset.size);
  if (range === "invalid")
    return new NextResponse(null, {
      status: 416,
      headers: { ...baseHeaders, "Content-Range": `bytes */${asset.size}` },
    });
  const start = range ? range.start : 0;
  const end = range ? range.end : asset.size - 1;

  const firstChunk = Math.floor(start / asset.chunkSize);
  const lastChunk = Math.floor(end / asset.chunkSize);
  let next = firstChunk;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (next > lastChunk) return controller.close();
      const index = next++;
      const chunk = await prisma.mediaAssetChunk.findUnique({
        where: { assetId_index: { assetId: asset.id, index } },
        select: { data: true },
      });
      if (!chunk) return controller.error(new Error("missing chunk"));
      const offset = index * asset.chunkSize;
      const from = Math.max(start - offset, 0);
      const to = Math.min(end - offset + 1, chunk.data.length);
      controller.enqueue(new Uint8Array(chunk.data.subarray(from, to)));
    },
  });

  return new NextResponse(stream, {
    status: range ? 206 : 200,
    headers: {
      ...baseHeaders,
      "Content-Length": String(end - start + 1),
      ...(range
        ? { "Content-Range": `bytes ${start}-${end}/${asset.size}` }
        : {}),
    },
  });
}
