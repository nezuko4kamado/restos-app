export function shouldConsumeScan(options: {
  ocrSucceeded: boolean;
  invoiceTotal?: number | null;
  invoiceSaved: boolean;
}): boolean {
  if (!options.ocrSucceeded) return false;
  if (!options.invoiceSaved) return false;
  const total = Number(options.invoiceTotal ?? 0);
  return Number.isFinite(total) && total > 0;
}
