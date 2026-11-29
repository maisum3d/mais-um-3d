import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateProfitSharing } from '../.tmp-tests/profit-sharing.js';

test('divide resultado líquido de R$ 99 em três partes de R$ 33',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99}]);
  assert.equal(report.months[0].operatingResult,99);
  assert.equal(report.months[0].myShare,33);
  assert.equal(report.months[0].partnerShare,33);
  assert.equal(report.months[0].companyShare,33);
  assert.equal(report.companyAccumulated,33);
  assert.equal(report.cashBalance,33);
});
test('desconta metade da reserva de manutenção de cada sócio sem reduzir a parte da empresa',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99,maintenanceReserve:30}]);
  const row=report.months[0];
  assert.equal(row.operatingResult,69);
  assert.equal(row.myShare,18);
  assert.equal(row.partnerShare,18);
  assert.equal(row.companyShare,33);
  assert.equal(report.companyAccumulated,33);
});
test('despesas pagas fora do caixa não reduzem a divisão, mas reduzem o patrimônio da empresa',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99},{type:'expense',date:'2026-11-05',amount:30,paymentMode:'Pix'}]);
  assert.equal(report.months[0].operatingResult,99);
  assert.equal(report.months[0].myShare,33);
  assert.equal(report.months[0].partnerShare,33);
  assert.equal(report.months[0].companyShare,33);
  assert.equal(report.companyExpensesAccumulated,30);
  assert.equal(report.companyAccumulated,3);
  assert.equal(report.cashBalance,33);
});
test('despesa paga com Saldo em caixa reduz o caixa e o patrimônio sem alterar a divisão',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99},{type:'expense',date:'2026-11-05',amount:12,paymentMode:'Saldo em caixa'}]);
  assert.equal(report.months[0].operatingResult,99);
  assert.equal(report.months[0].companyShare,33);
  assert.equal(report.months[0].companyExpenses,12);
  assert.equal(report.months[0].cashExpenses,12);
  assert.equal(report.companyAccumulated,21);
  assert.equal(report.cashBalance,21);
});
test('ignora lançamentos cancelados e distribui centavos sem perder o total',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:10,status:'cancelled'},{type:'income',date:'2026-11-02',amount:1}]);
  const row=report.months[0];
  assert.equal(row.operatingResult,1);
  assert.equal(Math.round((row.myShare+row.partnerShare+row.companyShare)*100),100);
});
test('calcula o caixa e o patrimônio acumulados em ordem cronológica',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-10-01',amount:99},
    {type:'expense',date:'2026-10-03',amount:10,paymentMode:'Pix'},
    {type:'expense',date:'2026-11-02',amount:5,paymentMode:'Saldo em caixa'},
  ]);
  assert.equal(report.months[0].cashBalance,33);
  assert.equal(report.months[0].companyAccumulated,23);
  assert.equal(report.months[1].cashBalance,28);
  assert.equal(report.months[1].companyAccumulated,18);
});
