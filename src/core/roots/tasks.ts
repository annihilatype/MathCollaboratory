import type { ComputationTask, TaskStep } from '../tasks';
import { isSerializable } from '../serialization';
import { validComplexParameter } from '../parameters';
import { diagnosis, type Diagnostic } from '../diagnostics';
import { diagnosticOf, type MathResult, type Validation } from '../results';
import type { ComplexCoordinate } from '../types';
import * as R from '../interval/real';
import * as C from '../interval/complex';
import { compileHolomorphic, bindHolomorphic, type HolomorphicProgram, type BoundHolomorphic } from './holomorphic';
import { validateRootOptions } from './options';
import { extractPolynomial, isZero, numericalCoefficients, type PolynomialModel } from './polynomial';
import { serialize } from './exact';
import { boxWidth, midpoint, inspectRootBox, ROOT_EVIDENCE } from './krawczyk';
import * as N from './numerical';
import type { RootRequest, RootOptions, RootIsolationData, RootBox, RootCertificate, RootBoxAnalysis } from './types';
const freeze = (v: unknown): void => { if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
} };
const failed = (message: string): Validation<never> => ({ ok: false, diagnostic: diagnosis('syntax', 'invalid-root-task', message) });
export function prepareRootIsolationTask(request: RootRequest): Validation<ComputationTask<RootIsolationData, RootRequest>> {
    if (!isSerializable(request) || !request || request.schema !== 1 || !['polynomial-roots', 'rational-roots'].includes(request.kind) || typeof request.id !== 'string' || !request.id || request.id.length > 128)
        return failed('Нужна сериализуемая задача polynomial-roots или rational-roots с идентификатором.');
    const options = validateRootOptions(request.options);
    if (!options.ok)
        return options;
    const p = request.parameters === undefined ? {} : request.parameters, t = request.target === undefined ? { re: 0, im: 0 } : request.target;
    if (!p || typeof p !== 'object' || Array.isArray(p) || Object.entries(p).some(([k, v]) => !validComplexParameter(k) || typeof v !== 'number' || !Number.isFinite(v)) || !t || ![t.re, t.im].every(Number.isFinite))
        return failed('Параметры и цель должны быть конечными числами; имена параметров не должны быть зарезервированы.');
    if (request.initialGuesses !== undefined && (!Array.isArray(request.initialGuesses) || request.initialGuesses.length > 2 * options.value.maxDegree || request.initialGuesses.some(z => !z || !N.finite(z))))
        return failed('Недопустимые начальные приближения.');
    // A worker-style owned snapshot prevents edits in caller data from changing a job.
    const input = JSON.parse(JSON.stringify(request)) as RootRequest;
    freeze(input);
    const compiled = compileHolomorphic(input.source);
    if (!compiled.ok)
        return compiled;
    const bound = bindHolomorphic(compiled.value, input.parameters, options.value);
    if (!bound.ok)
        return bound;
    return { ok: true, value: createTask(input, options.value, compiled.value, bound.value) };
}
function createTask(input: RootRequest, options: RootOptions, program: HolomorphicProgram, bound: BoundHolomorphic): ComputationTask<RootIsolationData, RootRequest> {
    const target = input.target ?? { re: 0, im: 0 }, resources = { evaluations: 0, algebraOperations: 0, iterations: 0, subdivisions: 0 };
    // Only relevant values are needed to replay a certificate. An unrelated
    // large application-wide scope must not overflow the result's JSON budget.
    const parameters: Record<string, number> = {};
    for (const name of program.document.parameters) parameters[name] = input.parameters![name];
    const data: RootIsolationData = { algorithm: 'complex-krawczyk-isolation-v1', source: { ...program.document.source }, parameters, target: { ...target }, degree: null, rootBound: null, domainRestrictions: [], solutionKind: 'unknown', confirmed: [], candidates: [], unresolved: [], complete: false, completeness: { criterion: 'not-proved', degree: null, confirmedSimpleRoots: 0 }, resources, limits: { ...options } };
    let exhausted = false, analytic = false, final: TaskStep<RootIsolationData> | undefined, cancelled: string | undefined, failureReason: Diagnostic | undefined;
    const diagnostic = (kind: Diagnostic['kind'], code: string, message: string) => diagnosis(kind, code, message);
    function tick() { if (resources.evaluations >= options.maxEvaluations) {
        exhausted = true;
        throw new R.IntervalFailure('budget', 'root-evaluation-budget', 'Исчерпан бюджет вычислений корней.');
    } resources.evaluations++; }
    function unresolved(box: RootBox | null, reason: Diagnostic) {
        // Keep a conservative covering box if detailed output reaches its own cap.
        if (data.unresolved.length < 128)
            data.unresolved.push({ box, reason });
        else if (data.unresolved.length === 128)
            data.unresolved.push({ box: data.rootBound, reason: diagnostic('budget', 'root-output-budget', 'Остальные неопределённые ячейки объединены в глобальное ограждение.') });
    }
    function result(): MathResult<RootIsolationData> {
        data.completeness.confirmedSimpleRoots = data.confirmed.length;
        const budget = { limit: options.maxEvaluations, used: resources.evaluations, unit: 'evaluations' as const, exhausted };
        if (analytic)
            return { kind: 'analytic', value: data, verification: { method: 'exact-symbolic', identity: data.completeness.criterion, assumptions: ['Точные гауссовы рациональные коэффициенты; исходные знаменатели не сокращены.'], backend: 'bounded-gaussian-rational-v1' }, diagnostics: [] };
        if (data.complete && data.confirmed.every(r => r.targetMet))
            return { kind: 'interval-confirmed', enclosure: data, verification: ROOT_EVIDENCE, diagnostics: [], budget };
        const reason = failureReason ?? (exhausted ? diagnostic('budget', 'root-evaluation-budget', 'Бюджет исчерпан; полнота или требуемое уточнение не доказаны.') : data.complete ? diagnostic('numeric', 'root-target-precision', 'Полнота доказана, но целевой размер ограждения не достигнут.') : diagnostic('uncertain', 'root-completeness-unproved', 'Полнота не доказана; кратные, близкие корни, особенности или недостаточная точность требуют дальнейшего анализа.'));
        return { kind: 'uncertain', partial: data, reason, diagnostics: [reason, ...data.unresolved.slice(0, 8).map(x => x.reason)], budget };
    }
    function inspect(box: RootBox) { return inspectRootBox(bound, box, target, undefined, tick); }
    function* refine(analysis: RootBoxAnalysis): Generator<void, RootCertificate> {
        let cert: RootCertificate = { enclosure: analysis.enclosure!, proof: analysis.proof!, targetMet: false };
        for (let i = 0; i < 16 && boxWidth(cert.enclosure) > options.targetWidth && !exhausted; i++) {
            yield;
            const next = inspect(cert.enclosure);
            if (next.status !== 'unique-root' || !next.enclosure || boxWidth(next.enclosure) >= boxWidth(cert.enclosure))
                break;
            cert = { enclosure: next.enclosure, proof: next.proof!, targetMet: false };
        }
        cert.targetMet = boxWidth(cert.enclosure) <= options.targetWidth;
        return cert;
    }
    function accept(cert: RootCertificate): boolean {
        for (const old of data.confirmed) {
            if (C.intersection(old.enclosure, cert.enclosure)) {
                // Overlap alone does not prove that both certificates refer to
                // the same root. Inclusion in a uniqueness box does.
                if (!C.includes(old.proof.box, cert.enclosure) && !C.includes(cert.proof.box, old.enclosure))
                    unresolved(cert.proof.box, diagnostic('uncertain', 'overlapping-root-enclosures', 'Ограждения пересекаются; различие или совпадение корней пока не доказано.'));
                return false;
            }
        }
        data.confirmed.push(cert);
        data.completeness.confirmedSimpleRoots = data.confirmed.length;
        return true;
    }
    function complete(degree: number): boolean {
        if (data.confirmed.length !== degree)
            return false;
        data.complete = true;
        data.completeness = { criterion: 'degree-and-disjoint-simple-roots', degree, confirmedSimpleRoots: degree };
        data.unresolved = [];
        return true;
    }
    function* run(): Generator<void, void> {
        try {
            const extraction = extractPolynomial(program, input.parameters ?? {}, target, input.kind, options);
            let model: PolynomialModel;
            for (;;) {
                if (resources.algebraOperations >= options.maxAlgebraOperations)
                    throw new R.IntervalFailure('budget', 'root-algebra-budget', 'Исчерпан бюджет точной полиномиальной алгебры.');
                const step = extraction.next();
                if (step.done) {
                    model = step.value;
                    break;
                }
                resources.algebraOperations++;
                yield;
            }
            data.degree = model.degree;
            data.rootBound = model.rootBound;
            data.domainRestrictions = model.domainRestrictions;
            data.solutionKind = 'finite';
            data.completeness.degree = model.degree;
            if (model.degree >= 0)
                data.leadingCoefficient = serialize(model.equation[model.degree]);
            if (model.guards.some(isZero)) {
                data.solutionKind = 'empty-domain';
                data.complete = true;
                data.completeness.criterion = 'empty-domain';
                analytic = true;
                return;
            }
            if (model.degree <= 0) {
                data.solutionKind = model.degree < 0 ? 'identity-on-domain' : 'finite';
                data.complete = true;
                data.completeness.criterion = model.degree < 0 ? 'identity-on-domain' : 'constant-equation';
                analytic = true;
                return;
            }
            const coefficients = numericalCoefficients(model.equation);
            let guesses: ComplexCoordinate[] = [...(input.initialGuesses ?? [])];
            if (coefficients) {
                let roots = N.seeds(coefficients);
                data.candidates = [...guesses, ...roots.filter(N.finite)].slice(0, 3 * options.maxDegree).map(z => ({ re: z.re || 0, im: z.im || 0, residual: null }));
                for (let iteration = 0; iteration < options.maxIterations; iteration++) {
                    const next: ComplexCoordinate[] = [];
                    let change = 0;
                    for (let j = 0; j < roots.length; j++) {
                        yield;
                        tick();
                        const z = roots[j], f = N.horner(coefficients, z);
                        let product: ComplexCoordinate = { re: 1, im: 0 };
                        for (let k = 0; k < roots.length; k++)
                            if (j !== k)
                                product = N.multiply(product, N.subtract(z, roots[k]));
                        const correction = N.divide(f, product), value = N.subtract(z, correction);
                        if (!N.finite(value)) {
                            next.push(z);
                            change = Infinity;
                        }
                        else {
                            next.push(value);
                            change = Math.max(change, Math.hypot(correction.re, correction.im));
                        }
                    }
                    roots = next;
                    resources.iterations++;
                    data.candidates = roots.filter(N.finite).map(z => ({ re: z.re || 0, im: z.im || 0, residual: null }));
                    if (change <= options.approximateTolerance)
                        break;
                }
                guesses.push(...roots.filter(N.finite));
            }
            guesses = guesses.slice(0, 3 * options.maxDegree);
            data.candidates = [];
            for (const z of guesses) {
                let residual: number | null = null;
                if (coefficients) {
                    yield;
                    tick();
                    const f = N.horner(coefficients, z), r = Math.hypot(f.re, f.im);
                    residual = Number.isFinite(r) ? r : null;
                }
                data.candidates.push({ re: z.re || 0, im: z.im || 0, residual });
                let radius = Math.max(1e-3 * Math.max(1, Math.abs(z.re), Math.abs(z.im)), options.targetWidth * 4);
                for (let attempt = 0; attempt < Math.min(32, options.maxIterations) && radius > 0 && !exhausted; attempt++, radius /= 4) {
                    const box = C.rectangle(R.interval(R.nextDown(z.re - radius), R.nextUp(z.re + radius)), R.interval(R.nextDown(z.im - radius), R.nextUp(z.im + radius)));
                    if (![box.re.lower, box.re.upper, box.im.lower, box.im.upper].every(Number.isFinite))
                        break;
                    yield;
                    const checked = inspect(box);
                    if (checked.status === 'unique-root') {
                        const cert = yield* refine(checked);
                        accept(cert);
                        break;
                    }
                    if (checked.status === 'no-root')
                        break;
                }
                if (complete(model.degree))
                    return;
            }
            if (!model.rootBound) {
                unresolved(null, diagnostic('numeric', 'root-bound-overflow', 'Не удалось представить глобальную границу корней конечными числами binary64.'));
                return;
            }
            const queue: {
                box: RootBox;
                depth: number;
            }[] = [{ box: model.rootBound, depth: 0 }];
            while (queue.length && !exhausted) {
                const { box, depth } = queue.pop()!;
                if (data.confirmed.some(c => C.includes(c.proof.box, box)))
                    continue;
                yield;
                const checked = inspect(box);
                if (checked.status === 'no-root')
                    continue;
                if (checked.status === 'unique-root') {
                    const cert = yield* refine(checked);
                    accept(cert);
                    if (complete(model.degree))
                        return;
                    continue;
                }
                if (exhausted) {
                    queue.push({ box, depth });
                    break;
                }
                if (depth >= options.maxDepth) {
                    unresolved(box, diagnostic('budget', 'root-depth-limit', `Достигнута максимальная глубина разбиения. ${checked.diagnostics[0]?.message ?? ''}`));
                    continue;
                }
                const re = box.re.upper - box.re.lower >= box.im.upper - box.im.lower, key = re ? 're' : 'im', mid = midpoint(box[key]);
                if (mid <= box[key].lower || mid >= box[key].upper) {
                    unresolved(box, diagnostic('numeric', 'root-subdivision-precision', 'В binary64 нет внутренней точки для дальнейшего разбиения.'));
                    continue;
                }
                resources.subdivisions++;
                queue.push({ box: { ...box, [key]: R.interval(box[key].lower, mid) }, depth: depth + 1 }, { box: { ...box, [key]: R.interval(mid, box[key].upper) }, depth: depth + 1 });
            }
            if (queue.length)
                unresolved(model.rootBound, diagnostic('budget', 'unexplored-root-boxes', 'Часть глобального прямоугольника не исследована.'));
            if (!data.complete && !data.unresolved.length)
                unresolved(model.rootBound, diagnostic('uncertain', 'degree-count-incomplete', 'Не получено degree попарно непересекающихся сертификатов; исключённые корни числителя не засчитываются.'));
        }
        catch (error) {
            failureReason = diagnosticOf(error, 'numeric');
            unresolved(data.rootBound, failureReason);
        }
    }
    const iterator = run();
    return { id: input.id, input, cancel: (reason = 'Расчёт отменён.') => { if (!final)
            cancelled = reason; }, step: (work = 32) => {
            if (final)
                return final;
            if (cancelled !== undefined) {
                const reason = diagnostic('cancelled', 'root-task-cancelled', cancelled);
                unresolved(data.rootBound, reason);
                final = { id: input.id, state: 'cancelled', result: { kind: 'uncertain', partial: data, reason, diagnostics: [reason], budget: { limit: options.maxEvaluations, used: resources.evaluations, unit: 'evaluations', exhausted } } };
                iterator.return();
                return final;
            }
            const count = Math.max(1, Math.min(64, Number.isFinite(work) ? Math.floor(work) : 32));
            for (let i = 0; i < count; i++) {
                const step = iterator.next();
                if (step.done) {
                    final = { id: input.id, state: 'completed', result: result() };
                    return final;
                }
            }
            return { id: input.id, state: 'pending', evaluations: resources.evaluations };
        } };
}
