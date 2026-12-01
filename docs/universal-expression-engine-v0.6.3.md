# Universal Expression Engine v0.6.3

## Scope and audit

The existing mathjs AST, allowlisted numerical closures, semantic documents,
interval backend, exact polynomial algebra and root solvers remain the engine.
There is no second evaluator, CAS, dependency, server, worker or storage service.
Compatibility entry points remain available.

The audit identified four independent restrictions:

1. MathLive can export nested registered names, including
   `\operatorname{\Re}`; the old wrapper substitution handled only some spellings.
2. The complex numerical evaluator and mapping binder independently rejected
   noninteger powers. Mapping analytical-planning limits were incorrectly also
   limits on numerical expressions.
3. Source areas were restricted by generalized-circle/sector recognition rather
   than the capabilities of their scalar operands.
4. Editor, parser and task ingress limits disagreed, while plain `iz` was treated
   as a parameter instead of the usual product.

The change separates these responsibilities. Recognizing an optimized family is
optional; accepting/evaluating a supported scalar expression does not require an
analytical region transformer.

## Data flow and module boundaries

```mermaid
flowchart LR
  ML[MathLive / physical and virtual keyboards] --> L[Checked LaTeX normalization]
  L --> D[MathDocument / cached immutable mathjs AST]
  D --> S[Semantic objects and domain restrictions]
  D --> E[Controlled numerical closures]
  D --> P[Typed predicate program]
  D --> I[Existing interval AST and exact decimal literals]
  P --> G[Specialized geometry where available]
  P --> T[Cooperative source-predicate task]
  I --> T
  E --> T
  T --> R[SVG adapter / compact status outside the board]
  D --> M[Existing mapping and inverse families]
  D --> V[v0.6.2 verified root algorithms]
```

`core/regions/predicate.ts` holds the mathematical model, independent of pixels,
React and JSXGraph. Its serializable `PredicateRegion` contains source notation,
a finite real-parameter snapshot and dimensional classification. Compilation and
parameter binding are separate. Changing coordinates or parameters does not
reparse the expression.

`core/regions/samplePredicate.ts` creates a serializable, cancellable,
cooperatively stepped task for a **source viewport**, not a new bounded definition
of the mathematical region. `regions/renderPredicate.ts` only schedules these
tasks and projects their world-coordinate paths. Pan/resize updates the SVG
matrix without recreating a board. Generations prevent stale tasks overwriting
new source/parameter/viewport results; visual color changes reuse samples.

The algorithm registry exposes source subdivision and predicate membership. The
existing region-image task accepts the new model but reports the specific image
algorithm limitation. Its old request type defaults and compatibility API remain.

## Supported scalar syntax and semantics

Registered complex operations may be nested recursively:

- `+ - * /`, integer, fractional and complex powers, parentheses, implicit
  multiplication, nested `frac`/`dfrac`/`tfrac`, square roots and moduli;
- `sin cos tan`, `asin acos atan` (and registered aliases), `sinh cosh tanh`;
- `exp`, `ln`, `log`, `sqrt`, `Re`, `Im`, `conj`, `abs`, `arg`/`Arg`;
- `z`, real parameters and the distinct constants `pi`, `e`, `i`.

`floor`, `ceil` and `round` remain available for real graphs only. No derivatives,
integrals or unregistered commands are advertised or enabled by this release.
The keyboard and popover continue to derive their available functions from the
existing operations registry. Registered `operatorname`, `mathop` and typography
wrappers, standard commands and plain text normalize to the same operation.
Unknown LaTeX commands and unknown function calls are rejected explicitly.

Examples accepted by the same recursive compiler:

```text
sin(exp(z^2)+iz)
sqrt((z^2+1)/(z-1))+cos(z)
exp(sin(z^2))+z^3/(z+i)
log(1+exp(z^2-iz))
abs(sin(z^2)+cos(z))/(1+abs(z))
Re(exp(z^2)+1/(z+i))
conj(sin(z))+z^2
sin(cos(exp(z^2+1)))
```

`ln` is natural logarithm; `log` is base 10, consistently with the existing UI.
Complex square roots, logarithms and noninteger powers use principal branches;
`Arg` has range `(-pi, pi]` and is undefined at zero. Negative-real inputs are
canonicalized consistently at signed zero before invoking fixed mathjs functions.
For powers, `0^q` is extended to zero when `Re(q)>0`; `0^0` and powers with
`Re(q)<=0` at zero are undefined. These conventions do not remove singularities
elsewhere in the original AST: for example `1/(1/z)` remains undefined at zero.
No simplifying cancellation is applied to user programs.

Every ordinary complex numerical result is `approximate` or `uncertain`, never
interval-confirmed. Literal overflow/nonzero decimal underflow and detectable
operation underflow/overflow produce precision diagnostics. Binary64 cannot in
general diagnose every cancellation or give a rigorous error bound; a finite
ordinary numerical answer is not a proof.

## Region syntax and typing

The primary notation is a standalone brace-delimited predicate:

```text
{Re(z)<1}
{1<abs(z)<3}
{Re(z^2+iz)<2, Im(z)>0}
{abs(z^3-2z+1)<3}
{abs((z^2+1)/(z-2))<4}
{(abs(z)<2 or abs(z-4)<1), Im(z)>0}
{abs(1/sqrt(z))>1, z notin [0,1]}
```

Top-level comma and `and` mean intersection; `or` means union. Parentheses group
logical expressions. Commas within function arguments or segment endpoints do
not split conditions. Ordered comparison chains mean conjunctions. Mixing an
ordered chain with equality must be written as separate conditions to avoid
ambiguous input. Escaped MathLive braces, fraction/exponent groups and ordinary
standalone braces are distinguished structurally.

Legacy `{z: ...}` syntax and previously supported unbraced simple geometry remain
valid, so old saves load unchanged. A new arbitrary predicate requires braces.
Primary angular predicates use principal `Arg`; legacy angular windows retain
the earlier cyclic-window convention (including lifted angles above `pi`). This
compatibility rule is deliberate; rewrite a legacy angular window carefully if
changing to primary syntax. Braces containing only a constant expression may
still be TeX grouping for existing point entries; they are not region syntax.

Ordered comparisons are permitted only when both operands are structurally known
to be real. Registry range/domain metadata, exact constant algebra and realness
rules establish this property; testing a few values never establishes it.
`1/sqrt(z)>1` explains why complex order is invalid. `abs(1/sqrt(z))>1` and
`Re(1/sqrt(z))>1` are accepted. This inference is conservative: more involved
identities may require an explicit `Re` or `abs`. Such a rejection is a type
limitation, not an automatic reinterpretation of the expression.

Predicate evaluation is three-valued (`inside`, `outside`, `unknown`). Boolean
combinations propagate unknown values conservatively with short circuiting.
The original expressions still evaluate in every relevant operand, preserving
holes even for algebraic realness identities.

## Automatic source visualization

1. Use existing exact-geometric-family representations when they apply. Their
   numerical coordinate coefficients retain their previous float64 semantics.
2. Otherwise try the existing outward interval predicate backend on each cell.
   Only a valid interval conclusion puts a cell in `verifiedInside` or
   `verifiedOutside`. Unsupported operations and singularities cannot confirm it.
3. Subdivide unknown cells with a level-order quadtree. Uniform numerical probes
   trigger at least a base screen resolution, not a proof of cell membership.
   Further refine bracketed boundaries, changed membership or undefined values.
   Keep `approximateInside`, `approximateOutside` and `unresolved` separate.

Numerical zero contours use bounded edge refinement, a residual screen and
predicate checks on both sides. Undefined/discontinuous sections stay gaps.
Shared endpoints are joined into polylines, avoiding dash phase restarts at every
cell. Exact grid-vertex intersections are deduplicated so a vertex hit does not
silently erase a valid boundary segment. Strict boundaries are dashed, inclusive
ones solid. Explicit excluded points and sampled excluded segments are annotated
when the complete predicate excludes them; a union filling an exclusion must not
inherit its cut.

A single real-valued equality is drawn as an approximate one-dimensional level
set, with no area fill. Unions of such levels are supported. General complex
equalities and intersections of multiple implicit equalities can define isolated
points or degenerate sets; their predicate is valid, but this source visualizer
reports a dimensional limitation rather than filling an area. Existing explicit
points and restricted circle/line geometry retain their specialized paths.

The image status describes the whole output, not the strongest component. A
hybrid tiling with interval-confirmed cells and approximate contours remains
approximate/uncertain. `cellVerification` records evidence for confirmed cells
only. The full tiling is `interval-confirmed` only if all visible cells are
interval-classified and there are no numerical contours, annotations or
unresolved portions. This statement concerns the requested source viewport only.

## Mappings versus complete area images

| Capability | v0.6.3 behavior |
|---|---|
| Parse a supported scalar composition | Recursive AST compilation |
| Evaluate it at a point | Approximate float64 / explicit undefined result |
| Map an existing point, circle, segment or curve | Existing bounded adaptive sampler, with additional principal-cut guards |
| Render a universal predicate on the z plane | Geometric, interval and approximate methods above |
| Map a previously supported specialized region | Existing analytic/inverse algorithms unchanged |
| Compute the full image of an arbitrary new predicate | Specific visualization-algorithm diagnostic; no fabricated w fill |
| Certify a transcendental operation interval | Unsupported; no new transcendental interval backend |

A finite curve sampler is not a proof of continuity. Principal-cut guards inspect
AST subexpressions, avoiding obvious false chords for square root/log/power and
inverse-trigonometric cuts even when screen scale hides their jumps. They can
leave conservative gaps and cannot discover every oscillation or singularity.
No transformed boundary is used as proof of the complete image interior.

The `ObjectRestriction` semantic contract keeps expression and predicate apart
for future `w=z^2{abs(z)<2}` syntax. Runtime trailing restrictions are not enabled
or advertised. Full predicate images, verified target-cell classification and
root-solver-assisted preimage coverage belong to v0.6.4.

## Resource limits and persistence

All ingress uses `core/limits.ts`: 16384 original code units, 65536 normalized
units, 2048 AST nodes, depth 512 and delimiter nesting 128. Parsing catches stack
exhaustion. Analytical mapping planning has its own 128-node budget: exceeding it
does not disable point/curve evaluation. These are protective upper bounds;
runtime budgets, not a five-operation limit, control repeated work.

Ordinary complex evaluation defaults to 20000 charged node/power steps per point
(configurable 1–1000000). A cached program owns no shared mutable per-call counter.
Source-task defaults are 8192 cells, 120000 evaluations, 2000000 AST-cost units,
depth 20, minimum 2 px and base probes 16 px. The desktop adapter uses 4 px settled
cells; during interaction it uses coarser 8 px / 1000-cell work, then refines after
200 ms idle. Tasks cap cells at 16000, evaluations at 200000 and cost at 20000000;
validated options are serialized with snapshots. Step quotas account for AST
cost, and rendering yields between bounded batches. These are work caps and soft
frame targets, not a hard real-time guarantee.

Source fills and contours use a few batched paths per object; no SVG rectangle is
created per quadtree cell. Exclusion annotations add small marker/path elements.
Compiled documents/ASTs and programs are bounded cached objects; coordinate
samples are task-local. Old jobs are cancelled on source/parameter/viewport
changes. Already verified cells are not subdivided again within a task. General
cross-viewport mathematical proof caching and Workers are future work.

Storage key and schema `version:1` remain unchanged; additive `syntaxVersion:2`
marks the interpretation of bare `iz`, `zi`, etc. as implicit products. For old
saves declaring such an identifier as a parameter, migration makes that name
explicit with `\mathrm{iz}` rather than changing its meaning. Repeated reloads do
not wrap it again. Other parameter names, real expressions, independent views,
invalid source records and mode states are retained. Oversized old records remain
editable and diagnosed rather than discarding all saved work.

## Limits and next stage

Approximate cells/contours can miss tiny components, thin strips, high-frequency
oscillations and degenerate levels. Uniform samples are never a certificate.
An unresolved cell may overlap approximate display fill; that fill explicitly has
no whole-cell guarantee. Screen refinement is finite and budget exhaustion is
reported. Closed boundaries are drawn but not converted into proven filled
pixels. Exclusion marks and numerical contour locations are approximate.

The interval backend supports the previous algebraic/polynomial/rational subset,
not general complex fractional powers, transcendental functions or branch cuts.
Complex repeated squares use the same outward real primitives on `x²-y²,2xy`,
tightening dependency across zero without changing their proof contract.
Exact polynomial decimal preservation, interval AD, Krawczyk isolation and
completeness semantics from v0.6.2 remain separate and unchanged.

Next: verified inverse coverage for universal target predicates, root enclosure
membership against source predicates, more rigorous boundary methods, interval
transcendentals with a justified backend, cache reuse between viewports and
optional worker execution using the existing serialized task boundaries.

## Verification and performance record

Regression coverage includes the mandatory scalar examples at negative, zero and
complex inputs; seeded generation of actual mathematical ASTs at 5, 10, 20 and 40
layers; registry-wide compositions; strict/inclusive boundaries, holes,
disconnected sets, poles, cut gaps, task limits/cancellation, legacy state and
long-source round trips. Generated AST values are compared to an independent
mathjs AST evaluator in tests only; hand-derived controls supplement that shared
numerical backend. The tightened complex powers are checked against independent
BigInt Gaussian-rational arithmetic, including rectangles crossing zero.
Source confirmed rectangles for `Re(z²)<1` are checked against analytic extrema.
Browser coverage uses physical MathLive input, every advertised registry template,
viewport changes, stale generations, parameters and persistence in both engines.

A local Node 24.22.3 run of `node scripts/benchmark-core.mjs origin/main`
(v0.6.2 `3fa2c7b`; seven warmed samples) produced these medians:

| Work | v0.6.2 | v0.6.3 |
|---|---:|---:|
| 50000 real samples | 16.449 ms | 18.122 ms |
| 10000 complex samples | 15.095 ms | 16.411 ms |
| 400 mapping parameter rebindings | 42.734 ms | 26.427 ms |
| 400 geometric parameter rebindings | 6.431 ms | 18.884 ms |

Checksums match; 100 further parameter bindings cause zero additional AST parses.
The geometric binding overhead includes conservative predicate type checking
before the specialized fast path, about 0.047 ms per binding in this run. The
ordinary real evaluator is unchanged apart from shared resource limits; small
JIT/timing differences are not evidence of a universal speedup or slowdown.
Complex per-point counters and precision guards have a measurable cost. This
microbenchmark is reproducible and is not a frame-time guarantee. Universal
predicates previously had no source construction to benchmark against.

`isSerializable` keeps its legacy default inspection budget (12000 scalar/object
entries, depth 40) for requests. Large bounded tiling responses can use its explicit
`SerializationBudget` overload (up to 1000000 entries, depth 128). JSON serializability
and the cost allowance of a particular validator are separate: exceeding the small
request inspection budget does not make an otherwise finite tiling non-JSON data.

## Screenshots

- [Source predicate with a strict boundary, light theme](screenshots/universal-v063-light.png)
- [The same source predicate, dark theme](screenshots/universal-v063-dark.png)
- [Composed principal-root mapping of a point and circle](screenshots/universal-v063-mapping.png)

A loaded Chromium source-task sample (viewport `[-6,5,6,-5]`, 60 px/unit,
minimum 4 px, `step(16)`) used 3413 cells / 24082 evaluations for `Re(z²)<1`
without exhausting the cell budget. Oscillatory `Im(sin(z²+1))>0` and
`Re(exp(z²)+1/(z+i))>1` reached 8192 cells and correctly remained uncertain.
Measured CPU totals were approximately 724 / 276 / 365 ms, spread across
214 / 512 / 512 cooperative calls; the largest cold/contended call was 190 ms.
These measurements do not establish hard frame latency. The UI adapter therefore
uses **one cell per task call**, batching cheap calls only within its soft 8 ms
frame budget. A single cell and initial compilation can still exceed that target;
verified transcendental acceleration and worker scheduling are not claimed here.
