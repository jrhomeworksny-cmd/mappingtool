const reply=(data,status=200,extra={})=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store',...extra}});
const bad=()=>reply({error:'Invalid request'},400);
const denied=()=>reply({error:'Cross-site request denied.'},403);
const fail=()=>reply({error:'Provider request failed. Check service permissions and quotas.'},502);
export default async function maps(req){
 try{
  const url=new URL(req.url),q=url.searchParams,op=q.get('op');
  if(req.headers.get('sec-fetch-site')==='cross-site')return denied();
  const post=req.method==='POST';
  if(post&&(req.headers.get('origin')!==url.origin||req.headers.get('content-type')!=='application/json'))return denied();
  if(!post&&req.method!=='GET')return bad();
  if(post&&Number(req.headers.get('content-length'))>4096)return bad();
  const body=post?await req.json():{};
  const google=process.env.GOOGLE_MAPS_API_KEY,arc=process.env.ARCGIS_API_KEY;
  const upstream=async(base,params,key,options={})=>{
    if(!key)throw Error();
    const u=new URL(base);
    u.search=new URLSearchParams({...params,...(u.hostname.endsWith('.googleapis.com')?{key}:{token:key})});
    return fetch(u,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
  };
  if(op==='geocode'&&post){
    const address=body.address;
    if(typeof address!=='string'||!address.trim()||address.length>450)return bad();
    if(body.provider==='google'){
      const r=await upstream('https://maps.googleapis.com/maps/api/geocode/json',{address,region:'us'},google);
      if(!r.ok)return fail();
      const j=await r.json();
      if(j.status==='ZERO_RESULTS')return reply(null);
      if(j.status!=='OK')return fail();
      const a=j.results[0],{lat,lng}=a.geometry.location;
      const precision=a.partial_match?'approx':({ROOFTOP:'rooftop',RANGE_INTERPOLATED:'street'}[a.geometry.location_type]||'approx');
      return reply({lat,lng,precision,source:'Google',matched:a.formatted_address});
    }
    if(body.provider!=='arcgis')return bad();
    const r=await upstream('https://geocode-api.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates',
      {SingleLine:address,outFields:'Addr_type',outSR:4326,maxLocations:1,forStorage:true,f:'json'},arc);
    if(!r.ok)return fail();
    const j=await r.json(),a=j.candidates?.[0];
    if(j.error)return fail();
    if(!a||a.score<80)return reply(null);
    const t=a.attributes?.Addr_type;
    return reply({lat:a.location.y,lng:a.location.x,precision:t==='PointAddress'&&a.score>=95?'rooftop':t==='StreetAddress'?'street':'approx',source:'ArcGIS',matched:a.address});
  }
  const root='https://tile.googleapis.com/';
  if(op==='session'&&post){
    if(!['roadmap','satellite','hybrid'].includes(body.kind))return bad();
    const data={mapType:body.kind==='roadmap'?'roadmap':'satellite',language:'en-US',region:'US'};
    if(body.kind==='hybrid')data.layerTypes=['layerRoadmap'];
    if(body.kind==='roadmap')Object.assign(data,{scale:'scaleFactor2x',highDpi:true});
    const go=()=>upstream(root+'v1/createSession',{},google,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    let r=await go();
    if(r.status===400&&data.scale){delete data.scale;delete data.highDpi;r=await go()}
    if(!r.ok)return fail();
    const {session,expiry}=await r.json();
    return session?reply({session,expiry}):fail();
  }
  if(post)return bad();
  const session=q.get('session'),validSession=session&&session.length<=1024;
  if(op==='viewport'&&validSession){
    const params={session};
    for(const k of ['north','south','east','west','zoom']){
      const v=Number(q.get(k));
      if(!q.has(k)||!Number.isFinite(v)||Math.abs(v)>540)return bad();
      params[k]=v;
    }
    const r=await upstream(root+'tile/v1/viewport',params,google);
    return r.ok?reply({copyright:(await r.json()).copyright}):fail();
  }
  if(op!=='tile')return bad();
  const [z,x,y]=['z','x','y'].map(k=>q.has(k)?Number(q.get(k)):NaN);
  if(![z,x,y].every(Number.isInteger)||z<0||z>22||x<0||y<0||x>=2**z||y>=2**z)return bad();
  const style=q.get('style');
  let r;
  if(style==='google'&&validSession)r=await upstream(root+'v1/2dtiles/'+z+'/'+x+'/'+y,{session},google);
  else if(style==='imagery')r=await upstream('https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/'+z+'/'+y+'/'+x,{},arc);
  else if(['streets','outdoor','light-gray','imagery/labels'].includes(style))r=await upstream('https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/'+style+'/static/tile/'+z+'/'+y+'/'+x,{},arc);
  else return bad();
  const type=r.headers.get('content-type')?.split(';')[0];
  if(!r.ok||!['image/jpeg','image/png','image/webp'].includes(type))return fail();
  return new Response(await r.arrayBuffer(),{headers:{'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return fail()}
}
export const config={
  path:'/api/maps',
  rateLimit:{windowLimit:300,windowSize:60,aggregateBy:['ip','domain']}
};
