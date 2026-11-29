import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateProfitSharing } from '../.tmp-tests/profit-sharing.js';

test('divide receita bruta em três partes iguais antes dos custos da empresa',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99}]);
  assert.equal(report.months[0].operatingResult,99);
  assert.equal(report.months[0].myShare,33);
  assert.equal(report.months[0].partnerShare,33);
  assert.equal(report.months[0].companyShare,33);
  assert.equal(report.companyAccumulated,33);
  assert.equal(report.cashBalance,33);
});
test('custos previstos acumulam em custos operacionais sem reduzir os terços dos sócios ou da empresa',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99,operationalCost:30}]);
  const row=report.months[0];
  assert.equal(row.operatingResult,69);
  assert.equal(row.myShare,33);
  assert.equal(row.partnerShare,33);
  assert.equal(row.companyShare,33);
  assert.equal(row.operationalCosts,30);
  assert.equal(report.companyAccumulated,3);
});
test('despesas operacionais reduzem o patrimônio da empresa sem alterar os terços',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99},{type:'expense',date:'2026-11-05',amount:30,paymentMode:'Pix'}]);
  const row=report.months[0];
  assert.equal(row.operatingResult,69);
  assert.equal(row.myShare,33);
  assert.equal(row.partnerShare,33);
  assert.equal(row.companyShare,33);
  assert.equal(row.companyExpenses,30);
  assert.equal(report.companyExpensesAccumulated,30);
  assert.equal(report.companyAccumulated,3);
  assert.equal(report.cashBalance,33);
});
test('despesa paga com Saldo em caixa reduz o patrimônio e o caixa',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99},{type:'expense',date:'2026-11-05',amount:12,paymentMode:'Saldo em caixa'}]);
  assert.equal(report.months[0].operatingResult,87);
  assert.equal(report.months[0].companyShare,33);
  assert.equal(report.months[0].companyExpenses,12);
  assert.equal(report.months[0].cashExpenses,12);
  assert.equal(report.companyAccumulated,21);
  assert.equal(report.cashBalance,21);
});
test('utilização de reserva já formada não cobra o custo duas vezes',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-11-01',amount:99,operationalCost:10},
    {type:'expense',date:'2026-11-05',amount:10,paymentMode:'Saldo em caixa',provisionUse:true},
  ]);
  assert.equal(report.months[0].companyExpenses,10);
  assert.equal(report.months[0].companyShare,33);
  assert.equal(report.companyAccumulated,23);
  assert.equal(report.cashBalance,23);
});
test('ignora lançamentos cancelados e distribui centavos sem perder a receita',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:10,status:'cancelled'},{type:'income',date:'2026-11-02',amount:1}]);
  const row=report.months[0];
  assert.equal(row.operatingResult,1);
  assert.equal(Math.round((row.myShare+row.partnerShare+row.companyShare)*100),100);
});
test('calcula patrimônio e caixa acumulados em ordem cronológica',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-10-01',amount:99},
    {type:'expense',date:'2026-10-03',amount:10,paymentMode:'Pix'},
    {type:'income',date:'2026-11-01',amount:99},
    {type:'expense',date:'2026-11-02',amount:5,paymentMode:'Saldo em caixa'},
  ]);
  assert.equal(report.months[0].cashBalance,33);
  assert.equal(report.months[0].companyAccumulated,23);
  assert.equal(report.months[1].cashBalance,61);
  assert.equal(report.months[1].companyAccumulated,51);
});

test('pagar um custo já acumulado reduz a reserva sem descontar o lucro duas vezes',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-10-01',amount:99,operationalCost:10},
    {type:'expense',date:'2026-11-05',amount:10,paymentMode:'Pix'},
  ]);
  assert.equal(report.months[0].operatingResult,89);
  assert.equal(report.months[0].operationalCosts,10);
  assert.equal(report.months[1].operatingResult,0);
  assert.equal(report.months[1].operationalCosts,0);
  assert.equal(report.operatingResultAccumulated,89);
  assert.equal(report.companyAccumulated,23);
});
