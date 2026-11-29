export interface ProfitSharingLedgerEntry {
  type: 'income' | 'expense';
  date: string;
  amount: number;
  paymentMode?: string;
  status?: string;
  expenseId?: string;
}
export interface MonthlyProfitSharing {
  month: string;
  operatingResult: number;
  myShare: number;
  partnerShare: number;
  companyShare: number;
  cashExpenses: number;
  cashBalance: number;
}
export interface ProfitSharingSummary {
  months: MonthlyProfitSharing[];
  operatingResultAccumulated: number;
  myAccumulated: number;
  partnerAccumulated: number;
  companyAccumulated: number;
  cashExpensesAccumulated: number;
  cashBalance: number;
}
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100);
const money = (valueInCents: number) => valueInCents / 100;

/** Divide o resultado mensal e desconta gastos do caixa uma única vez. */
export function calculateProfitSharing(
  ledger: ProfitSharingLedgerEntry[],
  provisionUseExpenseIds: string[] = [],
): ProfitSharingSummary {
  const provisionIds = new Set(provisionUseExpenseIds);
  const grouped = new Map<string, { income: number; partnerFundedExpenses: number; cashExpenses: number }>();
  for (const entry of ledger) {
    if (entry.status === 'cancelled') continue;
    const month = String(entry.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const totals = grouped.get(month) || { income: 0, partnerFundedExpenses: 0, cashExpenses: 0 };
    const amount = Number(entry.amount || 0);
    if (!Number.isFinite(amount)) continue;
    if (entry.type === 'income') totals.income += amount;
    else if (entry.type === 'expense') {
      if (entry.paymentMode === 'Saldo em caixa') totals.cashExpenses += amount;
      else if (!entry.expenseId || !provisionIds.has(entry.expenseId)) totals.partnerFundedExpenses += amount;
    }
    grouped.set(month, totals);
  }
  let myAccumulatedCents = 0, partnerAccumulatedCents = 0, companyAccumulatedCents = 0;
  let cashExpensesAccumulatedCents = 0, cashBalanceCents = 0;
  const months: MonthlyProfitSharing[] = Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, totals]) => {
    const resultCents = cents(totals.income - totals.partnerFundedExpenses);
    // Centavos indivisíveis ficam com a empresa para que a soma seja exata.
    const ownerShareCents = Math.trunc(resultCents / 3);
    const companyShareCents = resultCents - ownerShareCents * 2;
    const cashExpensesCents = cents(totals.cashExpenses);
    myAccumulatedCents += ownerShareCents;
    partnerAccumulatedCents += ownerShareCents;
    companyAccumulatedCents += companyShareCents;
    cashExpensesAccumulatedCents += cashExpensesCents;
    cashBalanceCents += companyShareCents - cashExpensesCents;
    return {
      month,
      operatingResult: money(resultCents),
      myShare: money(ownerShareCents),
      partnerShare: money(ownerShareCents),
      companyShare: money(companyShareCents),
      cashExpenses: money(cashExpensesCents),
      cashBalance: money(cashBalanceCents),
    };
  });
  return {
    months,
    operatingResultAccumulated: money(months.reduce((sum, row) => sum + cents(row.operatingResult), 0)),
    myAccumulated: money(myAccumulatedCents),
    partnerAccumulated: money(partnerAccumulatedCents),
    companyAccumulated: money(companyAccumulatedCents),
    cashExpensesAccumulated: money(cashExpensesAccumulatedCents),
    cashBalance: money(cashBalanceCents),
  };
}
