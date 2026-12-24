-- Who a campaign targets (for example how many days since the last visit).
ALTER TABLE "Campaign" ADD COLUMN "params" JSONB NOT NULL DEFAULT '{}';
