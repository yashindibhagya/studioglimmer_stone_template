-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'PROCESSING', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "StoneStatus" AS ENUM ('ACTIVE', 'DELETED');

-- CreateEnum
CREATE TYPE "InventoryTransactionType" AS ENUM ('PURCHASE', 'PRODUCTION', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "project_name" TEXT NOT NULL,
    "original_image_url" TEXT,
    "processed_image_url" TEXT,
    "thumbnail_url" TEXT,
    "canvas_width_mm" DOUBLE PRECISION NOT NULL,
    "canvas_height_mm" DOUBLE PRECISION NOT NULL,
    "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
    "config" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stone_sizes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "size_name" TEXT NOT NULL,
    "diameter_mm" DOUBLE PRECISION NOT NULL,
    "clearance_mm" DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_custom" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stone_sizes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stone_colors" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "color_name" TEXT NOT NULL,
    "hex_code" TEXT NOT NULL,
    "label" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stone_colors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_stones" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "x_mm" DOUBLE PRECISION NOT NULL,
    "y_mm" DOUBLE PRECISION NOT NULL,
    "diameter_mm" DOUBLE PRECISION NOT NULL,
    "stone_size_id" TEXT NOT NULL,
    "stone_color_id" TEXT NOT NULL,
    "rotation" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "StoneStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "design_stones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "stone_size_id" TEXT NOT NULL,
    "stone_color_id" TEXT NOT NULL,
    "available_quantity" INTEGER NOT NULL DEFAULT 0,
    "unit_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pack_quantity" INTEGER NOT NULL DEFAULT 1,
    "supplier" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_transactions" (
    "id" TEXT NOT NULL,
    "inventory_id" TEXT NOT NULL,
    "transaction_type" "InventoryTransactionType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_exports" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "export_type" TEXT NOT NULL,
    "file_url" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_exports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "projects_user_id_updated_at_idx" ON "projects"("user_id", "updated_at");

-- CreateIndex
CREATE INDEX "projects_user_id_status_idx" ON "projects"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stone_sizes_user_id_size_name_key" ON "stone_sizes"("user_id", "size_name");

-- CreateIndex
CREATE UNIQUE INDEX "stone_colors_user_id_color_name_key" ON "stone_colors"("user_id", "color_name");

-- CreateIndex
CREATE INDEX "design_stones_project_id_status_idx" ON "design_stones"("project_id", "status");

-- CreateIndex
CREATE INDEX "design_stones_stone_size_id_idx" ON "design_stones"("stone_size_id");

-- CreateIndex
CREATE INDEX "design_stones_stone_color_id_idx" ON "design_stones"("stone_color_id");

-- CreateIndex
CREATE UNIQUE INDEX "design_stones_project_id_seq_key" ON "design_stones"("project_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_user_id_stone_size_id_stone_color_id_key" ON "inventory"("user_id", "stone_size_id", "stone_color_id");

-- CreateIndex
CREATE INDEX "inventory_transactions_inventory_id_created_at_idx" ON "inventory_transactions"("inventory_id", "created_at");

-- CreateIndex
CREATE INDEX "project_exports_project_id_created_at_idx" ON "project_exports"("project_id", "created_at");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stone_sizes" ADD CONSTRAINT "stone_sizes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stone_colors" ADD CONSTRAINT "stone_colors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_stones" ADD CONSTRAINT "design_stones_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_stones" ADD CONSTRAINT "design_stones_stone_size_id_fkey" FOREIGN KEY ("stone_size_id") REFERENCES "stone_sizes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_stones" ADD CONSTRAINT "design_stones_stone_color_id_fkey" FOREIGN KEY ("stone_color_id") REFERENCES "stone_colors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_stone_size_id_fkey" FOREIGN KEY ("stone_size_id") REFERENCES "stone_sizes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_stone_color_id_fkey" FOREIGN KEY ("stone_color_id") REFERENCES "stone_colors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_inventory_id_fkey" FOREIGN KEY ("inventory_id") REFERENCES "inventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_exports" ADD CONSTRAINT "project_exports_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
