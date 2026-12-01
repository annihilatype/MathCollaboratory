import {prepareIntervalSubdivision,type IntervalSubdivisionRequest} from './interval/subdivision';
import {mapRegion,type RegionImage} from './regions/transform';
import {imageMembership,createRegionTilingTask,analyzeSourceBox,type InversePlan,type RegionTilingTask} from './regions/inverse';
import type {Region} from './regions/model';
import {preparePredicateTiling,type PredicateSamplingRequest} from './regions/samplePredicate';
import {predicateMembership,compilePredicate,type PredicateRegion} from './regions/predicate';
import type {ComplexMapping} from './mapping/types';
import type {ComplexCoordinate,Viewport} from './types';
import {FLOAT64,approximate,uncertain,type MathResult} from './results';
import {contains} from './regions/model';
import {inputError} from './results';
import {diagnosis} from './diagnostics';
import {encloseHolomorphic,type HolomorphicProgram} from './roots/holomorphic';
import {verifyRootBox} from './roots/krawczyk';
import {prepareRootIsolationTask} from './roots/tasks';
import type {RootBox,RootRequest,Matrix2} from './roots/types';
import type {BoundHolomorphic} from './roots/holomorphic';
import type {RealScope} from './types';
export type AlgorithmCategory='analytic-transform'|'equation-solving'|'complex-preimages'|'interval-arithmetic'|'integration'|'differentiation'|'ode'|'geometry'|'adaptive-sampling';
export interface Algorithm<Input,Output>{id:string;category:AlgorithmCategory;description:string;execute:(input:Input)=>Output}
export function defineAlgorithm<I,O>(algorithm:Algorithm<I,O>):Readonly<Algorithm<I,O>>{return Object.freeze(algorithm);}
// Only implemented methods are registered. Future categories promise no capability.
export const mathAlgorithms={
 sourcePredicateSubdivision:defineAlgorithm({id:'source-predicate-subdivision-v1',category:'adaptive-sampling',description:'Исходные предикаты: интервальные доказательства ячеек и отдельно помеченная численная дискретизация.',execute:(input:PredicateSamplingRequest)=>preparePredicateTiling(input)}),
 verifiedHolomorphicDerivative:defineAlgorithm({id:'holomorphic-interval-ad-v1',category:'differentiation',description:'Интервальные значение и голоморфная производная исходного алгебраического AST.',execute:({program,box,parameters}:{program:HolomorphicProgram;box:RootBox;parameters?:RealScope})=>encloseHolomorphic(program,box,parameters)}),
 verifiedComplexRootBox:defineAlgorithm({id:'complex-krawczyk-box-v1',category:'equation-solving',description:'Достаточные интервальные критерии отсутствия, существования и единственности в прямоугольнике.',execute:({program,box,target,inverse}:{program:BoundHolomorphic;box:RootBox;target?:ComplexCoordinate;inverse?:Matrix2})=>verifyRootBox(program,box,target,inverse)}),
 verifiedRootIsolation:defineAlgorithm({id:'complex-krawczyk-isolation-v1',category:'equation-solving',description:'Пошаговая изоляция полиномиальных/рациональных корней с отдельным доказательством полноты.',execute:(input:RootRequest)=>prepareRootIsolationTask(input)}),
 verifiedRegionClassification:defineAlgorithm({id:'region-coefficients-interval-v1',category:'interval-arithmetic',description:'Верифицированная классификация заданных двоичных коэффициентов, без заявления о точности их прежней нормализации.',execute:({region,box,fallback=false}:{region:Region;box:import('./regions/inverse').Box;fallback?:boolean})=>analyzeSourceBox(region,box,fallback)}),
 verifiedSubdivision:defineAlgorithm({id:'region-predicate-interval-v1',category:'interval-arithmetic',description:'Проверка исходного AST области или прообраза с сохранением десятичных литералов.',execute:(input:IntervalSubdivisionRequest)=>prepareIntervalSubdivision(input)}),
 regionImage:defineAlgorithm<{region:Region|PredicateRegion;mapping:ComplexMapping},MathResult<RegionImage>>({id:'region-image-v1',category:'analytic-transform',description:'Аналитические семейства с переходом к обратному численному плану.',execute:({region,mapping})=>{
  const image=mapRegion(region,mapping);
  if(image.accuracy==='exact')return {...approximate(image),derivation:{kind:'analytic-formula',law:mapping.regionTransform?.kind??'analytic-region-law'}};
  if(image.accuracy==='approximate')return {...approximate(image),diagnostics:image.diagnostic?[image.diagnostic]:[]};
  const reason=image.diagnostic??diagnosis('operation','region-image-unavailable',image.notice);return {kind:'unsupported',reason,diagnostics:[reason]};
 }}),
 regionMembership:defineAlgorithm<{region:Region|PredicateRegion;point:ComplexCoordinate},MathResult<boolean>>({id:'region-membership-v1',category:'geometry',description:'Численная принадлежность модели или AST-предикату, без строгой сертификации.',execute:({region,point})=>{
  if(!Number.isFinite(point.re)||!Number.isFinite(point.im))return inputError(diagnosis('syntax','invalid-point','Координаты должны быть конечными.'));
  if(region.kind==='region')return approximate(contains(region,point));
  const compiled=compilePredicate(region.source);if(!compiled.ok)return inputError(compiled.diagnostic);
  const result=predicateMembership(compiled.value,point,region.parameters);
  return result.kind==='approximate'?approximate(result.value==='inside'):result.kind==='uncertain'?uncertain(result.reason):inputError(result.kind==='input-error'||result.kind==='unsupported'?result.reason:diagnosis('uncertain','predicate-membership','Принадлежность не установлена.'));
 }}),
 preimageMembership:defineAlgorithm<{plan:InversePlan;point:ComplexCoordinate},MathResult<boolean>>({id:'inverse-membership-v1',category:'complex-preimages',description:'Все допустимые ветви существующего обратного плана; эвристические допуски float64.',execute:({plan,point})=>{
  const result=imageMembership(plan,point);return result==='uncertain'?uncertain(diagnosis('uncertain','inverse-uncertain','Численная проверка прообразов не определила принадлежность.')):approximate(result==='inside');
 }}),
 regionSubdivision:defineAlgorithm<{plan:InversePlan;view:Viewport;unit:number;budget:number;pixelSize:number},RegionTilingTask>({id:'region-subdivision-v1',category:'adaptive-sampling',description:'Возобновляемое разбиение с ограниченным бюджетом, без интервальной сертификации.',execute:({plan,view,unit,budget,pixelSize})=>createRegionTilingTask(plan,view,unit,budget,pixelSize)}),
} as const;
export function availableAlgorithms(){return Object.values(mathAlgorithms).map(({id,category,description})=>({id,category,description}));}
export const mapRegionImage=mathAlgorithms.regionImage.execute;
export const checkImageMembership=mathAlgorithms.preimageMembership.execute;

export const checkRegionMembership=mathAlgorithms.regionMembership.execute;
