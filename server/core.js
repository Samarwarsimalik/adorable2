import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import sanitizeHtml from 'sanitize-html';
import { parseFragment } from 'parse5';
import { Limit } from './models.js';

export const env=process.env;
export const port=Number(env.PORT||4000);
export const origin=new URL(env.APP_ORIGIN||'http://localhost:4000').origin;
export const production=env.NODE_ENV==='production';
export const demo=!production && env.DEMO_NOTIFICATIONS==='true';
export function fail(status,message){ throw Object.assign(new Error(message),{status}); }
export function text(value,label,max=160,min=1){
  if(typeof value!=='string'||value.trim().length<min||value.trim().length>max) fail(400,`${label} must be ${min}–${max} characters.`);
  return value.trim();
}
export const optional=(value,label,max)=>text(value??'',label,max,0);
export function integer(value,label,min,max) {
  if(!Number.isSafeInteger(value)||value<min||value>max) fail(400,`${label} must be between ${min} and ${max}.`);
  return value;
}
export function list(value,label,max) {
  if(!Array.isArray(value)||value.length>max) fail(400,`Use at most ${max} ${label}.`);
  return value;
}
export function id(value) {
  if(typeof value!=='string'||!mongoose.isObjectIdOrHexString(value)) fail(400,'Invalid record ID.');
  return new mongoose.Types.ObjectId(value);
}
export function slug(value) {
  const s=text(value,'Slug',100);
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)) fail(400,'Use lowercase letters, numbers and hyphens in the slug.');
  return s;
}
export function email(value) {
  const s=text(value,'Email',254).toLowerCase();
  if(!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s)) fail(400,'Enter a valid email.');
  return s;
}
export const hash=value=>createHash('sha256').update(value).digest('hex');
export const digest=(key,code)=>createHmac('sha256',env.OTP_SECRET).update(key+':'+code).digest('hex');
export const txn=async fn=>mongoose.connection.transaction(fn);
const derive=promisify(scrypt);
let hashing=0;
async function key(password,salt) {
  if(hashing>=2) fail(429,'Please try again shortly.');
  hashing++;
  try {return await derive(password,salt,64,{N:131072,r:8,p:1,maxmem:160*1024*1024});}
  finally {hashing--;}
}
export function passwordValue(value) {
  if(typeof value!=='string'||value.length<12||value.length>128) fail(400,'Use a password with 12–128 characters.');
  return value;
}
export async function newPassword(password) {
  const salt=randomBytes(16).toString('hex');
  return salt+':'+(await key(password,salt)).toString('hex');
}
export async function passwordMatches(password,stored) {
  const [salt,value]=(stored||'0'.repeat(32)+':'+'0'.repeat(128)).split(':');
  return timingSafeEqual(await key(password,salt),Buffer.from(value,'hex')) && Boolean(stored);
}
export async function rate(identity,max,minutes=15) {
  const interval=minutes*60000,bucket=Math.floor(Date.now()/interval);
  const limit=await Limit.findOneAndUpdate({key:identity+':'+bucket},{$inc:{uses:1},$setOnInsert:{expires:new Date((bucket+1)*interval)}},{upsert:true,returnDocument:'after'});
  if(limit.uses>max) fail(429,'Too many attempts. Try again later.');
}
export const mediaPattern=/^\/media\/[a-f0-9]{24}$/i;
const styleRules={'text-align':[/^(left|right|center|justify)$/]};
const styleTags=['p','h2','h3','h4','h5','h6'];
export function richHtml(value) {
  const input=optional(value,'HTML',90000);
  const errors=[];
  parseFragment(input,{onParseError:err=>errors.push({line:err.startLine,code:err.code})});
  if(errors.length) fail(400,`Invalid HTML on line ${errors[0].line}: ${errors[0].code}.`);
  return sanitizeHtml(input,{
    allowedTags:['p','br','h2','h3','h4','h5','h6','b','strong','i','em','s','a','ul','ol','li','blockquote','pre','code','hr','table','tbody','thead','tfoot','tr','td','th','figure','figcaption','img'],
    allowedAttributes:{a:['href','title'],ol:['start'],th:['colspan','rowspan','colwidth'],td:['colspan','rowspan','colwidth'],
      img:['src','alt','title','width','height','data-align','data-caption'],...Object.fromEntries(styleTags.map(tag=>[tag,['style']]))},
    allowedStyles:Object.fromEntries(styleTags.map(tag=>[tag,styleRules])),
    allowedSchemes:['http','https','mailto'],allowProtocolRelative:false,
    transformTags:{img:(_tag,a)=>({tagName:'img',attribs:{
      src:a.src||'',alt:(a.alt||'').slice(0,180),
      ...(/^[1-9]\d{0,3}$/.test(a.width||'')&&Number(a.width)<=1600?{width:a.width}:{}),
      ...(/^[1-9]\d{0,3}$/.test(a.height||'')&&Number(a.height)<=1600?{height:a.height}:{}),
      ...(['left','center','right'].includes(a['data-align'])?{'data-align':a['data-align']}:{}),
      ...(a['data-caption']?{'data-caption':a['data-caption'].slice(0,250)}:{})
    }})},
    exclusiveFilter:f=>f.tag==='img'&&!mediaPattern.test(f.attribs.src||'')
  });
}
export function image(value,required=false) {
  if(!value&&!required) return null;
  if(!mediaPattern.test(value?.src||'')) fail(400,'Choose an uploaded image.');
  return {src:value.src,alt:text(value.alt,'Image alt text',180),caption:optional(value.caption,'Caption',250)};
}
export const images=(value,max=12)=>list(value??[],'images',max).map(item=>image(item,true));
export function seo(value={}) {
  let canonical=optional(value.canonical,'Canonical URL',500);
  if(canonical){try{const url=new URL(canonical);if(url.protocol!=='https:'||url.username||url.password) throw Error();canonical=url.href;}catch{fail(400,'Enter an absolute HTTPS canonical URL.');}}
  return {title:optional(value.title,'SEO title',70),description:optional(value.description,'Meta description',160),canonical,social:image(value.social)};
}
export function address(a) {
  const point=a?.point;
  if(point&&(!Number.isFinite(point.lat)||Math.abs(point.lat)>90||!Number.isFinite(point.lng)||Math.abs(point.lng)>180)) fail(400,'Invalid delivery location.');
  const phone=text(a?.phone,'Contact number',18);
  if(!/^\+[1-9]\d{7,14}$/.test(phone)) fail(400,'Use a contact number with country code, such as +919876543210.');
  const postal=text(a.postal,'Postcode',15).toUpperCase();
  if(!/^[A-Z0-9][A-Z0-9 -]+$/.test(postal)) fail(400,'Enter a valid postcode.');
  return {name:text(a.name,'Recipient name',80),house:text(a.house,'Flat or house number',80),street:text(a.street,'Street',180),
    landmark:optional(a.landmark,'Landmark',120),postal,city:text(a.city,'City',80),region:text(a.region,'State',80),
    phone,instructions:optional(a.instructions,'Delivery instructions',300), point:point?{lat:point.lat,lng:point.lng}:null};
}
