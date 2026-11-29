export interface ProfitSharingLedgerEntry {
  type: 'income' | 'expense';
  date: string;
  amount: number;
  maintenanceReserve?: number;
  paymentMode?: string;
  status?: string;
}
export interface MonthlyProfitSharing {
  month: string;
  operatingResult: number;
  myShare: number;
  partnerShare: number;
  companyShare: number;
  companyExpenses: number;
  companyAccumulated: number;
  cashExpenses: number;
  cashBalance: number;
}
export interface ProfitSharingSummary {
  months: MonthlyProfitSharing[];
  operatingResultAccumulated: number;
  myAccumulated: number;
  partnerAccumulated: number;
  companyShareAccumulated: number;
  companyExpensesAccumulated: number;
  companyAccumulated: number;
  cashExpensesAccumulated: number;
  cashBalance: number;
}
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100);
const money = (valueInCents: number) => valueInCents / 100;

/**
 * Divide o lucro bruto em três partes. A reserva de manutenção é descontada
 * igualmente das duas partes dos sócios, sem reduzir o terço da empresa.
 */
export function calculateProfitSharing(ledger: ProfitSharingLedgerEntry[]): ProfitSharingSummary {
  const grouped = new Map<string, { income: number; maintenanceReserve: number; companyExpenses: number; cashExpenses: number }>();
  for (const entry of ledger) {
    if (entry.status === 'cancelled') continue;
    const month = String(entry.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const totals = grouped.get(month) || { income: 0, maintenanceReserve: 0, companyExpenses: 0, cashExpenses: 0 };
    const amount = Number(entry.amount || 0);
    if (!Number.isFinite(amount)) continue;
    if (entry.type === 'income') { totals.income += amount; totals.maintenanceReserve += Number(entry.maintenanceReserve || 0); }
    else if (entry.type === 'expense') {
      totals.companyExpenses += amount;
      if (entry.paymentMode === 'Saldo em caixa') totals.cashExpenses += amount;
    }
    grouped.set(month, totals);
  }
  let myAccumulatedCents = 0, partnerAccumulatedCents = 0, companyShareAccumulatedCents = 0;
  let companyExpensesAccumulatedCents = 0, companyAccumulatedCents = 0;
  let cashExpensesAccumulatedCents = 0, cashBalanceCents = 0;
  const months: MonthlyProfitSharing[] = Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, totals]) => {
    const grossResultCents = cents(totals.income);
    const reserveCents = cents(totals.maintenanceReserve);
    const grossParticipantShareCents = Math.trunc(grossResultCents / 3);
    const participantShareCents = grossParticipantShareCents - Math.trunc(reserveCents / 2);
    const companyShareCents = grossResultCents - grossParticipantShareCents * 2;
    const resultCents = grossResultCents - reserveCents;
    const companyExpensesCents = cents(totals.companyExpenses);
    const cashExpensesCents = cents(totals.cashExpenses);
    myAccumulatedCents += participantShareCents;
    partnerAccumulatedCents += participantShareCents;
    companyShareAccumulatedCents += companyShareCents;
    companyExpensesAccumulatedCents += companyExpensesCents;
    companyAccumulatedCents += companyShareCents - companyExpensesCents;
    cashExpensesAccumulatedCents += cashExpensesCents;
    cashBalanceCents += companyShareCents - cashExpensesCents;
    return {
      month,
      operatingResult: money(resultCents),
      myShare: money(participantShareCents),
      partnerShare: money(participantShareCents),
      companyShare: money(companyShareCents),
      companyExpenses: money(companyExpensesCents),
      companyAccumulated: money(companyAccumulatedCents),
      cashExpenses: money(cashExpensesCents),
      cashBalance: money(cashBalanceCents),
    };
  });
  return {
    months,
    operatingResultAccumulated: money(months.reduce((sum, row) => sum + cents(row.operatingResult), 0)),
    myAccumulated: money(myAccumulatedCents),
    partnerAccumulated: money(partnerAccumulatedCents),
    companyShareAccumulated: money(companyShareAccumulatedCents),
    companyExpensesAccumulated: money(companyExpensesAccumulatedCents),
    companyAccumulated: money(companyAccumulatedCents),
    cashExpensesAccumulated: money(cashExpensesAccumulatedCents),
    cashBalance: money(cashBalanceCents),
  };
}
