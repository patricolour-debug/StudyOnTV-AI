-- CreateEnum
CREATE TYPE "device_type" AS ENUM ('tv', 'mobile', 'tablet', 'unknown');

-- CreateEnum
CREATE TYPE "device_status" AS ENUM ('pending_pairing', 'active', 'revoked');

-- CreateEnum
CREATE TYPE "device_pairing_status" AS ENUM ('pending', 'confirmed', 'exchanged', 'expired', 'cancelled');

-- CreateEnum
CREATE TYPE "device_credential_status" AS ENUM ('active', 'rotated', 'revoked');

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "family_id" UUID,
    "display_name" VARCHAR(100) NOT NULL,
    "device_type" "device_type" NOT NULL DEFAULT 'unknown',
    "platform" VARCHAR(20) NOT NULL DEFAULT 'android',
    "model" VARCHAR(100),
    "app_version" VARCHAR(50) NOT NULL,
    "public_key" JSONB NOT NULL,
    "status" "device_status" NOT NULL DEFAULT 'pending_pairing',
    "last_seen_at" TIMESTAMPTZ(3),
    "paired_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_pairings" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "pairing_code_hash" VARCHAR(64) NOT NULL,
    "challenge" VARCHAR(128) NOT NULL,
    "status" "device_pairing_status" NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "confirmed_family_id" UUID,
    "confirmed_by_user_id" UUID,
    "confirmed_at" TIMESTAMPTZ(3),
    "exchanged_at" TIMESTAMPTZ(3),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_pairings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_credentials" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "status" "device_credential_status" NOT NULL DEFAULT 'active',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "replaced_by_credential_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "devices_family_id_status_idx" ON "devices"("family_id", "status");

-- CreateIndex
CREATE INDEX "devices_status_last_seen_at_idx" ON "devices"("status", "last_seen_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_pairings_pairing_code_hash_key" ON "device_pairings"("pairing_code_hash");

-- CreateIndex
CREATE INDEX "device_pairings_device_id_idx" ON "device_pairings"("device_id");

-- CreateIndex
CREATE INDEX "device_pairings_status_expires_at_idx" ON "device_pairings"("status", "expires_at");

-- CreateIndex
CREATE INDEX "device_pairings_confirmed_family_id_idx" ON "device_pairings"("confirmed_family_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_credentials_token_hash_key" ON "device_credentials"("token_hash");

-- CreateIndex
CREATE INDEX "device_credentials_device_id_idx" ON "device_credentials"("device_id");

-- CreateIndex
CREATE INDEX "device_credentials_device_id_status_idx" ON "device_credentials"("device_id", "status");

-- CreateIndex
CREATE INDEX "device_credentials_expires_at_idx" ON "device_credentials"("expires_at");

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "families"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_pairings" ADD CONSTRAINT "device_pairings_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_pairings" ADD CONSTRAINT "device_pairings_confirmed_family_id_fkey" FOREIGN KEY ("confirmed_family_id") REFERENCES "families"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_pairings" ADD CONSTRAINT "device_pairings_confirmed_by_user_id_fkey" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_credentials" ADD CONSTRAINT "device_credentials_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_credentials" ADD CONSTRAINT "device_credentials_replaced_by_credential_id_fkey" FOREIGN KEY ("replaced_by_credential_id") REFERENCES "device_credentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
