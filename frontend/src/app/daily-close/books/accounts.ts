export const names: Record<string, [string, string]> = {
  CASH: ["Cash", "Taslimu"], BANK: ["Bank", "Benki"], MOBILE: ["Mobile money", "Pesa za simu"],
  RECEIVABLES: ["Receivables", "Madeni ya wateja"], INVENTORY: ["Inventory", "Bidhaa"],
  EQUIPMENT: ["Equipment", "Vifaa"], PAYABLES: ["Supplier payables", "Madeni ya wasambazaji"],
  SUSPENSE_IN: ["Unidentified receipts", "Mapato yasiyotambuliwa"],
  SUSPENSE_OUT: ["Unidentified payments", "Malipo yasiyotambuliwa"],
  DEPOSITS: ["Customer deposits", "Malipo ya awali ya wateja"],
  LOANS: ["Loans", "Mikopo"], TAX_DUE: ["Tax payable", "Kodi inayodaiwa"], CAPITAL: ["Owner capital", "Mtaji"],
  DRAWINGS: ["Owner drawings", "Fedha alizochukua mmiliki"], RETAINED: ["Retained earnings", "Faida iliyobaki"],
  SALES: ["Sales", "Mauzo"], OTHER_INCOME: ["Other income", "Mapato mengine"],
  COST_OF_SALES: ["Cost of sales", "Gharama za mauzo"], EXPENSES: ["Expenses", "Matumizi"],
  ASSET: ["Assets", "Mali"], LIABILITY: ["Liabilities", "Madeni"], EQUITY: ["Equity", "Mtaji halisi"],
};

export function accountName(code: string, sw: boolean) {
  return names[code]?.[sw ? 1 : 0] || code;
}
