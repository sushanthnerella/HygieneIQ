-- AlterTable
ALTER TABLE "User" ADD COLUMN "recoveryHash" TEXT;

-- AlterTable
ALTER TABLE "Camera" ADD COLUMN "viaLink" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CameraLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outletId" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "computer" TEXT NOT NULL DEFAULT '',
    "lastSeenAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "CameraLink_outletId_key" ON "CameraLink"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "CameraLink_keyHash_key" ON "CameraLink"("keyHash");
