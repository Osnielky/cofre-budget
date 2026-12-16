import { MigrationInterface, QueryRunner } from "typeorm";

export class BankAccountClosure1797435548971 implements MigrationInterface {
    name = 'BankAccountClosure1797435548971'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "bank_accounts" ADD "closedOn" date`);
        await queryRunner.query(`ALTER TABLE "bank_accounts" ADD "closedSource" character varying(8)`);
        await queryRunner.query(`ALTER TABLE "bank_accounts" ADD "missingFromBankSince" date`);
        await queryRunner.query(`ALTER TABLE "bank_accounts" ADD "missingDismissedAt" TIMESTAMP`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "bank_accounts" DROP COLUMN "missingDismissedAt"`);
        await queryRunner.query(`ALTER TABLE "bank_accounts" DROP COLUMN "missingFromBankSince"`);
        await queryRunner.query(`ALTER TABLE "bank_accounts" DROP COLUMN "closedSource"`);
        await queryRunner.query(`ALTER TABLE "bank_accounts" DROP COLUMN "closedOn"`);
    }

}
