import { MigrationInterface, QueryRunner } from "typeorm";

/** One balance per account per day — the value history the Investing project reads.
 *  The user-scoped indexes on the other tables belong to PerformanceIndexes. */
export class AccountBalanceSnapshots1796241221693 implements MigrationInterface {
    name = 'AccountBalanceSnapshots1796241221693'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "account_balance_snapshots" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" character varying NOT NULL, "bankAccountId" uuid NOT NULL, "date" date NOT NULL, "balance" numeric(14,2) NOT NULL, "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_07a78c1801acd616e28b0c71961" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_2426e2f143143fd3a665944018" ON "account_balance_snapshots" ("userId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_9787bbd5a503756d855da24e89" ON "account_balance_snapshots" ("bankAccountId", "date") `);
        await queryRunner.query(`ALTER TABLE "account_balance_snapshots" ADD CONSTRAINT "FK_c1a96666ceacabfe5c5e3bcd99c" FOREIGN KEY ("bankAccountId") REFERENCES "bank_accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "account_balance_snapshots" DROP CONSTRAINT "FK_c1a96666ceacabfe5c5e3bcd99c"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9787bbd5a503756d855da24e89"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2426e2f143143fd3a665944018"`);
        await queryRunner.query(`DROP TABLE "account_balance_snapshots"`);
    }

}
