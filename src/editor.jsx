import React,{useEffect,useState} from 'react';
import {EditorContent,useEditor} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TipImage from '@tiptap/extension-image';
import {TableKit} from '@tiptap/extension-table';
import {ImagePlus,Link2,Undo2,Redo2,Code2} from 'lucide-react';
import {request,uploadImage} from './api';
import {Field,Image,Message,Rich} from './ui';

const InlineImage=TipImage.extend({
  addAttributes(){
    return {...this.parent?.(),align:{
      default:'center',parseHTML:el=>el.getAttribute('data-align')||'center',
      renderHTML:attrs=>({'data-align':attrs.align})
    },caption:{
      default:'',parseHTML:el=>el.getAttribute('data-caption')||'',
      renderHTML:attrs=>attrs.caption?{'data-caption':attrs.caption}:{}
    }};
  }
});

export function MediaPicker({onPick,onClose,multiple=false}){
  const [library,setLibrary]=useState(null),[progress,setProgress]=useState(null),[message,setMessage]=useState({});
  const [selection,setSelection]=useState([]);
  const [editing,setEditing]=useState(null);
  useEffect(()=>{request('/admin/media').then(setLibrary).catch(e=>setMessage({error:e.message}));},[]);
  async function upload(event){
    const files=[...event.target.files];event.target.value='';
    if(!files.length)return;
    setMessage({});setProgress(0);const fresh=[];
    try {
      for(let i=0;i<files.length;i++){
        const item=await uploadImage(files[i],p=>setProgress(Math.round((i+p/100)/files.length*100)));
        fresh.push(item);
      }
    }catch(error){setMessage({error:error.message});}
    finally{
      if(fresh.length){setLibrary(old=>[...fresh,...(old||[])]);setSelection(multiple?fresh:[fresh[0]]);}
      setProgress(null);
    }
  }
  async function saveMetadata(){
    try{
      const item=await request('/admin/media/'+(editing._id||editing.id),'PATCH',{alt:editing.alt,caption:editing.caption});
      setLibrary(old=>old.map(row=>row.src===item.src?item:row));
      setSelection(old=>old.map(row=>row.src===item.src?item:row));
      setEditing(null);
    }catch(error){setMessage({error:error.message});}
  }
  return <div className="overlay"><section className="panel modal" role="dialog" aria-modal="true" aria-label="Media library">
    <header className="row"><h2>Media library</h2><button type="button" className="outline" disabled={progress!=null} onClick={onClose}>Close</button></header>
    <Field label="Upload JPG, PNG or WebP"><input type="file" accept="image/jpeg,image/png,image/webp" multiple={multiple} disabled={progress!=null} onChange={upload}/></Field>
    {progress!=null&&<label>Uploading {progress}% <progress max={100} value={progress}/></label>}
    <Message {...message}/>
    {!library?<p>Loading images…</p>:<div className="media-grid">{library.map(item=>{
      const active=selection.some(row=>row.src===item.src);
      return <div key={item.src}><button type="button" className="media-choice" aria-pressed={active} onClick={()=>
        setSelection(old=>active?old.filter(row=>row.src!==item.src):multiple?[...old,item]:[item])}><Image image={item}/><small>{item.name}</small></button>
        <button type="button" className="text" onClick={()=>setEditing({...item})}>Image details</button></div>;
    })}</div>}
    {editing&&<div className="panel">
      <Field label="Library alt text" value={editing.alt||''} maxLength={180} onChange={e=>setEditing({...editing,alt:e.target.value})}/>
      <Field label="Caption" value={editing.caption||''} maxLength={250} onChange={e=>setEditing({...editing,caption:e.target.value})}/>
      <button type="button" onClick={saveMetadata}>Save image details</button>
    </div>}
    <button type="button" disabled={!selection.length||progress!=null} onClick={()=>onPick(multiple?selection:selection[0])}>Use selected {multiple?'images':'image'}</button>
  </section></div>;
}
export function RichEditor({initial='',onChange,onMode}){
  const [mode,setMode]=useState('visual'),[source,setSource]=useState(initial),[preview,setPreview]=useState(initial);
  const [message,setMessage]=useState({}),[media,setMedia]=useState(''),[image,setImage]=useState(null),[link,setLink]=useState(null);
  const [checking,setChecking]=useState(false),[sourceDirty,setSourceDirty]=useState(false);
  const editor=useEditor({
    extensions:[StarterKit.configure({heading:{levels:[2,3,4,5,6]},link:{openOnClick:false}}),InlineImage,TableKit],
    content:initial,editorProps:{attributes:{'aria-label':'Visual content',role:'textbox','aria-multiline':'true'}},
    onUpdate:({editor})=>onChange(editor.isEmpty?'':editor.getHTML()),
    onSelectionUpdate:({editor})=>{
      if(editor.isActive('image'))setImage(editor.getAttributes('image'));else setImage(null);
    }
  });
  if(!editor)return <p>Loading editor…</p>;
  const run=fn=>fn(editor.chain().focus()).run();
  const button=(label,fn,icon)=><button type="button" key={label} className="outline" title={label} aria-label={label} onMouseDown={e=>e.preventDefault()} onClick={()=>run(fn)}>{icon||label}</button>;
  function toSource(){
    setSource(editor.isEmpty?'':editor.getHTML());setSourceDirty(true);setMode('html');onMode?.(true);setMessage({});
  }
  async function validate(next){
    setMessage({});setChecking(true);
    try{
      const result=await request('/admin/html/validate','POST',{html:sourceDirty?source:editor.getHTML()});
      setPreview(result.html);
      if(next==='visual'){
        editor.commands.setContent(result.html,{emitUpdate:false});onChange(result.html);setSourceDirty(false);onMode?.(false);
      }
      setMode(next);
      return true;
    }catch(error){setMessage({error:error.message});return false;}
    finally{setChecking(false);}
  }
  function pick(item){
    const attributes={src:item.src,alt:item.alt||'',caption:item.caption||'',align:'center',width:640};
    if(media==='replace'&&editor.isActive('image'))run(chain=>chain.updateAttributes('image',{src:item.src,alt:item.alt||image?.alt||'',caption:item.caption||image?.caption||''}));
    else run(chain=>chain.setImage(attributes));
    setImage(editor.getAttributes('image'));setMedia('');
  }
  return <div className="editor">
    <div className="toolbar">
      <button type="button" aria-pressed={mode==='visual'} onClick={()=>sourceDirty?validate('visual'):setMode('visual')} disabled={checking}>Visual</button>
      <button type="button" aria-pressed={mode==='html'} onClick={()=>sourceDirty?setMode('html'):toSource()} disabled={checking}><Code2 size={16}/> HTML</button>
      <button type="button" onClick={()=>validate('preview')} disabled={checking}>Preview</button>
    </div>
    <Message {...message}/>
    {mode==='visual'&&<>
      <div className="toolbar formatting">
        {button('Paragraph',c=>c.setParagraph())}{[2,3,4,5,6].map(level=>button('H'+level,c=>c.toggleHeading({level})))}
        {button('Bold',c=>c.toggleBold())}{button('Italic',c=>c.toggleItalic())}
        {button('Bullets',c=>c.toggleBulletList())}{button('Numbered list',c=>c.toggleOrderedList())}
        {button('Quote',c=>c.toggleBlockquote())}{button('Code block',c=>c.toggleCodeBlock())}
        {button('Insert table',c=>c.insertTable({rows:3,cols:3,withHeaderRow:true}))}
        {button('Add row',c=>c.addRowAfter())}{button('Add column',c=>c.addColumnAfter())}{button('Delete table',c=>c.deleteTable())}
        {button('Undo',c=>c.undo(),<Undo2 size={16}/>)}{button('Redo',c=>c.redo(),<Redo2 size={16}/>)}
        <button type="button" className="outline" onClick={()=>setLink(editor.getAttributes('link').href||'')}><Link2 size={16}/> Link</button>
        <button type="button" className="outline" onClick={()=>setMedia('insert')}><ImagePlus size={16}/> Image</button>
      </div>
      {link!==null&&<div className="editor-inspector"><Field label="Link address" value={link} onChange={e=>setLink(e.target.value)}/>
        <button type="button" onClick={()=>{
          if(!/^(https?:\/\/|mailto:|\/(?!\/))[^\s]+$/i.test(link)){setMessage({error:'Enter a valid link.'});return;}
          run(c=>c.extendMarkRange('link').setLink({href:link}));setLink(null);setMessage({});
        }}>Apply link</button><button type="button" className="text" onClick={()=>{run(c=>c.unsetLink());setLink(null);}}>Remove link</button></div>}
      {image&&<div className="editor-inspector">
        <Field label="Image alt text" value={image.alt||''} onChange={e=>{const alt=e.target.value;editor.commands.updateAttributes('image',{alt});setImage({...image,alt});}}/>
        <Field label="Caption" value={image.caption||''} onChange={e=>{const caption=e.target.value;editor.commands.updateAttributes('image',{caption});setImage({...image,caption});}}/>
        <Field label="Width (px)" type="number" min="1" max="1600" value={image.width||''} onChange={e=>{const width=e.target.value?Number(e.target.value):null;editor.commands.updateAttributes('image',{width});setImage({...image,width});}}/>
        <Field label="Alignment"><select value={image.align||'center'} onChange={e=>{const align=e.target.value;editor.commands.updateAttributes('image',{align});setImage({...image,align});}}>
          <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
        </select></Field>
        <button type="button" className="outline" onClick={()=>setMedia('replace')}>Replace image</button>
        <button type="button" className="text" onClick={()=>{run(c=>c.deleteSelection());setImage(null);}}>Remove image</button>
      </div>}
    </>}
    <div hidden={mode!=='visual'}><EditorContent editor={editor}/></div>
    {mode==='html'&&<><textarea className="source" rows={16} aria-label="HTML source" value={source}
      onChange={e=>{setSource(e.target.value);onChange(e.target.value);}}/>
      <button type="button" className="outline" disabled={checking} onClick={()=>validate('visual')}>Validate and return to Visual</button></>}
    {mode==='preview'&&<Rich html={preview}/>}
    {media&&<MediaPicker onPick={pick} onClose={()=>setMedia('')}/>}
  </div>;
}
