-- Search service: read model dari event catalog, provider, dan review.

CREATE TABLE "SearchService" (
    "serviceId" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "providerName" TEXT,
    "city" TEXT,
    "ratingAvg" DECIMAL(3,2) NOT NULL DEFAULT 0,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "categoryId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "priceType" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sourceUpdatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SearchService_pkey" PRIMARY KEY ("serviceId")
);

CREATE TABLE "SearchProvider" (
    "providerId" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "ratingAvg" DECIMAL(3,2) NOT NULL DEFAULT 0,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SearchProvider_pkey" PRIMARY KEY ("providerId")
);

CREATE TABLE "ProcessedEvent" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "eventType" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProcessedEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SearchService_isActive_sourceUpdatedAt_idx" ON "SearchService"("isActive", "sourceUpdatedAt");
CREATE INDEX "SearchService_categoryId_isActive_idx" ON "SearchService"("categoryId", "isActive");
CREATE INDEX "SearchService_providerId_isActive_idx" ON "SearchService"("providerId", "isActive");
CREATE INDEX "SearchService_city_isActive_idx" ON "SearchService"("city", "isActive");
CREATE INDEX "SearchService_price_isActive_idx" ON "SearchService"("price", "isActive");
CREATE INDEX "SearchProvider_city_verified_idx" ON "SearchProvider"("city", "verified");
CREATE INDEX "SearchProvider_displayName_idx" ON "SearchProvider"("displayName");
CREATE UNIQUE INDEX "ProcessedEvent_eventId_key" ON "ProcessedEvent"("eventId");
CREATE INDEX "ProcessedEvent_processedAt_idx" ON "ProcessedEvent"("processedAt");
