import {MathDiagnostic} from './diagnostics';
/** Shared ingress limits. Per-plot/task work budgets remain the primary cost control. */
export const EXPRESSION_LIMITS=Object.freeze({sourceLength:16384,normalizedLength:65536,astNodes:2048,depth:512,delimiters:128,analyticPlanningNodes:128});
export function checkSourceLength(source:string):void {
 if(source.length>EXPRESSION_LIMITS.sourceLength)throw new MathDiagnostic('budget','expression-length',`Выражение слишком длинное (максимум ${EXPRESSION_LIMITS.sourceLength} символов).`);
}
export function complexityError():MathDiagnostic{return new MathDiagnostic('budget','expression-complexity',`Выражение слишком сложное: максимум ${EXPRESSION_LIMITS.astNodes} узлов и глубина ${EXPRESSION_LIMITS.depth}.`);}
