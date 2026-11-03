-- CreateEnum
CREATE TYPE "LevelStyle" AS ENUM ('ground', 'indoor', 'rooftop');

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'ready';

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "stationId" TEXT;

-- CreateTable
CREATE TABLE "KitchenStation" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "warnMinutes" INTEGER NOT NULL DEFAULT 8,
    "lateMinutes" INTEGER NOT NULL DEFAULT 15,

    CONSTRAINT "KitchenStation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL DEFAULT 'Mon restaurant',
    "logoUrl" TEXT,
    "salleAnnounceDelaySec" INTEGER NOT NULL DEFAULT 60,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestaurantSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FloorLevel" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "style" "LevelStyle" NOT NULL DEFAULT 'indoor',

    CONSTRAINT "FloorLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FloorZone" (
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FloorZone_pkey" PRIMARY KEY ("key")
);

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "KitchenStation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FloorZone" ADD CONSTRAINT "FloorZone_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "FloorLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

