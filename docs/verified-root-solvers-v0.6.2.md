# Verified Complex Root Solvers v0.6.2

This update adds core APIs, not a new calculator mode. It does not change the UI,
keyboard, stored expressions, region renderer, or existing approximate inverse
plans. In particular, the renderer does **not** start calling this solver.

## Audit and migration

The v0.6.1 backend already supplies outward binary64 real intervals, rectangular
complex intervals, exact decimal tokens, interval predicates, and cooperative
subdivision. `MathResult`, `Validation`, diagnostics, algorithm registration, and
`ComputationTask` can be reused without widening their status meanings.

The region inverse plans use ordinary floating arithmetic, heuristic tolerances,
and family-specific inverse formulas. Those are useful for visualization but
cannot serve as evidence for these certificates. The existing subdivision also
classifies regions/preimages, rather than isolating all roots; it remains intact.

Migration is additive. The decimal-token lexer is shared as
`interval/syntax.ts`, with the same normalization and AST parser as before.
The JSON-data validator moves to `serialization.ts` and is re-exported at its
old entry point in `tasks.ts`. No old API is removed. No dependency is added.

```mermaid
flowchart TD
  S[Existing source normalization + cached mathjs AST] --> L[Shared exact literal syntax]
  L --> AD[Holomorphic interval AD]
  L --> P[Bounded rational polynomial algebra]
  R[Existing outward real/complex intervals] --> AD
  P --> B[Exact degree + Cauchy bound]
  P --> N[Approximate Durand–Kerner seeds]
  AD --> K[Real 2D Krawczyk test]
  N --> K
  B --> T[Cooperative isolation task]
  K --> T
  T --> M[MathResult + individual proofs + completeness]
```

All modules are inside `src/core`, independent of React, MathLive, JSXGraph,
DOM and SVG. Syntax is mathjs AST; the solver data model is plain JSON.

## Supported functions and coefficient semantics

`compileHolomorphic` accepts the existing mapping syntax (including LaTeX),
with variable `z`, `i`, exact decimal literals, finite real parameters,
`+ - * /`, and integer powers from −1024 through 1024, including compositions.
Degree/bit/operation caps may reject a representation well before that power
limit. `bind` reuses the cached AST and derivative structure across parameter
changes; it owns a snapshot of the parameter values.

Decimal source tokens mean **exact decimal rationals**. A parameter or API
`target` supplied as a JavaScript number means that number's **exact binary64
value**. To request an exact decimal target, write it in the source, e.g.
`z^2-0.1` with target zero. Complex coefficients are Gaussian rationals.
`exact.ts` is a bounded coefficient ring, not a general symbolic/CAS engine.

The original syntax is never simplified before checking its domain. Both
operands are evaluated even in `0*(1/z)`. Denominator restrictions survive in
`z/z`, `(z^2-1)/(z-1)`, and `1/(1/z)`. As in the interval backend, `0^0` is
undefined; `z^0` therefore retains the exclusion of zero.

`Re`, `Im`, `conj`, `abs`, `arg` are not holomorphic. They return
`non-holomorphic-jacobian-required`; no complex derivative is used for them.
There is no separately verified real Jacobian implementation in this release.
`exp`, logarithms, trigonometric functions, fractional/variable powers and
`pi`/`e` as coefficients do not have a validated transcendental backend here.
They are rejected/uncertain, never labeled interval-confirmed. Existing
floating-point support for these operations elsewhere is unchanged.

## Interval automatic differentiation

`encloseHolomorphic` returns a jet `(F(X), F'(X))`. Constants have derivative
zero and `z` has derivative one. The builder uses addition, product, quotient
and integer-power chain rules on the original AST. Every arithmetic operation
uses the existing outward interval backend. No finite differences or arbitrary
mathjs evaluation/compilation are used.

For rational operations every denominator must be proven nonzero on the whole
rectangle used for the test. Dependency overestimation may prevent that even
if the actual denominator is nonzero. That is **unknown**, not a proven pole.
A successful evaluation establishes holomorphy on a neighborhood of the closed
box. Constant folding uses bounded exact arithmetic, so expressions such as
`(0.1+0.2-0.3)*z` retain their mathematical meaning.

## Krawczyk criteria

For `f(z)=w`, let `F=(Re(f-w), Im(f-w))` and let `X` be a closed finite real
rectangle of positive area. The holomorphic jet supplies the real Jacobian
interval

```
J(X) = [[Re f'(X), -Im f'(X)],
        [Im f'(X),  Re f'(X)]].
```

Choose any representable `x0` in `X` and a finite real matrix `C`. A scaled
floating inverse of a midpoint derivative is the default; callers may supply
a matrix. These numerical choices are not proofs. Nonsingularity of `C` is
checked independently: its interval determinant must exclude zero.

All operations in

```
M = I - C J(X)
K = x0 - C F(x0) + M (X-x0)
q = outward upper bound of max_row sum_col abs(M[row,col])
```

are interval operations. The implementation uses these sufficient criteria:

1. If `0` is excluded from `F(X)` in either coordinate: **no root** in `X`.
2. If `K ∩ X` is empty: **no root** in `X`. Every root in `X` must belong to
   `K`, by the mean-value integral on this convex box.
3. If `K ⊆ X` and `C` is proven nonsingular: **a root exists**, by Brouwer
   applied to `T(x)=x-CF(x)`. Non-strict inclusion is sufficient for this
   self-map criterion; strict inclusion is not assumed implicitly.
4. If, in addition, `q<1`: **exactly one root exists** in `X`, by contraction
   in the infinity norm. The Jacobian at that root is nonsingular, so the
   algebraic root is simple. The root belongs to `K ∩ X`.

The matrix and derivative must be defined throughout the tested box. Failure
to enclose a denominator, singular/uncertified `C`, overflow, or failure of
inclusion produces **unknown**. A small residual, small rectangle, successful
Newton iteration, or contraction without a self-map is never substituted for
existence. A root on the boundary may remain unknown. A partial `K ∩ X`
returned with `status: unknown` is only a conditional narrowing of possible
roots, not an existence assertion.

`verifyRootBox` returns an interval-confirmed result only for one of the
sufficient conclusions above, with the criterion, original test box, operator,
matrix, contraction bound where finite, and a proof reference. The synchronous
single-box API uses at most two bounded AST-jet evaluations; global search is
cooperative.

## Polynomial degree, global bound and completeness

The extraction builds exact polynomial numerator/denominator arrays from the
same unsimplified AST. Coefficients are normalized Gaussian rationals;
trailing coefficients are removed only when **exactly zero**. It records a
degree and serialized exact nonzero leading coefficient. The convention for
the zero polynomial is degree `-1`.

For a nonconstant polynomial `H(z)=a_n z^n+...+a_0`, a Cauchy bound is

```
|z| < B = 1 + max(k<n) |a_k|/|a_n|.
```

An exact rational upper bound uses
`|a_k| <= |Re a_k|+|Im a_k|` and
`|a_n| >= max(|Re a_n|,|Im a_n|)>0`. Conversion of this rational to binary64
checks endpoint comparisons with BigInt; it does not trust a floating
quotient. The returned square `[-upper(B), upper(B)]²` contains every root.
Without a finite upper endpoint there is no global subdivision box;
completeness would still be possible from n admissible simple-root certificates.

The task uses approximate monic Durand–Kerner iterates and optional user
seeds, then tests candidate boxes against the **original** function. It may
refine certificates and bisect unclassified global boxes. Already certified
boxes are not rechecked during subdivision. Their enclosures must be pairwise
nonintersecting; duplicate/overlapping certificates are not counted twice.

**Global completeness** requires `n` pairwise disjoint enclosures, each with
its own existence + uniqueness/contraction proof, for the proven degree `n`.
The fundamental theorem of algebra then accounts for every root, including
multiplicity. Counting `n` numerical candidates is not a completeness test.

A nonzero constant equation has no roots. An identically zero equation has
all points of its original domain as solutions (`identity-on-domain`), rather
than an empty finite list. These are exact-symbolic algebraic results. An
identically zero domain guard gives `empty-domain`.

Repeated roots cannot meet the implemented simple-root contraction criterion.
They return partial/unknown results. There is no argument-principle count,
verified deflation, gcd removal or general multiplicity certification yet.
Near roots may be separated if binary64 intervals suffice; otherwise the
solver conservatively keeps unresolved boxes and does not claim completeness.

## Rational equations and original domains

For an AST represented as `P/Q`, solving against `w` forms the exact polynomial
`H=P-wQ`. A division by a rational expression also records that expression's
numerator as a nonzero guard, together with all child guards. Negative and
zero powers retain their respective original restrictions. No fraction or
removable singularity is cancelled.

Candidate roots of `H` are checked with interval AD of **the original f-w**,
including every original denominator on the entire verification box. A root
of a cleared numerator at a forbidden point cannot receive a certificate.
If `n` admissible simple roots are certified, degree counting proves
completeness for the original equation too. If clearing denominators introduced
forbidden numerator roots, this sufficient criterion may never reach `n`:
the task remains partial even if all admissible roots have in fact been found.
This deliberate limitation is preferable to accepting spurious roots. It can
later be improved with exact guard/gcd analysis and verified multiplicity counts.

`polynomial-roots` rejects variable denominator restrictions; use
`rational-roots` for functions with holes. Neither task parses a general system
of equations or arbitrary `=`; supply a function and an optional complex target.

## APIs and result semantics

```ts
const program = compileHolomorphic('a*z^2-1'); // Validation<HolomorphicProgram>
// program.value.bind({a: 2}) reuses syntax and derivative structure.
const prepared = prepareRootIsolationTask({
  schema: 1, id: 'solve-42', kind: 'polynomial-roots',
  source: 'a*z^2-1', parameters: {a: 2},
  options: {maxEvaluations: 5000},
});
if (prepared.ok) {
  const task = prepared.value;
  // Call a bounded step from an application event loop; yield between calls.
  const next = task.step(16);
  // task.cancel('obsolete') is observed at the next step boundary.
}
```

Registered algorithms: `holomorphic-interval-ad-v1`,
`complex-krawczyk-box-v1`, `complex-krawczyk-isolation-v1`.

`RootIsolationData` includes individual certificates, approximate candidates,
unresolved or unexplored boxes, source/parameters/target, degree/leading coefficient,
global bound, a separate completeness criterion, original domain restrictions,
limits and resource usage. Guard labels describe structural exclusions; the
source AST remains authoritative. Candidate `residual` is the approximate
**monic cleared-polynomial** residual, not an error bound for the original
rational equation. Nonfinite approximate values are omitted or `null`.

- `interval-confirmed` for the entire isolation result means global finite
  completeness is proven and every returned enclosure meets `targetWidth`.
- `uncertain` may contain valid individual certificates. `complete: true` may
  still occur in a partial result if completeness was proved but a requested
  enclosure width could not be reached. Width is an accuracy request, not a
  proof condition.
- `analytic` is reserved for exact constant/identity/empty-domain cases.
- Compilation/binding validation errors distinguish unsupported/nonholomorphic
  operations from malformed input. Task diagnostics distinguish original
  domain failures, boundary ambiguity, precision, coefficient/degree/algebra
  caps, evaluation budgets, output aggregation, and cancellation.

Requests/results are JSON-safe plain data: no AST, closures, BigInt, NaN or
infinite endpoints. Compiled programs remain in-process objects, never messages.
Request data is cloned and frozen; results retain the parameter values actually
used by the expression, rather than unrelated values from a shared scope. Repeated steps after completion/cancellation
return the same terminal result. Future Worker transport can reconstruct a task
from its request without changing the mathematics.

## Computation parameters

| Parameter | Default | Accepted bounds | Meaning |
| --- | ---: | --- | --- |
| `maxEvaluations` | 20000 | integer 1–50000 | Numerical polynomial + interval-jet evaluations |
| `maxIterations` | 80 | integer 1–200 | Approximate seed iterations; also caps candidate attempts at 32 |
| `maxDepth` | 24 | integer 0–32 | Binary subdivision depth |
| `targetWidth` | 1e-8 | finite 1e-300–1e100 | Maximum side width requested for each root enclosure |
| `approximateTolerance` | 1e-12 | finite 1e-16–1e-2 | Seed stopping criterion only |
| `maxDegree` | 16 | integer 1–32 | Intermediate as well as final polynomial degree |
| `maxCoefficientBits` | 4096 | integer 64–8192 | Exact reduced numerator/denominator bit length |
| `maxAlgebraOperations` | 20000 | integer 1–100000 | Bounded coefficient updates / AST construction units |

`step(work)` defaults to 32 and clamps to 1–64 cooperative units. One
Krawczyk unit uses at most two interval jets; one seed unit uses one bounded
polynomial evaluation. Refinement is capped at 16 attempts per certificate.
The syntax limits of 500 source characters / 150 AST nodes are unchanged.
Up to `2*maxDegree` initial guesses are accepted. Detailed unresolved output
is capped at 128 boxes; excess is conservatively covered by the global box,
with an explicit output-budget diagnostic. There is no silent omission of
unexplored space.

The task does not schedule itself or block until completion. Callers must yield
to their event loop between steps. Cancellation is cooperative, with no Worker,
server or scheduler added. Every exact arithmetic operand is bounded; exceeding
bit/degree/algebra/evaluation caps stops search rather than weakening a proof.

## Backend limitations

The rounding contract is the existing
[binary64 outward backend](verified-numerics-v0.6.1.md#rounding-contract).
Basic `+ - * /` use adjacent floats, not a fixed epsilon. New exact-rational
conversion validates bounds with integer comparisons. Numerical seeds,
preconditioner construction and `Math.sin/cos` used to place initial seeds are
**not** certified computations and are not evidence.

Rectangular interval dependency, cancellation, underflow of denominator norms,
very large coefficients, and the finite spacing of binary64 can prevent proofs.
This implementation does not supply arbitrary-precision intervals or verified
transcendentals. No unsupported operation receives interval-confirmed status.
A certificate is a sufficient mathematical interval argument under the existing
IEEE-754 backend contract, not a claim of a machine-checked theorem prover.

## Verification and next integration

The regression tests include analytic linear/quadratic/unity roots; exact
Gaussian coefficients and parameters; degree degeneration and exact decimals;
zero/constant polynomials; repeated and near-coincident roots; edge roots,
root-free boxes, singular preconditioners, original poles and holes, Joukowski,
overflow and precision floors; budgets, snapshotting, cancellation and JSON
round-trips, partial-result counters after cancellation, and serialization with a
large shared parameter scope. An independent rational oracle parses binary strings instead of
using the implementation's bit decomposition or derivative builder, and checks
interval values/derivatives and a real matrix Krawczyk map against exact rational
values. Tests check negative cases as well as successful certificates.

The next integration step can use admissible certified preimages as **positive
membership** evidence for image regions. Proving nonmembership needs a complete
preimage search and verification of all source-domain constraints. A partial
root list is insufficient for that claim. Thin boundaries, repeated roots and
singular target values will need root counts/multiplicities or stronger interval
methods. None of those missing capabilities is simulated in the renderer here.

## Validation results (local)

- All **561 Vitest tests**, including **27 new solver/reference tests**, pass.
  The existing 534 tests and their assertions remain intact.
- TypeScript for the application and DOM-free core passes; production build passes.
  The existing JSXGraph dependency-eval and large-bundle warnings remain.
- Chromium: **57/57** browser tests pass. WebKit: **35/36** pass on the full
  local run; the existing active-editor function-popover test timed out waiting
  for the keyboard trigger and **passed unchanged when repeated alone**. Both
  new verified-root browser tests pass on both engines. No UI test was weakened.
- Local WebKit required isolated Debian libraries in `/tmp`; its launcher was
  configured to find those libraries. The system-cache-only host probe was
  bypassed locally. CI uses its normal Playwright dependency installation.
- In a warmed Chromium microbenchmark (9 batches of 10000 existing interval
  evaluations, `a*z^2+0.1` with varying a), median main time was **6.0 ms**,
  versus **5.7 ms** on this branch. This difference is within measurement noise,
  not a claimed speedup. A 30-run `z^5-1` solver sample took about **0.8 ms**
  median total CPU time, with a largest measured `step(8)` of **2.2 ms**; one
  solve used 83 evaluations and 58 algebra units, with no subdivision. These
  small-case timings are not latency guarantees for worst-case inputs.

The PR checks provide the independent clean-install run. Global multiplicity
counts, higher-precision intervals and renderer integration remain follow-up work.
