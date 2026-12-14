import express from 'express';
import mongoose from 'mongoose';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { accounts } from './accounts.js';
import { catalog } from './catalog.js';
import { orderRoutes,reconcile,stripeWebhook } from './orders.js';
import { processOutbox } from './notify.js';
import { env,fail,origin,port,production } from './core.js';
import { Product,Post,models,postPublic,productPublic } from './models.js';

if(!env.MONGO_URI||!env.OTP_SECRET||env.OTP_SECRET.length<32)throw new Error('Set MONGO_URI and a random OTP_SECRET of at least 32 characters.');
if(production&&(!origin.startsWith('https:')||(env.STRIPE_SECRET_KEY&&!env.STRIPE_WEBHOOK_SECRET)))throw new Error('Production requires HTTPS APP_ORIGIN and a Stripe signing secret when Stripe is enabled.');
await mongoose.connect(env.MONGO_URI,{serverSelectionTimeoutMS:8000});
await Promise.all(models.map(model=>model.init()));
const app=express();
app.disable('x-powered-by');
if(production)app.set('trust proxy',1);
app.use((req,res,next)=>{
  res.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin',
    'Content-Security-Policy':"default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'" });
  next();
});
stripeWebhook(app);
app.use('/api',(req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(!['GET','HEAD'].includes(req.method)&&req.get('origin')!==origin&&
    !( !production && origin==='http://localhost:4000' && req.get('origin')==='http://localhost:5173'))
    fail(403,'Invalid request origin.');
  next();
});
app.use(express.json({limit:'700kb'}));
accounts(app);catalog(app);orderRoutes(app);
app.get('/api/health',(req,res)=>res.json({ok:true}));
app.use('/api',(req,res)=>res.status(404).json({error:'Endpoint not found.'}));

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const absolute=(path)=>new URL(path,origin).href;
app.get('/sitemap.xml',async(req,res)=>{
  const [products,posts]=await Promise.all([Product.find(productPublic,'slug').lean(),Post.find(postPublic(),'slug').lean()]);
  const paths=['/','/shop','/journal',...products.map(p=>'/shop/'+p.slug),...posts.map(p=>'/journal/'+p.slug)];
  res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+
    paths.map(path=>`<url><loc>${escape(absolute(path))}</loc></url>`).join('')+'</urlset>');
});
app.get('/robots.txt',(req,res)=>res.type('text').send('User-agent: *\nDisallow: /admin\nDisallow: /account\nSitemap: '+origin+'/sitemap.xml\n'));
const dist=fileURLToPath(new URL('../dist/',import.meta.url));
app.use(express.static(dist));
app.get(['/shop/:slug','/journal/:slug'],async(req,res)=>{
  const product=req.path.startsWith('/shop/'), filter=product?productPublic:postPublic();
  const item=await (product?Product:Post).findOne({...filter,slug:req.params.slug}).lean();
  if(!item)return res.status(404).sendFile('index.html',{root:dist});
  const page=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
  const canonical=item.seo?.canonical||absolute(req.path);
  const photo=item.seo?.social?.src||(product?item.images[0]?.src:item.featured?.src);
  const desc=item.seo?.description||item.summary||item.excerpt||'';
  const title=item.seo?.title||item.title;
  const data=product?{'@context':'https://schema.org','@type':'Product',name:item.title,description:desc,image:item.images.map(i=>absolute(i.src)),
    offers:item.variants.map(v=>({'@type':'Offer',sku:v.sku,price:(v.price/100).toFixed(2),priceCurrency:'INR',url:canonical,
      availability:v.stock?'https://schema.org/InStock':'https://schema.org/OutOfStock'}))}:
    {'@context':'https://schema.org','@type':'BlogPosting',headline:item.title,description:desc,datePublished:item.publishAt,
      author:{'@type':'Person',name:item.author},image:photo?absolute(photo):undefined,url:canonical};
  const head=`<link rel="canonical" href="${escape(canonical)}"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(desc)}">
  ${photo?`<meta property="og:image" content="${escape(absolute(photo))}">`:''}<script type="application/ld+json">${JSON.stringify(data).replaceAll('<','\\u003c')}</script>`;
  res.type('html').send(page.replace(/<title>.*?<\/title>/,()=>`<title>${escape(title)}</title>`)
    .replace(/<meta name="description"[^>]*>/,()=>`<meta name="description" content="${escape(desc)}">`).replace('</head>',()=>head+'</head>'));
});
app.get('/{*path}',(req,res)=>res.sendFile('index.html',{root:dist}));
app.use((error,req,res,next)=>{
  if(res.headersSent)return next(error);
  if(error.code===11000)return res.status(409).json({error:'This entry already exists.'});
  const status=Number.isInteger(error.status)?error.status:500;
  if(status>=500&&!error.status)console.error(error.name,error.code||'');
  res.status(status).json({error:status===500?'Something went wrong. Try again later.':error.message});
});
const server=app.listen(port,()=>console.log('Harbor & Hearth listening at '+origin));
let busy=false;
const timer=setInterval(async()=>{
  if(busy)return;
  busy=true;
  try{await Promise.all([reconcile(),processOutbox()]);}
  catch(error){console.error('Maintenance',error.name,error.code||'');}
  finally{busy=false;}
},10000);
timer.unref();
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{clearInterval(timer);server.close(()=>mongoose.disconnect());});
