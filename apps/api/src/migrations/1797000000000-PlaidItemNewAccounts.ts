import { MigrationInterface, QueryRunner } from "typeorm";

/* Plaid's ITEM / NEW_ACCOUNTS_AVAILABLE webhook flags a connection whose bank has an
   account Cofre has not created yet (a card opened after linking); Settings then
   offers "Add accounts" on that bank. Cleared when the accounts are added. */
export class PlaidItemNewAccounts1797000000000 implements MigrationInterface {
    name = 'PlaidItemNewAccounts1797000000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "plaid_items" ADD "newAccountsAvailable" boolean NOT NULL DEFAULT false`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "plaid_items" DROP COLUMN "newAccountsAvailable"`);
    }

}
