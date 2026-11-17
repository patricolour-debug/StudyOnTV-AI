-- CreateEnum
CREATE TYPE "child_grade" AS ENUM ('preschool', 'primary_1', 'primary_2', 'primary_3', 'primary_4', 'primary_5', 'primary_6', 'junior_1', 'junior_2', 'junior_3', 'senior_1', 'senior_2', 'senior_3', 'other');

-- CreateEnum
CREATE TYPE "child_status" AS ENUM ('active', 'inactive');

-- CreateTable
CREATE TABLE "children" (
    "id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "nickname" VARCHAR(50) NOT NULL,
    "grade" "child_grade" NOT NULL,
    "status" "child_status" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "children_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "children_family_id_status_idx" ON "children"("family_id", "status");

-- AddForeignKey
ALTER TABLE "children" ADD CONSTRAINT "children_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "families"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
