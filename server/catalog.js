import express from 'express';
import { randomUUID } from 'node:crypto';
import { Audit,Draft,Media,Order,Post,Product,Settings,User,defaults,getSettings,postPublic,productPublic } from './models.js';
import { env,fail,id,image,images,integer,list,optional,rate,richHtml,seo,slug,text,txn } from './core.js';
import { permit,signed } from './accounts.js';

const content=permit('admin','editor'),admin=permit('admin');
const productFields={body:0,faqs:0,specs:0,features:0,related:0};
const twoFields=(values,label,max,key1,key2)=>list(values??[],label,max).map(row=>({
  [key1]:text(row?.[key1],key1,120),[key2]:text(row?.[key2],key2,800)
}));
export function productEntry(input) {
  const variants=list(input.variants,'variants',40).map(row=>({
    id:row.id?text(row.id,'Variant ID',80):randomUUID(),label:text(row.label,'Variant label',80),sku:text(row.sku,'SKU',80),
    price:integer(row.price,'Price',1,100000000),stock:integer(row.stock,'Stock',0,1000000),
    compare:row.compare==null?null:integer(row.compare,'Compare-at price',row.price+1,100000000)
  }));
  if(!variants.length)fail(400,'Add at least one variant.');
  if(new Set(variants.map(row=>row.id)).size!==variants.length||new Set(variants.map(row=>row.sku.toLowerCase())).size!==variants.length)fail(400,'Use unique variant SKUs and identifiers.');
  const status=input.status;
  if(!['draft','active','archived'].includes(status))fail(400,'Choose a product status.');
  const body=richHtml(input.body),gallery=images(input.images);
  if(status==='active'&&(!gallery.length||!body))fail(400,'Active products require a gallery image and description.');
  return {slug:slug(input.slug),title:text(input.title,'Product title',150),status,category:text(input.category,'Category',80),
    collection:optional(input.collection,'Collection',80),tags:list(input.tags??[],'tags',20).map(tag=>text(tag,'Tag',40)),
    summary:optional(input.summary,'Summary',400),body,images:gallery,variants,
    features:list(input.features??[],'features',30).map(row=>text(row,'Feature',250)),
    specs:twoFields(input.specs,'specifications',30,'name','value'),faqs:twoFields(input.faqs,'FAQs',20,'question','answer'),
    related:list(input.related??[],'related items',12).map(id),seo:seo(input.seo),returnsEligible:input.returnsEligible!==false};
}
export function postEntry(input,previous) {
  const status=input.status;
  if(!['draft','published','scheduled'].includes(status))fail(400,'Choose a publication status.');
  const body=richHtml(input.body), featured=image(input.featured);
  const publishAt=status==='scheduled'?new Date(input.publishAt):status==='published'?(previous?.publishAt&&+previous.publishAt<=Date.now()?previous.publishAt:new Date()):null;
  if(status==='scheduled'&&(!Number.isFinite(+publishAt)||+publishAt<=Date.now()))fail(400,'Choose a future publication date.');
  if(status!=='draft'&&(!body||!featured))fail(400,'Published articles require content and a featured image.');
  return {slug:slug(input.slug),title:text(input.title,'Post title',150),status,publishAt,category:text(input.category,'Category',80),
    tags:list(input.tags??[],'tags',20).map(tag=>text(tag,'Tag',40)),body,excerpt:text(input.excerpt,'Excerpt',400),
    author:text(input.author,'Author',100),featured,related:list(input.related??[],'related items',12).map(id),seo:seo(input.seo)};
}
function settings(input) {
  const categories=list(input.categories??[],'categories',80).map(value=>text(value,'Category',80));
  const collections=list(input.collections??[],'collections',80).map(value=>text(value,'Collection',80));
  const zones=list(input.zones??[],'shipping zones',60).map(row=>({
    name:text(row.name,'Zone name',80),prefix:optional(row.prefix,'Postcode prefix',15).toUpperCase(),fee:integer(row.fee,'Shipping fee',0,10000000),
    freeAbove:row.freeAbove==null?null:integer(row.freeAbove,'Free shipping threshold',0,100000000),cod:row.cod===true
  })).sort((a,b)=>b.prefix.length-a.prefix.length);
  const coupons=list(input.coupons??[],'coupons',100).map(row=>{
    const code=text(row.code,'Coupon code',40).toUpperCase();
    if(!/^[A-Z0-9_-]+$/.test(code)||!['fixed','percent'].includes(row.type))fail(400,'Use a valid coupon code and type.');
    const expiresAt=row.expiresAt?new Date(row.expiresAt):null;
    if(expiresAt&&!Number.isFinite(+expiresAt))fail(400,'Invalid coupon expiry.');
    return {code,type:row.type,amount:integer(row.amount,'Discount',1,row.type==='percent'?100:10000000),
      minimum:integer(row.minimum??0,'Minimum subtotal',0,100000000),expiresAt,active:row.active===true};
  });
  if(new Set(coupons.map(row=>row.code)).size!==coupons.length||new Set(zones.map(row=>row.prefix)).size!==zones.length)fail(400,'Coupon codes and zone prefixes must be unique.');
  return {categories:[...new Set(categories)],collections:[...new Set(collections)],zones,coupons,taxBps:integer(input.taxBps,'Tax basis points',0,10000),
    returnDays:integer(input.returnDays,'Return days',1,365),cod:input.cod===true};
}
function imageMagic(bytes,mime) {
  return Buffer.isBuffer(bytes)&&(
    (mime==='image/png'&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a')||
    (mime==='image/jpeg'&&bytes.subarray(0,3).toString('hex')==='ffd8ff')||
    (mime==='image/webp'&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'));
}

export function catalog(app){
  app.get('/api/products',async(req,res)=>res.json(await Product.find(productPublic,productFields).sort({updatedAt:-1}).limit(400).lean()));
  app.get('/api/products/:slug',async(req,res)=>{
    const item=await Product.findOne({...productPublic,slug:req.params.slug}).lean();
    if(!item)fail(404,'Product not found.');
    const filter=item.related.length?{_id:{$in:item.related}}:{category:item.category,_id:{$ne:item._id}};
    res.json({...item,relatedItems:await Product.find({...productPublic,...filter},productFields).limit(4).lean()});
  });
  app.get('/api/posts',async(req,res)=>res.json(await Post.find(postPublic(),{body:0}).sort({publishAt:-1}).limit(250).lean()));
  app.get('/api/posts/:slug',async(req,res)=>{
    const item=await Post.findOne({...postPublic(),slug:req.params.slug}).lean();
    if(!item)fail(404,'Article not found.');
    const filter=item.related.length?{_id:{$in:item.related}}:{category:item.category,_id:{$ne:item._id}};
    res.json({...item,relatedItems:await Post.find({...postPublic(),...filter},{body:0}).limit(4).lean()});
  });
  app.get('/api/config',async(req,res)=>{
    const cfg=await getSettings();
    res.json({collections:cfg.collections,categories:cfg.categories,returnDays:cfg.returnDays,online:Boolean(env.STRIPE_SECRET_KEY),cod:cfg.cod,
      map:{tile:env.MAP_TILE_URL||'https://tile.openstreetmap.org/{z}/{x}/{y}.png',attribution:env.MAP_TILE_ATTRIBUTION||'© OpenStreetMap contributors',reverse:Boolean(env.REVERSE_GEOCODE_URL)}});
  });
  app.post('/api/checkout/reverse',signed,async(req,res)=>{
    await rate('reverse-global',12,1);
    await rate('reverse:'+req.user._id,5,1);
    const {lat,lng}=req.body||{};
    if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lng)||Math.abs(lng)>180)fail(400,'Invalid pin.');
    if(!env.REVERSE_GEOCODE_URL)fail(503,'Address lookup is unavailable. Manually enter the address.');
    const url=new URL(env.REVERSE_GEOCODE_URL);
    if(url.protocol!=='https:'&&env.NODE_ENV!=='test')fail(503,'Address lookup requires a secure endpoint.');
    url.searchParams.set('lat',String(lat));url.searchParams.set('lon',String(lng));url.searchParams.set('format','jsonv2');
    if(env.REVERSE_GEOCODE_KEY)url.searchParams.set('key',env.REVERSE_GEOCODE_KEY);
    try{
      const result=await fetch(url,{headers:{'User-Agent':'HarborAndHearthCheckout/1.0'},signal:AbortSignal.timeout(6500),redirect:'error'});
      if(!result.ok)throw Error();
      const {address:a}=await result.json();if(!a)throw Error();
      res.json({house:a.house_number||'',street:a.road||a.pedestrian||'',city:a.city||a.town||a.village||a.county||'',region:a.state||'',postal:a.postcode||''});
    }catch{fail(502,'Could not look up this pin. Enter the address manually.');}
  });
  app.get('/media/:id',async(req,res)=>{
    const item=await Media.findById(id(req.params.id)).select('+data');
    if(!item)return res.sendStatus(404);
    res.set('Cache-Control','public, max-age=31536000, immutable').type(item.mime).send(item.data);
  });
  app.post('/api/admin/html/validate',signed,content,(req,res)=>res.json({html:richHtml(req.body?.html)}));
  app.get('/api/admin/media',signed,content,async(req,res)=>{
    const rows=await Media.find().sort({createdAt:-1}).limit(200).lean();
    res.json(rows.map(row=>({...row,src:'/media/'+row._id})));
  });
  app.post('/api/admin/media',signed,content,express.raw({type:['image/png','image/jpeg','image/webp'],limit:'5mb'}),async(req,res)=>{
    const mime=req.get('content-type'),data=req.body;
    if(!imageMagic(data,mime))fail(400,'Choose a JPG, PNG or WebP image under 5 MB.');
    const item=await Media.create({mime,data,bytes:data.length,name:optional(req.get('X-File-Name'),'Filename',180)||'Image',alt:'',caption:''});
    res.status(201).json({id:item._id,src:'/media/'+item._id,name:item.name,alt:'',caption:''});
  });
  app.patch('/api/admin/media/:id',signed,content,async(req,res)=>{
    const item=await Media.findByIdAndUpdate(id(req.params.id),{alt:optional(req.body?.alt,'Alt text',180),caption:optional(req.body?.caption,'Caption',250)},{returnDocument:'after'});
    if(!item)fail(404,'Image not found.');
    res.json({...item.toObject(),src:'/media/'+item._id});
  });

  app.get('/api/admin/drafts/:key',signed,content,async(req,res)=>{
    const record=await Draft.findOne({user:req.user._id,key:text(req.params.key,'Draft ID',90),expires:{$gt:new Date()}}).lean();
    res.json(record?.value||null);
  });
  app.put('/api/admin/drafts/:key',signed,content,async(req,res)=>{
    await Draft.updateOne({user:req.user._id,key:text(req.params.key,'Draft ID',90)},{$set:{value:req.body,expires:new Date(Date.now()+30*86400000)}},{upsert:true});
    res.json({ok:true});
  });
  app.delete('/api/admin/drafts/:key',signed,content,async(req,res)=>{
    await Draft.deleteOne({user:req.user._id,key:text(req.params.key,'Draft ID',90)});res.json({ok:true});
  });
  for(const [key,Model,parse,guard] of [['products',Product,productEntry,admin],['posts',Post,postEntry,content]]){
    app.get('/api/admin/'+key,signed,guard,async(req,res)=>res.json(await Model.find().sort({updatedAt:-1}).limit(400).lean()));
    app.get('/api/admin/'+key+'/:id',signed,guard,async(req,res)=>{
      const item=await Model.findById(id(req.params.id)).lean();if(!item)fail(404,'Item not found.');res.json(item);
    });
    app.post('/api/admin/'+key,signed,guard,async(req,res)=>{
      const created=await txn(async session=>{
        const [item]=await Model.create([parse(req.body||{})],{session});
        await Audit.create([{actor:req.user._id,type:key+'_create',entity:item._id,detail:{status:item.status}}],{session});
        return item;
      });res.status(201).json(created);
    });
    app.put('/api/admin/'+key+'/:id',signed,guard,async(req,res)=>{
      const itemId=id(req.params.id),input=req.body||{};
      const updated=await txn(async session=>{
        const previous=await Model.findById(itemId).session(session);
        if(!previous)fail(404,'Item not found.');
        const fields=parse(input,previous);
        if(key==='products'){
          if(input.version!==previous.version)fail(409,'Inventory or content changed. Reload before saving.');
          const removed=previous.variants.filter(row=>!fields.variants.some(v=>v.id===row.id));
          if(removed.length&&await Order.exists({lines:{$elemMatch:{product:String(itemId),variant:{$in:removed.map(row=>row.id)}}}}).session(session)){
            fail(409,'Variants with order history cannot be removed. Set stock to zero.');
          }
          fields.version=previous.version+1;
        }
        await Audit.create([{actor:req.user._id,type:key+'_update',entity:itemId,detail:{status:fields.status,
          ...(key==='products'&&{stock:fields.variants.map(row=>({sku:row.sku,stock:row.stock}))})}}],{session});
        return Model.findByIdAndUpdate(itemId,fields,{session,returnDocument:'after'});
      });
      res.json(updated);
    });
  }
  app.get('/api/admin/settings',signed,admin,async(req,res)=>res.json(await getSettings()));
  app.put('/api/admin/settings',signed,admin,async(req,res)=>res.json(await Settings.findOneAndUpdate({key:'store'},{$set:settings(req.body||{})},{upsert:true,returnDocument:'after'})));
  app.get('/api/admin/users',signed,admin,async(req,res)=>res.json(await User.find({},'name email role verified').sort({createdAt:-1}).limit(200)));
  app.patch('/api/admin/users/:id',signed,admin,async(req,res)=>{
    const target=id(req.params.id),role=req.body?.role;
    if(!['customer','staff','editor','admin'].includes(role))fail(400,'Invalid role.');
    if(String(target)===String(req.user._id))fail(409,'You cannot change your own role.');
    const user=await User.findByIdAndUpdate(target,{role},{returnDocument:'after'}).select('name email role verified');
    if(!user)fail(404,'Account not found.');
    await Audit.create({actor:req.user._id,type:'role_change',entity:target,detail:{role}});res.json(user);
  });
  app.get('/api/admin/metrics',signed,permit('admin','staff'),async(req,res)=>{
    const since=new Date(Date.now()-30*86400000);
    const [paid,count,best,recent,stock]=await Promise.all([
      Order.aggregate([{$match:{paidAt:{$gte:since}}},{$group:{_id:null,gross:{$sum:'$amounts.total'},refunded:{$sum:{$cond:[{$eq:['$payment','refunded']},'$amounts.total',0]}}}}]),
      Order.countDocuments({createdAt:{$gte:since}}),
      Order.aggregate([{$match:{paidAt:{$gte:since},payment:'paid'}},{$unwind:'$lines'},{$group:{_id:'$lines.title',quantity:{$sum:'$lines.quantity'}}},{$sort:{quantity:-1}},{$limit:6}]),
      Order.find().sort({createdAt:-1}).limit(8).lean(),
      Product.aggregate([{$match:{status:'active'}},{$unwind:'$variants'},{$match:{'variants.stock':{$lte:5}}},{$sort:{'variants.stock':1}},{$limit:12},{$project:{title:1,variants:1}}])
    ]);
    res.json({gross:paid[0]?.gross||0,refunded:paid[0]?.refunded||0,count,best,recent,stock});
  });
  app.get('/api/admin/audit',signed,permit('admin','staff'),async(req,res)=>res.json(await Audit.find().sort({createdAt:-1}).limit(80).lean()));
}
