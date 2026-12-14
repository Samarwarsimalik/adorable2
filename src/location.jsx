import React,{useEffect,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {MapPin} from 'lucide-react';
import {request} from './api';
import {Field,Message} from './ui';

export const emptyAddress={name:'',house:'',street:'',landmark:'',postal:'',city:'',region:'',phone:'',instructions:'',point:null};
const fields=[
  ['name','Recipient name','shipping name'],['phone','Contact number (+ country code)','shipping tel'],
  ['house','Flat or house number','shipping address-line1'],['street','Street','shipping address-line2'],
  ['landmark','Landmark','off'],['postal','Postcode','shipping postal-code'],
  ['city','City','shipping address-level2'],['region','State','shipping address-level1']
];
function PinMap({point,onPoint,config}){
  const container=useRef(null),marker=useRef(null),mapRef=useRef(null);
  const change=useRef(onPoint);
  change.current=onPoint;
  useEffect(()=>{
    const map=L.map(container.current).setView([point.lat,point.lng],16);
    mapRef.current=map;
    L.tileLayer(config.tile||'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      attribution:String(config.attribution||'© OpenStreetMap contributors').replace(/[<>&]/g,''),maxZoom:19
    }).addTo(map);
    const pin=L.divIcon({className:'drop-pin',html:'<span></span>',iconSize:[28,28],iconAnchor:[14,25]});
    const mark=L.marker([point.lat,point.lng],{draggable:true,icon:pin,title:'Delivery pin'}).addTo(map);
    marker.current=mark;
    const update=position=>change.current({lat:position.lat,lng:position.lng});
    mark.on('dragend',()=>update(mark.getLatLng()));
    map.on('click',event=>update(event.latlng));
    return()=>{map.remove();marker.current=null;mapRef.current=null;};
  },[config.tile,config.attribution]);
  useEffect(()=>{
    marker.current?.setLatLng([point.lat,point.lng]);if(mapRef.current&&!mapRef.current.getBounds().contains([point.lat,point.lng]))mapRef.current.panTo([point.lat,point.lng]);
  },[point.lat,point.lng]);
  return <div ref={container} className="map" aria-label="Map with draggable delivery pin"/>;
}
export function AddressForm({value,onChange,mapConfig,location=false}){
  const [pin,setPin]=useState(null),[message,setMessage]=useState({}),[busy,setBusy]=useState(false);
  const latest=useRef(value);latest.current=value;
  const set=(key,val)=>onChange({...latest.current,[key]:val});
  function locate(){
    setMessage({});
    if(!navigator.geolocation){setMessage({error:'Location is unavailable. Enter your address below.'});return;}
    setBusy(true);
    navigator.geolocation.getCurrentPosition(position=>{
      setPin({lat:position.coords.latitude,lng:position.coords.longitude});setBusy(false);
    },error=>{
      setMessage({error:error.code===1?'Location permission denied. Enter your address below.':'We could not locate you. Enter your address below.'});setBusy(false);
    },{enableHighAccuracy:true,maximumAge:0,timeout:12000});
  }
  async function confirm(){
    const confirmed={lat:Number(pin.lat.toFixed(6)),lng:Number(pin.lng.toFixed(6))};
    setBusy(true);setMessage({});
    try{
      if(mapConfig.reverse){
        const found=await request('/checkout/reverse','POST',confirmed);
        const updates=Object.fromEntries(Object.entries(found).filter(([,val])=>val));
        onChange({...latest.current,...updates,point:confirmed});
      }else set('point',confirmed);
      setMessage({note:'Pin confirmed. Check the delivery address below.'});
    }catch(error){set('point',confirmed);setMessage({error:error.message});}
    finally{setBusy(false);}
  }
  return <>
    {location&&<div className="location">
      <button type="button" className="outline" disabled={busy} onClick={locate}><MapPin size={16}/> Use my current location</button>
      {value.point&&<button type="button" className="text" onClick={()=>{set('point',null);setPin(null);}}>Remove saved pin</button>}
      {pin&&<><PinMap point={pin} onPoint={setPin} config={mapConfig}/>
        <div className="coordinates"><Field label="Pin latitude" type="number" step="any" value={pin.lat} onChange={e=>{const n=Number(e.target.value);if(Math.abs(n)<=90)setPin({...pin,lat:n});}}/>
          <Field label="Pin longitude" type="number" step="any" value={pin.lng} onChange={e=>{const n=Number(e.target.value);if(Math.abs(n)<=180)setPin({...pin,lng:n});}}/></div>
        <p className="muted">{mapConfig.reverse?'Confirming shares this pin with the address lookup provider.':'Confirm the pin and enter the street address below.'}</p>
        <button type="button" disabled={busy} onClick={confirm}>Confirm delivery pin</button></>}
      <Message {...message}/>
    </div>}
    <div className="field-grid">{fields.map(([key,label,complete])=>
      <Field key={key} label={label} required={key!=='landmark'} value={value[key]||''} type={key==='phone'?'tel':'text'}
        autoComplete={complete} onChange={e=>set(key,e.target.value)}/>)}</div>
    <Field label="Delivery instructions"><textarea rows={2} maxLength={300} value={value.instructions||''} onChange={e=>set('instructions',e.target.value)}/></Field>
  </>;
}
