-- AlterTable
ALTER TABLE "Holding" ADD COLUMN     "rationale" TEXT,
ADD COLUMN     "stopLossPrice" DECIMAL(18,6),
ADD COLUMN     "targetPrice" DECIMAL(18,6);

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "stopLossPrice" DECIMAL(18,6),
ADD COLUMN     "targetPrice" DECIMAL(18,6);

-- CreateTable
CREATE TABLE "WatchlistItem" (
    "id" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "addedById" TEXT NOT NULL,
    "targetPrice" DECIMAL(18,6) NOT NULL,
    "stopLossPrice" DECIMAL(18,6) NOT NULL,
    "comment" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WatchlistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionComment" (
    "id" TEXT NOT NULL,
    "holdingId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "suggestedTarget" DECIMAL(18,6),
    "suggestedStopLoss" DECIMAL(18,6),
    "appliedAt" TIMESTAMP(3),
    "appliedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PositionComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WatchlistItem_stockId_key" ON "WatchlistItem"("stockId");

-- CreateIndex
CREATE INDEX "WatchlistItem_createdAt_idx" ON "WatchlistItem"("createdAt");

-- CreateIndex
CREATE INDEX "PositionComment_holdingId_createdAt_idx" ON "PositionComment"("holdingId", "createdAt");

-- AddForeignKey
ALTER TABLE "WatchlistItem" ADD CONSTRAINT "WatchlistItem_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchlistItem" ADD CONSTRAINT "WatchlistItem_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionComment" ADD CONSTRAINT "PositionComment_holdingId_fkey" FOREIGN KEY ("holdingId") REFERENCES "Holding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionComment" ADD CONSTRAINT "PositionComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionComment" ADD CONSTRAINT "PositionComment_appliedById_fkey" FOREIGN KEY ("appliedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity constraints for WatchlistItem, Holding, Transaction, and PositionComment
ALTER TABLE "WatchlistItem" ADD CONSTRAINT "watchlist_target_positive" CHECK ("targetPrice" > 0);
ALTER TABLE "WatchlistItem" ADD CONSTRAINT "watchlist_sl_positive" CHECK ("stopLossPrice" > 0);
ALTER TABLE "Holding" ADD CONSTRAINT "holding_target_positive" CHECK ("targetPrice" IS NULL OR "targetPrice" > 0);
ALTER TABLE "Holding" ADD CONSTRAINT "holding_sl_positive" CHECK ("stopLossPrice" IS NULL OR "stopLossPrice" > 0);
ALTER TABLE "Transaction" ADD CONSTRAINT "transaction_target_positive" CHECK ("targetPrice" IS NULL OR "targetPrice" > 0);
ALTER TABLE "Transaction" ADD CONSTRAINT "transaction_sl_positive" CHECK ("stopLossPrice" IS NULL OR "stopLossPrice" > 0);
ALTER TABLE "PositionComment" ADD CONSTRAINT "comment_target_positive" CHECK ("suggestedTarget" IS NULL OR "suggestedTarget" > 0);
ALTER TABLE "PositionComment" ADD CONSTRAINT "comment_sl_positive" CHECK ("suggestedStopLoss" IS NULL OR "suggestedStopLoss" > 0);
