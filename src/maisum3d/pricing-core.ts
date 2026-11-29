export interface FilamentInput {
  id?: string;
  color: string;
  material: string;
  gramsPerPiece: number;
  costPerKg: number;
}
export interface PricingInput {
  quantity: number;
  printTime: string | number;
  averagePowerWatts: number;
  electricityCostPerKwh: number;
  additionalWastePercent: number;
  purgeGramsPerPiece: number;
  packagingCostPerPiece: number;
  laborCostPerHour: number;
  jobPreparationMinutes: number;
  finishingMinutesPerPiece: number;
  manualAssemblyMinutesPerExtraColor: number;
  machinePurchaseCost: number;
  machineUsefulLifeHours: number;
  maintenanceReservePerPrintHour: number;
  indirectCostPercent: number;
  platformFixedFeePerOrder: number;
  platformPercent: number;
  taxPercent: number;
  desiredProfitMargin: number;
  simultaneousFilamentSlots: number;
  filaments: FilamentInput[];
}
export interface FilamentBreakdown extends FilamentInput {
  lossGramsForOrder: number;
  totalConsumedGrams: number;
  materialCostForOrder: number;
}
export interface PricingResult {
  printTimeHours: number;
  filamentBreakdown: FilamentBreakdown[];
  netFilamentGramsPerPiece: number;
  wasteGramsPerPiece: number;
  totalFilamentGramsPerPiece: number;
  totalFilamentGramsForOrder: number;
  colorsUsed: number;
  colorsRequiringManualAssembly: number;
  materialCost: number;
  electricityCost: number;
  machineDepreciation: number;
  maintenanceProvision: number;
  baseLaborCost: number;
  extraColorAssemblyCost: number;
  packagingCost: number;
  directProductionCost: number;
  indirectOperatingCost: number;
  totalProductionCost: number;
  productionCostPerPiece: number;
  platformFixedFee: number;
  suggestedSalePricePerPiece: number;
  suggestedSalePriceForOrder: number;
  platformPercentCost: number;
  taxCost: number;
  netProfitForOrder: number;
  operationalCostForOrder: number;
  netProfitPerPiece: number;
  effectiveProfitMargin: number;
  maintenanceProvisionPerPiece: number;
  indirectOperatingProvisionPerPiece: number;
  totalOperatingProvisionPerPiece: number;
  warnings: string[];
}
const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
function safeNumber(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) throw new Error(name + ' deve ser um número igual ou maior que zero.');
  return value;
}
/** Converte decimal, vírgula decimal, HH:MM, HH:MM:SS ou "3h 43min" em horas decimais. */
export function parsePrintTimeToHours(value: string | number): number {
  if (typeof value === 'number') return safeNumber(value, 'Tempo de impressão');
  const source = value.trim().toLowerCase();
  if (!source) throw new Error('Informe o tempo total de impressão.');
  const clock = source.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60 + Number(clock[3] || 0) / 3600;
  const parts = source.match(/^(?:(\d+(?:[.,]\d+)?)\s*(?:h|hora|horas))?\s*(?:(\d+(?:[.,]\d+)?)\s*(?:m|min|minuto|minutos))?$/);
  if (parts && (parts[1] !== undefined || parts[2] !== undefined)) {
    const hours = Number((parts[1] || '0').replace(',', '.'));
    const minutes = Number((parts[2] || '0').replace(',', '.'));
    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || minutes >= 60) {
      throw new Error('Confira o tempo. Os minutos devem ser menores que 60.');
    }
    return hours + minutes / 60;
  }
  const decimal = Number(source.replace(',', '.'));
  if (Number.isFinite(decimal) && decimal >= 0) return decimal;
  throw new Error('Tempo inválido. Use horas decimais (3,72) ou horas e minutos (3:43).');
}
export function calculatePricing(input: PricingInput): PricingResult {
  const q = safeNumber(input.quantity, 'Quantidade');
  if (!Number.isInteger(q) || q < 1) throw new Error('A quantidade deve ser um número inteiro maior que zero.');
  const hours = parsePrintTimeToHours(input.printTime);
  const values: Array<[number, string]> = [
    [input.averagePowerWatts, 'Potência média'], [input.electricityCostPerKwh, 'Custo da energia'],
    [input.additionalWastePercent, 'Perda adicional'], [input.purgeGramsPerPiece, 'Purga adicional'],
    [input.packagingCostPerPiece, 'Embalagem por peça'], [input.laborCostPerHour, 'Mão de obra por hora'],
    [input.jobPreparationMinutes, 'Preparação'], [input.finishingMinutesPerPiece, 'Acabamento'],
    [input.manualAssemblyMinutesPerExtraColor, 'Montagem por cor extra'], [input.machinePurchaseCost, 'Valor da máquina'],
    [input.machineUsefulLifeHours, 'Vida útil da máquina'], [input.maintenanceReservePerPrintHour, 'Reserva de manutenção'],
    [input.indirectCostPercent, 'Custos indiretos'], [input.platformFixedFeePerOrder, 'Taxa fixa'],
    [input.platformPercent, 'Taxa da plataforma'], [input.taxPercent, 'Impostos'], [input.desiredProfitMargin, 'Margem desejada'],
    [input.simultaneousFilamentSlots, 'Slots simultâneos'],
  ];
  for (const [value, label] of values) safeNumber(value, label);
  if (input.machineUsefulLifeHours <= 0) throw new Error('A vida útil da máquina deve ser maior que zero.');
  if (!Number.isInteger(input.simultaneousFilamentSlots) || input.simultaneousFilamentSlots < 1) throw new Error('A quantidade de slots deve ser um inteiro maior que zero.');
  if (input.platformPercent + input.taxPercent + input.desiredProfitMargin >= 1) {
    throw new Error('A soma das taxas, impostos e margem precisa ser menor que 100%.');
  }
  if (!Array.isArray(input.filaments) || input.filaments.length === 0) throw new Error('Adicione pelo menos uma linha de filamento.');
  const lines = input.filaments.map((f) => ({
    ...f,
    gramsPerPiece: safeNumber(f.gramsPerPiece, 'Gramatura do filamento'),
    costPerKg: safeNumber(f.costPerKg, 'Custo do filamento por kg'),
  }));
  const grams = lines.reduce((s, f) => s + f.gramsPerPiece, 0);
  if (grams <= 0) throw new Error('Informe a gramatura de pelo menos uma cor.');
  const colorsUsed = lines.filter((f) => f.gramsPerPiece > 0).length;
  const filamentBreakdown = lines.map((f) => {
    const purge = f.gramsPerPiece > 0 ? input.purgeGramsPerPiece * f.gramsPerPiece / grams : 0;
    const lossGramsForOrder = (f.gramsPerPiece * input.additionalWastePercent + purge) * q;
    const totalConsumedGrams = f.gramsPerPiece * q + lossGramsForOrder;
    return { ...f, lossGramsForOrder, totalConsumedGrams, materialCostForOrder: totalConsumedGrams * f.costPerKg / 1000 };
  });
  const materialCost = filamentBreakdown.reduce((s, f) => s + f.materialCostForOrder, 0);
  const electricityCost = input.averagePowerWatts / 1000 * hours * input.electricityCostPerKwh;
  const machineDepreciation = hours * input.machinePurchaseCost / input.machineUsefulLifeHours;
  const maintenanceProvision = hours * 0.94;
  const baseLaborCost = (input.jobPreparationMinutes + input.finishingMinutesPerPiece * q) / 60 * input.laborCostPerHour;
  const colorsRequiringManualAssembly = Math.max(0, colorsUsed - input.simultaneousFilamentSlots);
  const extraColorAssemblyCost = colorsRequiringManualAssembly * input.manualAssemblyMinutesPerExtraColor * q / 60 * input.laborCostPerHour;
  const packagingCost = input.packagingCostPerPiece * q;
  const directProductionCost = materialCost + electricityCost + machineDepreciation + maintenanceProvision + baseLaborCost + extraColorAssemblyCost + packagingCost;
  const indirectOperatingCost = directProductionCost * input.indirectCostPercent;
  const totalProductionCost = directProductionCost + indirectOperatingCost;
  // Custos indiretos entram na formação do preço sugerido, mas não são uma reserva descontada por peça.
  const productionCostPerPiece = directProductionCost / q;
  const denominator = 1 - input.platformPercent - input.taxPercent - input.desiredProfitMargin;
  const suggestedSalePricePerPiece = (totalProductionCost + input.platformFixedFeePerOrder) / (q * denominator);
  const suggestedSalePriceForOrder = suggestedSalePricePerPiece * q;
  const platformPercentCost = suggestedSalePriceForOrder * input.platformPercent;
  const taxCost = suggestedSalePriceForOrder * input.taxPercent;
  // A energia influencia o preço sugerido, mas não é um desembolso real da empresa.
  const operationalProductionCost = (directProductionCost - electricityCost) * (1 + input.indirectCostPercent);
  const operationalCostForOrder = operationalProductionCost + input.platformFixedFeePerOrder + platformPercentCost + taxCost;
  const netProfitForOrder = suggestedSalePriceForOrder - operationalCostForOrder;
  const totalWaste = filamentBreakdown.reduce((s, f) => s + f.lossGramsForOrder, 0);
  const maintenanceProvisionPerPiece = maintenanceProvision / q;
  const indirectOperatingProvisionPerPiece = 0;
  const warnings: string[] = [];
  if (colorsUsed > input.simultaneousFilamentSlots) warnings.push('A montagem manual das cores excedentes foi incluída no custo.');
  return {
    printTimeHours: hours, filamentBreakdown,
    netFilamentGramsPerPiece: Number(grams.toFixed(4)),
    wasteGramsPerPiece: Number((totalWaste / q).toFixed(4)),
    totalFilamentGramsPerPiece: Number((grams + totalWaste / q).toFixed(4)),
    totalFilamentGramsForOrder: Number(filamentBreakdown.reduce((s, f) => s + f.totalConsumedGrams, 0).toFixed(4)),
    colorsUsed, colorsRequiringManualAssembly,
    materialCost: roundMoney(materialCost), electricityCost: roundMoney(electricityCost),
    machineDepreciation: roundMoney(machineDepreciation), maintenanceProvision: roundMoney(maintenanceProvision),
    baseLaborCost: roundMoney(baseLaborCost), extraColorAssemblyCost: roundMoney(extraColorAssemblyCost),
    packagingCost: roundMoney(packagingCost), directProductionCost: roundMoney(directProductionCost),
    indirectOperatingCost: roundMoney(indirectOperatingCost), totalProductionCost: roundMoney(totalProductionCost),
    productionCostPerPiece: roundMoney(productionCostPerPiece), platformFixedFee: roundMoney(input.platformFixedFeePerOrder),
    suggestedSalePricePerPiece: roundMoney(suggestedSalePricePerPiece),
    suggestedSalePriceForOrder: roundMoney(suggestedSalePriceForOrder),
    platformPercentCost: roundMoney(platformPercentCost), taxCost: roundMoney(taxCost),
    netProfitForOrder: roundMoney(netProfitForOrder), operationalCostForOrder: roundMoney(operationalCostForOrder), netProfitPerPiece: roundMoney(netProfitForOrder / q),
    effectiveProfitMargin: Number((suggestedSalePriceForOrder ? roundMoney(netProfitForOrder) / roundMoney(suggestedSalePriceForOrder) : 0).toFixed(6)),
    maintenanceProvisionPerPiece: roundMoney(maintenanceProvisionPerPiece),
    indirectOperatingProvisionPerPiece: roundMoney(indirectOperatingProvisionPerPiece),
    totalOperatingProvisionPerPiece: roundMoney(maintenanceProvisionPerPiece + indirectOperatingProvisionPerPiece),
    warnings,
  };
}
export const MAISUM3D_DEFAULT_PRICING_SETTINGS = {
  averagePowerWatts: 95, electricityCostPerKwh: 1.03, additionalWastePercent: 0.05, purgeGramsPerPiece: 0,
  packagingCostPerPiece: 1.5, laborCostPerHour: 15, jobPreparationMinutes: 15, finishingMinutesPerPiece: 0,
  manualAssemblyMinutesPerExtraColor: 2, machinePurchaseCost: 4738.94, machineUsefulLifeHours: 5000,
  maintenanceReservePerPrintHour: 0.94, indirectCostPercent: 0.1, platformFixedFeePerOrder: 0,
  platformPercent: 0, taxPercent: 0, desiredProfitMargin: 0.3, simultaneousFilamentSlots: 4,
} as const;
