import nodemailer from 'nodemailer';
import { Outbox } from './models.js';
import { env,demo,fail } from './core.js';

const port=Number(env.SMTP_PORT||587);
const smtp=env.SMTP_HOST&&env.MAIL_FROM?nodemailer.createTransport({
  host:env.SMTP_HOST,port,secure:port===465,requireTLS:port!==465,
  auth:env.SMTP_USER?{user:env.SMTP_USER,pass:env.SMTP_PASS}:undefined,connectionTimeout:8000,socketTimeout:12000
}):null;

export async function sendEmail(to,subject,text){
  if(!smtp){if(demo)return;fail(503,'Email delivery is not configured.');}
  await smtp.sendMail({from:env.MAIL_FROM,to:{address:to,name:''},subject,text});
}
export async function sendSms(to,code) {
  if(!env.TWILIO_ACCOUNT_SID||!env.TWILIO_AUTH_TOKEN||!env.TWILIO_FROM) {
    if(demo)return;
    fail(503,'Cash-on-delivery SMS verification is not configured.');
  }
  const sid=env.TWILIO_ACCOUNT_SID;
  const result=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,{
    method:'POST',headers:{Authorization:'Basic '+Buffer.from(sid+':'+env.TWILIO_AUTH_TOKEN).toString('base64')},
    body:new URLSearchParams({To:to,From:env.TWILIO_FROM,Body:`Harbor & Hearth order code: ${code}. Expires in 10 minutes.`}),signal:AbortSignal.timeout(12000)
  });
  if(!result.ok)fail(502,'SMS delivery failed. Try again later.');
}
export async function notice(order,event,session) {
  const ref=String(order._id).slice(-8).toUpperCase();
  await Outbox.updateOne({key:`${order._id}:${event}`},{$setOnInsert:{
    to:order.email,subject:`Harbor & Hearth · ${event.replaceAll('_',' ')} · #${ref}`,
    text:`Order #${ref}: ${event.replaceAll('_',' ')}.\nView your order: ${process.env.APP_ORIGIN||'http://localhost:4000'}/account/orders/${order._id}`,
    attempts:0,nextAt:new Date()
  }},{upsert:true,session});
}
let sending=false;
export async function processOutbox(){
  if(sending)return;
  sending=true;
  try {
    for(let i=0;i<10;i++){
      const now=new Date(),leaseUntil=new Date(+now+60000);
      const job=await Outbox.findOneAndUpdate({sentAt:null,failed:{$ne:true},nextAt:{$lte:now},$or:[{leaseUntil:null},{leaseUntil:{$lte:now}}]},
        {$set:{leaseUntil}},{returnDocument:'after',sort:{nextAt:1}});
      if(!job) break;
      const filter={_id:job._id,leaseUntil};
      try{await sendEmail(job.to,job.subject,job.text);await Outbox.updateOne(filter,{$set:{sentAt:new Date()},$unset:{leaseUntil:''}});}
      catch{
        const attempts=job.attempts+1;
        await Outbox.updateOne(filter,{$set:{attempts,failed:attempts>=10,nextAt:new Date(Date.now()+Math.min(86400000,30000*2**attempts))},$unset:{leaseUntil:''}});
      }
    }
  }finally{sending=false;}
}
