import {test} from 'node:test';
import assert from 'node:assert/strict';

test('the worker keeps observed inventory visible even when a scenario cannot be calculated', async()=>{
  let output;
  globalThis.self={postMessage:value=>{output=value}};
  try {
    await import('../../../components/sales/turnover/turnover-runner.js');
    self.onmessage({data:{asOf:'2026-05-01',settings:{},records:[
      {id:'A',name:'ソファ',category:'ソファ',purchaseDate:'2026-04-01',status:'stock',quantity:1,purchaseCost:null,currentPrice:30000}
    ]}});
    assert.equal(output.simulation.status,'unavailable');
    assert.equal(output.simulation.candidates[0].name,'ソファ');
    assert.equal(output.simulation.candidates[0].currentPrice,30000);
    assert.equal(output.simulation.candidates[0].candidate,false);
  } finally {delete globalThis.self;}
});
