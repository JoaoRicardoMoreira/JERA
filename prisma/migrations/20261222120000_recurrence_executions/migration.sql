-- CreateTable
CREATE TABLE "recurrence_executions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "recurrence_id" UUID NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurrence_executions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_recurrence_executions_period" ON "recurrence_executions"("recurrence_id", "year", "month");

-- CreateIndex
CREATE INDEX "idx_recurrence_executions_user_period" ON "recurrence_executions"("user_id", "year", "month");

-- AddForeignKey
ALTER TABLE "recurrence_executions" ADD CONSTRAINT "recurrence_executions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurrence_executions" ADD CONSTRAINT "recurrence_executions_recurrence_id_fkey" FOREIGN KEY ("recurrence_id") REFERENCES "recurrences"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Recupera os meses ja processados a partir das receitas geradas. O processamento grava a data
-- a meia-noite UTC; lancamentos manuais usam 12:00 UTC, entao o horario distingue os dois.
-- Lancamentos excluidos contam: o mes foi processado mesmo que a receita tenha sido removida.
INSERT INTO "recurrence_executions" ("id", "user_id", "recurrence_id", "month", "year", "processed_at")
SELECT
    gen_random_uuid(),
    r."user_id",
    r."id",
    EXTRACT(MONTH FROM t."occurred_at")::INTEGER,
    EXTRACT(YEAR FROM t."occurred_at")::INTEGER,
    MAX(t."created_at")
FROM "recurrences" r
JOIN "transactions" t
    ON t."user_id" = r."user_id"
    AND t."type" = r."type"
    AND t."amount" = r."amount"
    AND t."description" IS NOT DISTINCT FROM r."description"
    AND t."occurred_at" = DATE_TRUNC('day', t."occurred_at")
WHERE r."type" = 'INCOME'
GROUP BY
    r."user_id",
    r."id",
    EXTRACT(MONTH FROM t."occurred_at"),
    EXTRACT(YEAR FROM t."occurred_at")
ON CONFLICT DO NOTHING;

-- Se a ultima receita gerada foi editada, ela nao casa acima. Nesse caso mantem a regra antiga:
-- o mes de last_processed_at conta como processado.
INSERT INTO "recurrence_executions" ("id", "user_id", "recurrence_id", "month", "year", "processed_at")
SELECT
    gen_random_uuid(),
    r."user_id",
    r."id",
    EXTRACT(MONTH FROM r."last_processed_at")::INTEGER,
    EXTRACT(YEAR FROM r."last_processed_at")::INTEGER,
    r."last_processed_at"
FROM "recurrences" r
WHERE r."type" = 'INCOME'
    AND r."last_processed_at" IS NOT NULL
    AND NOT EXISTS (
        SELECT 1
        FROM "recurrence_executions" e
        WHERE e."recurrence_id" = r."id"
            AND e."processed_at" >= r."last_processed_at" - INTERVAL '1 minute'
    )
ON CONFLICT DO NOTHING;
