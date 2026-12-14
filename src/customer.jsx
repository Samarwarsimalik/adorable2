import React,{useEffect,useState} from 'react';
import {Link,NavLink,useLocation,useNavigate,useParams} from 'react-router-dom';
import {CreditCard,MapPin,Truck,UserRound} from 'lucide-react';
import {request,money,nice} from './api';
import {useStore} from './state';
import {AddressForm,emptyAddress} from './location';
import {AccountRequired,Empty,Field,Heading,Image,Load,Message,useLoad} from './ui';
import {Cards} from './shop';

export function Auth(){
  const {hydrate,user}=useStore(),location=useLocation(),navigate=useNavigate();
  const [mode,setMode]=useState('login'),[codeStep,setCodeStep]=useState(false),[email,setEmail]=useState(''),[message,setMessage]=useState({}),[busy,setBusy]=useState(false);
  function choose(next){setMode(next);setCodeStep(false);setMessage({});}
  async function submit(event){
    event.preventDefault();const input=Object.fromEntries(new FormData(event.currentTarget));
    setMessage({});setBusy(true);
    try{
      if(mode==='login'||(mode==='register'&&codeStep)){
        const profile=await request(mode==='login'?'/auth/login':'/auth/verify','POST',{...input,email});
        await hydrate(profile,true);
        const from=location.state?.from;
        navigate(typeof from==='string'&&/^\/(?!\/)[^\\]*$/.test(from)?from:'/account',{replace:true});
      }else if(mode==='reset'&&codeStep){
        await request('/auth/reset/confirm','POST',{...input,email});
        choose('login');setMessage({note:'Password updated. Sign in with your new password.'});
      }else{
        const result=await request(mode==='register'?'/auth/register':'/auth/reset','POST',{...input,email});
        setCodeStep(true);setMessage({note:result.demoCode?'Development code: '+result.demoCode:'If the account is eligible, a code will arrive by email.'});
      }
    }catch(error){setMessage({error:error.message});}
    finally{setBusy(false);}
  }
  if(user)return <Empty><Link to="/account">Open your account</Link></Empty>;
  return <div className="auth panel"><Heading title={mode==='login'?'Sign in':mode==='register'?'Create an account':'Reset password'}/>
    <Message {...message}/><form onSubmit={submit} key={mode+(codeStep?'-code':'')}>
      <fieldset disabled={busy}><Field label="Email" name="email" type="email" autoComplete="email" required value={email} readOnly={codeStep} onChange={e=>setEmail(e.target.value)}/>
        {mode==='register'&&!codeStep&&<Field label="Name" name="name" autoComplete="name" required/>}
        {codeStep&&<Field label="Email code" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required/>}
        {(mode==='login'||mode==='register'&&!codeStep||mode==='reset'&&codeStep)&&<Field label={mode==='login'?'Password':'New password'} name="password" type="password"
          autoComplete={mode==='login'?'current-password':'new-password'} minLength={12} maxLength={128} required/>}
        <button>{busy?'Please wait…':mode==='login'?'Sign in':codeStep?'Verify code':'Email me a code'}</button>
      </fieldset>
    </form>
    <div className="actions">{mode==='login'?<><button className="text" disabled={busy} onClick={()=>choose('register')}>Create an account</button>
      <button className="text" disabled={busy} onClick={()=>choose('reset')}>Forgot password?</button></>:
      <button className="text" disabled={busy} onClick={()=>choose('login')}>Back to sign in</button>}
      {codeStep&&<button className="text" disabled={busy} onClick={()=>setCodeStep(false)}>Change email or resend</button>}</div>
  </div>;
}
export function Wishlist(){
  const {user,ready}=useStore(),record=useLoad('/products');
  return <><Heading title="Wishlist"/>{!ready?<p>Loading…</p>:!user?<AccountRequired/>:<Load record={record}>
    {items=><Cards items={items.filter(item=>user.wishlist.includes(item._id))}/>}
  </Load>}</>;
}
function CartContents({items}){
  const {cart,updateCart}=useStore();
  const product=new Map(items.map(item=>[item._id,item]));
  const lines=cart.map(line=>({...line,item:product.get(line.product),option:product.get(line.product)?.variants.find(row=>row.id===line.variant)}));
  const total=lines.reduce((sum,row)=>sum+(row.option?.price||0)*row.quantity,0);
  function update(line,quantity){
    updateCart(old=>old.flatMap(item=>item.product!==line.product||item.variant!==line.variant?[item]:quantity?[{...item,quantity}]:[]));
  }
  if(!lines.length)return <Empty>Your bag is empty. <Link to="/shop">Browse the shop</Link></Empty>;
  return <div className="columns"><section className="panel">
    {lines.map(line=><div className="bag-line" key={line.product+':'+line.variant}>
      <Image image={line.item?.images[0]}/><div><strong>{line.item?.title||'Product unavailable'}</strong>
        <p>{line.option?line.option.label+' · '+money(line.option.price):'Remove this item before checkout.'}</p>
        <div className="actions"><button className="outline" onClick={()=>update(line,line.quantity-1)} aria-label="Decrease quantity">−</button>
          <span>{line.quantity}</span><button className="outline" aria-label="Increase quantity" disabled={!line.option||line.quantity>=Math.min(line.option.stock,25)}
            onClick={()=>update(line,line.quantity+1)}>+</button><button className="text" onClick={()=>update(line,0)}>Remove</button></div>
      </div>
    </div>)}
  </section><section className="panel"><h2>Estimated subtotal</h2><p className="price">{money(total)}</p>
    <p className="muted">Delivery and tax are calculated for your confirmed address.</p>
    <Link to="/checkout" className="button">Continue to checkout</Link>
  </section></div>;
}
export function Cart(){const record=useLoad('/products');return <><Heading title="Shopping bag"/><Load record={record}>{items=><CartContents items={items}/>}</Load></>;}
export function Breakdown({amounts}){
  return <dl className="breakdown">
    {[['subtotal','Subtotal'],['discount','Discount'],['shipping','Delivery'],['tax','Tax'],['total','Total']].map(([key,name])=>
      <div key={key}><dt>{name}</dt><dd>{key==='discount'&&amounts[key]?'−':''}{money(amounts[key])}</dd></div>)}
  </dl>;
}
export function Checkout(){
  const {user,ready,cart,config,updateCart,flush}=useStore(),navigate=useNavigate();
  const [address,setAddress]=useState(emptyAddress),[coupon,setCoupon]=useState(''),[quote,setQuote]=useState(null),
    [method,setMethod]=useState('stripe'),[otp,setOtp]=useState(false),[demo,setDemo]=useState(''),[code,setCode]=useState(''),
    [saveAddress,setSaveAddress]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState({});
  const cartIdentity=JSON.stringify(cart);
  function clear(){setQuote(null);setOtp(false);setDemo('');setCode('');setMessage({});}
  useEffect(()=>{clear();},[cartIdentity]);
  function setLocation(value){setAddress(value);clear();}
  const payload=()=>({items:cart,address,coupon});
  async function calculate(event){
    event.preventDefault();setBusy(true);setMessage({});
    try{
      await flush();const priced=await request('/checkout/quote','POST',payload());
      setQuote(priced);setMethod(config.online?'stripe':'cod');setOtp(false);setCode('');setDemo('');
    }catch(error){setMessage({error:error.message});}
    finally{setBusy(false);}
  }
  async function sendCode(){
    setBusy(true);setMessage({});
    try{const result=await request('/checkout/cod','POST',payload());setOtp(true);setDemo(result.demoCode||'');setMessage({note:'Code sent to your delivery number.'});}
    catch(error){setMessage({error:error.message});}finally{setBusy(false);}
  }
  async function place(event){
    event.preventDefault();setBusy(true);setMessage({});
    try{
      await flush();
      const tokenKey='hh-checkout:'+user.id+':'+method+':'+quote.fingerprint;
      const requestId=sessionStorage.getItem(tokenKey)||crypto.randomUUID();sessionStorage.setItem(tokenKey,requestId);
      const result=await request('/orders','POST',{...payload(),requestId,fingerprint:quote.fingerprint,method,code,saveAddress});
      updateCart([],false);sessionStorage.removeItem(tokenKey);
      if(result.url)location.assign(result.url);
      else navigate('/account/orders/'+result.order._id,{replace:true});
    }catch(error){
      if(error.status===409){setQuote(null);setOtp(false);}
      setMessage({error:error.message});}finally{setBusy(false);}
  }
  if(!ready)return <p>Loading checkout…</p>;
  if(!user)return <Empty><Link className="button" to="/login" state={{from:'/checkout'}}>Sign in to place your order</Link></Empty>;
  if(!cart.length)return <Empty>Your bag is empty. <Link to="/shop">Browse the shop</Link></Empty>;
  return <><Heading title="Checkout"/><Message {...message}/><div className="columns">
    <section className="panel"><h2>Delivery address</h2>
      {Boolean(user.addresses.length)&&<Field label="Saved address"><select defaultValue="" onChange={e=>setLocation(user.addresses.find(a=>a.id===e.target.value)||emptyAddress)}>
        <option value="">Enter a new address</option>{user.addresses.map(a=><option key={a.id} value={a.id}>{a.label} · {a.postal}</option>)}
      </select></Field>}
      <form onSubmit={calculate}><fieldset disabled={busy}>
        <AddressForm value={address} onChange={setLocation} location mapConfig={config.map||{}}/>
        <Field label="Coupon code" value={coupon} onChange={e=>{setCoupon(e.target.value);clear();}}/>
        <label className="check"><input type="checkbox" checked={saveAddress} onChange={e=>setSaveAddress(e.target.checked)}/> Save this address to my account</label>
        <button type="submit">{busy?'Please wait…':'Review final total'}</button>
      </fieldset></form>
    </section>
    <section className="panel sticky"><h2>Order summary</h2>
      {!quote?<p className="muted">Confirm your address to calculate delivery, tax and the final total.</p>:<>
        {quote.lines.map(line=><p key={line.product+line.variant}>{line.quantity} × {line.title} · {line.option}</p>)}
        <Breakdown amounts={quote.amounts}/>
        <form onSubmit={place}><fieldset disabled={busy}>
          {config.online&&<label className="check"><input type="radio" name="method" checked={method==='stripe'} onChange={()=>setMethod('stripe')}/><CreditCard size={17}/> Card via Stripe</label>}
          {quote.amounts.cod&&<label className="check"><input type="radio" name="method" checked={method==='cod'} onChange={()=>setMethod('cod')}/><Truck size={17}/> Cash on delivery</label>}
          {method==='cod'&&quote.amounts.cod&&<>
            <button type="button" className="outline" onClick={sendCode}>{otp?'Resend phone code':'Send phone code'}</button>
            {demo&&<p className="muted">Development code: {demo}</p>}
            {otp&&<Field label="Phone verification code" value={code} pattern="[0-9]{6}" required inputMode="numeric" onChange={e=>setCode(e.target.value)}/>}
          </>}
          <button disabled={method==='cod'?(!quote.amounts.cod||!otp):!config.online}>{method==='cod'?'Confirm COD order':'Open secure payment'}</button>
        </fieldset></form>
      </>}
    </section>
  </div></>;
}
export function AccountLayout({children}){
  const {user,ready,logout}=useStore(),navigate=useNavigate();
  const [error,setError]=useState('');
  if(!ready)return <p>Loading account…</p>;
  if(!user)return <AccountRequired/>;
  return <div className="dashboard"><aside className="sidebar"><h2>My account</h2>
    <NavLink to="/account" end><UserRound size={17}/> Overview</NavLink><NavLink to="/account/addresses"><MapPin size={17}/> Addresses</NavLink>
    <NavLink to="/account/orders"><Truck size={17}/> Orders</NavLink><Link to="/wishlist">Wishlist</Link>
    <button className="outline" onClick={()=>logout().then(()=>navigate('/')).catch(e=>setError(e.message))}>Sign out</button>
    <Message error={error}/>
  </aside><section>{children}</section></div>;
}
export function Profile(){
  const {user,setUser}=useStore(),[message,setMessage]=useState({}),[busy,setBusy]=useState(false);
  async function save(event,path,method){
    event.preventDefault();setBusy(true);setMessage({});
    const form=event.currentTarget,body=Object.fromEntries(new FormData(form));
    try{setUser(await request(path,method,body));setMessage({note:'Changes saved.'});if(path.endsWith('/password'))form.reset();}
    catch(error){setMessage({error:error.message});}finally{setBusy(false);}
  }
  return <><Heading title={`Welcome, ${user.name}`}/><Message {...message}/><div className="stack">
    <section className="panel"><h2>Profile</h2><p>{user.email}</p><form onSubmit={e=>save(e,'/account','PATCH')}><fieldset disabled={busy}>
      <Field label="Name" name="name" defaultValue={user.name} required maxLength={80}/><button>Save profile</button>
    </fieldset></form></section>
    <section className="panel"><h2>Change password</h2><form onSubmit={e=>save(e,'/account/password','PUT')}><fieldset disabled={busy}>
      <Field label="Current password" name="current" type="password" autoComplete="current-password" minLength={12} required/>
      <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={12} required/><button>Update password</button>
    </fieldset></form></section>
  </div></>;
}
export function Addresses(){
  const {user,setUser}=useStore(),[value,setValue]=useState(emptyAddress),[label,setLabel]=useState('Home'),[message,setMessage]=useState({}),[busy,setBusy]=useState(false);
  async function save(event){
    event.preventDefault();setBusy(true);setMessage({});
    try{const item=await request('/account/addresses','POST',{...value,label});setUser(old=>({...old,addresses:[...old.addresses,item]}));setValue(emptyAddress);setMessage({note:'Address saved.'});}
    catch(error){setMessage({error:error.message});}finally{setBusy(false);}
  }
  async function remove(id){
    try{await request('/account/addresses/'+id,'DELETE');setUser(old=>({...old,addresses:old.addresses.filter(a=>a.id!==id)}));}
    catch(error){setMessage({error:error.message});}
  }
  return <><Heading title="Saved addresses"/><Message {...message}/><div className="stack">
    {user.addresses.map(a=><article className="panel" key={a.id}><strong>{a.label}</strong><p>{a.name} · {a.house}, {a.street}, {a.city} {a.postal}</p><button className="text" onClick={()=>remove(a.id)}>Remove</button></article>)}
    <form onSubmit={save} className="panel"><h2>Add an address</h2><fieldset disabled={busy}>
      <Field label="Address label" value={label} required onChange={e=>setLabel(e.target.value)}/><AddressForm value={value} onChange={setValue}/><button>Save address</button>
    </fieldset></form>
  </div></>;
}
export function OrderHistory(){
  const record=useLoad('/orders');
  return <><Heading title="Orders"/><Load record={record}>{items=>items.length?<div className="stack">{items.map(item=><Link className="panel order-row" key={item._id} to={'/account/orders/'+item._id}>
    <strong>#{item._id.slice(-8).toUpperCase()}</strong><span>{nice(item.fulfillment)} · {nice(item.payment)}</span><strong>{money(item.amounts.total)}</strong>
  </Link>)}</div>:<Empty>No orders yet. <Link to="/shop">Browse the shop</Link></Empty>}</Load></>;
}
export function OrderSummary({order,admin=false}){
  const address=order.address;
  return <div className="stack">
    <div className="status-grid">{[['Payment',order.payment],['Fulfillment',order.fulfillment],['Return',order.returns],['Refund',order.refund]].map(([label,value])=>
      <div key={label}><span>{label}</span><strong>{nice(value)}</strong></div>)}</div>
    <section className="panel"><h2>Items & total</h2>{order.lines.map(line=><p key={line.product+line.variant}>{line.quantity} × {line.title} · {line.option}</p>)}
      <Breakdown amounts={order.amounts}/>
      {(order.paidAt||['confirmed','processing','shipped','delivered'].includes(order.fulfillment))&&
        <a className="button outline" href={'/api/'+(admin?'admin/':'')+'orders/'+order._id+'/receipt'}>Download PDF invoice</a>}
    </section>
    <section className="panel"><h2>Delivery</h2><p>{address.name} · {address.phone}</p><p>{[address.house,address.street,address.landmark,address.city,address.region,address.postal].filter(Boolean).join(', ')}</p>
      {address.instructions&&<p>{address.instructions}</p>}
      {address.point&&<a href={`https://www.openstreetmap.org/?mlat=${address.point.lat}&mlon=${address.point.lng}#map=17/${address.point.lat}/${address.point.lng}`} target="_blank" rel="noreferrer">View confirmed delivery pin</a>}
      {order.tracking&&<p>{order.tracking.carrier} · {order.tracking.number} {order.tracking.url&&<a href={order.tracking.url} target="_blank" rel="noreferrer">Track parcel</a>}</p>}
    </section>
    <section className="panel"><h2>Order timeline</h2><ol className="timeline">{order.timeline.map((item,index)=><li key={index}><strong>{nice(item.status)}</strong>
      <span>{new Date(item.at).toLocaleString()}</span>{item.note&&<p>{item.note}</p>}</li>)}</ol>
      {order.cancellation&&<p>Cancellation: {order.cancellation.state} {order.cancellation.note}</p>}
      {order.returnCase?.note&&<p>Return decision: {order.returnCase.note}</p>}
    </section>
  </div>;
}
export function OrderDetail(){
  const {id}=useParams(),record=useLoad('/orders/'+id),{config}=useStore(),[message,setMessage]=useState({}),[busy,setBusy]=useState(false),[action,setAction]=useState('');
  useEffect(()=>{
    if(record.data?.payment!=='awaiting')return;
    let active=true;
    request('/orders/'+id+'/refresh','POST',{}).then(order=>{if(active&&order.payment!=='awaiting')record.reload();}).catch(()=>{});
    return()=>{active=false;};
  },[id,record.data?.payment]);
  async function send(path,body={}){
    setBusy(true);setMessage({});
    try{const result=await request('/orders/'+id+'/'+path,'POST',body);if(result.url)location.assign(result.url);else{setAction('');record.reload();}}
    catch(error){setMessage({error:error.message});}finally{setBusy(false);}
  }
  return <Load record={record}>{order=>{
    const canCancel=['awaiting_payment','confirmed','processing'].includes(order.fulfillment)&&order.cancellation?.state!=='pending';
    const canReturn=order.fulfillment==='delivered'&&order.payment==='paid'&&order.returns==='none'&&
      order.lines.every(line=>line.returnsEligible)&&+new Date(order.deliveredAt)>=Date.now()-(config.returnDays||14)*86400000;
    return <><Heading title={'Order #'+order._id.slice(-8).toUpperCase()}/>
      <Message {...message}/><div className="actions order-actions">
        {order.payment==='awaiting'&&<><button disabled={busy} onClick={()=>send('pay')}>Resume payment</button><button className="outline" disabled={busy} onClick={()=>send('refresh')}>Refresh payment</button></>}
        {canCancel&&<button className="outline" onClick={()=>setAction('cancel')}>Request cancellation</button>}
        {canReturn&&<button className="outline" onClick={()=>setAction('return')}>Request return</button>}
      </div>
      {action&&<form className="panel order-actions" onSubmit={e=>{e.preventDefault();send('request',{kind:action,reason:new FormData(e.currentTarget).get('reason')});}}>
        <Field label="Reason"><textarea name="reason" required minLength={3} maxLength={400}/></Field><button disabled={busy}>Submit request</button>
      </form>}
      <OrderSummary order={order}/>
    </>;
  }}</Load>;
}
