import Decimal from "decimal.js";
import { cn } from "@/lib/utils";
import { formatSignedMoneyUi } from "@/lib/format-ui";
import { Badge } from "./ui/badge";

export function PnlText({
  value,
  currency,
  percent,
  className,
}: {
  value: string | number;
  currency: "INR" | "USD";
  percent?: string | number;
  className?: string;
}) {
  const dec = new Decimal(value || 0);
  const isPos = dec.gt(0);
  const isNeg = dec.lt(0);

  return (
    <span
      className={cn(
        "font-mono tabular-nums font-medium",
        isPos && "text-profit",
        isNeg && "text-loss",
        !isPos && !isNeg && "text-muted-foreground",
        className
      )}
    >
      {formatSignedMoneyUi(dec.toString(), currency)}
      {percent !== undefined && (
        <span className="ml-1 text-[11px] opacity-85">
          ({new Decimal(percent || 0).gt(0) ? "+" : ""}
          {new Decimal(percent || 0).toFixed(2)}%)
        </span>
      )}
    </span>
  );
}

export function CurrencyBadge({ currency }: { currency: "INR" | "USD" }) {
  return (
    <Badge variant={currency === "INR" ? "inr" : "usd"} className="font-mono text-[10px]">
      {currency === "INR" ? "INR ₹" : "USD $"}
    </Badge>
  );
}
