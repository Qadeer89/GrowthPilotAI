-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "prospectId" TEXT;

-- CreateTable
CREATE TABLE "Prospect" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "businessWebsite" TEXT NOT NULL,
    "normalizedWebsite" TEXT NOT NULL,
    "businessName" TEXT,
    "location" TEXT,
    "industry" TEXT,
    "targetService" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "failureReason" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Prospect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProspectAudit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "prospectId" TEXT NOT NULL,
    "businessDescription" TEXT,
    "overallScore" INTEGER NOT NULL,
    "websiteExperienceScore" INTEGER NOT NULL,
    "seoOpportunityScore" INTEGER NOT NULL,
    "leadConversionScore" INTEGER NOT NULL,
    "trustScore" INTEGER NOT NULL,
    "marketingReadinessScore" INTEGER NOT NULL,
    "findings" JSONB NOT NULL,
    "opportunities" JSONB NOT NULL,
    "recommendedServices" TEXT[],
    "qualificationScore" INTEGER NOT NULL,
    "qualificationPriority" TEXT NOT NULL,
    "qualificationReason" TEXT NOT NULL,
    "missingInformation" TEXT[],
    "researchObservations" JSONB NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProspectAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProspectOutreach" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "prospectId" TEXT NOT NULL,
    "coldEmailSubject" TEXT NOT NULL,
    "coldEmailBody" TEXT NOT NULL,
    "linkedinMessage" TEXT NOT NULL,
    "videoScript" TEXT NOT NULL,
    "salesPitch" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProspectOutreach_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Lead_prospectId_idx" ON "Lead"("prospectId");

-- CreateIndex
CREATE UNIQUE INDEX "Prospect_organizationId_normalizedWebsite_key" ON "Prospect"("organizationId", "normalizedWebsite");

-- CreateIndex
CREATE INDEX "Prospect_organizationId_idx" ON "Prospect"("organizationId");

-- CreateIndex
CREATE INDEX "Prospect_workspaceId_idx" ON "Prospect"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "ProspectAudit_prospectId_key" ON "ProspectAudit"("prospectId");

-- CreateIndex
CREATE INDEX "ProspectAudit_organizationId_idx" ON "ProspectAudit"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ProspectOutreach_prospectId_key" ON "ProspectOutreach"("prospectId");

-- CreateIndex
CREATE INDEX "ProspectOutreach_organizationId_idx" ON "ProspectOutreach"("organizationId");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProspectAudit" ADD CONSTRAINT "ProspectAudit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProspectAudit" ADD CONSTRAINT "ProspectAudit_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProspectOutreach" ADD CONSTRAINT "ProspectOutreach_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProspectOutreach" ADD CONSTRAINT "ProspectOutreach_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;
