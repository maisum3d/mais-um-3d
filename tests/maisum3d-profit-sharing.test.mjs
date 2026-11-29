import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateProfitSharing } from '../.tmp-tests/profit-sharing.js';

test('divide resultado líquido de R$ 99 em três partes de R$ 33',()=>{
  const report=calculateProfitSharing([{type:'income',date:'2026-11-01',amount:99}]);
  assert.equal(report.months[0].operatingResult,99);
  assert.equal(report.months[0].myShare,33);
  assert.equal(report.months[0].partnerShare,33);
  assert.equal(report.months[0].companyShare,33);
  assert.equal(report.cashBalance,33);
});
test('compra paga pela sócia reduz o resultado, mas não o caixa da empresa',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-11-01',amount:99},
    {type:'expense',date:'2026-11-05',amount:30,paymentMode:'Pix'},
  ]);
  assert.equal(report.months[0].operatingResult,69);
  assert.equal(report.months[0].myShare,23);
  assert.equal(report.months[0].partnerShare,23);
  assert.equal(report.months[0].companyShare,23);
  assert.equal(report.cashBalance,23);
});
test('despesa paga com Saldo em caixa reduz a caixa integralmente sem reduzir a divisão duas vezes',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-11-01',amount:99},
    {type:'expense',date:'2026-11-05',amount:12,paymentMode:'Saldo em caixa'},
  ]);
  assert.equal(report.months[0].operatingResult,99);
  assert.equal(report.months[0].companyShare,33);
  assert.equal(report.months[0].cashExpenses,12);
  assert.equal(report.cashBalance,21);
});
test('ignora utilização de provisão cujo custo já foi reconhecido',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-11-01',amount:99},
    {type:'expense',date:'2026-11-05',amount:6,paymentMode:'Pix',expenseId:'prov-1'},
  ],['prov-1']);
  assert.equal(report.months[0].operatingResult,99);
  assert.equal(report.cashBalance,33);
});
test('ignora lançamentos cancelados e distribui centavos sem perder o total',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-11-01',amount:10,status:'cancelled'},
    {type:'income',date:'2026-11-02',amount:1},
  ]);
  const row=report.months[0];
  assert.equal(row.operatingResult,1);
  assert.equal(Math.round((row.myShare+row.partnerShare+row.companyShare)*100),100);
});
test('calcula o caixa acumulado em ordem cronológica',()=>{
  const report=calculateProfitSharing([
    {type:'income',date:'2026-10-01',amount:99},
    {type:'expense',date:'2026-11-02',amount:5,paymentMode:'Saldo em caixa'},
  ]);
  assert.equal(report.months[0].cashBalance,33);
  assert.equal(report.months[1].cashBalance,28);
});
