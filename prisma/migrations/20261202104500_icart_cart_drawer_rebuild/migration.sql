-- CreateEnum
CREATE TYPE "CartMode" AS ENUM ('SLIDE_DRAWER', 'POPUP_CART', 'FULL_CART');

-- CreateEnum
CREATE TYPE "CartStatus" AS ENUM ('DRAFT', 'ACTIVE');

-- CreateEnum
CREATE TYPE "CartWidgetType" AS ENUM ('HEADER', 'PROGRESS_BAR', 'CART_ITEMS', 'PRODUCT_UPSELL', 'CHECKOUT_ADDONS', 'DISCOUNT_BOX', 'COUNTDOWN_TIMER', 'TRUST_BADGES', 'CHECKOUT_BUTTON');

-- CreateEnum
CREATE TYPE "CartAnalyticsEventType" AS ENUM ('CART_OPEN', 'UPSELL_CLICK', 'UPSELL_ADD', 'REWARD_UNLOCK', 'CHECKOUT_CLICK');

-- DropForeignKey
ALTER TABLE "AnalyticsEvent" DROP CONSTRAINT "AnalyticsEvent_configuratorId_fkey";

-- DropForeignKey
ALTER TABLE "AnalyticsEvent" DROP CONSTRAINT "AnalyticsEvent_shopId_fkey";

-- DropForeignKey
ALTER TABLE "Bundle" DROP CONSTRAINT "Bundle_shopId_fkey";

-- DropForeignKey
ALTER TABLE "BundleAnalyticsEvent" DROP CONSTRAINT "BundleAnalyticsEvent_bundleId_fkey";

-- DropForeignKey
ALTER TABLE "BundleAnalyticsEvent" DROP CONSTRAINT "BundleAnalyticsEvent_shopId_fkey";

-- DropForeignKey
ALTER TABLE "BundleItem" DROP CONSTRAINT "BundleItem_bundleId_fkey";

-- DropForeignKey
ALTER TABLE "BundleItem" DROP CONSTRAINT "BundleItem_shopId_fkey";

-- DropForeignKey
ALTER TABLE "BundlePackTier" DROP CONSTRAINT "BundlePackTier_bundleId_fkey";

-- DropForeignKey
ALTER TABLE "BundlePackTier" DROP CONSTRAINT "BundlePackTier_shopId_fkey";

-- DropForeignKey
ALTER TABLE "BundleTargetCollection" DROP CONSTRAINT "BundleTargetCollection_bundleId_fkey";

-- DropForeignKey
ALTER TABLE "BundleTargetCollection" DROP CONSTRAINT "BundleTargetCollection_shopId_fkey";

-- DropForeignKey
ALTER TABLE "BundleTargetProduct" DROP CONSTRAINT "BundleTargetProduct_bundleId_fkey";

-- DropForeignKey
ALTER TABLE "BundleTargetProduct" DROP CONSTRAINT "BundleTargetProduct_shopId_fkey";

-- DropForeignKey
ALTER TABLE "ComponentDefinition" DROP CONSTRAINT "ComponentDefinition_shopId_fkey";

-- DropForeignKey
ALTER TABLE "ConfigurationSubmission" DROP CONSTRAINT "ConfigurationSubmission_configuratorId_fkey";

-- DropForeignKey
ALTER TABLE "ConfigurationSubmission" DROP CONSTRAINT "ConfigurationSubmission_shopId_fkey";

-- DropForeignKey
ALTER TABLE "ConfigurationVersion" DROP CONSTRAINT "ConfigurationVersion_configuratorId_fkey";

-- DropForeignKey
ALTER TABLE "ConfigurationVersion" DROP CONSTRAINT "ConfigurationVersion_shopId_fkey";

-- DropForeignKey
ALTER TABLE "Configurator" DROP CONSTRAINT "Configurator_shopId_fkey";

-- DropForeignKey
ALTER TABLE "ConfiguratorCollection" DROP CONSTRAINT "ConfiguratorCollection_configuratorId_fkey";

-- DropForeignKey
ALTER TABLE "ConfiguratorCollection" DROP CONSTRAINT "ConfiguratorCollection_shopId_fkey";

-- DropForeignKey
ALTER TABLE "ConfiguratorProduct" DROP CONSTRAINT "ConfiguratorProduct_configuratorId_fkey";

-- DropForeignKey
ALTER TABLE "ConfiguratorProduct" DROP CONSTRAINT "ConfiguratorProduct_shopId_fkey";

-- DropForeignKey
ALTER TABLE "OptionChoice" DROP CONSTRAINT "OptionChoice_optionGroupId_fkey";

-- DropForeignKey
ALTER TABLE "OptionChoice" DROP CONSTRAINT "OptionChoice_shopId_fkey";

-- DropForeignKey
ALTER TABLE "OptionGroup" DROP CONSTRAINT "OptionGroup_configuratorId_fkey";

-- DropForeignKey
ALTER TABLE "OptionGroup" DROP CONSTRAINT "OptionGroup_shopId_fkey";

-- AlterTable
ALTER TABLE "Shop" DROP COLUMN "bundleSettingsJson";

-- DropTable
DROP TABLE "AnalyticsEvent";

-- DropTable
DROP TABLE "Bundle";

-- DropTable
DROP TABLE "BundleAnalyticsEvent";

-- DropTable
DROP TABLE "BundleItem";

-- DropTable
DROP TABLE "BundlePackTier";

-- DropTable
DROP TABLE "BundleTargetCollection";

-- DropTable
DROP TABLE "BundleTargetProduct";

-- DropTable
DROP TABLE "ComponentDefinition";

-- DropTable
DROP TABLE "ConfigurationSubmission";

-- DropTable
DROP TABLE "ConfigurationVersion";

-- DropTable
DROP TABLE "Configurator";

-- DropTable
DROP TABLE "ConfiguratorCollection";

-- DropTable
DROP TABLE "ConfiguratorProduct";

-- DropTable
DROP TABLE "OptionChoice";

-- DropTable
DROP TABLE "OptionGroup";

-- DropEnum
DROP TYPE "AnalyticsEventType";

-- DropEnum
DROP TYPE "BundleDiscountType";

-- DropEnum
DROP TYPE "BundleIntegrationMode";

-- DropEnum
DROP TYPE "BundleType";

-- DropEnum
DROP TYPE "ComponentScope";

-- DropEnum
DROP TYPE "ConfiguratorDisplayMode";

-- DropEnum
DROP TYPE "ConfiguratorStatus";

-- DropEnum
DROP TYPE "ConfiguratorTargetMode";

-- DropEnum
DROP TYPE "OptionGroupType";

-- CreateTable
CREATE TABLE "CartTemplate" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cartMode" "CartMode" NOT NULL DEFAULT 'SLIDE_DRAWER',
    "status" "CartStatus" NOT NULL DEFAULT 'DRAFT',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "designJson" JSONB,
    "customCss" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CartTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CartWidget" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "widgetType" "CartWidgetType" NOT NULL,
    "title" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "configJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CartWidget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CartDiscountSync" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "widgetId" TEXT NOT NULL,
    "tierId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "rewardType" TEXT NOT NULL,
    "thresholdCents" INTEGER NOT NULL DEFAULT 0,
    "giftProductId" TEXT,
    "giftVariantId" TEXT,
    "shopifyDiscountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CartDiscountSync_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CartAnalyticsEvent" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "templateId" TEXT,
    "widgetId" TEXT,
    "eventType" "CartAnalyticsEventType" NOT NULL,
    "upsellProductId" TEXT,
    "revenueCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CartAnalyticsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CartTemplate_shopId_status_cartMode_idx" ON "CartTemplate"("shopId", "status", "cartMode");

-- CreateIndex
CREATE INDEX "CartWidget_shopId_templateId_position_idx" ON "CartWidget"("shopId", "templateId", "position");

-- CreateIndex
CREATE INDEX "CartDiscountSync_shopId_templateId_idx" ON "CartDiscountSync"("shopId", "templateId");

-- CreateIndex
CREATE UNIQUE INDEX "CartDiscountSync_shopId_widgetId_tierId_key" ON "CartDiscountSync"("shopId", "widgetId", "tierId");

-- CreateIndex
CREATE INDEX "CartAnalyticsEvent_shopId_eventType_createdAt_idx" ON "CartAnalyticsEvent"("shopId", "eventType", "createdAt");

-- AddForeignKey
ALTER TABLE "CartTemplate" ADD CONSTRAINT "CartTemplate_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartWidget" ADD CONSTRAINT "CartWidget_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartWidget" ADD CONSTRAINT "CartWidget_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CartTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartDiscountSync" ADD CONSTRAINT "CartDiscountSync_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartDiscountSync" ADD CONSTRAINT "CartDiscountSync_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CartTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartAnalyticsEvent" ADD CONSTRAINT "CartAnalyticsEvent_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartAnalyticsEvent" ADD CONSTRAINT "CartAnalyticsEvent_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CartTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

