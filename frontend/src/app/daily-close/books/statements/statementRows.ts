import { accountName } from "../accounts";

type Aging = { current: number; undated: number; days1: number; days31: number; days61: number; days91: number; overdue: number; credit: number; net: number };
export type Statement = {
  name: string; combined: boolean; canCombine: boolean; from: string; through: string;
  branches: { name: string; automaticBooksFrom: string | null }[];
  income: { sales: number; cost: number; gross: number; expenses: number; other: number; profit: number };
  cash: { opening: number; receipts: number; payments: number; operating: number; investing: number; unclassified?: number; financing: number; change: number; closing: number };
  aging: { today: string; customer: Aging; supplier: Aging };
  differences: { receivables: number; payables: number } | null;
  assets: number; liabilities: number; equity: number; profit: number; debitTotal: number; creditTotal: number;
  accounts: { code: string; type: string; debitBalance: number; creditBalance: number }[];
};
export type Line = [string, number, number?];
export type Section = { title: string; note?: string; rows: Line[]; columns?: [string, string] };

export function statementRows(data: Statement, sw: boolean): Section[] {
  const { income, cash, aging, differences } = data;
  const label = (code: string) => accountName(code, sw);
  const agingRow = (title: string, key: keyof Aging): Line => [title, aging.customer[key], aging.supplier[key]];
  const sections: Section[] = [
    { title: sw ? "Faida na hasara" : "Profit and loss", rows: [
      [sw ? "Mauzo halisi" : "Net sales", income.sales],
      [label("COST_OF_SALES"), income.cost],
      [sw ? "Faida ghafi" : "Gross profit", income.gross],
      [label("OTHER_INCOME"), income.other],
      [label("EXPENSES"), income.expenses],
      [sw ? "Faida halisi" : "Net profit", income.profit],
    ] },
    { title: sw ? "Mtiririko wa fedha" : "Cash flow",
      note: sw ? "Inajumuisha taslimu, benki na pesa za simu. Uhamisho kati yake hauhesabiwi." :
        "Includes cash, bank and mobile money. Transfers between these accounts are excluded.",
      rows: [
        [sw ? "Salio la mwanzo" : "Opening funds", cash.opening],
        [sw ? "Fedha zilizoingia" : "Money in", cash.receipts],
        [sw ? "Fedha zilizotoka" : "Money out", cash.payments],
        [sw ? "Shughuli za biashara" : "Net operating cash", cash.operating],
        [sw ? "Uwekezaji" : "Net investing cash", cash.investing],
        [sw ? "Ufadhili" : "Net financing cash", cash.financing],
        [sw ? "Mtiririko ambao haujapangwa" : "Unclassified cash flow", cash.unclassified || 0],
        [sw ? "Mabadiliko ya fedha" : "Net change", cash.change],
        [sw ? "Salio la mwisho" : "Closing funds", cash.closing],
      ] },
    { title: (sw ? "Hali ya kifedha" : "Balance sheet") + " · " + data.through,
      rows: [[label("ASSET"), data.assets], [label("LIABILITY"), data.liabilities],
        [sw ? "Faida iliyojumlishwa" : "Cumulative profit included in equity", data.profit], [label("EQUITY"), data.equity]] },
    { title: (sw ? "Mizania" : "Trial balance") + " · " + data.through,
      columns: sw ? ["Debiti", "Krediti"] : ["Debit", "Credit"],
      rows: [...data.accounts.filter(a => a.debitBalance || a.creditBalance).map((a): Line =>
        [label(a.code), a.debitBalance, a.creditBalance]), [sw ? "Jumla" : "Total", data.debitTotal, data.creditTotal]] },
    { title: (sw ? "Umri wa madeni leo" : "Current aging") + " · " + aging.today,
      note: sw ? "Salio la sasa kwa siku zilizopita baada ya tarehe ya malipo. Halibadiliki ukichagua kipindi kingine." :
        "Live balances by days past due. These use today’s records even when viewing a past period.",
      columns: sw ? ["Wateja", "Wasambazaji"] : ["Customers", "Suppliers"],
      rows: [
        agingRow(sw ? "Bado au leo" : "Due today or later", "current"),
        agingRow(sw ? "Bila tarehe" : "No due date", "undated"),
        agingRow(sw ? "Siku 1–30" : "1–30 days", "days1"),
        agingRow(sw ? "Siku 31–60" : "31–60 days", "days31"),
        agingRow(sw ? "Siku 61–90" : "61–90 days", "days61"),
        agingRow(sw ? "Zaidi ya siku 90" : "Over 90 days", "days91"),
        agingRow(sw ? "Jumla iliyochelewa" : "Total overdue", "overdue"),
        agingRow(sw ? "Salio la kurejesha" : "Credits", "credit"),
        agingRow(sw ? "Salio halisi" : "Net outstanding", "net"),
      ] },
  ];
  if (differences) sections.push({ title: sw ? "Tofauti za leja" : "Ledger differences",
    note: sw ? "Salio la leja pungufu ya rekodi za sasa. Hakiki salio la mwanzo, miamala na marekebisho kabla ya kubadili rekodi."
      : "Journal balance minus current outstanding records. Review opening balances and transactions before making adjustments.",
    rows: [[label("RECEIVABLES"), differences.receivables], [label("PAYABLES"), differences.payables]] });
  return sections;
}

export function coverage(data: Statement, sw: boolean): string[] {
  const branches = data.branches.map(branch => branch.name + " · " + (branch.automaticBooksFrom
    ? (sw ? "Otomatiki tangu " : "Automatic since ") + new Date(branch.automaticBooksFrom).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })
    : (sw ? "Rekodi za mkono pekee" : "Manual entries only")));
  if (data.combined) branches.push(sw ? "Jumla haiondoi miamala baina ya matawi." : "Combined totals include transactions between branches.");
  return branches;
}
