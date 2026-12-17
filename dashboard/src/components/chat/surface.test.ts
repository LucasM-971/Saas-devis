import { expect, it } from 'vitest';
import { calculateSurface } from '../../../../widget/src/surface.js';

it('déduit les ouvertures une fois et ajoute le plafond sur demande', () => {
  expect(calculateSurface(0, '5', '4', '2,5', '3')).toBe(42);
  expect(calculateSurface(3, '5', '4', '2.5', '3')).toBe(62);
});

it('calcule sol et plafond sans hauteur et arrondit au centième', () => {
  for (const kind of [1, 2]) expect(calculateSurface(kind, '1,25', '1.22', '', '')).toBe(1.53);
});

it('refuse les dimensions invalides et les ouvertures excessives', () => {
  for (const value of ['0', '-1', '1e2', '3,444', '']) {
    expect(calculateSurface(0, value, '4', '2', '0')).toBeNull();
  }
  expect(calculateSurface(3, '5', '4', '2', '36')).toBeNull();
});
