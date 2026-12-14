import mongoose from 'mongoose';
import { readFile } from 'node:fs/promises';
import {env,production,email,newPassword,passwordValue} from './core.js';
import {Media,Order,Post,Product,Settings,User,defaults,models} from './models.js';

const adminOnly=process.argv.includes('--admin-only');
if(!env.MONGO_URI)throw new Error('Set MONGO_URI first.');
if(production&&!adminOnly)throw new Error('Sample data is disabled in production. Use --admin-only.');
if(!env.ADMIN_EMAIL||!env.ADMIN_PASSWORD)throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) for the first admin.');
await mongoose.connect(env.MONGO_URI);
try{
  await Promise.all(models.map(model=>model.init()));
  const mail=email(env.ADMIN_EMAIL);
  const existing=await User.findOne({email:mail});
  if(existing&&existing.role!=='admin')throw new Error('This email exists as a non-admin. Choose a dedicated administrator email.');
  let admin=existing;
  if(!admin){
    await User.updateOne({email:mail},{$setOnInsert:{name:'Harbor Admin',email:mail,verified:true,role:'admin',
      password:await newPassword(passwordValue(env.ADMIN_PASSWORD))}},{upsert:true});
    admin=await User.findOne({email:mail});
  }
  if(!adminOnly){
    async function photo(filename,alt){
      const name='Sample / '+filename;
      let media=await Media.findOne({name});
      if(!media){const data=await readFile(new URL('../public/images/'+filename,import.meta.url));media=await Media.create({mime:'image/jpeg',data,bytes:data.length,name,alt});}
      return {src:'/media/'+media._id,alt};
    }
    const collection=await photo('collection.jpg','A warm interior with softly lit natural materials');
    const journal=await photo('journal.jpg','A bright room with a neutral sofa and wooden accents');
    const products=[
      ['reading-room-throw','Reading Room Throw','Textiles','The everyday edit',249900,299900,collection],
      ['harbor-catchall','Harbor Catchall','Tableware','Quiet essentials',129900,159900,journal],
      ['soft-light-lamp','Soft Light Lamp','Lighting','Quiet essentials',429900,499900,collection]
    ];
    for(const [slug,title,category,group,price,compare,photo] of products){
      await Product.updateOne({slug},{$setOnInsert:{slug,title,category,collection:group,status:'active',images:[photo],
        variants:[{id:'standard',label:'Natural',sku:'HH-'+slug.toUpperCase(),price,compare,stock:18}],
        summary:'A quiet, useful piece for everyday living.',
        body:`<h2>About this piece</h2><p>${title} is part of the Harbor &amp; Hearth development sample collection.</p><h3>Care notes</h3><p>Keep clean and dry between uses.</p>`,
        features:['Designed for a calm everyday routine'],specs:[{name:'Finish',value:'Natural'}],
        faqs:[{question:'Where can I see the delivery cost?',answer:'Delivery is calculated for your postcode at checkout.'}],returnsEligible:true
      }},{upsert:true});
    }
    await Post.updateOne({slug:'a-calm-corner'},{$setOnInsert:{slug:'a-calm-corner',title:'How to make a calm corner',category:'Living',
      status:'published',publishAt:new Date(),author:'Harbor Editorial',excerpt:'A small, useful routine for making space to read and rest.',
      featured:journal,tags:['Home'],body:'<h2>Find the light</h2><p>Pick a chair near the window and add a small lamp for evenings.</p><h3>Keep what you need nearby</h3><p>A book, a cup and a place to put them are enough.</p>'
    }},{upsert:true});
    await Settings.updateOne({key:'store'},{$setOnInsert:{...defaults, zones:[{name:'Demo delivery',prefix:'',fee:9900,freeAbove:300000,cod:true}],cod:true,
      coupons:[{code:'WELCOME10',type:'percent',amount:10,minimum:0,active:true}]}},{upsert:true});
    const sample=await Product.findOne({slug:products[0][0]});
    await Order.updateOne({user:admin._id,requestId:'harbor-development-sample'},{$setOnInsert:{user:admin._id,email:admin.email,demo:true,
      method:'cod',payment:'paid',fulfillment:'delivered',returns:'none',refund:'none',paidAt:new Date(),deliveredAt:new Date(),
      address:{name:'Demo recipient',house:'1',street:'Sample lane',city:'Sample city',region:'Sample state',postal:'110001',phone:'+919999999999'},
      lines:[{product:String(sample._id),variant:'standard',sku:sample.variants[0].sku,title:sample.title,option:'Natural',price:249900,quantity:1,returnsEligible:true}],
      amounts:{subtotal:249900,discount:0,shipping:9900,tax:0,total:259800},timeline:[{status:'delivered',at:new Date(),actor:'demo'}]
    }},{upsert:true});
  }
  console.log(adminOnly?'Administrator ready.':'Administrator and development sample records ready.');
}finally{await mongoose.disconnect();}
