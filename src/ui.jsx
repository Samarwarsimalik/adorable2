import React,{useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {request} from './api';

export function useLoad(path){
  const [version,refresh]=useState(0),[state,setState]=useState({});
  useEffect(()=>{
    if(!path)return;
    let cancel=false;
    request(path).then(data=>{if(!cancel)setState({path,data});}).catch(error=>{if(!cancel)setState({path,error:error.message});});
    return ()=>{cancel=true;};
  },[path,version]);
  return {...(state.path===path?state:{}),reload:()=>refresh(n=>n+1)};
}
export function Message({error,note}){
  return error?<p className="notice error" role="alert">{error}</p>:note?<p className="notice" role="status">{note}</p>:null;
}
export function Load({record,children}){
  if(record.error)return <Message error={record.error}/>;
  return record.data===undefined?<p role="status">Loading…</p>:children(record.data);
}
export function Field({label,children,...props}){return <label className="field">{label}{children||<input {...props}/>}</label>;}
export function Empty({children}){return <div className="empty">{children}</div>;}
export function Heading({title,children}){return <header className="heading"><h1>{title}</h1>{children}</header>;}
export function Image({image,fallback='/images/collection.jpg',className=''}){return <img className={className} src={image?.src||fallback} alt={image?.alt||''} loading="lazy"/>;}
export function Rich({html}){
  const [rendered,setRendered]=useState(html||'');
  useEffect(()=>{
    const doc=new DOMParser().parseFromString(html||'','text/html');
    for(const img of doc.querySelectorAll('img[data-caption]')){
      if(img.closest('figure'))continue;
      const figure=doc.createElement('figure'),caption=doc.createElement('figcaption');
      figure.dataset.align=img.dataset.align||'center';caption.textContent=img.dataset.caption;
      img.replaceWith(figure);figure.append(img,caption);
    }
    setRendered(doc.body.innerHTML);
  },[html]);
  return <div className="rich" dangerouslySetInnerHTML={{__html:rendered}}/>;
}
export function AccountRequired(){return <Empty><Link className="button" to="/login">Sign in to continue</Link></Empty>;}
