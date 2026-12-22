-- CreateEnum
CREATE TYPE "BankAccountType" AS ENUM ('BANK', 'CREDIT');

-- CreateEnum
CREATE TYPE "BankMovementStatus" AS ENUM ('PENDING', 'POSTED');

-- CreateTable
CREATE TABLE "bank_syncs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "running_since" TIMESTAMP(3),
    "last_attempt_at" TIMESTAMP(3),
    "error_code" VARCHAR(40),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_syncs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_connections" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "item_id" VARCHAR(64) NOT NULL,
    "error_code" VARCHAR(40),
    "data_updated_at" TIMESTAMP(3),
    "last_synced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_accounts" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "pluggy_id" VARCHAR(64) NOT NULL,
    "type" "BankAccountType" NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL,
    "reserved_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit_limit" DECIMAL(14,2),
    "available_limit" DECIMAL(14,2),
    "due_date" TIMESTAMP(3),
    "last_synced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_movements" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "pluggy_id" VARCHAR(64) NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" "BankMovementStatus" NOT NULL,
    "operation_type" VARCHAR(60),
    "pluggy_category" VARCHAR(80),
    "is_own_transfer" BOOLEAN NOT NULL DEFAULT false,
    "installment_number" INTEGER,
    "total_installments" INTEGER,
    "purchased_at" TIMESTAMP(3),
    "missing_since" TIMESTAMP(3),
    "removed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_syncs_user" ON "bank_syncs"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_connections_item" ON "bank_connections"("item_id");

-- CreateIndex
CREATE INDEX "idx_bank_connections_user" ON "bank_connections"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_accounts_pluggy" ON "bank_accounts"("pluggy_id");

-- CreateIndex
CREATE INDEX "idx_bank_accounts_connection" ON "bank_accounts"("connection_id");

-- CreateIndex
CREATE INDEX "idx_bank_movements_account_occurred_at" ON "bank_movements"("account_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_bank_movements_account_pluggy" ON "bank_movements"("account_id", "pluggy_id");

-- AddForeignKey
ALTER TABLE "bank_syncs" ADD CONSTRAINT "bank_syncs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_connections" ADD CONSTRAINT "bank_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "bank_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_movements" ADD CONSTRAINT "bank_movements_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "bank_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

