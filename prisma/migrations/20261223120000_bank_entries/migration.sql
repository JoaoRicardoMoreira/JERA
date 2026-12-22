-- CreateEnum
CREATE TYPE "BankMovementOutcome" AS ENUM ('COUNTED', 'HELD', 'IGNORED');

-- CreateEnum
CREATE TYPE "BankRuleDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "BankRuleAction" AS ENUM ('COUNT', 'IGNORE');

-- AlterTable
ALTER TABLE "bank_movements" ADD COLUMN     "created_entry" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "decided_by_user" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "execution_id" UUID,
ADD COLUMN     "is_person_transfer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "needs_review" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "outcome" "BankMovementOutcome",
ADD COLUMN     "payable_id" UUID,
ADD COLUMN     "reason" VARCHAR(30),
ADD COLUMN     "transaction_id" UUID;

-- AlterTable
ALTER TABLE "bank_syncs" ADD COLUMN     "entries_from" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "recurrence_executions" ADD COLUMN     "transaction_id" UUID;

-- CreateTable
CREATE TABLE "bank_rules" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "merchant_key" VARCHAR(255) NOT NULL,
    "direction" "BankRuleDirection" NOT NULL,
    "action" "BankRuleAction",
    "category_id" UUID,
    "recurrence_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_category_links" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "category_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_category_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_rules_merchant" ON "bank_rules"("user_id", "merchant_key", "direction");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_category_links_key" ON "bank_category_links"("user_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_movements_transaction" ON "bank_movements"("transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_movements_payable" ON "bank_movements"("payable_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_movements_execution" ON "bank_movements"("execution_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_recurrence_executions_transaction" ON "recurrence_executions"("transaction_id");

-- AddForeignKey
ALTER TABLE "recurrence_executions" ADD CONSTRAINT "recurrence_executions_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_movements" ADD CONSTRAINT "bank_movements_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_movements" ADD CONSTRAINT "bank_movements_payable_id_fkey" FOREIGN KEY ("payable_id") REFERENCES "payables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_movements" ADD CONSTRAINT "bank_movements_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "recurrence_executions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_rules" ADD CONSTRAINT "bank_rules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_rules" ADD CONSTRAINT "bank_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_rules" ADD CONSTRAINT "bank_rules_recurrence_id_fkey" FOREIGN KEY ("recurrence_id") REFERENCES "recurrences"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_category_links" ADD CONSTRAINT "bank_category_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_category_links" ADD CONSTRAINT "bank_category_links_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

