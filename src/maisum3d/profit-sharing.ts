export interface ProfitSharingLedgerEntry {
  type: 'income' | 'expense';
  date: string;
  amount: number;
  maintenanceReserve?: number;
  operationalCost?: number;
  paymentMode?: string;
  status?: string;
  provisionUse?: boolean;
}
export interface MonthlyProfitSharing {
  month: string;
  operatingResult: number;
  myShare: number;
  partnerShare: number;
  companyShare: number;
  companyExpenses: number;
  operationalCosts: number;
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
  operationalCostsAccumulated: number;
  companyAccumulated: number;
  cashExpensesAccumulated: number;
  cashBalance: number;
}
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100);
const money = (valueInCents: number) => valueInCents / 100;

/**
 * Os dois sócios recebem seus terços sobre a receita bruta.
 * A empresa recebe seu terço bruto. Custos previstos das vendas formam um saldo
 * operacional; despesas pagas reduzem esse saldo e o patrimônio da empresa.
 */
export function calculateProfitSharing(ledger: ProfitSharingLedgerEntry[]): ProfitSharingSummary {
  const grouped = new Map<string, { income: number; operationalCost: number; companyExpenses: number; cashExpenses: number }>();
  for (const entry of ledger) {
    if (entry.status === 'cancelled') continue;
    const month = String(entry.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const totals = grouped.get(month) || { income: 0, operationalCost: 0, companyExpenses: 0, cashExpenses: 0 };
    const amount = Number(entry.amount || 0);
    if (!Number.isFinite(amount)) continue;
    if (entry.type === 'income') {
      totals.income += amount;
      totals.operationalCost += Number(entry.operationalCost || 0);
    } else if (entry.type === 'expense') {
      totals.companyExpenses += amount;
      if (entry.paymentMode === 'Saldo em caixa') totals.cashExpenses += amount;
    }
    grouped.set(month, totals);
  }
  let myAccumulatedCents = 0, partnerAccumulatedCents = 0, companyShareAccumulatedCents = 0;
  let companyExpensesAccumulatedCents = 0, operationalCostsAccruedAccumulatedCents = 0, operationalCostsAccumulatedCents = 0, unbudgetedExpensesAccumulatedCents = 0, companyAccumulatedCents = 0;
  let cashExpensesAccumulatedCents = 0, cashBalanceCents = 0;
  const months: MonthlyProfitSharing[] = Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, totals]) => {
    const grossResultCents = cents(totals.income);
    const grossParticipantShareCents = Math.trunc(grossResultCents / 3);
    const grossCompanyShareCents = grossResultCents - grossParticipantShareCents * 2;
    const participantShareCents = grossParticipantShareCents;
    const companyExpensesCents = cents(totals.companyExpenses);
    const operationalCostCents = cents(totals.operationalCost);
    const companyShareCents = grossCompanyShareCents;
    const previouslyReservedCents = operationalCostsAccumulatedCents;
    const expenseBeyondReservedCents = Math.max(0, companyExpensesCents - previouslyReservedCents - operationalCostCents);
    const resultCents = grossResultCents - operationalCostCents - expenseBeyondReservedCents;
    unbudgetedExpensesAccumulatedCents += expenseBeyondReservedCents;
    operationalCostsAccruedAccumulatedCents += operationalCostCents;
    companyExpensesAccumulatedCents += companyExpensesCents;
    operationalCostsAccumulatedCents = Math.max(0, previouslyReservedCents + operationalCostCents - companyExpensesCents);
    const cashExpensesCents = cents(totals.cashExpenses);
    myAccumulatedCents += participantShareCents;
    partnerAccumulatedCents += participantShareCents;
    companyShareAccumulatedCents += companyShareCents;
    companyAccumulatedCents = companyShareAccumulatedCents - operationalCostsAccruedAccumulatedCents - unbudgetedExpensesAccumulatedCents;
    cashExpensesAccumulatedCents += cashExpensesCents;
    // O caixa acompanha o 1/3 bruto da empresa e as saídas efetivamente pagas
    // com "Saldo em caixa". A reserva de manutenção é controlada separadamente.
    cashBalanceCents += grossCompanyShareCents - cashExpensesCents;
    return {
      month,
      operatingResult: money(resultCents),
      myShare: money(participantShareCents),
      partnerShare: money(participantShareCents),
      companyShare: money(companyShareCents),
      companyExpenses: money(companyExpensesCents),
      operationalCosts: money(operationalCostsAccumulatedCents),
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
    operationalCostsAccumulated: money(operationalCostsAccumulatedCents),
    companyAccumulated: money(companyAccumulatedCents),
    cashExpensesAccumulated: money(cashExpensesAccumulatedCents),
    cashBalance: money(cashBalanceCents),
  };
}
