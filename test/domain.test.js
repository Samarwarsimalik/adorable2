import test from 'node:test';
import assert from 'node:assert/strict';
import {address,richHtml,newPassword,passwordMatches,passwordValue} from '../server/core.js';
import {priceBreakdown} from '../server/orders.js';
import {postEntry,productEntry} from '../server/catalog.js';

const image='/media/0123456789abcdef01234567';
test('editor keeps headings, tables, approved image metadata and code text',()=>{
  const input=`<h2>Guide</h2><h6>Notes</h6><table><tbody><tr><th colspan="2">Almond</th></tr><tr><td>25</td><td>34</td></tr></tbody></table><img src="${image}" alt="Desk" width="360" data-align="right" data-caption="From the workshop"><pre><code>&lt;h2&gt;</code></pre>`;
  const result=richHtml(input);
  for(const str of ['<h2>Guide</h2>','<h6>Notes</h6>','<table>', 'colspan="2"',image,'width="360"','data-align="right"','data-caption="From the workshop"','&lt;h2&gt;'])assert(result.includes(str),str);
});
test('editor strips dangerous attributes, URLs and embedded scripts',()=>{
  const result=richHtml('<a href="javascript:alert(3)">x</a><img src="https://external.invalid/a" alt="a"><script>alert(1)</script><p onmouseover="alert(2)">ok</p>');
  assert.equal(result,'<a>x</a><p>ok</p>');
});
test('pricing uses longest configured prefix, coupon, tax and exact amount',()=>{
  const settings={zones:[{prefix:'110',name:'Delhi',fee:1000,cod:true},{prefix:'',name:'Default',fee:2000}],cod:true,taxBps:500,
    coupons:[{code:'WELCOME10',active:true,type:'percent',amount:10,minimum:1000}]};
  assert.deepEqual(priceBreakdown([{price:5000,quantity:2}],settings,'110001','welcome10'),
    {subtotal:10000,discount:1000,shipping:1000,tax:500,total:10500,coupon:'WELCOME10',zone:'Delhi',cod:true});
  assert.throws(()=>priceBreakdown([{price:5000,quantity:2}],{...settings,zones:[]},'110001',''),/unavailable/);
  assert.throws(()=>priceBreakdown([{price:5000,quantity:2}],settings,'110001','bogus'),/Coupon/);
});
test('shipping permits manual entry and validates confirmed coordinates',()=>{
  const input={name:'Buyer',house:'1',street:'Street',postal:'110001',city:'Delhi',region:'Delhi',phone:'+919999999999'};
  assert.equal(address(input).point,null);
  assert.deepEqual(address({...input,point:{lat:25,lng:80}}).point,{lat:25,lng:80});
  assert.throws(()=>address({...input,point:{lat:91,lng:80}}),/location/);
});
test('editorial publication validates future scheduling and keeps draft status',()=>{
  const item={slug:'article',title:'Article',category:'Guides',excerpt:'Read it',author:'Editor',body:'<h2>Heading</h2>',featured:{src:image,alt:'Cover'}};
  assert.equal(postEntry({...item,status:'draft'}).publishAt,null);
  assert.throws(()=>postEntry({...item,status:'scheduled',publishAt:'2000-01-01'}),/future/);
  assert.equal(postEntry({...item,status:'scheduled',publishAt:new Date(Date.now()+30000).toISOString()}).status,'scheduled');
});
test('product rejects duplicate variants and invalid compare-at rates',()=>{
  const item={slug:'lamp',title:'Lamp',status:'active',category:'Lighting',body:'<h2>Details</h2>',images:[{src:image,alt:'A lamp'}]};
  const variant={id:'natural',label:'Natural',sku:'HH1',price:49900,stock:2};
  assert.equal(productEntry({...item,variants:[variant]}).variants[0].stock,2);
  assert.throws(()=>productEntry({...item,variants:[variant,variant]}),/unique/);
  assert.throws(()=>productEntry({...item,variants:[{...variant,compare:200}]}),/Compare/);
});
test('salted password hashes are distinct and verify only the correct password',async()=>{
  const password=passwordValue('a unique test passphrase');
  const one=await newPassword(password), two=await newPassword(password);
  assert.notEqual(one,two);
  assert(await passwordMatches(password,one));
  assert(!await passwordMatches('wrong password phrase',one));
});
