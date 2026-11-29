import type { ComplexCoordinate, RealScope } from '../types';
import type { ExpressionSource } from '../syntax/document';
import type { Diagnostic } from '../diagnostics';
import type { IntervalEvidence } from '../results';
import type { TaskRequestBase } from '../tasks';
import type { ComplexInterval } from '../interval/complex';
export type RootBox = ComplexInterval;
export type Matrix2 = [
    [
        number,
        number
    ],
    [
        number,
        number
    ]
];
export interface RootOptions {
    /** Counts interval-jet and numerical polynomial evaluations, not algebra steps. */
    maxEvaluations: number;
    /** Numerical seed iterations only; never a proof tolerance. */
    maxIterations: number;
    maxDepth: number;
    targetWidth: number;
    /** Stopping tolerance for approximate seeds only. */
    approximateTolerance: number;
    maxDegree: number;
    maxCoefficientBits: number;
    maxAlgebraOperations: number;
}
export interface RootRequest extends TaskRequestBase {
    kind: 'polynomial-roots' | 'rational-roots';
    source: string | ExpressionSource;
    parameters?: RealScope;
    target?: ComplexCoordinate;
    options?: Partial<RootOptions>;
    initialGuesses?: ComplexCoordinate[];
}
export interface KrawczykProof {
    criterion: 'range-exclusion' | 'krawczyk-exclusion' | 'krawczyk-self-map' | 'krawczyk-contraction';
    verification: IntervalEvidence;
    /** Box where the original function is defined and holomorphic. */
    box: RootBox;
    operator?: RootBox;
    inverse?: Matrix2;
    /** Outward upper bound for ||I-C J(X)||_infinity. */
    contractionUpper?: number;
}
export interface RootBoxAnalysis {
    status: 'no-root' | 'exists' | 'unique-root' | 'unknown';
    enclosure: RootBox | null;
    proof?: KrawczykProof;
    diagnostics: Diagnostic[];
    evaluations: number;
}
export interface RootCertificate {
    enclosure: RootBox;
    proof: KrawczykProof;
    targetMet: boolean;
}
export interface ApproximateRoot extends ComplexCoordinate {
    residual: number | null;
}
export interface UnresolvedRootBox {
    box: RootBox | null;
    reason: Diagnostic;
}
export interface RootIsolationData {
    algorithm: 'complex-krawczyk-isolation-v1';
    source: ExpressionSource;
    parameters: RealScope;
    target: ComplexCoordinate;
    degree: number | null;
    leadingCoefficient?: {
        re: {
            n: string;
            d: string;
        };
        im: {
            n: string;
            d: string;
        };
    };
    rootBound: RootBox | null;
    domainRestrictions: string[];
    solutionKind: 'finite' | 'identity-on-domain' | 'empty-domain' | 'unknown';
    confirmed: RootCertificate[];
    candidates: ApproximateRoot[];
    unresolved: UnresolvedRootBox[];
    complete: boolean;
    completeness: {
        criterion: 'degree-and-disjoint-simple-roots' | 'constant-equation' | 'identity-on-domain' | 'empty-domain' | 'not-proved';
        degree: number | null;
        confirmedSimpleRoots: number;
    };
    resources: {
        evaluations: number;
        algebraOperations: number;
        iterations: number;
        subdivisions: number;
    };
    limits: RootOptions;
}
