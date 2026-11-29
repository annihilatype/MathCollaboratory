import {test,expect} from '@playwright/test';
test.beforeEach(async({page})=>{await page.goto('/');});
test('verified core isolates roots cooperatively in the browser without changing the editor',async({page})=>{
 const result=await page.evaluate(async()=>{
  const path='/src/core/index.ts',core=await import(path) as typeof import('../src/core/index');
  const input={schema:1 as const,id:'browser-roots',kind:'polynomial-roots' as const,source:'z^5-1'},prepared=core.prepareRootIsolationTask(JSON.parse(JSON.stringify(input)));
  if(!prepared.ok)throw new Error(prepared.diagnostic.message);
  let frames=0,largestStep=0;const start=performance.now();
  for(let i=0;i<10000;i++){
   const before=performance.now(),step=prepared.value.step(8);largestStep=Math.max(largestStep,performance.now()-before);
   if(step.state!=='pending'){
    const data=core.valueOf(step.result)!;
    return {kind:step.result.kind,complete:data.complete,roots:data.confirmed.length,serializable:core.isSerializable(step.result),roundTrip:JSON.stringify(JSON.parse(JSON.stringify(step.result)))===JSON.stringify(step.result),frames,largestStep,elapsed:performance.now()-start};
   }
   await new Promise<void>(resolve=>requestAnimationFrame(()=>{frames++;resolve();}));
  }throw new Error('Task did not terminate');
 });
 expect(result).toMatchObject({kind:'interval-confirmed',complete:true,roots:5,serializable:true,roundTrip:true});expect(result.frames).toBeGreaterThan(1);
 // A generous regression guard, not a mathematical or hard real-time guarantee.
 expect(result.largestStep).toBeLessThan(1000);
 await expect(page.getByRole('switch',{name:'Комплексная плоскость',exact:true})).not.toBeChecked();
});
test('browser core preserves poles and boundary uncertainty and cancels obsolete tasks',async({page})=>{
 const result=await page.evaluate(async()=>{
  const path='/src/core/index.ts',core=await import(path) as typeof import('../src/core/index');
  const box={re:{lower:-.1,upper:.1},im:{lower:-.1,upper:.1}},pole=core.compileHolomorphic('1/(1/z)'),multiple=core.compileHolomorphic('z^2');
  if(!pole.ok||!multiple.ok)throw new Error('Compile failed');
  const a=core.verifyRootBox(pole.value.bind(),box),b=core.verifyRootBox(multiple.value.bind(),box),task=core.prepareRootIsolationTask({schema:1,id:'cancel-browser',kind:'polynomial-roots',source:'(z-1)^3'});
  if(!task.ok)throw new Error(task.diagnostic.message);const pending=task.value.step(1);task.value.cancel('obsolete');const cancelled=task.value.step(64);
  return {pole:a.kind,multiple:b.kind,pending:pending.state,cancelled:cancelled.state,serializable:cancelled.state!=='pending'&&core.isSerializable(cancelled.result)};
 });
 expect(result).toEqual({pole:'uncertain',multiple:'uncertain',pending:'pending',cancelled:'cancelled',serializable:true});
});
