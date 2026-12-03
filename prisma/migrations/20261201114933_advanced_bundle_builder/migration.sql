-- CreateEnum
CREATE TYPE "BundleType" AS ENUM ('MIX_AND_MATCH', 'FIXED_PACK', 'PDP_COMBO', 'TIERED_VOLUME');

-- CreateEnum
CREATE TYPE "BundleIntegrationMode" AS ENUM ('PDP_NATIVE', 'STANDALONE', 'BOTH');

-- CreateEnum
CREATE TYPE "BundleDiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "bundleSettingsJson" JSONB;

-- CreateTable
CREATE TABLE "Bundle" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "description" TEXT,
    "status" "ConfiguratorStatus" NOT NULL DEFAULT 'DRAFT',
    "bundleType" "BundleType" NOT NULL DEFAULT 'MIX_AND_MATCH',
    "targetMode" "ConfiguratorTargetMode" NOT NULL DEFAULT 'SPECIFIC_PRODUCTS',
    "integrationMode" "BundleIntegrationMode" NOT NULL DEFAULT 'BOTH',
    "requirePdpProduct" BOOLEAN NOT NULL DEFAULT false,
    "allowQuantityChanges" BOOLEAN NOT NULL DEFAULT true,
    "minTotalQty" INTEGER NOT NULL DEFAULT 1,
    "maxTotalQty" INTEGER,
    "discountCombines" BOOLEAN NOT NULL DEFAULT false,
    "availableFrom" TIMESTAMP(3),
    "availableUntil" TIMESTAMP(3),
    "templateKey" TEXT,
    "designConfigJson" JSONB,
    "customCss" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bundle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BundlePackTier" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "bundleId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "exactQty" INTEGER,
    "minQty" INTEGER NOT NULL DEFAULT 1,
    "maxQty" INTEGER,
    "discountType" "BundleDiscountType" NOT NULL DEFAULT 'PERCENTAGE',
    "discountValue" INTEGER NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "shopifyDiscountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BundlePackTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BundleItem" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "bundleId" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "productTitle" TEXT NOT NULL,
    "productHandle" TEXT NOT NULL,
    "productImageUrl" TEXT,
    "productPriceCents" INTEGER NOT NULL DEFAULT 0,
    "compareAtPriceCents" INTEGER,
    "defaultQty" INTEGER NOT NULL DEFAULT 0,
    "minQty" INTEGER NOT NULL DEFAULT 0,
    "maxQty" INTEGER,
    "isMainPdpProduct" BOOLEAN NOT NULL DEFAULT false,
    "eligibleVariantIdsJson" JSONB,
    "variantsSnapshotJson" JSONB,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BundleItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BundleTargetProduct" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "bundleId" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "productTitle" TEXT NOT NULL,
    "productHandle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BundleTargetProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BundleTargetCollection" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "bundleId" TEXT NOT NULL,
    "shopifyCollectionId" TEXT NOT NULL,
    "collectionTitle" TEXT NOT NULL,
    "collectionHandle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BundleTargetCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BundleAnalyticsEvent" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "bundleId" TEXT,
    "eventType" "AnalyticsEventType" NOT NULL,
    "packName" TEXT,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "subtotalCents" INTEGER NOT NULL DEFAULT 0,
    "discountCents" INTEGER NOT NULL DEFAULT 0,
    "shopifyOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BundleAnalyticsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Bundle_shopId_status_idx" ON "Bundle"("shopId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Bundle_shopId_handle_key" ON "Bundle"("shopId", "handle");

-- CreateIndex
CREATE INDEX "BundlePackTier_shopId_bundleId_position_idx" ON "BundlePackTier"("shopId", "bundleId", "position");

-- CreateIndex
CREATE INDEX "BundleItem_shopId_bundleId_position_idx" ON "BundleItem"("shopId", "bundleId", "position");

-- CreateIndex
CREATE INDEX "BundleTargetProduct_shopId_shopifyProductId_idx" ON "BundleTargetProduct"("shopId", "shopifyProductId");

-- CreateIndex
CREATE UNIQUE INDEX "BundleTargetProduct_shopId_bundleId_shopifyProductId_key" ON "BundleTargetProduct"("shopId", "bundleId", "shopifyProductId");

-- CreateIndex
CREATE INDEX "BundleTargetCollection_shopId_shopifyCollectionId_idx" ON "BundleTargetCollection"("shopId", "shopifyCollectionId");

-- CreateIndex
CREATE UNIQUE INDEX "BundleTargetCollection_shopId_bundleId_shopifyCollectionId_key" ON "BundleTargetCollection"("shopId", "bundleId", "shopifyCollectionId");

-- CreateIndex
CREATE INDEX "BundleAnalyticsEvent_shopId_bundleId_createdAt_idx" ON "BundleAnalyticsEvent"("shopId", "bundleId", "createdAt");

-- AddForeignKey
ALTER TABLE "Bundle" ADD CONSTRAINT "Bundle_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundlePackTier" ADD CONSTRAINT "BundlePackTier_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundlePackTier" ADD CONSTRAINT "BundlePackTier_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleItem" ADD CONSTRAINT "BundleItem_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleItem" ADD CONSTRAINT "BundleItem_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleTargetProduct" ADD CONSTRAINT "BundleTargetProduct_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleTargetProduct" ADD CONSTRAINT "BundleTargetProduct_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleTargetCollection" ADD CONSTRAINT "BundleTargetCollection_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleTargetCollection" ADD CONSTRAINT "BundleTargetCollection_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleAnalyticsEvent" ADD CONSTRAINT "BundleAnalyticsEvent_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleAnalyticsEvent" ADD CONSTRAINT "BundleAnalyticsEvent_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
