import { MigrationInterface, QueryRunner } from "typeorm";

/* Card documents: `card_documents` (one row per uploaded welcome kit / agreement /
   rewards rules / score letter with the extraction digest and the parsed terms
   awaiting review), `card_document_blobs` (the bytes, raw SQL only, FK cascade
   from the document row), `card_terms` (one per credit card: rates, fees,
   rewards, benefits confirmed from documents or typed by hand), `ai_usage_events`
   (extraction spend counted toward the Ask Cofre allowance) and the credit score
   columns on `card_profiles`. */

export class CardDocuments1797366213677 implements MigrationInterface {
    name = 'CardDocuments1797366213677'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "card_documents" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "bankAccountId" uuid NOT NULL, "kind" character varying NOT NULL DEFAULT 'other', "fileName" character varying(255) NOT NULL, "mimeType" character varying(40) NOT NULL, "byteSize" integer NOT NULL, "pageCount" integer, "uploadedAt" TIMESTAMP NOT NULL DEFAULT now(), "textLayer" text, "digest" text, "extracted" text, "extractionStatus" character varying NOT NULL DEFAULT 'none', "extractionError" character varying, "extractionStartedAt" TIMESTAMP, "attempts" integer NOT NULL DEFAULT '0', "termsAsOf" date, CONSTRAINT "PK_bdea407840e94fccf59a7b4c12d" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_f497eb286cb167619ce8a9356c" ON "card_documents" ("userId", "bankAccountId") `);
        await queryRunner.query(`CREATE TABLE "card_document_blobs" ("documentId" uuid NOT NULL, "data" bytea NOT NULL, "mimeType" character varying(40) NOT NULL, CONSTRAINT "PK_c8a6ec272dcac57a6e9420fea04" PRIMARY KEY ("documentId"))`);
        await queryRunner.query(`CREATE TABLE "card_terms" ("bankAccountId" uuid NOT NULL, "userId" uuid NOT NULL, "productName" character varying, "network" character varying, "creditLine" numeric(12,2), "cashCreditLine" numeric(12,2), "rates" text NOT NULL, "fees" text NOT NULL, "rewards" text, "choiceCategory" text, "benefits" text NOT NULL, "gracePeriodDays" integer, "termsAsOf" date, "sourceDocumentIds" text NOT NULL, "manualFields" text NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_bc6b5ab18a1972d6041dc6092d0" PRIMARY KEY ("bankAccountId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_cfa5703a159c6af37047ca2cb7" ON "card_terms" ("userId") `);
        await queryRunner.query(`CREATE TABLE "ai_usage_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "kind" character varying NOT NULL, "units" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_6c8045e563128d5468acd8e2900" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_cf9cdb739c29ddd7aa9457c66d" ON "ai_usage_events" ("userId", "createdAt") `);
        await queryRunner.query(`ALTER TABLE "card_profiles" ADD "creditScore" integer`);
        await queryRunner.query(`ALTER TABLE "card_profiles" ADD "creditScoreSource" character varying`);
        await queryRunner.query(`ALTER TABLE "card_profiles" ADD "creditScoreAsOf" date`);
        await queryRunner.query(`ALTER TABLE "card_documents" ADD CONSTRAINT "FK_48a2c1b7879f982fe6c1b1459f5" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "card_documents" ADD CONSTRAINT "FK_b3bb55ab4c504955224146aef92" FOREIGN KEY ("bankAccountId") REFERENCES "bank_accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "card_document_blobs" ADD CONSTRAINT "FK_c8a6ec272dcac57a6e9420fea04" FOREIGN KEY ("documentId") REFERENCES "card_documents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "card_terms" ADD CONSTRAINT "FK_bc6b5ab18a1972d6041dc6092d0" FOREIGN KEY ("bankAccountId") REFERENCES "bank_accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "card_terms" ADD CONSTRAINT "FK_cfa5703a159c6af37047ca2cb7f" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "ai_usage_events" ADD CONSTRAINT "FK_fa4f3845987b5db50f3ef152e2c" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "ai_usage_events" DROP CONSTRAINT "FK_fa4f3845987b5db50f3ef152e2c"`);
        await queryRunner.query(`ALTER TABLE "card_terms" DROP CONSTRAINT "FK_cfa5703a159c6af37047ca2cb7f"`);
        await queryRunner.query(`ALTER TABLE "card_terms" DROP CONSTRAINT "FK_bc6b5ab18a1972d6041dc6092d0"`);
        await queryRunner.query(`ALTER TABLE "card_document_blobs" DROP CONSTRAINT "FK_c8a6ec272dcac57a6e9420fea04"`);
        await queryRunner.query(`ALTER TABLE "card_documents" DROP CONSTRAINT "FK_b3bb55ab4c504955224146aef92"`);
        await queryRunner.query(`ALTER TABLE "card_documents" DROP CONSTRAINT "FK_48a2c1b7879f982fe6c1b1459f5"`);
        await queryRunner.query(`ALTER TABLE "card_profiles" DROP COLUMN "creditScoreAsOf"`);
        await queryRunner.query(`ALTER TABLE "card_profiles" DROP COLUMN "creditScoreSource"`);
        await queryRunner.query(`ALTER TABLE "card_profiles" DROP COLUMN "creditScore"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_cf9cdb739c29ddd7aa9457c66d"`);
        await queryRunner.query(`DROP TABLE "ai_usage_events"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_cfa5703a159c6af37047ca2cb7"`);
        await queryRunner.query(`DROP TABLE "card_terms"`);
        await queryRunner.query(`DROP TABLE "card_document_blobs"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f497eb286cb167619ce8a9356c"`);
        await queryRunner.query(`DROP TABLE "card_documents"`);
    }

}
