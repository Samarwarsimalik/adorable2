import React,{useEffect,useState} from 'react';
import {Link,NavLink,useNavigate,useParams} from 'react-router-dom';
import {Archive,ChartColumn,ImagePlus,LayoutDashboard,Package,PenLine,Settings,Truck,Users} from 'lucide-react';
import {money,nice,request,slugify} from './api';
import {useStore} from './state';
import {AccountRequired,Empty,Field,Heading,Image,Load,Message,useLoad} from './ui';
import {MediaPicker,RichEditor} from './editor';
import {PostView,ProductView} from './shop';
import {OrderSummary} from './customer';

export function AdminLayout({children}){
  const {user,ready}=useStore();
  if(!ready)return <p>Loading workspace…</p>;
  if(!user||user.role==='customer')return <AccountRequired/>;
  const links=[
    ['Overview','/admin',LayoutDashboard,['admin','staff']],['Products','/admin/products',Package,['admin']],
    ['Orders','/admin/orders',Truck,['admin','staff']],['Journal','/admin/posts',PenLine,['admin','editor']],
    ['Media library','/admin/media',ImagePlus,['admin','editor']],['Store settings','/admin/settings',Settings,['admin']],
    ['People','/admin/users',Users,['admin']],['Activity','/admin/activity',Archive,['admin','staff']]
  ];
  return <div className="dashboard admin"><aside className="sidebar"><h2>Workspace</h2>
    {links.filter(([, , , roles])=>roles.includes(user.role)).map(([label,path,Icon])=><NavLink key={path} to={path} end={path==='/admin'}><Icon size={18}/>{label}</NavLink>)}
    <Link to="/account">My account</Link>
  </aside><div className="admin-main">{children}</div></div>;
}
export function Overview(){
  const {user}=useStore(),record=useLoad(user.role==='editor'?null:'/admin/metrics');
  if(user.role==='editor')return <><Heading title="Journal workspace"/><Link className="button" to="/admin/posts">Manage articles</Link></>;
  return <><Heading title="Store performance"/><Load record={record}>{data=><>
    <div className="metric-grid"><article className="panel"><ChartColumn size={19}/><p>Net collected · 30 days</p><strong>{money(data.gross-data.refunded)}</strong></article>
      <article className="panel"><Truck size={19}/><p>Orders · 30 days</p><strong>{data.count}</strong></article>
      <article className="panel"><Package size={19}/><p>Low-stock options</p><strong>{data.stock.length}</strong></article></div>
    <div className="columns"><section className="panel"><h2>Best sellers · 30 days</h2>
      {data.best.length?data.best.map(row=><div className="metric-bar" key={row._id}><label>{row._id} <strong>{row.quantity}</strong></label>
        <progress value={row.quantity} max={data.best[0].quantity}/></div>):<p>No paid sales in this period.</p>}
    </section><section className="panel"><h2>Low-stock alerts</h2>
      {data.stock.length?data.stock.map(row=><p key={row._id+row.variants.id}>{row.title} · {row.variants.label} <strong>{row.variants.stock}</strong></p>):<p>No low-stock options.</p>}
    </section></div><section className="panel section"><h2>Recent orders</h2><AdminOrderRows items={data.recent}/></section>
  </>}</Load></>;
}
function AdminOrderRows({items}){
  return items.length?<div className="stack">{items.map(row=><Link className="order-row" key={row._id} to={'/admin/orders/'+row._id}>
    <strong>#{row._id.slice(-8).toUpperCase()}</strong><span>{nice(row.fulfillment)} · {nice(row.payment)}</span><strong>{money(row.amounts.total)}</strong>
  </Link>)}</div>:<Empty>No orders yet.</Empty>;
}
export function AdminOrders(){const record=useLoad('/admin/orders');return <><Heading title="Orders"/><Load record={record}>{data=><AdminOrderRows items={data}/>}</Load></>;}
export function AdminOrder(){
  const {id}=useParams(),record=useLoad('/admin/orders/'+id),{user}=useStore();
  const [busy,setBusy]=useState(false),[message,setMessage]=useState({}),[selected,setSelected]=useState('');
  async function update(event){
    event.preventDefault();const form=event.currentTarget,input=Object.fromEntries(new FormData(form));
    setBusy(true);setMessage({});
    try{await request('/admin/orders/'+id,'PATCH',{...input,action:selected,restock:input.restock==='on'});setSelected('');record.reload();}
    catch(error){setMessage({error:error.message});record.reload();}
    finally{setBusy(false);}
  }
  return <Load record={record}>{order=>{
    const actions=[];
    if(order.cancellation?.state==='pending')actions.push(['accept_cancel','Approve cancellation'],['reject_cancel','Reject cancellation']);
    else {
      if(order.fulfillment==='confirmed')actions.push(['processing','Start processing']);
      if(order.fulfillment==='processing')actions.push(['shipped','Mark shipped']);
      if(order.fulfillment==='shipped')actions.push(['delivered','Mark delivered']);
    }
    if(order.fulfillment==='delivered'&&order.method==='cod'&&order.payment==='due')actions.push(['collect_cod','Confirm cash collected']);
    if(order.returns==='requested')actions.push(['approve_return','Approve return'],['reject_return','Reject return']);
    if(order.returns==='approved')actions.push(['receive_return','Mark return received']);
    if(user.role==='admin'&&order.payment==='paid'&&(order.fulfillment==='cancelled'||order.returns==='received')&&
      !['pending','requires_action','succeeded'].includes(order.refund))actions.push(['refund','Record or issue full refund']);
    return <><Heading title={'Order #'+order._id.slice(-8).toUpperCase()}/><Message {...message}/>
      <p>{order.email}</p>
      {actions.length>0&&<form className="panel order-actions" onSubmit={update}><fieldset disabled={busy}>
        <Field label="Order action"><select value={selected} onChange={e=>setSelected(e.target.value)} required>
          <option value="">Choose an action</option>{actions.map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select></Field>
        {selected==='shipped'&&<div className="field-grid"><Field label="Courier" name="carrier" required/><Field label="Tracking number" name="number" required/><Field label="HTTPS tracking link" name="url" type="url"/></div>}
        {selected==='receive_return'&&<label className="check"><input type="checkbox" name="restock"/> Return sellable units to inventory</label>}
        {selected==='refund'&&order.method==='cod'&&<Field label="Completed transfer reference" name="reference" required/>}
        <Field label="Customer-visible note"><textarea name="note" rows={2} maxLength={400}/></Field><button disabled={!selected}>Apply action</button>
      </fieldset></form>}
      <OrderSummary order={order} admin/>
    </>;
  }}</Load>;
}
export function ContentList({blog=false}){
  const type=blog?'posts':'products',record=useLoad('/admin/'+type),[query,setQuery]=useState('');
  const label=blog?'Articles':'Products';
  return <><Heading title={label}><Link className="button" to={'/admin/'+type+'/new'}>New {blog?'article':'product'}</Link></Heading>
    <Field label={`Search ${label.toLowerCase()}`} value={query} onChange={event=>setQuery(event.target.value)}/>
    <Load record={record}>{rows=><div className="table-wrap"><table><thead><tr><th>Title</th><th>Category</th><th>Status</th><th></th></tr></thead>
      <tbody>{rows.filter(row=>row.title.toLowerCase().includes(query.toLowerCase())).map(row=><tr key={row._id}>
        <td>{row.title}</td><td>{row.category}</td><td>{blog&&row.status==='scheduled'&&+new Date(row.publishAt)<=Date.now()?'published':row.status}</td>
        <td><Link to={`/admin/${type}/${row._id}`}>Edit</Link></td>
      </tr>)}</tbody></table>{!rows.length&&<p className="empty">No {label.toLowerCase()} yet.</p>}</div>}</Load>
  </>;
}
const blankProduct=()=>({title:'',slug:'',category:'',status:'draft',collection:'',tags:[],body:'',summary:'',images:[],versions:0,
  variants:[{id:crypto.randomUUID(),label:'Standard',sku:'',price:0,compare:null,stock:0}],features:[],faqs:[],specs:[],seo:{},related:[],returnsEligible:true});
const blankPost=()=>({title:'',slug:'',category:'',status:'draft',tags:[],body:'',excerpt:'',author:'',featured:null,publishAt:'',related:[],seo:{}});
const localTime=value=>{
  if(!value)return '';
  const d=new Date(value);
  return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
};
function GalleryFields({images,onChange}){
  const [media,setMedia]=useState(false);
  const change=(index,patch)=>onChange(images.map((item,i)=>i===index?{...item,...patch}:item));
  function move(index,offset){const copy=[...images];[copy[index],copy[index+offset]]=[copy[index+offset],copy[index]];onChange(copy);}
  return <><button type="button" className="outline" onClick={()=>setMedia(true)}><ImagePlus size={16}/> Add gallery images</button>
    <div className="gallery-editor">{images.map((item,index)=><div key={item.src} className="panel">
      <Image image={item}/><Field label={index?'Gallery alt text':'Primary image alt text'} value={item.alt||''} required onChange={e=>change(index,{alt:e.target.value})}/>
      <div className="actions">
        <button type="button" className="outline" disabled={!index} onClick={()=>move(index,-1)}>Earlier</button>
        <button type="button" className="outline" disabled={index===images.length-1} onClick={()=>move(index,1)}>Later</button>
        <button type="button" className="text" onClick={()=>onChange(images.filter((_,i)=>i!==index))}>Remove</button>
      </div>
    </div>)}</div>
    {media&&<MediaPicker multiple onClose={()=>setMedia(false)} onPick={selected=>{
      const next=new Map([...images,...selected].map(row=>[row.src,row]));onChange([...next.values()].slice(0,12));setMedia(false);
    }}/>}
  </>;
}
function SingleImage({item,label,onChange}){
  const [open,setOpen]=useState(false);
  return <><button type="button" className="outline" onClick={()=>setOpen(true)}><ImagePlus size={16}/> {label}</button>
    {item&&<div className="single-media"><Image image={item}/><Field label="Image alt text" required value={item.alt||''} onChange={e=>onChange({...item,alt:e.target.value})}/>
      <button type="button" className="text" onClick={()=>onChange(null)}>Remove</button></div>}
    {open&&<MediaPicker onClose={()=>setOpen(false)} onPick={image=>{onChange(image);setOpen(false);}}/>}</>;
}
function Rows({items,onChange,label,fields,empty={}}){
  const update=(index,key,value)=>onChange(items.map((item,i)=>i===index?{...item,[key]:value}:item));
  return <div className="stack">
    {items.map((row,index)=><div className="row-editor" key={row.id||index}>
      {fields.map(([key,caption,type])=>type==='checkbox'?
        <label className="check" key={key}><input type="checkbox" checked={Boolean(row[key])} onChange={e=>update(index,key,e.target.checked)}/>{caption}</label>:
        type==='select'?<Field label={caption} key={key}><select value={row[key]||'fixed'} onChange={e=>update(index,key,e.target.value)}><option value="fixed">Fixed</option><option value="percent">Percent</option></select></Field>:
          <Field key={key} label={caption} type={type==='money'?'number':type||'text'} min={['money','number'].includes(type)?0:undefined} step={type==='money'?'0.01':undefined}
            value={row[key]==null?'':type==='money'?row[key]/100:type==='datetime-local'?localTime(row[key]):row[key]}
            onChange={e=>update(index,key, type==='money'?(e.target.value===''?null:Math.round(Number(e.target.value)*100)):type==='number'?(e.target.value===''?null:Number(e.target.value)):type==='datetime-local'?(e.target.value?new Date(e.target.value).toISOString():null):e.target.value)}/>)}
      <button type="button" className="text" onClick={()=>onChange(items.filter((_,i)=>i!==index))}>Remove</button>
    </div>)}
    <button type="button" className="outline" onClick={()=>onChange([...items,typeof empty==='function'?empty():{...empty}])}>Add {label}</button>
  </div>;
}
function EditContent({blog,initial,routeId}){
  const type=blog?'posts':'products';
  const related=useLoad(blog?'/posts':'/products');
  const {config}=useStore(),navigate=useNavigate();
  const draftKey=type+'-'+routeId;
  const [form,setForm]=useState(()=>initial),[snapshot,setSnapshot]=useState(()=>JSON.stringify(initial)),
    [recover,setRecover]=useState(null),[bodyKey,setBodyKey]=useState(0),[message,setMessage]=useState({}),
    [busy,setBusy]=useState(false),[preview,setPreview]=useState(null),[draftStatus,setDraftStatus]=useState(''),[sourceMode,setSourceMode]=useState(false);
  const dirty=JSON.stringify(form)!==snapshot;
  const field=(key,value)=>setForm(old=>({...old,[key]:value}));
  useEffect(()=>{let active=true;request('/admin/drafts/'+draftKey).then(value=>{if(active&&value)setRecover(value);}).catch(()=>{});return()=>{active=false;};},[draftKey]);
  useEffect(()=>{
    if(!dirty||busy)return;
    const timer=setTimeout(()=>{
      setDraftStatus('Autosaving…');
      request('/admin/drafts/'+draftKey,'PUT',form).then(()=>setDraftStatus('Draft backup saved.')).catch(()=>setDraftStatus('Could not save draft backup.'));
    },800);
    return()=>clearTimeout(timer);
  },[form,dirty,busy,draftKey]);
  useEffect(()=>{
    if(!dirty)return;
    const warning=event=>{event.preventDefault();event.returnValue='';};
    const internal=event=>{
      const link=event.target.closest?.('a[href]');
      if(link&&!link.target&&link.origin===location.origin&&link.pathname!==location.pathname&&!window.confirm('Leave without saving your latest changes?')){
        event.preventDefault();event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload',warning);document.addEventListener('click',internal,true);
    return()=>{window.removeEventListener('beforeunload',warning);document.removeEventListener('click',internal,true);};
  },[dirty]);
  async function save(event){
    event.preventDefault();setBusy(true);setMessage({});
    try{
      const payload={...form,slug:form.slug||slugify(form.title)};
      const item=await request('/admin/'+type+(routeId==='new'?'':'/'+routeId),routeId==='new'?'POST':'PUT',payload);
      setSnapshot(JSON.stringify(item));setForm(item);
      await request('/admin/drafts/'+draftKey,'DELETE').catch(()=>{});
      navigate('/admin/'+type,{replace:true});
    }catch(error){setMessage({error:error.message});}finally{setBusy(false);}
  }
  async function openPreview(){
    setMessage({});
    try{
      const {html}=await request('/admin/html/validate','POST',{html:form.body});
      setPreview({...form,body:html,title:form.title||'Untitled preview'});
    }catch(error){setMessage({error:error.message});}
  }
  return <><Heading title={routeId==='new'?(blog?'New article':'New product'):(blog?'Edit article':'Edit product')}>
      <button className="outline" onClick={openPreview}>Preview page</button></Heading>
    <Message {...message}/>
    {recover&&<div className="notice row"><span>An autosaved draft backup is available.</span><div className="actions">
      <button onClick={()=>{setForm(recover);setBodyKey(n=>n+1);setSourceMode(false);setRecover(null);}}>Restore</button>
      <button className="outline" onClick={()=>{setRecover(null);request('/admin/drafts/'+draftKey,'DELETE').catch(()=>{});}}>Discard</button>
    </div></div>}
    <form onSubmit={save}><fieldset disabled={busy}><div className="editor-layout">
      <div className="stack">
        <section className="panel"><Field label="Title" value={form.title} required maxLength={150} onChange={e=>field('title',e.target.value)}/>
          <Field label="URL slug" value={form.slug} placeholder={slugify(form.title)} onChange={e=>field('slug',e.target.value)}/>
          <Field label={blog?'Excerpt':'Short description'}><textarea value={blog?form.excerpt:form.summary} maxLength={400} required={blog} onChange={e=>field(blog?'excerpt':'summary',e.target.value)}/></Field>
          <h2>{blog?'Article content':'Product description'}</h2>
          <RichEditor key={bodyKey} initial={form.body} onMode={setSourceMode} onChange={value=>field('body',value)}/>
        </section>
        {!blog&&<>
          <section className="panel"><h2>Variants, prices and inventory</h2>
            <Rows items={form.variants} onChange={v=>field('variants',v)} label="variant"
              empty={()=>({id:crypto.randomUUID(),label:'',sku:'',price:0,stock:0,compare:null})}
              fields={ [['label','Size / colour / option'],['sku','SKU'],['price','Selling price (₹)','money'],['compare','Compare-at price (₹)','money'],['stock','Stock','number']] }/>
          </section>
          <section className="panel"><h2>Specifications and features</h2>
            <Rows items={form.specs} onChange={v=>field('specs',v)} fields={ [['name','Specification'],['value','Value']] } label="specification"/>
            <Field label="Features, one per line"><textarea value={form.features.join('\n')} onChange={e=>field('features',e.target.value.split('\n'))}/></Field>
            <Rows items={form.faqs} onChange={v=>field('faqs',v)} fields={ [['question','Question'],['answer','Answer']] } label="FAQ"/>
          </section>
        </>}
        <section className="panel"><h2>{blog?'Featured image':'Product gallery'}</h2>
          {blog?<SingleImage label="Choose featured image" item={form.featured} onChange={item=>field('featured',item)}/>:
            <GalleryFields images={form.images} onChange={value=>field('images',value)}/>}</section>
      </div>
      <div className="stack">
        <section className="panel"><h2>{blog?'Publishing':'Catalog'}</h2>
          <Field label="Status"><select aria-label="Status" value={form.status} onChange={e=>field('status',e.target.value)}>
            {(blog?['draft','published','scheduled']:['draft','active','archived']).map(value=><option key={value}>{value}</option>)}
          </select></Field>
          {blog&&form.status==='scheduled'&&<Field label="Publication time (your local time)" required type="datetime-local" value={localTime(form.publishAt)} onChange={e=>field('publishAt',e.target.value?new Date(e.target.value).toISOString():'')}/>}
          <Field label="Category" value={form.category} list="admin-categories" required onChange={e=>field('category',e.target.value)}/>
          <datalist id="admin-categories">{config.categories?.map(value=><option value={value} key={value}/>)}</datalist>
          {!blog&&<><Field label="Collection" value={form.collection} list="admin-collections" onChange={e=>field('collection',e.target.value)}/>
            <datalist id="admin-collections">{config.collections?.map(value=><option value={value} key={value}/>)}</datalist>
            <label className="check"><input type="checkbox" checked={form.returnsEligible} onChange={e=>field('returnsEligible',e.target.checked)}/> Eligible for return</label></>}
          {blog&&<Field label="Author" value={form.author} required onChange={e=>field('author',e.target.value)}/>}
          <Field label="Tags, separated by comma" value={form.tags.join(',')} onChange={e=>field('tags',e.target.value.split(','))}/>
          <Field label={blog?'Related articles':'Related products'}><select multiple size={5} value={form.related} onChange={e=>field('related',[...e.target.selectedOptions].map(option=>option.value))}>
            {(related.data||[]).filter(row=>row._id!==form._id).map(row=><option value={row._id} key={row._id}>{row.title}</option>)}
          </select></Field>
        </section>
        <section className="panel"><h2>Search & social</h2>
          {[['title','SEO title',70],['description','Meta description',160],['canonical','Canonical HTTPS URL',500]].map(([key,label,max])=>
            <Field key={key} label={label} maxLength={max} value={form.seo?.[key]||''} onChange={e=>field('seo',{...form.seo,[key]:e.target.value})}/>)}
          <SingleImage label="Choose social image" item={form.seo?.social} onChange={item=>field('seo',{...form.seo,social:item})}/>
        </section>
        {sourceMode&&<p className="muted">HTML source is validated by the server on save.</p>}
        <p className="muted" role="status">{draftStatus}</p>
        <button>{busy?'Saving…':'Save '+(blog?'article':'product')}</button>
      </div>
    </div></fieldset></form>
    {preview&&<div className="overlay"><section className="modal panel" role="dialog" aria-label="Page preview" aria-modal="true">
      <button className="outline" onClick={()=>setPreview(null)}>Close preview</button>
      {blog?<PostView item={preview} preview/>:<ProductView item={preview} preview/>}
    </section></div>}
  </>;
}
export function ContentEditor({blog=false}){
  const {id}=useParams(),type=blog?'posts':'products';
  const record=useLoad(id==='new'?null:`/admin/${type}/${id}`);
  return id==='new'?<EditContent key={type+id} blog={blog} initial={blog?blankPost():blankProduct()} routeId={id}/>:
    <Load record={record}>{data=><EditContent key={type+id} blog={blog} initial={data} routeId={id}/>}</Load>;
}
export function LibraryPage(){
  const [open,setOpen]=useState(false),record=useLoad('/admin/media');
  return <><Heading title="Media library"><button onClick={()=>setOpen(true)}>Upload or edit media</button></Heading>
    <Load record={record}>{data=>data.length?<div className="media-grid">{data.map(item=><div className="panel" key={item._id}><Image image={item}/><p>{item.name}</p></div>)}</div>:<Empty>No photos yet.</Empty>}</Load>
    {open&&<MediaPicker multiple onClose={()=>{setOpen(false);record.reload();}} onPick={()=>{setOpen(false);record.reload();}}/>}
  </>;
}
function SettingsForm({initial}){
  const [form,setForm]=useState(initial),[message,setMessage]=useState({}),[busy,setBusy]=useState(false);
  const field=(key,value)=>setForm(old=>({...old,[key]:value}));
  async function save(event){
    event.preventDefault();setBusy(true);setMessage({});
    try{
      const result=await request('/admin/settings','PUT',{...form,categories:form.categories.map(x=>x.trim()).filter(Boolean),collections:form.collections.map(x=>x.trim()).filter(Boolean)});
      setForm(result);setMessage({note:'Store settings saved.'});
    }catch(error){setMessage({error:error.message});}finally{setBusy(false);}
  }
  return <form onSubmit={save}><fieldset className="stack" disabled={busy}>
    <Message {...message}/>
    <section className="panel"><h2>Categories and collections</h2>
      {['categories','collections'].map(key=><Field key={key} label={key+' · one per line'}><textarea rows={3} value={form[key].join('\n')} onChange={e=>field(key,e.target.value.split('\n'))}/></Field>)}
    </section>
    <section className="panel"><h2>Tax and delivery</h2>
      <Field label="Tax percent" type="number" min="0" max="100" step="0.01" value={form.taxBps/100} onChange={e=>field('taxBps',Math.round(Number(e.target.value)*100))}/>
      <Field label="Return window in days" type="number" min="1" max="365" value={form.returnDays} onChange={e=>field('returnDays',Number(e.target.value))}/>
      <label className="check"><input type="checkbox" checked={form.cod} onChange={e=>field('cod',e.target.checked)}/> Enable cash on delivery</label>
      <p className="muted">The longest matching postcode prefix wins. Use a blank prefix for a default zone.</p>
      <Rows items={form.zones} onChange={value=>field('zones',value)} label="zone" empty={{name:'',prefix:'',fee:0,freeAbove:null,cod:false}}
        fields={ [['name','Zone name'],['prefix','Postcode prefix'],['fee','Delivery fee (₹)','money'],['freeAbove','Free shipping above (₹)','money'],['cod','Allow COD','checkbox']] }/>
    </section>
    <section className="panel"><h2>Coupons</h2><p className="muted">Fixed discounts use paise in the amount field. Percentage discounts use whole percentages.</p>
      <Rows items={form.coupons} onChange={value=>field('coupons',value)} label="coupon" empty={{code:'',type:'fixed',amount:0,minimum:0,active:false}}
        fields={ [['code','Code'],['type','Discount type','select'],['amount','Amount','number'],['minimum','Minimum subtotal (₹)','money'],['expiresAt','Expires (local time)','datetime-local'],['active','Active coupon','checkbox']] }/>
    </section><button>Save store settings</button>
  </fieldset></form>;
}
export function SettingsPage(){const record=useLoad('/admin/settings');return <><Heading title="Store settings"/><Load record={record}>{data=><SettingsForm initial={data}/>}</Load></>;}
export function People(){
  const record=useLoad('/admin/users'),{user}=useStore(),[message,setMessage]=useState({}),[busy,setBusy]=useState('');
  async function update(id,role){
    setBusy(id);setMessage({});
    try{await request('/admin/users/'+id,'PATCH',{role});record.reload();setMessage({note:'Role saved.'});}
    catch(error){setMessage({error:error.message});}finally{setBusy('');}
  }
  return <><Heading title="People & permissions"/><Message {...message}/><Load record={record}>{rows=><div className="table-wrap"><table>
    <thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead><tbody>{rows.map(row=><tr key={row._id}><td>{row.name}</td><td>{row.email}</td>
      <td><select aria-label={'Role for '+row.name} disabled={row._id===user.id||busy===row._id} value={row.role} onChange={e=>update(row._id,e.target.value)}>
        {['customer','staff','editor','admin'].map(role=><option key={role}>{role}</option>)}
      </select></td></tr>)}</tbody></table></div>}</Load></>;
}
export function Activity(){
  const record=useLoad('/admin/audit');
  return <><Heading title="Inventory and order activity"/><Load record={record}>{rows=>rows.length?<div className="table-wrap"><table>
    <thead><tr><th>Event</th><th>Record</th><th>Time</th><th>Details</th></tr></thead><tbody>{rows.map(row=><tr key={row._id}><td>{nice(row.type)}</td>
      <td>{row.entity||'—'}</td><td>{new Date(row.createdAt).toLocaleString()}</td><td>{JSON.stringify(row.detail)}</td></tr>)}</tbody>
  </table></div>:<Empty>No activity yet.</Empty>}</Load></>;
}
