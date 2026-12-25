import { z } from "zod";
import { Currency, ExchangeCode, Market, RoleCode, TransactionType } from "@prisma/client";

export const positiveDecimalString = (fieldName: string, maxDecimals = 4) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => /^\d+(\.\d+)?$/.test(v), `${fieldName} must be a positive number`)
    .refine((v) => {
      const parts = v.split(".");
      return !parts[1] || parts[1].length <= maxDecimals;
    }, `${fieldName} supports at most ${maxDecimals} decimal places`)
    .refine((v) => Number(v) > 0, `${fieldName} must be greater than zero`);

export const nonNegativeDecimalString = (fieldName: string, maxDecimals = 4) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => /^\d+(\.\d+)?$/.test(v), `${fieldName} must be a non-negative number`)
    .refine((v) => {
      const parts = v.split(".");
      return !parts[1] || parts[1].length <= maxDecimals;
    }, `${fieldName} supports at most ${maxDecimals} decimal places`);

export const signedDecimalString = (fieldName: string, maxDecimals = 4) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => /^-?\d+(\.\d+)?$/.test(v), `${fieldName} must be a valid number`)
    .refine((v) => {
      const parts = v.split(".");
      return !parts[1] || parts[1].length <= maxDecimals;
    }, `${fieldName} supports at most ${maxDecimals} decimal places`)
    .refine((v) => Number(v) !== 0, `${fieldName} cannot be zero`);

export const loginSchema = z.object({
  username: z.string().trim().min(2).max(64),
  password: z.string().min(6).max(128),
});

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[a-zA-Z0-9_.-]+$/, "Username may only contain letters, numbers, _, ., -"),
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().optional().or(z.literal("")),
  password: z.string().min(8).max(128),
  role: z.nativeEnum(RoleCode),
  notes: z.string().trim().max(500).optional(),
});

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().nullable().optional().or(z.literal("")),
  notes: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  role: z.nativeEnum(RoleCode).optional(),
  newPassword: z.string().min(8).max(128).optional(),
  permissionOverrides: z
    .array(
      z.object({
        permissionCode: z.string().min(1),
        granted: z.boolean().nullable(), // null removes override
      })
    )
    .optional(),
});

export const changeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

export const depositSchema = z.object({
  userId: z.string().min(1).optional(),
  currency: z.nativeEnum(Currency),
  amount: positiveDecimalString("Amount", 4),
  depositDate: z.string().min(1),
  referenceNumber: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().max(128).optional(),
});

export const withdrawalRequestSchema = z.object({
  currency: z.nativeEnum(Currency),
  amount: positiveDecimalString("Amount", 4),
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: z.string().trim().max(128).optional(),
});

export const reviewWithdrawalSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNotes: z.string().trim().max(500).optional(),
});

export const balanceAdjustmentSchema = z.object({
  userId: z.string().min(1),
  currency: z.nativeEnum(Currency),
  amount: signedDecimalString("Adjustment amount", 4),
  reason: z.string().trim().min(5).max(500),
  idempotencyKey: z.string().trim().max(128).optional(),
});

const baseStockTransactionSchema = z.object({
  userId: z.string().min(1),
  type: z.nativeEnum(TransactionType),
  market: z.nativeEnum(Market),
  exchangeCode: z.nativeEnum(ExchangeCode),
  symbol: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .transform((s) => s.toUpperCase()),
  stockName: z.string().trim().min(1).max(120).optional(),
  quantity: positiveDecimalString("Quantity", 6),
  pricePerShare: positiveDecimalString("Price per share", 6),
  charges: nonNegativeDecimalString("Charges", 4).default("0"),
  transactionDate: z.string().min(1),
  targetPrice: positiveDecimalString("Target price", 6).optional(),
  stopLossPrice: positiveDecimalString("Stop loss price", 6).optional(),
  notes: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().max(128).optional(),
});

function validateBuyRequiredFields(
  val: {
    type: TransactionType;
    targetPrice?: string;
    stopLossPrice?: string;
    notes?: string;
  },
  ctx: z.RefinementCtx
) {
  if (val.type === TransactionType.BUY) {
    if (!val.targetPrice) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetPrice"],
        message: "Target price is required for BUY transactions",
      });
    }
    if (!val.stopLossPrice) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stopLossPrice"],
        message: "Stop loss price is required for BUY transactions",
      });
    }
    if (!val.notes || val.notes.trim().length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["notes"],
        message: "Buy comment / reason (at least 3 characters) is required for BUY transactions",
      });
    }
  }
}

export const stockTransactionSchema = baseStockTransactionSchema.superRefine(validateBuyRequiredFields);

export const watchlistAddSchema = z.object({
  market: z.nativeEnum(Market),
  exchangeCode: z.nativeEnum(ExchangeCode),
  symbol: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .transform((s) => s.toUpperCase()),
  stockName: z.string().trim().min(1).max(120).optional(),
  targetPrice: positiveDecimalString("Target price", 6),
  stopLossPrice: positiveDecimalString("Stop loss price", 6),
  comment: z.string().trim().min(3, "Reason / comment to watch or buy is required").max(500),
});

export const positionCommentSchema = z.object({
  comment: z.string().trim().min(2, "Comment cannot be empty").max(500),
  suggestedTarget: positiveDecimalString("Suggested target", 6).optional(),
  suggestedStopLoss: positiveDecimalString("Suggested stop loss", 6).optional(),
});

export const updatePositionTargetsSchema = z.object({
  targetPrice: positiveDecimalString("Target price", 6),
  stopLossPrice: positiveDecimalString("Stop loss price", 6),
  reason: z.string().trim().min(2).max(500).optional(),
});

export const transactionCorrectionSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  replacement: baseStockTransactionSchema
    .omit({ userId: true, idempotencyKey: true })
    .superRefine(validateBuyRequiredFields)
    .optional(),
});

export const fxRateUpdateSchema = z.object({
  rate: positiveDecimalString("USD/INR FX rate", 6),
  notes: z.string().trim().max(300).optional(),
});

export const platformSettingSchema = z.object({
  key: z.string().trim().min(1).max(100),
  value: z.string().trim().max(500),
  description: z.string().trim().max(300).optional(),
});

export const bulkHistoricalRowSchema = z
  .object({
    userId: z.string().min(1),
    market: z.nativeEnum(Market),
    exchangeCode: z.nativeEnum(ExchangeCode),
    symbol: z
      .string()
      .trim()
      .min(1)
      .max(20)
      .transform((s) => s.toUpperCase()),
    stockName: z.string().trim().max(120).optional(),
    quantity: positiveDecimalString("Quantity", 6),
    buyPrice: positiveDecimalString("Buy price", 6),
    buyCharges: nonNegativeDecimalString("Buy charges", 4).default("0"),
    buyDate: z.string().min(1),
    sellPrice: positiveDecimalString("Sell price", 6),
    sellCharges: nonNegativeDecimalString("Sell charges", 4).default("0"),
    sellDate: z.string().min(1),
    targetPrice: positiveDecimalString("Target price", 6),
    stopLossPrice: positiveDecimalString("Stop loss price", 6),
    notes: z.string().trim().min(3, "Reason / comment is required (min 3 chars)").max(500),
  })
  .superRefine((row, ctx) => {
    const bDate = new Date(row.buyDate);
    const sDate = new Date(row.sellDate);
    if (Number.isNaN(bDate.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["buyDate"], message: "Invalid buy date" });
    }
    if (Number.isNaN(sDate.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["sellDate"], message: "Invalid sell date" });
    }
    if (!Number.isNaN(bDate.getTime()) && !Number.isNaN(sDate.getTime()) && sDate < bDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sellDate"],
        message: "Sell date cannot be earlier than buy date",
      });
    }
  });

export const bulkHistoricalTradesSchema = z.object({
  settlementMode: z.enum(["WALLET_CASH", "ARCHIVE_NO_CASH"]).default("ARCHIVE_NO_CASH"),
  rows: z.array(bulkHistoricalRowSchema).min(1, "At least 1 row is required").max(100),
});

export const manualQuotesSchema = z.object({
  entries: z
    .array(
      z.object({
        stockId: z.string().min(1),
        price: positiveDecimalString("LTP price", 6),
      })
    )
    .min(1, "Enter at least one stock price")
    .max(200),
});
