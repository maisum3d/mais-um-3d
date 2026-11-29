import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePrintTimeToHours, calculatePricing, MAISUM3D_DEFAULT_PRICING_SETTINGS } from '../.tmp-tests/pricing-core.js';

test('converte HH:MM e horas/minutos para decimal',()=>{
  assert.ok(Math.abs(parsePrintTimeToHours('3:43')-3.7166666667)<1e-8);
  assert.ok(Math.abs(parsePrintTimeToHours('3h 43min')-3.7166666667)<1e-8);
  assert.equal(parsePrintTimeToHours('3h45 min'),3.75);
  assert.equal(parsePrintTimeToHours('3h 45 min'),3.75);
  assert.equal(parsePrintTimeToHours('3,72'),3.72);
});
test('usa todos os filamentos informados, inclusive a última cor',()=>{
  const filaments=Array.from({length:5},(_,i)=>({id:String(i),color:'Cor '+i,material:'PLA',gramsPerPiece:10,costPerKg:100}));
  const result=calculatePricing({...MAISUM3D_DEFAULT_PRICING_SETTINGS,quantity:2,printTime:'3:43',filaments});
  assert.equal(result.colorsUsed,5);
  assert.equal(result.colorsRequiringManualAssembly,1);
  assert.equal(result.filamentBreakdown.length,5);
  assert.ok(result.materialCost>0);
});
test('tempo convertido alimenta energia, depreciação e manutenção',()=>{
  const input={...MAISUM3D_DEFAULT_PRICING_SETTINGS,maintenanceReservePerPrintHour:0.5,quantity:1,printTime:'3:43',filaments:[{color:'Preto',material:'PLA',gramsPerPiece:20,costPerKg:100}]};
  const result=calculatePricing(input);
  assert.ok(Math.abs(result.electricityCost-(95/1000*(3+43/60)*1.03))<0.01);
  assert.ok(Math.abs(result.machineDepreciation-(3+43/60)*4738.94/5000)<0.01);
  assert.ok(Math.abs(result.maintenanceProvision-(3+43/60)*0.94)<0.01);
});
test('impede taxas, impostos e margem que alcancem 100%',()=>{
  const input={...MAISUM3D_DEFAULT_PRICING_SETTINGS,quantity:1,printTime:'1',platformPercent:.4,taxPercent:.3,desiredProfitMargin:.3,filaments:[{color:'Azul',material:'PLA',gramsPerPiece:20,costPerKg:100}]};
  assert.throws(()=>calculatePricing(input),/menor que 100%/);
});

test('previsão destina R$ 0,94 por hora de impressão à manutenção e divide pelo lote',()=>{
  const base={...MAISUM3D_DEFAULT_PRICING_SETTINGS,printTime:'3,72',filaments:[{color:'Preto',material:'PLA',gramsPerPiece:20,costPerKg:100}]};
  const onePiece=calculatePricing({...base,quantity:1});
  assert.equal(MAISUM3D_DEFAULT_PRICING_SETTINGS.maintenanceReservePerPrintHour,0.94);
  assert.equal(onePiece.maintenanceProvisionPerPiece,3.5);
  const twoPieces=calculatePricing({...base,quantity:2});
  assert.equal(twoPieces.maintenanceProvision,3.5);
  assert.equal(twoPieces.maintenanceProvisionPerPiece,1.75);
});

test('lucro líquido desconta custo de produção completo, taxa fixa, taxas percentuais e impostos',()=>{
  const input={...MAISUM3D_DEFAULT_PRICING_SETTINGS,quantity:2,printTime:'2',indirectCostPercent:0.1,platformFixedFeePerOrder:2,platformPercent:0.05,taxPercent:0.03,filaments:[{color:'Preto',material:'PLA',gramsPerPiece:20,costPerKg:100}]};
  const result=calculatePricing(input);
  assert.equal(result.productionCostPerPiece,result.directProductionCost/2);
  assert.equal(result.indirectOperatingProvisionPerPiece,0);
  assert.equal(result.totalOperatingProvisionPerPiece,result.maintenanceProvisionPerPiece);
  const expected=result.suggestedSalePriceForOrder-(result.totalProductionCost-result.electricityCost*(1+input.indirectCostPercent))-result.platformFixedFee-result.platformPercentCost-result.taxCost;
  assert.ok(Math.abs(result.netProfitForOrder-expected)<0.01);
  assert.ok(Math.abs(result.operationalCostForOrder-(result.totalProductionCost-result.electricityCost*(1+input.indirectCostPercent)+result.platformFixedFee+result.platformPercentCost+result.taxCost))<0.01);
  assert.ok(result.netProfitForOrder>0);
  assert.ok(Math.abs(result.effectiveProfitMargin-result.netProfitForOrder/result.suggestedSalePriceForOrder)<0.000001);
});
