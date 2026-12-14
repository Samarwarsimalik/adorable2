import express from 'express';
import Stripe from 'stripe';
import PDFDocument from 'pdfkit';
import { randomUUID } from 'node:crypto';
import { Audit,Order,Product,User,getSettings,productPublic } from './models.js';
import { address,env,fail,hash,id,integer,list,optional,origin,rate,text,txn } from './core.js';
import { consumeCode,issueCod,permit,signed,validateCode } from './accounts.js';
import { notice } from './notify.js';

const stripe=env.STRIPE_SECRET_KEY?new Stripe(env.STRIPE_SECRET_KEY,{
  timeout:12000,maxNetworkRetries:2,
  ...(env.NODE_ENV==='test'&&env.STRIPE_TEST_HOST?{host:env.STRIPE_TEST_HOST,port:Number(env.STRIPE_TEST_PORT),protocol:'http'}:{})
}):null;
const money=amount=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(amount/100);
const event=(status,actor,note='')=>({status,actor,at:new Date(),note});

function itemsOf(raw) {
  const seen=new Set();
  return list(raw,'cart lines',40).map(row=>{
    const product=String(id(row?.product)),variant=text(row?.variant,'Variant',80), key=product+':'+variant;
    if(seen.has(key))fail(400,'Duplicate cart line.');
    seen.add(key);
    return {product,variant,quantity:integer(row.quantity,'Quantity',1,25)};
  });
}

export function priceBreakdown(lines,settings,postal,couponCode) {
  const subtotal=lines.reduce((sum,line)=>sum+line.price*line.quantity,0);
  const zone=(settings.zones||[]).find(row=>postal.startsWith(row.prefix.toUpperCase()));
  if(!zone) fail(400,'Delivery is unavailable for this postcode.');
  const code=(couponCode||'').trim().toUpperCase();
  const coupon=code&&(settings.coupons||[]).find(row=>row.code===code&&row.active&&(!row.expiresAt||+new Date(row.expiresAt)>Date.now()));
  if(code&&(!coupon||subtotal<(coupon.minimum||0)))fail(400,'Coupon is invalid or does not meet the minimum order value.');
  const discount=coupon?Math.min(subtotal,coupon.type==='percent'?Math.round(subtotal*coupon.amount/100):coupon.amount):0;
  const shipping=zone.freeAbove!=null&&subtotal-discount>=zone.freeAbove?0:zone.fee;
  const tax=Math.round((subtotal-discount+shipping)*(settings.taxBps||0)/10000);
  return {subtotal,discount,shipping,tax,total:subtotal-discount+shipping+tax,coupon:code||null,zone:zone.name,
    cod:settings.cod===true&&zone.cod===true};
}
async function quote(input,session) {
  const ship=address(input.address),selected=itemsOf(input.items);
  if(!selected.length)fail(400,'Your bag is empty.');
  const catalog=await Product.find({_id:{$in:selected.map(row=>row.product)},...productPublic}).session(session||null).lean();
  const byId=new Map(catalog.map(product=>[String(product._id),product]));
  const lines=selected.map(row=>{
    const product=byId.get(row.product), variant=product?.variants.find(v=>v.id===row.variant);
    if(!variant||variant.stock<row.quantity)fail(409,'An item is sold out or has insufficient stock. Review your bag.');
    return {...row,title:product.title,option:variant.label,sku:variant.sku,price:variant.price,
      returnsEligible:product.returnsEligible!==false};
  });
  const settings=await getSettings(session);
  const amounts=priceBreakdown(lines,settings,ship.postal,optional(input.coupon,'Coupon',40));
  const fingerprint=hash(JSON.stringify({ship,lines,amounts}));
  return {address:ship,lines,amounts,fingerprint};
}
async function takeStock(lines,session) {
  for(const line of lines) {
    const result=await Product.updateOne({_id:line.product,status:'active',variants:{$elemMatch:{id:line.variant,stock:{$gte:line.quantity},price:line.price}}},
      {$inc:{'variants.$.stock':-line.quantity,version:1}},{session});
    if(!result.modifiedCount)fail(409,'Inventory or price changed. Review the total again.');
    await Audit.create([{type:'stock_reserved',entity:line.product,detail:{sku:line.sku,quantity:line.quantity}}],{session});
  }
}
async function releaseStock(order,session) {
  if(order.stockReleased)return;
  for(const line of order.lines){
    await Product.updateOne({_id:line.product,'variants.id':line.variant},{$inc:{'variants.$.stock':line.quantity,version:1}},{session});
    await Audit.create([{type:'stock_released',entity:line.product,detail:{order:order._id,sku:line.sku,quantity:line.quantity}}],{session});
  }
  order.stockReleased=true;
}
async function applySession(checkout) {
  const orderId=checkout.metadata?.orderId;
  if(!orderId||!/^[a-f0-9]{24}$/i.test(orderId))return;
  await txn(async session=>{
    const order=await Order.findOne({_id:orderId,method:'stripe'}).session(session);
    if(!order||order.stripeSession&&order.stripeSession!==checkout.id)return;
    if(checkout.status==='complete'&&checkout.payment_status==='paid'){
      if(checkout.currency!=='inr'||checkout.amount_total!==order.amounts.total||typeof checkout.payment_intent!=='string')fail(409,'Stripe payment does not match the order.');
      if(!['awaiting','expired','cancelled'].includes(order.payment))return;
      const late=order.payment!=='awaiting';
      order.stripeSession=checkout.id;order.stripeIntent=checkout.payment_intent;order.paidAt=new Date();order.payment='paid';
      if(!late) order.fulfillment='confirmed';
      order.timeline.push(event(late?'late_payment_requires_refund':'confirmed','stripe'));
      await order.save({session});await notice(order,late?'payment_received_contact_support':'order_confirmed',session);
    }else if(checkout.status==='expired'&&order.payment==='awaiting'){
      await releaseStock(order,session);
      order.payment='expired';order.fulfillment='cancelled';order.stripeSession=checkout.id;
      order.timeline.push(event('checkout_expired','stripe'));
      await order.save({session});
    }
  });
}
async function openSession(order){
  if(!stripe)fail(503,'Stripe is not configured.');
  if(order.payment!=='awaiting')return {order};
  if(!order.stripeSession&&Date.now()>+order.expiresAt-31*60000)return {order};
  let checkout;
  try{
    checkout=order.stripeSession?await stripe.checkout.sessions.retrieve(order.stripeSession):
      await stripe.checkout.sessions.create({
        mode:'payment',allowed_payment_method_types:['card'],customer_email:order.email,
        expires_at:Math.floor(+order.expiresAt/1000),metadata:{orderId:String(order._id)},
        success_url:origin+'/account/orders/'+order._id,
        cancel_url:origin+'/account/orders/'+order._id,
        line_items:[{quantity:1,price_data:{currency:'inr',unit_amount:order.amounts.total,
          product_data:{name:'Harbor & Hearth order '+String(order._id).slice(-8).toUpperCase()}}}]
      },{idempotencyKey:'checkout-'+order._id});
  }catch(err){console.error('Stripe Checkout',err.type||err.name,err.code||'',err.param||'',err.requestId||'');fail(502,'Checkout could not open. Retry from your order details.');}
  const linked=await Order.updateOne({_id:order._id,payment:'awaiting',$or:[{stripeSession:null},{stripeSession:checkout.id}]},{$set:{stripeSession:checkout.id}});
  if(!linked.matchedCount||checkout.status!=='open'){await applySession(checkout);return {order:await Order.findById(order._id)};}
  return {order:await Order.findById(order._id),url:checkout.url};
}
async function applyRefund(refund){
  const orderId=refund.metadata?.orderId;
  if(!orderId||!/^[a-f0-9]{24}$/i.test(orderId)||!['succeeded','pending','requires_action','failed','canceled'].includes(refund.status))return;
  await txn(async session=>{
    const order=await Order.findOne({_id:orderId,method:'stripe',stripeIntent:refund.payment_intent,
      'amounts.total':refund.amount,refundAttempt:Number(refund.metadata.attempt),refund:{$nin:['succeeded','failed','canceled']}}).session(session);
    if(!order||order.refundId&&order.refundId!==refund.id)return;
    order.refundId=refund.id;order.refund=refund.status;order.refundUpdated=new Date();
    if(refund.status==='succeeded'){order.payment='refunded';order.timeline.push(event('refunded','stripe'));await notice(order,'refund_confirmed',session);}
    await order.save({session});
  });
}
export function stripeWebhook(app){
  app.post('/api/webhooks/stripe',express.raw({type:'application/json',limit:'256kb'}),async(req,res)=>{
    if(!stripe||!env.STRIPE_WEBHOOK_SECRET)fail(404,'Webhook disabled.');
    let evt;
    try{evt=stripe.webhooks.constructEvent(req.body,req.get('Stripe-Signature'),env.STRIPE_WEBHOOK_SECRET);}
    catch{fail(400,'Invalid webhook signature.');}
    if(['checkout.session.completed','checkout.session.expired'].includes(evt.type))await applySession(evt.data.object);
    if(['refund.created','refund.updated','refund.failed'].includes(evt.type)&&evt.data.object.metadata?.orderId){
      await applyRefund(await stripe.refunds.retrieve(evt.data.object.id));
    }
    res.json({received:true});
  });
}
function receipt(order,res) {
  if(!order.paidAt&&!['confirmed','processing','shipped','delivered'].includes(order.fulfillment))fail(409,'Receipt is available after order confirmation.');
  res.type('application/pdf').attachment(`harbor-order-${order._id}.pdf`);
  const doc=new PDFDocument({margin:55});
  doc.pipe(res);doc.fontSize(25).text('Harbor & Hearth').moveDown(0.25);
  doc.fontSize(13).text('Order invoice — '+String(order._id).toUpperCase()).moveDown();
  const a=order.address;
  doc.fontSize(11).text(a.name).text([a.house,a.street,a.city,a.region,a.postal].filter(Boolean).join(', ')).text(order.email).moveDown();
  for(const line of order.lines)doc.text(`${line.title} / ${line.option} (x${line.quantity}) — INR ${(line.price*line.quantity/100).toFixed(2)}`);
  doc.moveDown();
  for(const [key,label] of [['subtotal','Subtotal'],['discount','Discount'],['shipping','Delivery'],['tax','Tax'],['total','Total']])doc.text(`${label}: INR ${(order.amounts[key]/100).toFixed(2)}`);
  doc.moveDown().text(`Payment: ${order.method} · ${order.payment}`).end();
}
async function owned(req) {
  const order=await Order.findOne({_id:id(req.params.id),user:req.user._id});
  if(!order)fail(404,'Order not found.');
  return order;
}
async function issueRefund(order) {
  if(!stripe||!order.stripeIntent)fail(409,'Stripe payment reference is unavailable.');
  if(Date.now()-+order.refundAttemptedAt>23*3600000){
    if(order.refundId){await applyRefund(await stripe.refunds.retrieve(order.refundId));return;}
    for await(const item of stripe.refunds.list({payment_intent:order.stripeIntent,limit:100})){
      if(item.metadata?.orderId===String(order._id)&&Number(item.metadata.attempt)===order.refundAttempt){await applyRefund(item);return;}
    }
    fail(409,'Verify this refund in the Stripe Dashboard before proceeding.');
  }
  const result=await stripe.refunds.create({payment_intent:order.stripeIntent,amount:order.amounts.total,
    metadata:{orderId:String(order._id),attempt:String(order.refundAttempt)}},{idempotencyKey:`refund-${order._id}-${order.refundAttempt}`});
  await applyRefund(result);
}
export function orderRoutes(app) {
  app.post('/api/checkout/quote',signed,async(req,res)=>{res.json(await quote(req.body||{}));});
  app.post('/api/checkout/cod',signed,async(req,res)=>{
    await rate('cod:'+req.user._id,6);
    const staged=await quote(req.body||{});
    if(!staged.amounts.cod)fail(400,'Cash on delivery is unavailable at this address.');
    await rate('cod-phone:'+staged.address.phone,4);
    res.json(await issueCod(req.user,staged.address.phone,staged.fingerprint));
  });
  app.post('/api/orders',signed,async(req,res)=>{
    const input=req.body||{},requestId=text(input.requestId,'Checkout ID',80,16);
    if(!['stripe','cod'].includes(input.method))fail(400,'Choose a payment method.');
    if(input.method==='stripe'&&!stripe)fail(503,'Stripe is not configured.');
    const key={user:req.user._id,requestId};
    let order=await Order.findOne(key);
    const sameOrder = saved => {
      if(saved.method!==input.method||saved.fingerprint!==input.fingerprint)fail(409,'This checkout ID belongs to another quote.');
      return saved;
    };
    if(!order){
      const match=input.method==='cod'?await validateCode('cod:'+req.user._id,input.code,req.user._id):null;
      try{
        order=await txn(async session=>{
          const existing=await Order.findOne(key).session(session);
          if(existing)return sameOrder(existing);
          const priced=await quote(input,session);
          if(priced.fingerprint!==input.fingerprint)fail(409,'The quote changed. Review the new total.');
          if(priced.amounts.total<1&&input.method==='stripe')fail(400,'Online orders must have a positive total.');
          if(match){
            if(!priced.amounts.cod)fail(400,'Cash on delivery is unavailable.');
            const otp=await consumeCode(match,session);
            if(otp.payload.fingerprint!==priced.fingerprint)fail(409,'Address or items changed. Request another code.');
          }
          await takeStock(priced.lines,session);
          const cod=input.method==='cod';
          const [saved]=await Order.create([{...key,...priced,
            email:req.user.email,method:input.method,payment:cod?'due':'awaiting',fulfillment:cod?'confirmed':'awaiting_payment',
            returns:'none',refund:'none',expiresAt:cod?null:new Date(Date.now()+45*60000),
            timeline:[event(cod?'confirmed':'stock_reserved','customer')]}],{session});
          const updates={$set:{cart:[]}};
          if(input.saveAddress){
            const current=await User.findById(req.user._id).session(session);
            if(current.addresses.length<10)updates.$push={addresses:{...priced.address,id:randomUUID(),label:'Checkout address'}};
          }
          await User.updateOne({_id:req.user._id},updates,{session});
          if(cod)await notice(saved,'order_confirmed',session);
          return saved;
        });
      }catch(err){if(err.code!==11000)throw err;order=await Order.findOne(key);if(!order)throw err;}
    }
    sameOrder(order);
    res.status(201).json(order.method==='stripe'?await openSession(order):{order});
  });
  app.get('/api/orders',signed,async(req,res)=>res.json(await Order.find({user:req.user._id}).sort({createdAt:-1}).limit(100)));
  app.get('/api/orders/:id',signed,async(req,res)=>res.json(await owned(req)));
  app.get('/api/orders/:id/receipt',signed,async(req,res)=>receipt(await owned(req),res));
  app.post('/api/orders/:id/pay',signed,async(req,res)=>{const order=await owned(req);if(order.method!=='stripe')fail(400,'This order uses cash on delivery.');res.json(await openSession(order));});
  app.post('/api/orders/:id/refresh',signed,async(req,res)=>{
    const order=await owned(req);
    if(stripe&&order.stripeSession&&order.payment==='awaiting')await applySession(await stripe.checkout.sessions.retrieve(order.stripeSession));
    if(stripe&&order.refundId&&['pending','requires_action'].includes(order.refund))await applyRefund(await stripe.refunds.retrieve(order.refundId));
    res.json(await owned(req));
  });
  app.post('/api/orders/:id/request',signed,async(req,res)=>{
    const order=await owned(req),kind=req.body?.kind,reason=text(req.body?.reason,'Reason',400,3);
    if(!['cancel','return'].includes(kind))fail(400,'Select cancellation or return.');
    if(kind==='cancel'&&order.payment==='awaiting'&&order.stripeSession){
      if(!stripe)fail(503,'Payment service unavailable.');
      let checkout=await stripe.checkout.sessions.retrieve(order.stripeSession);
      if(checkout.status==='open'){
        try{checkout=await stripe.checkout.sessions.expire(checkout.id);}
        catch{checkout=await stripe.checkout.sessions.retrieve(checkout.id);}
      }
      await applySession(checkout);
      if(checkout.status==='expired')return res.json(await owned(req));
    }
    const settings=await getSettings();
    const updated=await txn(async session=>{
      const current=await Order.findOne({_id:order._id,user:req.user._id}).session(session);
      if(kind==='cancel'){
        if(current.payment==='awaiting'&&!current.stripeSession){
          await releaseStock(current,session);current.payment='cancelled';current.fulfillment='cancelled';
          current.timeline.push(event('cancelled','customer',reason));await notice(current,'order_cancelled',session);
        }else{
          if(!['confirmed','processing'].includes(current.fulfillment)||current.cancellation?.state==='pending')fail(409,'Cancellation is unavailable.');
          current.cancellation={state:'pending',reason};
          current.timeline.push(event('cancellation_requested','customer',reason));
        }
      }else{
        if(current.fulfillment!=='delivered'||current.payment!=='paid'||current.returns!=='none'||!current.lines.every(line=>line.returnsEligible)||
          +current.deliveredAt<Date.now()-(settings.returnDays||14)*86400000)fail(409,'This order is outside the return policy.');
        current.returns='requested';current.returnCase={reason};
        current.timeline.push(event('return_requested','customer',reason));
      }
      await current.save({session});return current;
    });
    res.json(updated);
  });
  const manage=permit('admin','staff');
  app.get('/api/admin/orders',signed,manage,async(req,res)=>res.json(await Order.find().sort({createdAt:-1}).limit(150)));
  app.get('/api/admin/orders/:id',signed,manage,async(req,res)=>{
    const order=await Order.findById(id(req.params.id));if(!order)fail(404,'Order not found.');res.json(order);
  });
  app.get('/api/admin/orders/:id/receipt',signed,manage,async(req,res)=>{
    const order=await Order.findById(id(req.params.id));if(!order)fail(404,'Order not found.');receipt(order,res);
  });
  app.patch('/api/admin/orders/:id',signed,manage,async(req,res)=>{
    const orderId=id(req.params.id),input=req.body||{},action=input.action,note=optional(input.note,'Note',400);
    const saved=await txn(async session=>{
      const order=await Order.findById(orderId).session(session);
      if(!order)fail(404,'Order not found.');
      if(action==='processing'&&order.fulfillment==='confirmed'&&order.cancellation?.state!=='pending')order.fulfillment='processing';
      else if(action==='shipped'&&order.fulfillment==='processing'&&order.cancellation?.state!=='pending'){
        let url=optional(input.url,'Tracking URL',500);
        if(url){try{const link=new URL(url);if(link.protocol!=='https:'||link.username||link.password)throw Error();url=link.href;}catch{fail(400,'Enter an HTTPS tracking URL.');}}
        order.tracking={carrier:text(input.carrier,'Courier',80),number:text(input.number,'Tracking number',100),url};
        order.fulfillment='shipped';await notice(order,'order_shipped',session);
      }else if(action==='delivered'&&order.fulfillment==='shipped'){
        order.fulfillment='delivered';order.deliveredAt=new Date();await notice(order,'order_delivered',session);
      }else if(action==='collect_cod'&&order.method==='cod'&&order.payment==='due'&&order.fulfillment==='delivered'){
        order.payment='paid';order.paidAt=new Date();
      }else if(['accept_cancel','reject_cancel'].includes(action)&&order.cancellation?.state==='pending'){
        order.cancellation={...order.cancellation,state:action==='accept_cancel'?'approved':'rejected',note};
        if(action==='accept_cancel'){await releaseStock(order,session);order.fulfillment='cancelled';if(order.payment==='due')order.payment='cancelled';await notice(order,'order_cancelled',session);}
        else await notice(order,'cancellation_declined',session);
      }else if(['approve_return','reject_return'].includes(action)&&order.returns==='requested'){
        order.returns=action==='approve_return'?'approved':'rejected';order.returnCase={...order.returnCase,note};await notice(order,action,session);
      }else if(action==='receive_return'&&order.returns==='approved'){
        order.returns='received';if(input.restock===true)await releaseStock(order,session);await notice(order,'return_received',session);
      }else if(action==='refund'&&req.user.role==='admin'&&order.payment==='paid'&&(order.fulfillment==='cancelled'||order.returns==='received')){
        if(order.method==='cod'){
          order.returnCase={...order.returnCase,refundReference:text(input.reference,'Confirmed transfer reference',120)};
          order.payment='refunded';order.refund='succeeded';order.refundUpdated=new Date();await notice(order,'refund_confirmed',session);
        }else if(['none','failed','canceled'].includes(order.refund)){
          order.refund='requesting';order.refundId=null;order.refundAttempt=(order.refundAttempt||0)+1;order.refundAttemptedAt=new Date();
        }else if(order.refund!=='requesting')fail(409,'A refund is already in progress.');
      }else fail(409,'That transition is unavailable.');
      order.timeline.push(event(action,String(req.user._id),note));
      await Audit.create([{actor:req.user._id,type:'order_'+action,entity:order._id,detail:{note}}],{session});
      await order.save({session});return order;
    });
    if(action==='refund'&&saved.method==='stripe')await issueRefund(saved);
    res.json(await Order.findById(orderId));
  });
}
export async function reconcile() {
  if(!stripe)return;
  const now=new Date();
  for(const order of await Order.find({method:'stripe',payment:'awaiting',expiresAt:{$lte:now}}).limit(25)){
    try{
      if(order.stripeSession)await applySession(await stripe.checkout.sessions.retrieve(order.stripeSession));
      else await txn(async session=>{
        const pending=await Order.findOne({_id:order._id,stripeSession:null,payment:'awaiting',expiresAt:{$lte:now}}).session(session);
        if(!pending)return;
        await releaseStock(pending,session);pending.payment='expired';pending.fulfillment='cancelled';
        pending.timeline.push(event('checkout_expired','system'));await pending.save({session});
      });
    }catch(err){console.error('Checkout reconciliation',err.type||err.name);}
  }
  for(const order of await Order.find({method:'stripe',refund:{$in:['requesting','pending','requires_action']}}).limit(25)){
    try{if(order.refundId)await applyRefund(await stripe.refunds.retrieve(order.refundId));else await issueRefund(order);}
    catch(err){console.error('Refund reconciliation',err.type||err.name);}
  }
}
