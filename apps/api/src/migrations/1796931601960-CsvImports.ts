import { MigrationInterface, QueryRunner } from "typeorm";

/* One record per CSV import run (account, file, date range, counts) and the
   `transactions.importId` stamp on the rows it created, so the ledger can show
   one import and "Undo this import" can remove it. */

export class CsvImports1796931601960 implements MigrationInterface {
    name = 'CsvImports1796931601960'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "csv_imports" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "bankAccountId" uuid NOT NULL, "fileName" character varying, "fromDate" date, "toDate" date, "imported" integer NOT NULL DEFAULT '0', "skipped" integer NOT NULL DEFAULT '0', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_2b3a85afcbc9458b119623cf73c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_a46e555b524e9c9ca5742f02c3" ON "csv_imports" ("bankAccountId") `);
        await queryRunner.query(`CREATE INDEX "IDX_e4c7d96809e6cdafebf261ae23" ON "csv_imports" ("userId") `);
        await queryRunner.query(`ALTER TABLE "transactions" ADD "importId" character varying`);
        await queryRunner.query(`CREATE INDEX "IDX_78484d28ce8cfe3ac9cdbf89f1" ON "transactions" ("importId") `);
        await queryRunner.query(`ALTER TABLE "csv_imports" ADD CONSTRAINT "FK_e4c7d96809e6cdafebf261ae233" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "csv_imports" ADD CONSTRAINT "FK_a46e555b524e9c9ca5742f02c34" FOREIGN KEY ("bankAccountId") REFERENCES "bank_accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "csv_imports" DROP CONSTRAINT "FK_a46e555b524e9c9ca5742f02c34"`);
        await queryRunner.query(`ALTER TABLE "csv_imports" DROP CONSTRAINT "FK_e4c7d96809e6cdafebf261ae233"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_78484d28ce8cfe3ac9cdbf89f1"`);
        await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN "importId"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_e4c7d96809e6cdafebf261ae23"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a46e555b524e9c9ca5742f02c3"`);
        await queryRunner.query(`DROP TABLE "csv_imports"`);
    }

}
