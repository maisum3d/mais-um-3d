export interface InstallmentDue {
  installmentNumber: number;
  installmentCount: number;
  date: string;
  amount: number;
}

/** Divide o valor total em parcelas mensais, distribuindo os centavos restantes sem perder valor. */
export function buildInstallmentSchedule(totalAmount: number, installmentCount: number, firstDate: string): InstallmentDue[] {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) throw new Error('Informe um valor total maior que zero.');
  if (!Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 120) {
    throw new Error('Informe uma quantidade de parcelas entre 1 e 120.');
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(firstDate);
  if (!match) throw new Error('Informe uma data válida para a primeira parcela.');
  const year = Number(match[1]), month = Number(match[2]) - 1, day = Number(match[3]);
  const check = new Date(Date.UTC(year, month, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day) {
    throw new Error('Informe uma data válida para a primeira parcela.');
  }
  const cents = Math.round(totalAmount * 100);
  if (cents < installmentCount) throw new Error('O valor total é pequeno demais para essa quantidade de parcelas.');
  const base = Math.floor(cents / installmentCount);
  const remainder = cents % installmentCount;
  return Array.from({ length: installmentCount }, (_, index) => {
    const monthIndex = month + index;
    const dueYear = year + Math.floor(monthIndex / 12);
    const dueMonth = monthIndex % 12;
    const lastDay = new Date(Date.UTC(dueYear, dueMonth + 1, 0)).getUTCDate();
    const dueDay = Math.min(day, lastDay);
    const date = [dueYear, String(dueMonth + 1).padStart(2, '0'), String(dueDay).padStart(2, '0')].join('-');
    return {
      installmentNumber: index + 1,
      installmentCount,
      date,
      amount: (base + (index < remainder ? 1 : 0)) / 100,
    };
  });
}
