import mongoose, { Schema } from 'mongoose';

const obj = Schema.Types.ObjectId;
const any = Schema.Types.Mixed;
const model = (name, definition, options = {}) => mongoose.model(name, new Schema(definition, { timestamps:true, ...options }));
export const User = model('User', {
  email:{ type:String, unique:true, required:true }, name:String, password:String,
  verified:{ type:Boolean, default:false }, role:{ type:String, enum:['customer','admin','staff','editor'], default:'customer' },
  revision:{ type:Number, default:0 }, addresses:[any], wishlist:[obj], cart:[any]
});
export const Session = model('Session', { hash:{type:String,unique:true}, user:obj, revision:Number, expires:{type:Date,expires:0} });
export const Code = model('Code', { key:{type:String,unique:true}, digest:String, expires:{type:Date,expires:0}, cooldown:Date, attempts:Number, user:obj, payload:any });
export const Limit = model('Limit', { key:{type:String,unique:true}, uses:Number, expires:{type:Date,expires:0} });
export const Product = model('Product', {
  slug:{type:String,unique:true}, title:String, status:{type:String,index:true}, category:String, collection:String, tags:[String],
  summary:String, body:String, images:[any], variants:[any], features:[String], specs:[any], faqs:[any], related:[obj],
  seo:any, returnsEligible:{type:Boolean,default:true}, version:{type:Number,default:0}
},{suppressReservedKeysWarning:true});
export const Post = model('Post', {
  slug:{type:String,unique:true}, title:String, status:{type:String,index:true}, category:String, tags:[String],
  body:String, excerpt:String, author:String, featured:any, publishAt:{type:Date,index:true}, related:[obj], seo:any
});
export const Media = model('Media', { mime:String, data:{type:Buffer,select:false}, bytes:Number, name:String, alt:String, caption:String });
export const Settings = model('Settings', {
  key:{type:String,unique:true}, categories:[String], collections:[String], taxBps:Number,
  zones:[any], cod:Boolean, coupons:[any], returnDays:Number
});
const orderSchema = new Schema({
  user:{type:obj,index:true}, email:String, requestId:String, fingerprint:String, address:any, lines:[any], amounts:any,
  method:String, payment:String, fulfillment:String, returns:String, refund:String, refundId:String, refundAttemptedAt:Date, refundAttempt:Number,
  refundUpdated:Date, stripeSession:String, stripeIntent:String, expiresAt:Date, tracking:any, timeline:[any],
  cancellation:any, returnCase:any, deliveredAt:Date, paidAt:Date, stockReleased:Boolean, demo:Boolean
},{timestamps:true});
orderSchema.index({ user:1, requestId:1 },{unique:true});
orderSchema.index({stripeSession:1});
orderSchema.index({payment:1,expiresAt:1});
export const Order=mongoose.model('Order',orderSchema);
export const Outbox=model('Outbox',{ key:{type:String,unique:true}, to:String, subject:String, text:String, attempts:Number, nextAt:Date, leaseUntil:Date, sentAt:Date, failed:Boolean });
export const Draft=model('Draft',{ user:obj, key:String, value:any, expires:{type:Date,expires:0} });
Draft.schema.index({user:1,key:1},{unique:true});
export const Audit=model('Audit',{actor:obj,type:String,entity:obj,detail:any});
export const models=[User,Session,Code,Limit,Product,Post,Media,Settings,Order,Outbox,Draft,Audit];

export const defaults = {
  key:'store', categories:['Lighting','Textiles','Tableware'], collections:['The everyday edit','Quiet essentials'],
  taxBps:0, zones:[], cod:false, coupons:[], returnDays:14
};
export async function getSettings(session) {
  return (await Settings.findOne({key:'store'}).session(session||null).lean()) || defaults;
}
export const productPublic={status:'active'};
export const postPublic=()=>({
  $or:[{status:'published',publishAt:{$lte:new Date()}},{status:'scheduled',publishAt:{$lte:new Date()}}]
});
