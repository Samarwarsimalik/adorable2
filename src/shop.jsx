import React,{useEffect,useState} from 'react';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import {ArrowUpRight,Heart,ShoppingBag,Search} from 'lucide-react';
import {useStore} from './state';
import {money} from './api';
import {Empty,Field,Heading,Image,Load,Message,Rich,useLoad} from './ui';

export function Card({item,blog}){
  const photo=blog?item.featured:item.images?.[0];
  const variant=!blog&&item.variants?.reduce((best,row)=>!best||row.price<best.price?row:best,null);
  return <article className="card"><Link to={(blog?'/journal/':'/shop/')+item.slug}>
    <Image image={photo} fallback={blog?'/images/journal.jpg':'/images/collection.jpg'}/>
    <div><p className="label">{item.category}</p><h3>{item.title}</h3>
      {blog?<p>{item.excerpt}</p>:variant&&<p>{item.variants.length>1?'From ':''}{money(variant.price)} {variant.compare&&<del>{money(variant.compare)}</del>}</p>}
    </div>
  </Link></article>;
}
export function Cards({items,blog}){return items.length?<div className="cards">{items.map(item=><Card key={item._id} item={item} blog={blog}/>)}</div>:
  <Empty>{blog?'No articles found.':'No products found.'}</Empty>;}
export function Home(){
  const products=useLoad('/products'),posts=useLoad('/posts');
  return <>
    <section className="hero"><img src="/images/collection.jpg" alt="" fetchPriority="high"/><div className="hero-copy">
      <h1>Make room<br/>for the good things.</h1><p>Objects for everyday living, and a journal for the hours in between.</p>
      <Link className="button light" to="/shop">Explore the shop <ArrowUpRight size={18}/></Link>
    </div></section>
    <section className="section"><div className="section-head"><h2>The collection</h2><Link to="/shop">Shop all <ArrowUpRight size={17}/></Link></div>
      <Load record={products}>{data=><Cards items={data.slice(0,3)}/>}</Load></section>
    <section className="story"><img src="/images/journal.jpg" alt="" loading="lazy"/>
      <div><h2>Notes from the Harbor</h2><p>Ideas for a home that feels like you.</p><Link className="button outline" to="/journal">Read the journal <ArrowUpRight size={16}/></Link></div>
    </section>
    <section className="section"><div className="section-head"><h2>Latest stories</h2><Link to="/journal">All articles <ArrowUpRight size={17}/></Link></div>
      <Load record={posts}>{data=><Cards items={data.slice(0,3)} blog/>}</Load></section>
  </>;
}
function Catalog({items,blog}){
  const [params,setParams]=useSearchParams();
  const query=params.get('q')||'',category=params.get('category')||'',collection=params.get('collection')||'',tag=params.get('tag')||'',sort=params.get('sort')||'';
  const set=(name,value)=>{const next=new URLSearchParams(params);if(value)next.set(name,value);else next.delete(name);setParams(next,{replace:true});};
  const values=key=>[...new Set(items.flatMap(i=>i[key]||[]))].sort();
  const found=items.filter(i=>(!category||i.category===category)&&(!collection||i.collection===collection)&&(!tag||i.tags.includes(tag))&&
    [i.title,i.category,i.collection,i.summary,i.excerpt,...(i.tags||[])].some(value=>value?.toLowerCase().includes(query.trim().toLowerCase())));
  if(!blog&&sort){
    const min=i=>Math.min(...i.variants.map(v=>v.price));
    found.sort((a,b)=>sort==='low'?min(a)-min(b):min(b)-min(a));
  }
  return <><div className="filters"><div className="search"><Search size={17}/><input aria-label="Search" placeholder={blog?'Search the journal':'Search the shop'} value={query} onChange={e=>set('q',e.target.value)}/></div>
    {[['category','Category',category],...(!blog?[['collection','Collection',collection]]:[]),['tags','Tag',tag]].map(([key,label,value])=>values(key).length>0&&
      <select key={key} aria-label={label} value={value} onChange={e=>set(key==='tags'?'tag':key,e.target.value)}>
        <option value="">All {label.toLowerCase()}s</option>{values(key).map(name=><option key={name}>{name}</option>)}
      </select>)}
    {!blog&&<select aria-label="Sort" value={sort} onChange={e=>set('sort',e.target.value)}><option value="">Newest</option><option value="low">Price low to high</option><option value="high">Price high to low</option></select>}
  </div><Cards items={found} blog={blog}/></>;
}
export function Shop({blog=false}){
  const record=useLoad(blog?'/posts':'/products');
  return <><Heading title={blog?'The Journal':'The Shop'}/><Load record={record}>{items=><Catalog items={items} blog={blog}/>}</Load></>;
}
function Meta({item}){
  useEffect(()=>{
    document.title=(item.seo?.title||item.title)+' · Harbor & Hearth';
    const meta=document.querySelector('meta[name="description"]'),old=meta?.content;
    if(meta)meta.content=item.seo?.description||item.excerpt||item.summary||'';
    return()=>{document.title='Harbor & Hearth';if(meta)meta.content=old;};
  },[item._id]);
  return null;
}
export function ProductView({item,preview=false}){
  const {user,add,wishlist}=useStore();
  const [position,setPosition]=useState(0);
  const [key,setKey]=useState(item.variants.find(v=>v.stock)?.id||item.variants[0]?.id);
  const [quantity,setQuantity]=useState(1),[message,setMessage]=useState({});
  const variant=item.variants.find(v=>v.id===key),saved=user?.wishlist?.includes(item._id);
  async function save(){
    try{await wishlist(item._id);setMessage({});}catch(error){setMessage({error:error.message});}
  }
  return <>
    {!preview&&<Meta item={item}/>}
    <section className="product-layout"><div className="gallery"><Image image={item.images[position]||item.images[0]}/>
      {item.images.length>1&&<div className="thumbnails">{item.images.map((photo,index)=><button type="button" key={index} aria-label={photo.alt||'Product image '+(index+1)} aria-pressed={index===position} onClick={()=>setPosition(index)}><Image image={photo}/></button>)}</div>}
    </div><div>
      <p className="label">{item.category}{item.collection?' · '+item.collection:''}</p><h1>{item.title}</h1><p>{item.summary}</p>
      {variant&&<>
        <Field label="Option"><select value={key} onChange={e=>{setKey(e.target.value);setQuantity(1);}}>{item.variants.map(row=><option value={row.id} key={row.id}>{row.label}{row.stock?'':' — Sold out'}</option>)}</select></Field>
        <p className="price">{money(variant.price)} {variant.compare&&<del>{money(variant.compare)}</del>}</p>
        <p className="muted">SKU {variant.sku} · {variant.stock?variant.stock+' in stock':'Out of stock'}</p>
        {!preview&&<div className="actions"><input className="qty" aria-label="Quantity" type="number" min="1" max={Math.min(25,variant.stock)||1} value={quantity} onChange={e=>setQuantity(Number(e.target.value))}/>
          <button disabled={!variant.stock||!Number.isInteger(quantity)||quantity<1||quantity>Math.min(25,variant.stock)}
            onClick={()=>setMessage(add(item._id,variant,quantity)?{note:'Added to bag.'}:{error:'Maximum available quantity reached.'})}><ShoppingBag size={17}/> Add to bag</button>
          {user?<button className="outline" aria-pressed={saved} onClick={save}><Heart size={17}/>{saved?'Saved':'Save'}</button>:
            <Link className="button outline" to="/login" state={{from:'/shop/'+item.slug}}><Heart size={17}/> Save</Link>}
        </div>}
      </>}
      <Message {...message}/>
    </div></section>
    <section className="detail-content"><Rich html={item.body}/>
      {Boolean(item.features.length)&&<section><h2>Features</h2><ul>{item.features.map((item,i)=><li key={i}>{item}</li>)}</ul></section>}
      {Boolean(item.specs.length)&&<section><h2>Specifications</h2><dl>{item.specs.map((row,i)=><div key={i}><dt>{row.name}</dt><dd>{row.value}</dd></div>)}</dl></section>}
      {Boolean(item.faqs.length)&&<section><h2>FAQs</h2>{item.faqs.map((row,i)=><details key={i}><summary>{row.question}</summary><p>{row.answer}</p></details>)}</section>}
    </section>
    {Boolean(item.relatedItems?.length)&&<section className="section"><h2>Related products</h2><Cards items={item.relatedItems}/></section>}
  </>;
}
export function PostView({item,preview=false}){
  return <article className="article">
    {!preview&&<Meta item={item}/>}
    <p className="label">{item.category}</p><h1>{item.title}</h1><p className="lede">{item.excerpt}</p>
    <p className="muted">{item.author}{item.publishAt?' · '+new Date(item.publishAt).toLocaleDateString():''}</p>
    {item.featured&&<Image image={item.featured}/>}<Rich html={item.body}/>
    {Boolean(item.tags.length)&&<div className="tag-row">{item.tags.map(tag=><Link key={tag} to={'/journal?tag='+encodeURIComponent(tag)}>{tag}</Link>)}</div>}
    {Boolean(item.relatedItems?.length)&&<section className="section"><h2>Related stories</h2><Cards items={item.relatedItems} blog/></section>}
  </article>;
}
export function Detail({blog}){
  const {slug}=useParams(),record=useLoad((blog?'/posts/':'/products/')+slug);
  return <><Link className="back" to={blog?'/journal':'/shop'}>← Back to {blog?'journal':'shop'}</Link>
    <Load record={record}>{item=>blog?<PostView key={item._id} item={item}/>:<ProductView key={item._id} item={item}/>}</Load></>;
}
