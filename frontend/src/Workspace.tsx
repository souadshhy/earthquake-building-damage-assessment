import {useEffect,useState,useMemo,useCallback} from "react";
import BackendJobPanel from "./components/BackendJobPanel";
import InspectionMap,{colors} from "./components/InspectionMap";
import {AssessmentResult,BuildingFeature,NativeDamageClass} from "./types/assessment";
import {resolveApiAssetUrl,fetchJobResult} from "./api/client";

const grades=Object.keys(colors) as NativeDamageClass[];
const labels=["No damage","Minor damage","Major damage","Destroyed"];
const name=(g:string)=>labels[grades.indexOf(g as NativeDamageClass)]||g;
const id=(f:BuildingFeature)=>f.properties.building_id;
const risk=(f:BuildingFeature)=>1-Math.max(...f.properties.native_probabilities);
const percent=(n:number)=>(100*n).toFixed(1)+"%";
const baseline=(f:BuildingFeature)=>{
 const a=f.properties.resnet_probabilities;
 return a?grades[a.indexOf(Math.max(...a))]:"";
};
type Entry={grade:string,action:string,note:string,time:string};
type Reviews=Record<string,Entry>;
function read<T,>(key:string,fallback:T):T{
 try{return JSON.parse(localStorage.getItem(key)||"null")??fallback}catch{return fallback}
}
function download(file:string,content:string){
 const a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([content],{type:"text/plain;charset=utf-8"}));
 a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function csv(v:unknown){
 const s=String(v??"");
 return '"'+(/^\s*[=+@-]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
}
function ReviewForm({feature:f,entry,save}:{feature:BuildingFeature,entry?:Entry,save:(e:Entry)=>void}){
 const p=f.properties;
 const [grade,setGrade]=useState<string>(entry?.grade??p.native_class);
 const [action,setAction]=useState(entry?.action??"Reviewed");
 const [note,setNote]=useState(entry?.note??"");
 return <div className="reviewbox">
 <div className="bar"><b>{id(f)}</b><small>{entry?"Saved review":"Awaiting review"}</small></div>
 <div className="crops">{(["before","after"] as const).map(side=><div key={side}>{p.crop_urls&&<img alt={side+" crop"} onError={e=>{e.currentTarget.alt="Image unavailable"}} src={resolveApiAssetUrl(p.crop_urls[side])!}/>}{side}</div>)}</div>
 <div className="scores"><b>Model scores</b><b>ChangeOS</b><b>ResNet</b></div>
 {grades.map((g,i)=><div className="scores" key={g}><span><i style={{background:colors[g]}}/>{labels[i]}</span>
 <span className={p.native_class===g?"winner":""}>{percent(p.native_probabilities[i])}</span>
 <span className={baseline(f)===g?"winner":""}>{p.resnet_probabilities?percent(p.resnet_probabilities[i]):"—"}</span></div>)}
 <p title="One minus the highest ChangeOS score. Higher means less certain.">Uncertainty {percent(risk(f))} {baseline(f)!==p.native_class&&" · Models disagree"}</p>
 <label>Reviewer assessment<select value={grade} onChange={e=>setGrade(e.target.value)}>{grades.map(g=><option value={g} key={g}>{name(g)}</option>)}<option value="">Unable to assess</option></select></label>
 <label>Disposition<select value={action} onChange={e=>setAction(e.target.value)}>{["Reviewed","Field inspection requested","Imagery unclear","Possible detection error"].map(a=><option key={a}>{a}</option>)}</select></label>
 <textarea aria-label="Review notes" maxLength={600} value={note} placeholder="Visible evidence or reason for follow-up" onChange={e=>setNote(e.target.value)}/>
 <button className="primary-btn" onClick={()=>save({grade,action,note,time:new Date().toISOString()})}>Save &amp; next</button></div>
}
function Session({a}:{a:AssessmentResult}){
 const key="qi-review-"+a.job_id;
 const [reviews,set]=useState(()=>read<Reviews>(key,{}));
 const [filter,filterBy]=useState("all"),[view,viewBy]=useState("All groups"),[selected,pick]=useState("");
 const [message,notify]=useState("");
 const all=useMemo(()=>[...a.buildings.features].sort((x,y)=>risk(y)-risk(x)),[a]);
 const top=useMemo(()=>new Set(all.slice(0,Math.round(all.length*.2)).map(id)),[all]);
 const list=useMemo(()=>all.filter(f=>(filter==="all"||filter===f.properties.native_class)&&
 (view==="All groups"||view==="Pending"&&!reviews[id(f)]||view==="Most uncertain 20%"&&top.has(id(f))||
 view==="Disagreements"&&baseline(f)!==f.properties.native_class||view==="Field requests"&&reviews[id(f)]?.action==="Field inspection requested"||
 view==="Reviewed"&&reviews[id(f)])),[all,filter,reviews,view,top]);
 const current=list.find(f=>id(f)===selected)??list[0];
 useEffect(()=>{document.querySelector(".rows [aria-pressed=true]")?.scrollIntoView({block:"nearest"})},[current]);
 const count=all.filter(f=>reviews[id(f)]).length;
 function save(e:Entry){
  const next={...reviews,[id(current)]:e};
  try{localStorage.setItem(key,JSON.stringify(next))}catch{notify("Storage full. Export reviews before continuing.");return}
  const pos=list.indexOf(current);
  const following=[...list.slice(pos+1),...list.slice(0,pos)].find(f=>!next[id(f)]);
  set(next);notify("Saved "+id(current)+(following?"":" · No pending groups in this view"));pick(id(following??current));
 }
 function exportFile(geo:boolean){
  const features=all.map(f=>{
   const e=reviews[id(f)];
   return {...f,properties:{...f.properties,review_grade:e?.grade||"",review_status:e?.action??"Pending",review_note:e?.note??"",review_time:e?.time??"",p_no_damage:f.properties.native_probabilities[0],p_minor:f.properties.native_probabilities[1],p_major:f.properties.native_probabilities[2],p_destroyed:f.properties.native_probabilities[3],resnet_class:baseline(f),review_top20:top.has(id(f))}};
  });
  const header=["job_id","pair_id","building_id","native_class","p_no_damage","p_minor","p_major","p_destroyed","resnet_class","uncertainty","review_top20","review_grade","review_status","review_note","review_time"];
  download(a.job_id+"-reviews"+(geo?".geojson":".csv"),geo?JSON.stringify({...a.buildings,features}):[header.join(","),...features.map(f=>header.map(k=>csv(({job_id:a.job_id,pair_id:a.pair_id,...f.properties} as Record<string,unknown>)[k])).join(","))].join("\r\n"));
 }
 return <section>
 <div className="bar"><h2>{a.job_id==="example-haiti-02"?"Haiti 2010 · Tile 02 · Saved example":a.pair_id.replace("haiti-earthquake_0000","Haiti 2010 · Tile ")}</h2><div className="actions"><button title="All groups, predictions and reviewer decisions" onClick={()=>exportFile(false)}>Review CSV</button><button onClick={()=>exportFile(true)}>Review GeoJSON</button><button onClick={()=>window.print()}>Print / PDF</button></div></div>
 <div className="metrics">{["all",...grades].map((g,i)=><button key={g} aria-pressed={filter===g} onClick={()=>{filterBy(g);pick("")}}><span>{i===0?"All groups":labels[i-1]}</span><b style={{color:colors[g as NativeDamageClass]}}>{i===0?all.length:all.filter(f=>f.properties.native_class===g).length}</b></button>)}</div>
 <div className="bar"><span>ChangeOS predictions · {count} / {all.length} reviewed <progress aria-label="Review completion" max={all.length||1} value={count}/></span><span role="status">{message}</span></div>
 <div className="desk">
 <div className="queue"><b>Review queue</b><select aria-label="Review filter" value={view} onChange={e=>{viewBy(e.target.value);pick("")}}>{["All groups","Pending","Most uncertain 20%","Disagreements","Field requests","Reviewed"].map(v=><option key={v}>{v}</option>)}</select>
 <small>{list.length} groups · Highest uncertainty first</small>
 <div className="rows">{list.map(f=><button key={id(f)} aria-pressed={f===current} onClick={()=>pick(id(f))}><b>{id(f)} {reviews[id(f)]?"✓":""}</b><span>{percent(risk(f))}</span><div><i style={{background:colors[f.properties.native_class]}}/>{name(f.properties.native_class)}</div></button>)}</div></div>
 <InspectionMap overlay={a.overlay_bounds} assessmentKey={"live:"+a.job_id} features={list} selectedId={current?id(current):null} onSelectFeature={pick}/>
 {current?<ReviewForm key={id(current)} feature={current} entry={reviews[id(current)]} save={save}/>:<p>{all.length?"No matches. Change the filters.":"No building groups detected."}</p>}
 </div>
 <p>Uncertainty = 1 − highest ChangeOS score. The top 20% is a review budget. Scores are uncalibrated. A group may contain several buildings. Reviews are saved in this browser. Export a copy before moving devices.</p>
 <div className="printonly"><p>{a.model_version} · {a.job_id}</p><table><thead><tr><th>Group</th><th>ChangeOS</th><th>ResNet</th><th>Uncertainty</th><th>Review</th><th>Notes</th></tr></thead><tbody>{all.map(f=>{const e=reviews[id(f)];return <tr key={id(f)}><td>{id(f)}</td><td>{name(f.properties.native_class)}</td><td>{name(baseline(f))}</td><td>{percent(risk(f))}</td><td>{e?name(e.grade||"Unable to assess")+" / "+e.action:"Pending"}</td><td>{e?.note}</td></tr>})}</tbody></table></div>
 </section>
}
export default function Workspace(){
 const [a,set]=useState<AssessmentResult|null>(null);
 const [recent,update]=useState(()=>read<{job:string,pair:string}[]>("qi-recent",[]));
 const [error,show]=useState("");
 const [opening,setOpening]=useState(false);
 const [hasExample,setHasExample]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  fetch("/example/result.json",{signal:controller.signal})
   .then(async response=>response.ok && (await response.json()).job_id==="example-haiti-02")
   .then(setHasExample)
   .catch(()=>{});
  return ()=>controller.abort();
 },[]);
 const load=useCallback((r:AssessmentResult)=>{
  set(r);show("");if(r.job_id==="example-haiti-02")return;
  const next=[{job:r.job_id,pair:r.pair_id},...read<typeof recent>("qi-recent",[]).filter(x=>x.job!==r.job_id)].slice(0,20);
  update(next);try{localStorage.setItem("qi-recent",JSON.stringify(next))}catch{show("Browser history unavailable")}
 },[]);
 async function openJob(job:string){
  setOpening(true);show("");
  try{
   if(job==="example-haiti-02"){
    const response=await fetch("/example/result.json");
    if(!response.ok)throw Error();
    load(await response.json());
   }else load(await fetchJobResult(job));
  }catch{show("Could not open this assessment. Check the local server and try again.")}
  finally{setOpening(false)}
 }
 return <div className={"qi "+(a?"active":"home")}>
 <header><div className="identity"><svg width="35" height="35" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="10" fill="#62e6bc"/><path d="M4 19h7l3-9 5 17 4-12 2 4h7" fill="none" stroke="#0b3334" strokeWidth="2.6" strokeLinejoin="round"/></svg><h1>QuakeInspect</h1></div>
 {a?<button onClick={()=>{set(null);show("")}}>← New assessment</button>:<span>Local workspace</span>}</header>
 {error&&<p role="alert">{error}</p>}
 {!a&&<section className="welcome"><div><small>EARTHQUAKE DAMAGE REVIEW</small><h2>Assess visible damage</h2><p>Compare satellite images, review uncertain predictions and record your observations for each building group.</p></div>
 {recent.length>0&&<select aria-label="Reopen assessment" className="recent" value="" disabled={opening} onChange={e=>{if(e.target.value)openJob(e.target.value)}}><option value="">Reopen assessment</option>{recent.map(x=><option key={x.job} value={x.job}>{x.pair} · {x.job.slice(0,8)}</option>)}</select>}</section>}
 {!a&&<div className={"launch"+(hasExample?"":" launch-single")}>
 {hasExample&&<section className="sample"><div className="photo"><span>HAITI · 2010</span></div>
 <div className="samplebody"><small>SAVED ASSESSMENT</small><h2>Explore a completed assessment</h2><p>23 detected groups · Before and after imagery</p>
 <button className="instant" disabled={opening} onClick={()=>openJob("example-haiti-02")}>{opening?"Opening…":"Open example →"}</button></div></section>}
 <section className="run"><small>LIVE ASSESSMENT</small><h2>Run a new analysis</h2><p>Use a sample pair or two aligned 8-bit RGB GeoTIFFs on the same grid. Allow 5 to 20 minutes on CPU. The first run also loads the models.</p>
 <BackendJobPanel mode="live" onModeChange={()=>{}} activeAssessment={null} visibleCount={0} onLiveResultLoaded={load}/>
 </section></div>}
 <p className="notice">Visual screening only. Predictions cannot establish structural safety or occupancy.</p>
 {a&&<Session a={a} key={a.job_id}/>}
 </div>
}
