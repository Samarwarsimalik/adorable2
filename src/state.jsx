import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import {request} from './api';
import {useLoad} from './ui';
const State=createContext(null);
export const useStore=()=>useContext(State);
const fromDisk=()=>{try{return JSON.parse(localStorage.getItem('hh-guest-cart')||'[]');}catch{return [];}};

export function Store({children}){
  const [user,setUser]=useState(null),[ready,setReady]=useState(false),[cart,setCart]=useState(fromDisk),[error,setError]=useState('');
  const account=useRef(null),pending=useRef(Promise.resolve()),currentCart=useRef(cart);
  const config=useLoad('/config');
  async function hydrate(profile,merge=false){
    account.current=profile?.id||null;
    setUser(profile);
    if(!profile)return;
    const guest=merge?fromDisk():[];
    let next=profile.cart||[];
    if(guest.length){
      try{
        next=await request('/account/cart','PUT',{items:guest,merge:true});
        localStorage.removeItem('hh-guest-cart');
      }catch(err){setError(err.message);}
    }
    if(account.current===profile.id){currentCart.current=next;setCart(next);}
  }
  useEffect(()=>{request('/me').then(profile=>hydrate(profile,true)).catch(err=>setError(err.message)).finally(()=>setReady(true));},[]);
  function updateCart(transform,save=true){
    const next=typeof transform==='function'?transform(currentCart.current):transform;
    currentCart.current=next;setCart(next);
    const who=account.current;
    if(!who){localStorage.setItem('hh-guest-cart',JSON.stringify(next));return;}
    if(save)pending.current=pending.current.catch(()=>{}).then(async()=>{
      if(account.current===who) await request('/account/cart','PUT',{items:next});
    }).catch(err=>setError(err.message));
  }
  function add(product,variant,quantity=1){
    if(!variant||variant.stock<1)return false;
    const rows=currentCart.current;
    const line=rows.find(row=>row.product===product&&row.variant===variant.id);
    if((line?.quantity||0)+quantity>Math.min(variant.stock,25)||(!line&&rows.length>=40))return false;
    updateCart(line?rows.map(row=>row===line?{...row,quantity:row.quantity+quantity}:row):[...rows,{product,variant:variant.id,quantity}]);
    return true;
  }
  async function logout(){
    await pending.current.catch(()=>{});
    await request('/auth/logout','POST',{});
    account.current=null;setUser(null);currentCart.current=fromDisk();setCart(currentCart.current);
  }
  async function wishlist(product){
    if(!user)throw new Error('Sign in to save products.');
    const saved=!user.wishlist.includes(product);
    const ids=await request('/account/wishlist/'+product,'PUT',{saved});
    setUser(old=>old?{...old,wishlist:ids}:old);
  }
  return <State.Provider value={{user,setUser,ready,error,config:config.data||{},cart,add,updateCart,hydrate,logout,wishlist,
    flush:()=>pending.current}}>{children}</State.Provider>;
}
