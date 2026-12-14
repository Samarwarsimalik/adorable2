import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import Stripe from 'stripe';

const testUri=process.env.MONGO_TEST_URI;
test('replica-set store: editor, COD, Stripe webhook, inventory, roles, invoice, refund and scheduling',{skip:!testUri,timeout:110000},async()=>{
  const dbName='harbor_test_'+Date.now();
  const mongoUrl=new URL(testUri);
  mongoUrl.pathname='/'+dbName;
  const mongo=await mongoose.createConnection(mongoUrl.href).asPromise();
  const testKey='sk_test_local_mock';
  const webhookKey='whsec_local_mock';
  const stripe=new Stripe(testKey);
  const sessions=new Map(),keys=new Map(),refunds=new Map();
  let n=0;
  const provider=createServer(async(req,res)=>{
    const data=new URLSearchParams(Buffer.concat(await Array.fromAsync(req)).toString());
    const path=req.url.split('?')[0];
    const parts=path.split('/');
    if(path==='/geocoding'){
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({address:{house_number:'16',road:'Marine Road',city:'Mumbai',state:'Maharashtra',postcode:'400001'}}));return;
    }
    let result;
    const key=req.headers['idempotency-key'];
    if(parts[2]==='checkout'){
      if(!parts[4]){
        assert.equal(data.get('allowed_payment_method_types[0]'),'card');
        result=keys.get(key);
        if(!result){
          const id='cs_test_'+ ++n;
          result={id,status:'open',payment_status:'unpaid',amount_total:Number(data.get('line_items[0][price_data][unit_amount]')),
            currency:'inr',metadata:{orderId:data.get('metadata[orderId]')},url:'https://checkout.stripe.com/test/session/'+id};
          sessions.set(id,result);keys.set(key,result);
        }
      }else{result=sessions.get(parts[4]);if(parts[5]==='expire'&&result)result.status='expired';}
    }else if(parts[2]==='refunds'){
      if(parts[3])result=refunds.get(parts[3]);
      else if(req.method==='POST'){
        result=keys.get(key);
        if(!result){
          result={id:'re_test_'+ ++n,status:'pending',amount:Number(data.get('amount')),payment_intent:data.get('payment_intent'),
            metadata:{orderId:data.get('metadata[orderId]'),attempt:data.get('metadata[attempt]')}};
          refunds.set(result.id,result);keys.set(key,result);
        }
      }
    }
    res.writeHead(result?200:404,{'content-type':'application/json'});
    res.end(JSON.stringify(result||{error:{message:'Mock record missing'}}));
  });
  provider.listen(0,'127.0.0.1');await once(provider,'listening');
  const serverPort=4100, origin='http://localhost:'+serverPort;
  const env={...process.env,NODE_ENV:'test',PORT:String(serverPort),APP_ORIGIN:origin,MONGO_URI:mongoUrl.href,
    OTP_SECRET:'integration-test-secret-with-enough-length',DEMO_NOTIFICATIONS:'true',
    ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:'local administrator password',
    STRIPE_SECRET_KEY:testKey,STRIPE_WEBHOOK_SECRET:webhookKey,STRIPE_TEST_HOST:'127.0.0.1',STRIPE_TEST_PORT:String(provider.address().port),
    REVERSE_GEOCODE_URL:`http://127.0.0.1:${provider.address().port}/geocoding`,SMTP_HOST:'',TWILIO_ACCOUNT_SID:''};
  const seed=spawn(process.execPath,['server/seed.js'],{env,stdio:'inherit'});
  let app;
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGioAAAAASUVORK5CYII=','base64');
  try{
    assert.equal((await once(seed,'exit'))[0],0);
    app=spawn(process.execPath,['server/index.js'],{env,stdio:['ignore','pipe','inherit']});
    await Promise.race([once(app.stdout,'data'),once(app,'exit').then(()=>{throw Error('Application failed to start');})]);
    async function ask(path,method='GET',body,cookie,status=200){
      const raw=Buffer.isBuffer(body);
      const response=await fetch(origin+path,{method,headers:{origin,...(cookie?{cookie}:{}),...(body!==undefined?{'Content-Type':raw?'image/png':'application/json'}:{})},
        ...(body!==undefined?{body:raw?body:JSON.stringify(body)}:{})});
      const contentType=response.headers.get('content-type')||'';
      const data=contentType.includes('json')?await response.json():Buffer.from(await response.arrayBuffer());
      assert.equal(response.status,status,`${path} ${JSON.stringify(data).slice(0,300)}`);
      return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
    }
    async function hook(type,object,valid=true){
      const payload=JSON.stringify({type,data:{object}});
      const signed=stripe.webhooks.generateTestHeaderString({payload,secret:valid?webhookKey:'wrong'});
      return fetch(origin+'/api/webhooks/stripe',{method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':signed},body:payload});
    }
    const admin=(await ask('/api/auth/login','POST',{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD})).cookie;
    const password='a reliable customer password';
    const register=await ask('/api/auth/register','POST',{name:'Test Customer',email:'test@example.test',password});
    const buyer=(await ask('/api/auth/verify','POST',{email:'test@example.test',code:register.data.demoCode})).cookie;
    const guestLine={product:'0123456789abcdef01234567',variant:'standard',quantity:1};
    assert.deepEqual((await ask('/api/account/cart','PUT',{items:[guestLine],merge:true},buyer)).data,[guestLine]);
    await ask('/api/admin/products','GET',undefined,buyer,403);
    const photo=(await ask('/api/admin/media','POST',png,admin,201)).data;
    assert.deepEqual((await ask(photo.src)).data,png);
    const image={src:photo.src,alt:'A lantern'};
    const editorHtml=`<h2>Why this lantern</h2><table><tbody><tr><td>Brass</td></tr></tbody></table><img src="${photo.src}" alt="Lantern" width="380" data-caption="Brass lantern">`;
    const validated=(await ask('/api/admin/html/validate','POST',{html:editorHtml+'<script>bad()</script>'},admin)).data.html;
    assert(!validated.includes('<script>'));
    const product=(await ask('/api/admin/products','POST',{title:'Test lantern',slug:'test-lantern',status:'active',category:'Lighting',body:validated,
      images:[image],variants:[{id:'brass',label:'Brass',sku:'T-LAMP',price:50000,compare:60000,stock:3}]},admin,201)).data;
    assert.equal((await ask('/api/products/test-lantern')).data.body,validated);
    const projected=(await ask('/api/checkout/reverse','POST',{lat:19.076,lng:72.8777},buyer)).data;
    assert.equal(projected.street,'Marine Road');
    const shipping={name:'Test Customer',house:'16',street:'Marine Road',city:'Mumbai',region:'Maharashtra',postal:'400001',phone:'+919999999999'};
    const input={items:[{product:product._id,variant:'brass',quantity:1}],address:shipping,coupon:'WELCOME10'};
    const first=(await ask('/api/checkout/quote','POST',input,buyer)).data;
    assert.equal(first.amounts.discount,5000);
    const code=(await ask('/api/checkout/cod','POST',input,buyer)).data.demoCode;
    await ask('/api/orders','POST',{...input,method:'cod',code:code==='000000'?'111111':'000000',fingerprint:first.fingerprint,requestId:randomUUID()},buyer,400);
    const requestId=randomUUID();
    const codInput={...input,method:'cod',code,fingerprint:first.fingerprint,requestId,saveAddress:true};
    const cod=(await ask('/api/orders','POST',codInput,buyer,201)).data.order;
    assert.equal((await ask('/api/orders','POST',codInput,buyer,201)).data.order._id,cod._id);
    assert.equal(cod.payment,'due');assert.equal(cod.address.point,null);
    assert.equal((await ask('/api/me','GET',undefined,buyer)).data.addresses.length,1);
    const withPin={...input,address:{...shipping,point:{lat:19.076,lng:72.8777}}};
    const second=(await ask('/api/checkout/quote','POST',withPin,buyer)).data;
    const stripeInput={...withPin,method:'stripe',fingerprint:second.fingerprint,requestId:randomUUID()};
    const [card,duplicate]=await Promise.all([ask('/api/orders','POST',stripeInput,buyer,201),ask('/api/orders','POST',stripeInput,buyer,201)]);
    assert.equal(card.data.order._id,duplicate.data.order._id);
    assert.equal(card.data.order.address.point.lat,19.076);assert.equal(sessions.size,1);
    const checkout=[...sessions.values()][0];
    Object.assign(checkout,{status:'complete',payment_status:'paid',payment_intent:'pi_local'});
    assert.equal((await hook('checkout.session.completed',checkout,false)).status,400);
    for(let i=0;i<2;i++)assert.equal((await hook('checkout.session.completed',checkout)).status,200);
    const orderId=card.data.order._id;
    assert.equal((await ask('/api/orders/'+orderId,'GET',undefined,buyer)).data.payment,'paid');
    assert.equal((await ask('/api/orders/'+orderId+'/receipt','GET',undefined,buyer)).data.subarray(0,4).toString(),'%PDF');
    for(const action of ['processing','shipped','delivered']){
      await ask('/api/admin/orders/'+orderId,'PATCH',{action,carrier:'Test courier',number:'1234',url:'https://example.com/tracking'},admin);
    }
    await ask('/api/orders/'+orderId+'/request','POST',{kind:'return',reason:'Test return'},buyer);
    for(const action of ['approve_return','receive_return','refund'])await ask('/api/admin/orders/'+orderId,'PATCH',{action,restock:true},admin);
    const refund=[...refunds.values()][0];refund.status='succeeded';
    for(let i=0;i<2;i++)assert.equal((await hook('refund.updated',refund)).status,200);
    assert.equal((await ask('/api/orders/'+orderId,'GET',undefined,buyer)).data.payment,'refunded');
    assert.equal((await ask('/api/products/test-lantern')).data.variants[0].stock,2);
    const expireInput={...input,coupon:''};
    const expiringQuote=(await ask('/api/checkout/quote','POST',expireInput,buyer)).data;
    const expiring=(await ask('/api/orders','POST',{...expireInput,method:'stripe',fingerprint:expiringQuote.fingerprint,requestId:randomUUID()},buyer,201)).data.order;
    const expiredSession=sessions.get(expiring.stripeSession);expiredSession.status='expired';
    for(let attempt=0;attempt<2;attempt++)assert.equal((await hook('checkout.session.expired',expiredSession)).status,200);
    assert.equal((await ask('/api/orders/'+expiring._id,'GET',undefined,buyer)).data.payment,'expired');
    assert.equal((await ask('/api/products/test-lantern')).data.variants[0].stock,2);
    await ask('/api/orders/'+cod._id+'/request','POST',{kind:'cancel',reason:'Cancellation test'},buyer);
    await ask('/api/admin/orders/'+cod._id,'PATCH',{action:'accept_cancel'},admin);
    assert.equal((await ask('/api/products/test-lantern')).data.variants[0].stock,3);
    const editorMail='editor@example.test';
    const editorCode=(await ask('/api/auth/register','POST',{name:'Blog Editor',email:editorMail,password})).data.demoCode;
    const editorCookie=(await ask('/api/auth/verify','POST',{email:editorMail,code:editorCode})).cookie;
    const editorUser=(await ask('/api/me','GET',undefined,editorCookie)).data;
    await ask('/api/admin/users/'+editorUser.id,'PATCH',{role:'editor'},admin);
    await ask('/api/admin/posts','GET',undefined,editorCookie);
    await ask('/api/admin/orders','GET',undefined,editorCookie,403);
    await ask('/api/admin/products','GET',undefined,editorCookie,403);
    await ask('/api/admin/users/'+editorUser.id,'PATCH',{role:'staff'},admin);
    await ask('/api/admin/orders','GET',undefined,editorCookie);
    await ask('/api/admin/posts','GET',undefined,editorCookie,403);
    await ask('/api/admin/settings','GET',undefined,editorCookie,403);

    assert.equal((await ask('/api/orders','GET',undefined,admin)).data.some(order=>order._id===orderId),false);
    const post=(await ask('/api/admin/posts','POST',{slug:'future-post',title:'Future post',category:'Guides',status:'scheduled',
      publishAt:new Date(Date.now()+60000).toISOString(),excerpt:'Test brief',author:'Editor',body:'<h2>Story</h2>',featured:image},admin,201)).data;
    await ask('/api/posts/future-post','GET',undefined,null,404);
    await mongo.collection('posts').updateOne({slug:post.slug},{$set:{publishAt:new Date(Date.now()-1000)}});
    assert.equal((await ask('/api/posts/future-post')).data.title,'Future post');
    assert.match((await ask('/shop/test-lantern')).data.toString(),/application\/ld\+json/);
    assert.match((await ask('/sitemap.xml')).data.toString(),/future-post/);
    assert(await mongo.collection('outboxes').countDocuments({to:'test@example.test'})>=4);

    if(process.env.RUN_BROWSER_TEST==='1'){
      const {browserSmoke}=await import('./browser-smoke.mjs');
      await browserSmoke({origin,admin,buyer,png,product});
    }
  }finally{
    if(app&&app.exitCode===null){app.kill();await once(app,'exit');}
    provider.close();
    await mongo.dropDatabase();await mongo.close();
  }
});
