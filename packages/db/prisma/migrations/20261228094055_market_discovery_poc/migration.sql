-- CreateTable
CREATE TABLE "MarketScan" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "nicheKey" TEXT NOT NULL,
    "areaLabel" TEXT NOT NULL,
    "minLat" DOUBLE PRECISION NOT NULL,
    "minLon" DOUBLE PRECISION NOT NULL,
    "maxLat" DOUBLE PRECISION NOT NULL,
    "maxLon" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "overpassRequestCount" INTEGER NOT NULL DEFAULT 0,
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "totalDiscovered" INTEGER NOT NULL DEFAULT 0,
    "failureReason" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "MarketScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveredBusiness" (
    "id" TEXT NOT NULL,
    "marketScanId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nicheKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "address" TEXT,
    "normalizedAddress" TEXT,
    "phone" TEXT,
    "normalizedPhone" TEXT,
    "phoneKnown" BOOLEAN NOT NULL DEFAULT false,
    "website" TEXT,
    "websiteDomain" TEXT,
    "websiteKnown" BOOLEAN NOT NULL DEFAULT false,
    "verificationStatus" TEXT NOT NULL DEFAULT 'discovered',
    "classificationEvidence" TEXT,
    "sourceRecords" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscoveredBusiness_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchCandidate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessAId" TEXT NOT NULL,
    "businessBId" TEXT NOT NULL,
    "matchedSignals" JSONB NOT NULL,
    "conflictingSignals" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OverpassCache" (
    "id" TEXT NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OverpassCache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketScan_organizationId_idx" ON "MarketScan"("organizationId");

-- CreateIndex
CREATE INDEX "MarketScan_workspaceId_idx" ON "MarketScan"("workspaceId");

-- CreateIndex
CREATE INDEX "DiscoveredBusiness_marketScanId_idx" ON "DiscoveredBusiness"("marketScanId");

-- CreateIndex
CREATE INDEX "DiscoveredBusiness_organizationId_idx" ON "DiscoveredBusiness"("organizationId");

-- CreateIndex
CREATE INDEX "MatchCandidate_organizationId_status_idx" ON "MatchCandidate"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OverpassCache_cacheKey_key" ON "OverpassCache"("cacheKey");

-- AddForeignKey
ALTER TABLE "MarketScan" ADD CONSTRAINT "MarketScan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketScan" ADD CONSTRAINT "MarketScan_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveredBusiness" ADD CONSTRAINT "DiscoveredBusiness_marketScanId_fkey" FOREIGN KEY ("marketScanId") REFERENCES "MarketScan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveredBusiness" ADD CONSTRAINT "DiscoveredBusiness_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchCandidate" ADD CONSTRAINT "MatchCandidate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
