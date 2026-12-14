export async function request(path,method='GET',body){
  const options={method,credentials:'same-origin'};
  if(body!==undefined){options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(body);}
  const response=await fetch('/api'+path,options);
  let data;
  try{data=await response.json();}catch{throw new Error('The server did not respond. Check that the app is running.');}
  if(!response.ok)throw Object.assign(new Error(data.error||'Request failed.'),{status:response.status});
  return data;
}
export function uploadImage(file,onProgress){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST','/api/admin/media');
    xhr.setRequestHeader('Content-Type',file.type);
    xhr.setRequestHeader('X-File-Name',file.name.replace(/[^a-z0-9_. -]/gi,'_').slice(0,180));
    xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(Math.round(e.loaded/e.total*100));};
    xhr.onerror=()=>reject(new Error('Upload connection failed.'));
    xhr.onload=()=>{
      let data;
      try{data=JSON.parse(xhr.responseText);}catch{reject(new Error('Upload failed.'));return;}
      if(xhr.status>=200&&xhr.status<300)resolve(data);else reject(new Error(data.error||'Upload failed.'));
    };
    xhr.send(file);
  });
}
export const money=amount=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((amount||0)/100);
export const slugify=value=>value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export const idOf=item=>String(item._id||item.id);
export const nice=value=>String(value||'').replaceAll('_',' ');
