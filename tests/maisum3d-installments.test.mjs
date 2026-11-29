import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInstallmentSchedule } from '../.tmp-tests/installments.js';

test('divide o total em parcelas e distribui centavos restantes', () => {
  const parts = buildInstallmentSchedule(100, 3, '2026-11-28');
  assert.deepEqual(parts.map(p => p.amount), [33.34, 33.33, 33.33]);
  assert.equal(parts.reduce((sum, p) => sum + p.amount, 0), 100);
  assert.deepEqual(parts.map(p => p.date), ['2026-11-28', '2026-12-28', '2027-01-28']);
});

test('mantém o dia final válido em meses mais curtos', () => {
  const parts = buildInstallmentSchedule(50, 3, '2027-01-31');
  assert.deepEqual(parts.map(p => p.date), ['2027-01-31', '2027-02-28', '2027-03-31']);
});

test('rejeita valores e quantidades inválidas', () => {
  assert.throws(() => buildInstallmentSchedule(0, 2, '2026-11-28'), /maior que zero/);
  assert.throws(() => buildInstallmentSchedule(10, 0, '2026-11-28'), /entre 1 e 120/);
  assert.throws(() => buildInstallmentSchedule(0.02, 3, '2026-11-28'), /pequeno demais/);
  assert.throws(() => buildInstallmentSchedule(10, 2, '2026-02-30'), /data válida/);
});
