import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { LoginLimiter, clientIp, MAX_FAILURES_PER_ACCOUNT, MAX_FAILURES_PER_IP } from './loginLimiter.js';
import { readDeletedRow } from './restore.js';

describe('límite de intentos de login', () => {
  const fail = (limiter, times, ip, email) => {
    for (let i = 0; i < times; i++) limiter.recordFailure(ip, email);
  };

  test('bloquea la cuenta después del máximo de fallos y la libera a los 15 minutos', () => {
    let now = 0;
    const limiter = new LoginLimiter(() => now);
    fail(limiter, MAX_FAILURES_PER_ACCOUNT - 1, 'ip1', 'a@x.com');
    assert.equal(limiter.minutesBlocked('ip1', 'a@x.com'), 0);
    fail(limiter, 1, 'ip1', 'a@x.com');
    assert.equal(limiter.minutesBlocked('ip1', 'a@x.com'), 15);
    now = 14.5 * 60000;
    assert.equal(limiter.minutesBlocked('ip1', 'a@x.com'), 1);
    now = 15 * 60000;
    assert.equal(limiter.minutesBlocked('ip1', 'a@x.com'), 0);
  });

  test('los fallos desde otra IP no dejan afuera al dueño', () => {
    const limiter = new LoginLimiter(() => 0);
    fail(limiter, 50, 'atacante', 'a@x.com');
    assert.equal(limiter.minutesBlocked('casa', 'a@x.com'), 0);
  });

  test('una misma IP probando muchas cuentas también se bloquea', () => {
    const limiter = new LoginLimiter(() => 0);
    for (let i = 0; i < MAX_FAILURES_PER_IP; i++) limiter.recordFailure('ip1', `u${i}@x.com`);
    assert.ok(limiter.minutesBlocked('ip1', 'otra@x.com') > 0);
  });

  test('entrar bien borra los fallos de la cuenta', () => {
    const limiter = new LoginLimiter(() => 0);
    fail(limiter, MAX_FAILURES_PER_ACCOUNT - 1, 'ip1', 'a@x.com');
    limiter.recordSuccess('ip1', 'a@x.com');
    fail(limiter, 1, 'ip1', 'a@x.com');
    assert.equal(limiter.minutesBlocked('ip1', 'a@x.com'), 0);
  });

  test('x-real-ip sólo se usa en Vercel', () => {
    const saved = process.env.VERCEL;
    const req = { headers: { 'x-real-ip': '1.1.1.1' }, socket: { remoteAddress: '2.2.2.2' } };
    delete process.env.VERCEL;
    assert.equal(clientIp(req), '2.2.2.2');
    process.env.VERCEL = '1';
    assert.equal(clientIp(req), '1.1.1.1');
    if (saved === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = saved;
  });
});

describe('recuperar una fila eliminada', () => {
  test('conserva id y columnas propias, y devuelve los montos como números', () => {
    const row = { id: 'g1', total_amount_ars: '150.000', phone_number: '0351', mi_columna: 'x', deposit_ars: '' };
    assert.deepEqual(readDeletedRow({ row }), {
      id: 'g1', total_amount_ars: 150000, phone_number: '0351', mi_columna: 'x', deposit_ars: '',
    });
  });

  test('rechaza cuerpos inválidos', () => {
    for (const body of [undefined, {}, { row: [] }, { row: { id: '' } }, { row: { id: 5 } }, { row: { id: 'a', x: {} } }]) {
      assert.equal(readDeletedRow(body), null);
    }
  });
});
