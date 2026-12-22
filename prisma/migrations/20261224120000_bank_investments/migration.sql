-- AlterTable
ALTER TABLE "investment_configs" ADD COLUMN     "include_manual" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "bank_investments" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL,
    "invested_amount" DECIMAL(14,2),
    "rate" DECIMAL(9,2),
    "rate_type" VARCHAR(20),
    "financial_goal_id" UUID,
    "missing_since" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_investments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_investment_months" (
    "investment_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "pk_bank_investment_months" PRIMARY KEY ("investment_id","year","month")
);

-- CreateIndex
CREATE INDEX "idx_bank_investments_goal" ON "bank_investments"("financial_goal_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_investments_key" ON "bank_investments"("connection_id", "key");

-- AddForeignKey
ALTER TABLE "bank_investments" ADD CONSTRAINT "bank_investments_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "bank_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_investments" ADD CONSTRAINT "bank_investments_financial_goal_id_fkey" FOREIGN KEY ("financial_goal_id") REFERENCES "financial_goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_investment_months" ADD CONSTRAINT "bank_investment_months_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "bank_investments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

