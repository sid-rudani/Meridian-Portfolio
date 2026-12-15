import Decimal from "decimal.js";

export function formatMoneyUi(value: string | number, currency: "INR" | "USD"): string {
  const dec = new Decimal(value || 0);
  const isNeg = dec.isNegative();
  const absStr = dec.abs().toFixed(2, Decimal.ROUND_HALF_UP);
  const [intPart, decPart] = absStr.split(".");

  if (currency === "INR") {
    const lastThree = intPart.slice(-3);
    const otherNumbers = intPart.slice(0, -3);
    const formattedInt =
      otherNumbers !== ""
        ? otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + lastThree
        : lastThree;
    return `${isNeg ? "-" : ""}₹${formattedInt}.${decPart}`;
  }

  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${isNeg ? "-" : ""}$${formattedInt}.${decPart}`;
}

export function formatSignedMoneyUi(value: string | number, currency: "INR" | "USD"): string {
  const dec = new Decimal(value || 0);
  const formatted = formatMoneyUi(dec.toString(), currency);
  if (dec.gt(0)) return `+${formatted}`;
  return formatted;
}

export function formatDateTimeUi(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const dt = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatRoleLabel(role: string): string {
  switch (role) {
    case "SUPER_ADMIN":
      return "Super Admin";
    case "GLOBAL_EDITOR":
      return "Global Editor";
    case "LOCAL_EDITOR":
      return "Local Editor";
    case "VIEWER":
      return "Viewer";
    default:
      return role;
  }
}
