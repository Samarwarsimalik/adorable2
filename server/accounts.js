import { randomBytes,randomInt } from 'node:crypto';
import { Code, Product, Session, User } from './models.js';
import { address,demo,digest,email,fail,hash,id,newPassword,origin,passwordMatches,passwordValue,rate,text,txn } from './core.js';
import { sendEmail,sendSms } from './notify.js';

const cookies={httpOnly:true,sameSite:'lax',secure:origin.startsWith('https:'),path:'/'};
const sessionToken=req=>req.headers.cookie?.match(/(?:^|;\s*)hh_session=([0-9a-f]{64})(?:;|$)/)?.[1];
const publicUser=u=>({id:String(u._id),email:u.email,name:u.name,role:u.role,addresses:u.addresses,wishlist:u.wishlist,cart:u.cart});
export async function current(req) {
  const token=sessionToken(req);
  if(!token)return null;
  const session=await Session.findOne({hash:hash(token),expires:{$gt:new Date()}});
  if(!session)return null;
  return User.findOne({_id:session.user,revision:session.revision,verified:true});
}
export async function signed(req,res,next){req.user=await current(req);if(!req.user) fail(401,'Sign in to continue.');next();}
export const permit=(...roles)=>(req,res,next)=>{if(!roles.includes(req.user.role))fail(403,'You do not have access.');next();};
async function login(req,res,user) {
  const previous=sessionToken(req);
  if(previous) await Session.deleteOne({hash:hash(previous)});
  const token=randomBytes(32).toString('hex'),maxAge=7*86400000;
  await Session.create({hash:hash(token),user:user._id,revision:user.revision,expires:new Date(Date.now()+maxAge)});
  res.cookie('hh_session',token,{...cookies,maxAge}).json(publicUser(user));
}
export async function createCode(key,user,payload,send) {
  const now=new Date(), code=String(randomInt(1000000)).padStart(6,'0'), check=digest(key,code);
  try {
    await Code.updateOne({key,$or:[{cooldown:{$lte:now}},{cooldown:{$exists:false}}]},{$set:{
      digest:check,attempts:0,user,payload,cooldown:new Date(+now+60000),expires:new Date(+now+600000)
    }},{upsert:true});
  }catch(e){if(e.code===11000)fail(429,'Wait one minute before requesting another code.');throw e;}
  try{await send(code);}catch(e){await Code.deleteOne({key,digest:check});throw e;}
  return demo?{sent:true,demoCode:code}:{sent:true};
}
export async function validateCode(key,value,user) {
  const code=text(value,'Verification code',6,6);
  const selector={key,user,expires:{$gt:new Date()},attempts:{$lt:5}};
  const match={...selector,digest:digest(key,code)};
  if(!/^\d{6}$/.test(code)||!(await Code.exists(match))) {
    await Code.updateOne(selector,{$inc:{attempts:1}});
    fail(400,'Code is invalid, expired, or out of attempts.');
  }
  return match;
}
export async function consumeCode(match,session) {
  const code=await Code.findOneAndDelete(match,{session});
  if(!code)fail(400,'Code expired or was already used.');
  return code;
}
export const issueCod=(user,phone,fingerprint)=>createCode('cod:'+user._id,user._id,{phone,fingerprint},code=>sendSms(phone,code));

function normalizeCart(value) {
  if(!Array.isArray(value)||value.length>40)fail(400,'Use up to 40 cart lines.');
  const unique=new Map();
  for(const row of value){
    const product=String(id(row?.product)),variant=text(row?.variant,'Variant',80);
    if(!Number.isInteger(row.quantity)||row.quantity<1||row.quantity>25)fail(400,'Quantity must be between 1 and 25.');
    const key=product+':'+variant;
    const old=unique.get(key);
    unique.set(key,{product,variant,quantity:Math.min(25,(old?.quantity||0)+row.quantity)});
  }
  return [...unique.values()];
}
export function accounts(app) {
  app.get('/api/me',async(req,res)=>{const user=await current(req);res.json(user?publicUser(user):null);});
  app.post('/api/auth/register',async(req,res)=>{
    const input=req.body||{},mail=email(input.email);
    await rate('register-ip:'+req.ip,15);await rate('register-email:'+mail,4);
    const name=text(input.name,'Name',80),password=passwordValue(input.password);
    const existing=await User.findOne({email:mail});
    if(existing?.verified) return res.json({sent:true});
    const result=await createCode('verify:'+mail,null,{name,password:await newPassword(password)},code=>
      sendEmail(mail,'Verify your Harbor & Hearth email',`Verification code: ${code}. It expires in 10 minutes.`));
    res.json(result);
  });
  app.post('/api/auth/verify',async(req,res)=>{
    const mail=email(req.body?.email);
    await rate('otp-ip:'+req.ip,40);await rate('otp-email:'+mail,12);
    const match=await validateCode('verify:'+mail,req.body?.code,null);
    const user=await txn(async session=>{
      const code=await consumeCode(match,session);
      const registered=await User.findOne({email:mail}).session(session);
      if(registered?.verified)fail(409,'Account already verified. Sign in.');
      return User.findOneAndUpdate({email:mail},{$set:{name:code.payload.name,password:code.payload.password,verified:true,role:'customer'}},
        {upsert:true,returnDocument:'after',session});
    });
    await login(req,res,user);
  });
  app.post('/api/auth/login',async(req,res)=>{
    const mail=email(req.body?.email),password=passwordValue(req.body?.password);
    await rate('login-ip:'+req.ip,40);await rate('login-email:'+mail,10);
    const user=await User.findOne({email:mail});
    if(!(await passwordMatches(password,user?.password))||!user.verified) fail(401,'Email or password is incorrect.');
    await login(req,res,user);
  });
  app.post('/api/auth/reset',async(req,res)=>{
    const mail=email(req.body?.email);
    await rate('reset-ip:'+req.ip,16);await rate('reset-mail:'+mail,4);
    const user=await User.findOne({email:mail,verified:true});
    if(!user)return res.json({sent:true});
    res.json(await createCode('reset:'+mail,user._id,null,code=>sendEmail(mail,'Reset your Harbor & Hearth password',`Reset code: ${code}. It expires in 10 minutes.`)));
  });
  app.post('/api/auth/reset/confirm',async(req,res)=>{
    const mail=email(req.body?.email),password=passwordValue(req.body?.password);
    await rate('reset-confirm-ip:'+req.ip,40);await rate('reset-confirm-mail:'+mail,12);
    const user=await User.findOne({email:mail,verified:true});
    if(!user)fail(400,'Invalid or expired code.');
    const match=await validateCode('reset:'+mail,req.body?.code,user._id);
    const secure=await newPassword(password);
    await txn(async session=>{
      await consumeCode(match,session);
      await User.updateOne({_id:user._id},{$set:{password:secure},$inc:{revision:1}},{session});
      await Session.deleteMany({user:user._id},{session});
    });
    res.clearCookie('hh_session',cookies).json({ok:true});
  });
  app.post('/api/auth/logout',async(req,res)=>{
    const token=sessionToken(req);if(token)await Session.deleteOne({hash:hash(token)});
    res.clearCookie('hh_session',cookies).json({ok:true});
  });
  app.patch('/api/account',signed,async(req,res)=>{
    const user=await User.findByIdAndUpdate(req.user._id,{name:text(req.body?.name,'Name',80)},{returnDocument:'after'});
    res.json(publicUser(user));
  });
  app.put('/api/account/password',signed,async(req,res)=>{
    const next=passwordValue(req.body?.password),old=passwordValue(req.body?.current);
    await rate('password:'+req.user._id,5);
    if(!(await passwordMatches(old,req.user.password)))fail(403,'Current password is incorrect.');
    const secure=await newPassword(next);
    const user=await User.findOneAndUpdate({_id:req.user._id,password:req.user.password},{$set:{password:secure},$inc:{revision:1}},{returnDocument:'after'});
    if(!user)fail(409,'Your password changed. Sign in again.');
    await login(req,res,user);
  });
  app.put('/api/account/cart',signed,async(req,res)=>{
    const items=normalizeCart(req.body?.items);
    if(req.body?.merge===true){
      const result=await txn(async session=>{
        const user=await User.findById(req.user._id).session(session);
        const merged=new Map([...user.cart,...items].map(row=>[row.product+':'+row.variant,row]));
        user.cart=[...merged.values()].slice(0,40);
        await user.save({session});return user.cart;
      });
      return res.json(result);
    }
    await User.updateOne({_id:req.user._id},{$set:{cart:items}});res.json(items);
  });
  app.put('/api/account/wishlist/:id',signed,async(req,res)=>{
    const product=id(req.params.id);
    if(typeof req.body?.saved!=='boolean')fail(400,'Choose whether to save the item.');
    if(req.body.saved&&!(await Product.exists({_id:product,status:'active'})))fail(404,'Product not found.');
    const result=req.body.saved?await User.updateOne({_id:req.user._id,$or:[{wishlist:product},{'wishlist.99':{$exists:false}}]},{$addToSet:{wishlist:product}}):
      await User.updateOne({_id:req.user._id},{$pull:{wishlist:product}});
    if(!result.matchedCount)fail(409,'Wishlist is full.');
    res.json((await User.findById(req.user._id)).wishlist);
  });
  app.post('/api/account/addresses',signed,async(req,res)=>{
    const entry={...address(req.body),id:randomBytes(12).toString('hex'),label:text(req.body?.label||'Address','Label',35)};
    const result=await User.updateOne({_id:req.user._id,'addresses.9':{$exists:false}},{$push:{addresses:entry}});
    if(!result.matchedCount)fail(409,'Save up to 10 addresses.');
    res.status(201).json(entry);
  });
  app.delete('/api/account/addresses/:id',signed,async(req,res)=>{
    await User.updateOne({_id:req.user._id},{$pull:{addresses:{id:req.params.id}}});res.json({ok:true});
  });
}
