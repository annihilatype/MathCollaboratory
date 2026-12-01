import {branchContinuity} from './cuts';
import {EXPRESSION_LIMITS} from '../limits';
import {diagnosis} from '../diagnostics';
import {checkNumericLiterals} from '../syntax/numericLiterals';
import { describeRegionTransform } from '../regions/transform';
import { complex, type MathNode }  from 'mathjs';
import { complexSource, parseComplexAst, buildComplexEvaluator, evaluateComplexNode, isEuler } from '../evaluation/complex';
import type {ComplexMapping} from './types';
export function parseMapping(latex:string,parameters:Readonly<Record<string,number>>={}):ComplexMapping {
  const source=complexSource(latex).trim().replace(/^w\s*=\s*/, '');
  checkNumericLiterals(source);
  if(!source)throw new Error('Введите функцию от z, например z^2 или 1/z.');
  const value=bindMappingAst(parseComplexAst(source),parameters);value.definition={source:{text:latex,notation:'latex',role:'mapping'},parameters:{...parameters}};return value;
}
export function bindMappingAst(root:MathNode,parameters:Readonly<Record<string,number>>={}):ComplexMapping {
  const evaluate=buildComplexEvaluator(root,true,parameters);
  let cost=0;root.traverse(()=>cost++);
  const region=cost>EXPRESSION_LIMITS.analyticPlanningNodes?{diagnostic:diagnosis('budget','analytic-plan-budget','Формула вычисляется для точек и кривых. Бюджет поиска специализированного плана полного образа области превышен; общий механизм будет добавлен в v0.6.4.')}:describeRegionTransform(root,parameters);
  return {cost,continuous:branchContinuity(root,parameters),regionTransform:region.transform,regionDiagnostic:region.diagnostic,evaluate:z=>{
    try {
      if(!Number.isFinite(z.re)||!Number.isFinite(z.im))return null;
      const w=evaluate(complex(z.re,z.im));
      return Number.isFinite(w.re)&&Number.isFinite(w.im)?{re:w.re,im:w.im}:null;
    }catch{return null;}
  }};
}
