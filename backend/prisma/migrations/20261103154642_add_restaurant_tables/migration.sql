-- CreateEnum
CREATE TYPE "TableStatus" AS ENUM ('free', 'occupied', 'reserved');

-- AlterEnum
ALTER TYPE "EventType" ADD VALUE 'table_updated';

-- CreateTable
CREATE TABLE "RestaurantTable" (
    "number" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,
    "zone" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "z" DOUBLE PRECISION NOT NULL,
    "rotation" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shape" TEXT NOT NULL DEFAULT 'round',
    "status" "TableStatus" NOT NULL DEFAULT 'free',
    "guests" INTEGER NOT NULL DEFAULT 0,
    "groupName" TEXT,
    "occupiedSince" TIMESTAMP(3),
    "reservationName" TEXT,
    "reservationTime" TIMESTAMP(3),
    "reservationGuests" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestaurantTable_pkey" PRIMARY KEY ("number")
);
