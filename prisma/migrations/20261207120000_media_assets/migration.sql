-- Uploaded hero media (video / photo), stored untouched in chunks.
CREATE TABLE "MediaAsset" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "chunkSize" INTEGER NOT NULL,
  "complete" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MediaAssetChunk" (
  "assetId" TEXT NOT NULL,
  "index" INTEGER NOT NULL,
  "data" BYTEA NOT NULL,
  CONSTRAINT "MediaAssetChunk_pkey" PRIMARY KEY ("assetId", "index")
);

CREATE INDEX "MediaAsset_organizationId_purpose_idx" ON "MediaAsset"("organizationId", "purpose");

ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaAssetChunk" ADD CONSTRAINT "MediaAssetChunk_assetId_fkey"
  FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
