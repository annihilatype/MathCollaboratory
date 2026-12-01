import {test,expect,type Page,type Locator} from '@playwright/test';
import {OPERATIONS} from '../src/math/operations';
const field=(p:Page)=>p.locator('math-field[aria-label="Выражение 1"]');
const formula=(p:Page)=>p.locator('math-field[aria-label="Формула отображения"]');
const graph=(p:Page)=>p.locator('.source-slot .graph');
const layer=(p:Page)=>p.locator('.source-slot [data-predicate-id="complex-point"]');
async function input(f:Locator,value:string){await f.evaluate((e,value)=>{const m=e as HTMLElement&{value:string};m.value=value;m.dispatchEvent(new InputEvent('input',{bubbles:true}));},value);}
async function physical(p:Page,s:string){await field(p).evaluate(e=>{const m=e as HTMLElement&{executeCommand:(s:string)=>void};m.focus();m.executeCommand('selectAll');});await p.keyboard.press('Backspace');await p.keyboard.type(s,{delay:12});}
async function ready(p:Page){await expect(layer(p)).toHaveAttribute('data-quality','settled');await expect.poll(async()=>(await layer(p).getAttribute('data-sample-view'))===(await graph(p).getAttribute('data-viewport'))).toBe(true);}
async function filled(p:Page,x:number,y:number){return p.locator('.source-slot [data-predicate-fill]').evaluateAll((paths,[x,y])=>paths.some(path=>(path as SVGGeometryElement).isPointInFill(new DOMPoint(x,y))),[x,y]);}
test.beforeEach(async({page})=>{await page.setViewportSize({width:1366,height:900});await page.goto('/');await page.getByRole('switch',{name:'Комплексная плоскость',exact:true}).click();});

test('physical Re input and new set syntax survive MathLive export and reload',async({page})=>{
 await physical(page,'{Re(z)<1}');await expect(page.getByRole('alert')).toHaveCount(0);
 const latex=await field(page).evaluate(e=>(e as HTMLElement&{value:string}).value);expect(latex).toMatch(/operatorname.*Re/);expect(latex).toContain('lbrace');
 await page.reload();await expect(field(page)).toHaveJSProperty('value',latex);await expect(page.getByRole('alert')).toHaveCount(0);
 await input(field(page),'\\left\\lbrace\\operatorname{\\Re}(z^2+iz)<2,\\operatorname{Im}(z)>0\\right\\rbrace');await ready(page);expect(await filled(page,0,1)).toBe(true);expect(await filled(page,2,.1)).toBe(false);expect(await filled(page,0,-1)).toBe(false);
 await input(field(page),'\\{z:Re(z^2+iz)<2,Im(z)>0\\}');await ready(page);await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Re(z²)<1 covers all quadrants, keeps dashed branches, and resamples after pan and zoom',async({page,browserName})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await input(field(page),'{Re(z^2)<1}');await ready(page);await expect(layer(page)).toHaveAttribute('data-truncated','false');
 const id=await graph(page).getAttribute('id');
 async function check(){
  for(const [x,y] of [[-.5,-1],[.5,-1],[-.5,1],[.5,1]])expect(await filled(page,x,y)).toBe(true);
  for(const x of [-2,2])expect(await filled(page,x,0)).toBe(false);
  const strict=page.locator('.source-slot [data-predicate-boundary="strict"]');await expect(strict).toHaveAttribute('stroke-dasharray','6 5');
  const distances=await strict.evaluate((element)=>{const p=element as SVGGeometryElement,n=p.getTotalLength(),targets=[-.75,0,.75].flatMap(y=>[-1,1].map(s=>({x:s*Math.sqrt(1+y*y),y})));const d=targets.map(()=>Infinity);for(let i=0;i<=4096;i++){const point=p.getPointAtLength(n*i/4096);targets.forEach((v,j)=>d[j]=Math.min(d[j],Math.hypot(point.x-v.x,point.y-v.y)));}return d;});
  const unit=Number(await graph(page).getAttribute('data-unit-y'));for(const d of distances)expect(d*unit).toBeLessThan(1.5);
 }
 await check();for(const delta of [{deltaX:20,deltaY:14,deltaMode:0},{deltaY:-25,ctrlKey:true,deltaMode:0}]){const before=await layer(page).getAttribute('data-generation');await graph(page).dispatchEvent('wheel',delta);await expect(layer(page)).not.toHaveAttribute('data-generation',before!);await ready(page);await check();}expect(await graph(page).getAttribute('id')).toBe(id);
 const note=await page.locator('.predicate-note').boundingBox(),board=await graph(page).boundingBox();expect(note!.y+note!.height).toBeLessThanOrEqual(board!.y+1);expect(await graph(page).locator('[role="status"]').count()).toBe(0);
 const prefix=browserName==='chromium'?'':`${browserName}-`;await page.screenshot({path:`test-results/${prefix}universal-v063-light.png`});await page.getByRole('button',{name:'Тёмная тема',exact:true}).click();await ready(page);await page.screenshot({path:`test-results/${prefix}universal-v063-dark.png`});expect(errors).toEqual([]);
});

test('general predicates keep holes, unions and equality dimension without false certification',async({page})=>{
 await input(field(page),'{abs(sin(z))<0.7}');await ready(page);await expect(layer(page)).toHaveAttribute('data-method','numeric');await expect(layer(page)).toHaveAttribute('data-verified-cells','0');await expect(layer(page)).not.toHaveAttribute('data-result-kind','interval-confirmed');expect(await filled(page,0,0)).toBe(true);expect(await filled(page,1.5,0)).toBe(false);
 await input(field(page),'{(abs(z^2)<1 or abs((z-4)^2)<1),abs(z)>0.25}');await ready(page);expect(await filled(page,0,0)).toBe(false);expect(await filled(page,.5,0)).toBe(true);expect(await filled(page,4,.2)).toBe(true);
 await input(field(page),'{Re(z^2)=1}');await ready(page);expect(await filled(page,0,0)).toBe(false);await expect(page.locator('[data-predicate-boundary="inclusive"]')).not.toHaveAttribute('d','');
 await input(field(page),'{1/sqrt(z)>1}');await expect(page.getByRole('alert')).toContainText('только для вещественных');
 await input(field(page),'{z^2=1}');await expect(page.locator('.predicate-note')).toContainText('ограничение');await page.getByText('Подробности построения области',{exact:true}).click();await expect(page.locator('.predicate-note')).toContainText('визуализатора');
});

test('nested roots and fractions calculate through actual mapping editor exports',async({page})=>{
 await input(field(page),'z=1+i');await page.getByRole('switch',{name:'Отображение',exact:true}).click();
 for(const source of ['\\sin(\\exp(z^2)+iz)','\\sqrt{\\frac{z^2+1}{z-1}}+\\cos(z)','\\log(1+\\exp(z^2-iz))','\\sqrt{\\sqrt{z^2+1}}']){
  await input(formula(page),source);await expect(page.getByRole('alert')).toHaveCount(0);await expect(page.locator('.mapping-value')).toContainText('w =');
  const data=await formula(page).evaluate(async e=>{const latex=(e as HTMLElement&{value:string}).value,path='/src/core/index.ts',core=await import(path) as typeof import('../src/core/index');const p=core.compileMapping(latex);if(!p.ok)throw Error(p.diagnostic.message);return core.evaluateMapping(p.value,{re:1,im:1});});expect(data.kind).toBe('approximate');
 }
 await input(field(page),'{Re(z^2)<1}');await ready(page);await page.getByText('Численные подробности',{exact:true}).click();await expect(page.locator('.image-slot .image-note')).toContainText('v0.6.4');await expect(page.locator('.image-slot [data-geometry="region-image"]')).toHaveCount(0);
});

for(const mode of ['complex','real'] as const)test(`all ${mode} registry templates exported by MathLive compute in their advertised context`,async({page})=>{
 await input(field(page),'1');await field(page).click();await page.getByRole('button',{name:'⌨ Клавиатура',exact:true}).click();
 if(mode==='real')await page.getByRole('switch',{name:'Комплексная плоскость',exact:true}).click();
  for(const operation of OPERATIONS.filter(o=>mode==='complex'?o.complex:o.real)){
   await input(field(page),'');await field(page).click();await page.getByRole('button',{name:'Функции',exact:true}).click();await page.getByRole('dialog',{name:'Математические функции'}).getByRole('button',{name:`Вставить ${operation.name}`,exact:true}).click();await page.keyboard.type('.3');
   const latex=await field(page).evaluate(e=>(e as HTMLElement&{value:string}).value);
   const result=await page.evaluate(async({latex,mode})=>{const path='/src/core/index.ts',core=await import(path) as typeof import('../src/core/index');if(mode==='real'){const p=core.compileReal(latex);return p.ok?core.evaluateReal(p.value,1):p;}const p=core.compileComplex(latex);return p.ok?core.evaluateComplex(p.value):p;},{latex,mode});expect(result,`${operation.name}: ${latex}`).toMatchObject({kind:'approximate'});await expect(page.getByRole('alert')).toHaveCount(0);
  }
});

test('parameters, long saved expressions, cancellation and color edits keep the latest source',async({page})=>{
 const source=`{Re(${Array(70).fill('(z/1000)').join('+')})<a}`;await input(field(page),source);await ready(page);const generation=await layer(page).getAttribute('data-generation'),parses=await page.evaluate(async()=>{const path='/src/core/syntax/ast.ts';return (await import(path)).syntaxCacheStats().parses;});
 await page.locator('#slider-a').fill('1');await ready(page);await expect(layer(page)).not.toHaveAttribute('data-generation',generation!);expect(await page.evaluate(async()=>{const path='/src/core/syntax/ast.ts';return (await import(path)).syntaxCacheStats().parses;})).toBe(parses);
 const colorGeneration=await layer(page).getAttribute('data-generation');await page.getByLabel('Цвет объекта 1',{exact:true}).fill('#239f91');await expect(page.locator('.source-slot [data-predicate-fill=verified]')).toHaveAttribute('fill','#239f91');expect(await layer(page).getAttribute('data-generation')).toBe(colorGeneration);
 for(const s of ['{Im(sin(z^2))>0}','{Re(z^3)<1}','{Re(z^2)<1}'])await input(field(page),s);
 for(let i=0;i<5;i++)await graph(page).dispatchEvent('wheel',{deltaX:5,deltaY:3});await ready(page);expect(await filled(page,0,0)).toBe(true);
 await input(field(page),source);await ready(page);const latex=await field(page).evaluate(e=>(e as HTMLElement&{value:string}).value);expect(latex.length).toBeGreaterThan(500);await page.reload();await expect(field(page)).toHaveJSProperty('value',latex);await ready(page);await expect(page.getByRole('alert')).toHaveCount(0);
});
