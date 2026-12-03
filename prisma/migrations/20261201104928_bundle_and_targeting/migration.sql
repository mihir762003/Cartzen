-- CreateEnum
CREATE TYPE "ConfiguratorTargetMode" AS ENUM ('SPECIFIC_PRODUCTS', 'COLLECTIONS', 'ALL_PRODUCTS');

-- CreateEnum
CREATE TYPE "ConfiguratorDisplayMode" AS ENUM ('OPTIONS', 'BUNDLE');

-- AlterTable
ALTER TABLE "Configurator" ADD COLUMN     "bundleConfigJson" JSONB,
ADD COLUMN     "displayMode" "ConfiguratorDisplayMode" NOT NULL DEFAULT 'OPTIONS',
ADD COLUMN     "targetMode" "ConfiguratorTargetMode" NOT NULL DEFAULT 'SPECIFIC_PRODUCTS';

-- AlterTable
ALTER TABLE "OptionChoice" ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "shopifyVariantId" TEXT;

-- CreateTable
CREATE TABLE "ConfiguratorCollection" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "configuratorId" TEXT NOT NULL,
    "shopifyCollectionId" TEXT NOT NULL,
    "collectionTitle" TEXT NOT NULL,
    "collectionHandle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfiguratorCollection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConfiguratorCollection_shopId_configuratorId_idx" ON "ConfiguratorCollection"("shopId", "configuratorId");

-- CreateIndex
CREATE UNIQUE INDEX "ConfiguratorCollection_shopId_shopifyCollectionId_key" ON "ConfiguratorCollection"("shopId", "shopifyCollectionId");

-- AddForeignKey
ALTER TABLE "ConfiguratorCollection" ADD CONSTRAINT "ConfiguratorCollection_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfiguratorCollection" ADD CONSTRAINT "ConfiguratorCollection_configuratorId_fkey" FOREIGN KEY ("configuratorId") REFERENCES "Configurator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
