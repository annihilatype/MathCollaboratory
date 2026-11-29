import type { ComplexCoordinate as Z } from '../types';
export const add = (a: Z, b: Z): Z => ({ re: a.re + b.re, im: a.im + b.im });
export const subtract = (a: Z, b: Z): Z => ({ re: a.re - b.re, im: a.im - b.im });
export const multiply = (a: Z, b: Z): Z => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export function divide(a: Z, b: Z): Z { const s = Math.max(Math.abs(b.re), Math.abs(b.im)), r = b.re / s, t = b.im / s, n = r * r + t * t; return { re: ((a.re / s) * r + (a.im / s) * t) / n, im: ((a.im / s) * r - (a.re / s) * t) / n }; }
export const finite = (z: Z) => Number.isFinite(z.re) && Number.isFinite(z.im);
export function horner(p: Z[], z: Z): Z { let r = p[p.length - 1]; for (let i = p.length - 2; i >= 0; i--)
    r = add(multiply(r, z), p[i]); return r; }
/** Approximate Durand–Kerner seeds. Neither these iterates nor their residuals certify roots. */
export function seeds(p: Z[]): Z[] {
    const n = p.length - 1;
    if (n === 1)
        return [{ re: -p[0].re, im: -p[0].im }];
    let r = .5;
    for (let k = 0; k < n; k++)
        r = Math.max(r, Math.hypot(p[k].re, p[k].im) ** (1 / (n - k)));
    r *= 1.2;
    return Array.from({ length: n }, (_, j) => ({ re: r * Math.cos(2 * Math.PI * (j + .37) / n), im: r * Math.sin(2 * Math.PI * (j + .37) / n) }));
}
