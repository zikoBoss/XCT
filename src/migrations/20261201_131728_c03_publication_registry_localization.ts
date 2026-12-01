import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    CREATE TYPE "public"."_locales" AS ENUM('en', 'ar');
    CREATE TYPE "public"."enum__home_v_published_locale" AS ENUM('en', 'ar');
    CREATE TYPE "public"."enum__hubs_v_published_locale" AS ENUM('en', 'ar');
    CREATE TYPE "public"."enum__news_v_published_locale" AS ENUM('en', 'ar');
    CREATE TYPE "public"."enum__projects_v_published_locale" AS ENUM('en', 'ar');
    CREATE TYPE "public"."enum_publication_registry_collection" AS ENUM('news', 'projects', 'hubs', 'home');
    CREATE TYPE "public"."enum_publication_registry_locale" AS ENUM('en', 'ar');

    ALTER INDEX "public"."_home_v_version_hero_version_hero_image_idx"
      RENAME TO "_home_v_legacy_version_hero_image_idx";
    ALTER INDEX "public"."_home_v_version_seo_version_seo_image_idx"
      RENAME TO "_home_v_legacy_version_seo_image_idx";
    ALTER INDEX "public"."_hubs_v_version_version_slug_idx"
      RENAME TO "_hubs_v_legacy_version_slug_idx";
    ALTER INDEX "public"."_news_v_version_version_slug_idx"
      RENAME TO "_news_v_legacy_version_slug_idx";
    ALTER INDEX "public"."_projects_v_version_version_slug_idx"
      RENAME TO "_projects_v_legacy_version_slug_idx";
    ALTER INDEX "public"."home_hero_hero_image_idx"
      RENAME TO "home_legacy_hero_image_idx";
    ALTER INDEX "public"."home_seo_seo_image_idx"
      RENAME TO "home_legacy_seo_image_idx";
    ALTER INDEX "public"."hubs_slug_idx"
      RENAME TO "hubs_legacy_slug_idx";
    ALTER INDEX "public"."news_slug_idx"
      RENAME TO "news_legacy_slug_idx";
    ALTER INDEX "public"."projects_slug_idx"
      RENAME TO "projects_legacy_slug_idx";

    ALTER TABLE "public"."_home_v"
      ADD COLUMN "snapshot" boolean,
      ADD COLUMN "published_locale" "public"."enum__home_v_published_locale";
    ALTER TABLE "public"."_hubs_v"
      ADD COLUMN "snapshot" boolean,
      ADD COLUMN "published_locale" "public"."enum__hubs_v_published_locale";
    ALTER TABLE "public"."_news_v"
      ADD COLUMN "snapshot" boolean,
      ADD COLUMN "published_locale" "public"."enum__news_v_published_locale";
    ALTER TABLE "public"."_projects_v"
      ADD COLUMN "snapshot" boolean,
      ADD COLUMN "published_locale" "public"."enum__projects_v_published_locale";

    CREATE TABLE "public"."_home_v_locales" (
      "version_hero_title" varchar,
      "version_hero_summary" varchar,
      "version_hero_image_id" integer,
      "version_seo_title" varchar,
      "version_seo_description" varchar,
      "version_seo_image_id" integer,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."_hubs_v_locales" (
      "version_title" varchar,
      "version_slug" varchar,
      "version_summary" varchar,
      "version_description" jsonb,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."_news_v_locales" (
      "version_title" varchar,
      "version_slug" varchar,
      "version_summary" varchar,
      "version_content" jsonb,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."_projects_v_locales" (
      "version_title" varchar,
      "version_slug" varchar,
      "version_summary" varchar,
      "version_description" jsonb,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."home_locales" (
      "hero_title" varchar,
      "hero_summary" varchar,
      "hero_image_id" integer,
      "seo_title" varchar,
      "seo_description" varchar,
      "seo_image_id" integer,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."hubs_locales" (
      "title" varchar,
      "slug" varchar,
      "summary" varchar,
      "description" jsonb,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."media_locales" (
      "alt" varchar NOT NULL,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."news_locales" (
      "title" varchar,
      "slug" varchar,
      "summary" varchar,
      "content" jsonb,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."projects_locales" (
      "title" varchar,
      "slug" varchar,
      "summary" varchar,
      "description" jsonb,
      "id" serial PRIMARY KEY NOT NULL,
      "_locale" "public"."_locales" NOT NULL,
      "_parent_id" integer NOT NULL
    );
    CREATE TABLE "public"."publication_registry" (
      "id" serial PRIMARY KEY NOT NULL,
      "collection" "public"."enum_publication_registry_collection" NOT NULL,
      "document_i_d" varchar NOT NULL,
      "locale" "public"."enum_publication_registry_locale" NOT NULL,
      "published_version_i_d" varchar,
      "published_at" timestamptz(3),
      "draft_version_i_d" varchar,
      "draft_updated_at" timestamptz(3),
      "updated_at" timestamptz(3) DEFAULT now() NOT NULL,
      "created_at" timestamptz(3) DEFAULT now() NOT NULL
    );

    ALTER TABLE "public"."payload_locked_documents_rels"
      ADD COLUMN "publication_registry_id" integer;
    ALTER TABLE "public"."media"
      ALTER COLUMN "alt" DROP NOT NULL;

    CREATE UNIQUE INDEX "_home_v_locales_locale_parent_id_unique"
      ON "public"."_home_v_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "_home_v_locales_parent_id_idx"
      ON "public"."_home_v_locales" USING btree ("_parent_id");
    CREATE INDEX "_home_v_version_hero_version_hero_image_idx"
      ON "public"."_home_v_locales" USING btree ("version_hero_image_id");
    CREATE INDEX "_home_v_version_seo_version_seo_image_idx"
      ON "public"."_home_v_locales" USING btree ("version_seo_image_id");
    CREATE UNIQUE INDEX "_hubs_v_locales_locale_parent_id_unique"
      ON "public"."_hubs_v_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "_hubs_v_locales_parent_id_idx"
      ON "public"."_hubs_v_locales" USING btree ("_parent_id");
    CREATE INDEX "_hubs_v_version_version_slug_idx"
      ON "public"."_hubs_v_locales" USING btree ("version_slug", "_locale");
    CREATE UNIQUE INDEX "_news_v_locales_locale_parent_id_unique"
      ON "public"."_news_v_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "_news_v_locales_parent_id_idx"
      ON "public"."_news_v_locales" USING btree ("_parent_id");
    CREATE INDEX "_news_v_version_version_slug_idx"
      ON "public"."_news_v_locales" USING btree ("version_slug", "_locale");
    CREATE UNIQUE INDEX "_projects_v_locales_locale_parent_id_unique"
      ON "public"."_projects_v_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "_projects_v_locales_parent_id_idx"
      ON "public"."_projects_v_locales" USING btree ("_parent_id");
    CREATE INDEX "_projects_v_version_version_slug_idx"
      ON "public"."_projects_v_locales" USING btree ("version_slug", "_locale");
    CREATE INDEX "home_hero_hero_image_idx"
      ON "public"."home_locales" USING btree ("hero_image_id");
    CREATE UNIQUE INDEX "home_locales_locale_parent_id_unique"
      ON "public"."home_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "home_locales_parent_id_idx"
      ON "public"."home_locales" USING btree ("_parent_id");
    CREATE INDEX "home_seo_seo_image_idx"
      ON "public"."home_locales" USING btree ("seo_image_id");
    CREATE UNIQUE INDEX "hubs_locales_locale_parent_id_unique"
      ON "public"."hubs_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "hubs_locales_parent_id_idx"
      ON "public"."hubs_locales" USING btree ("_parent_id");
    CREATE UNIQUE INDEX "hubs_slug_idx"
      ON "public"."hubs_locales" USING btree ("slug", "_locale");
    CREATE UNIQUE INDEX "media_locales_locale_parent_id_unique"
      ON "public"."media_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "media_locales_parent_id_idx"
      ON "public"."media_locales" USING btree ("_parent_id");
    CREATE UNIQUE INDEX "news_locales_locale_parent_id_unique"
      ON "public"."news_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "news_locales_parent_id_idx"
      ON "public"."news_locales" USING btree ("_parent_id");
    CREATE UNIQUE INDEX "news_slug_idx"
      ON "public"."news_locales" USING btree ("slug", "_locale");
    CREATE UNIQUE INDEX "projects_locales_locale_parent_id_unique"
      ON "public"."projects_locales" USING btree ("_locale", "_parent_id");
    CREATE INDEX "projects_locales_parent_id_idx"
      ON "public"."projects_locales" USING btree ("_parent_id");
    CREATE UNIQUE INDEX "projects_slug_idx"
      ON "public"."projects_locales" USING btree ("slug", "_locale");
    CREATE UNIQUE INDEX "collection_documentID_locale_idx"
      ON "public"."publication_registry" USING btree ("collection", "document_i_d", "locale");
    CREATE INDEX "publication_registry_created_at_idx"
      ON "public"."publication_registry" USING btree ("created_at");
    CREATE INDEX "publication_registry_updated_at_idx"
      ON "public"."publication_registry" USING btree ("updated_at");
    CREATE INDEX "payload_locked_documents_rels_publication_registry_id_idx"
      ON "public"."payload_locked_documents_rels" USING btree ("publication_registry_id");

    ALTER TABLE "public"."_home_v_locales"
      ADD CONSTRAINT "_home_v_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."_home_v"("id") ON DELETE CASCADE,
      ADD CONSTRAINT "_home_v_locales_version_hero_image_id_fk"
      FOREIGN KEY ("version_hero_image_id") REFERENCES "public"."media"("id") ON DELETE SET NULL,
      ADD CONSTRAINT "_home_v_locales_version_seo_image_id_fk"
      FOREIGN KEY ("version_seo_image_id") REFERENCES "public"."media"("id") ON DELETE SET NULL;
    ALTER TABLE "public"."_hubs_v_locales"
      ADD CONSTRAINT "_hubs_v_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."_hubs_v"("id") ON DELETE CASCADE;
    ALTER TABLE "public"."_news_v_locales"
      ADD CONSTRAINT "_news_v_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."_news_v"("id") ON DELETE CASCADE;
    ALTER TABLE "public"."_projects_v_locales"
      ADD CONSTRAINT "_projects_v_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."_projects_v"("id") ON DELETE CASCADE;
    ALTER TABLE "public"."home_locales"
      ADD CONSTRAINT "home_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."home"("id") ON DELETE CASCADE,
      ADD CONSTRAINT "home_locales_hero_image_id_fk"
      FOREIGN KEY ("hero_image_id") REFERENCES "public"."media"("id") ON DELETE SET NULL,
      ADD CONSTRAINT "home_locales_seo_image_id_fk"
      FOREIGN KEY ("seo_image_id") REFERENCES "public"."media"("id") ON DELETE SET NULL;
    ALTER TABLE "public"."hubs_locales"
      ADD CONSTRAINT "hubs_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."hubs"("id") ON DELETE CASCADE;
    ALTER TABLE "public"."media_locales"
      ADD CONSTRAINT "media_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."media"("id") ON DELETE CASCADE;
    ALTER TABLE "public"."news_locales"
      ADD CONSTRAINT "news_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."news"("id") ON DELETE CASCADE;
    ALTER TABLE "public"."projects_locales"
      ADD CONSTRAINT "projects_locales_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;
    ALTER TABLE "public"."payload_locked_documents_rels"
      ADD CONSTRAINT "payload_locked_documents_rels_publication_registry_fk"
      FOREIGN KEY ("publication_registry_id")
      REFERENCES "public"."publication_registry"("id") ON DELETE CASCADE;
  `)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error(
    'C0.3 localization data may have been written. Restore a verified database snapshot or roll forward; this migration is intentionally not reversible.',
  )
}
