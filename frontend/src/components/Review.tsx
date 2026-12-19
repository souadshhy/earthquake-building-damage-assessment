import { useState } from "react";
import type { BuildingFeature } from "../types/assessment";

type Entry = { decision: string; reason: string; tier: string; time: string; geometry: BuildingFeature["geometry"] };
type Entries = Record<string, Entry>;

export default function Review({job, pair, feature}: {job:string; pair:string; feature:BuildingFeature}) {
  const key = "inspection-v1-" + job;
  const id = feature.properties.building_id;
  const [entries, setEntries] = useState<Entries>(() => {
    try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; }
  });
  const [decision,setDecision] = useState(entries[id]?.decision || "Needs another look");
  const [reason,setReason] = useState(entries[id]?.reason || "");
  const [message,setMessage] = useState("");
  function save() {
    const next = {...entries,[id]:{decision,reason:reason.trim(),tier:feature.properties.suggested_tier,
      geometry:feature.geometry,time:new Date().toISOString()}};
    try {
      localStorage.setItem(key,JSON.stringify(next));
      setEntries(next);
      setMessage("Saved in this browser");
    } catch { setMessage("Storage unavailable. Review was not saved."); }
  }
  function download() {
    const features = Object.entries(entries).map(([building_id,{geometry,...props}]) =>
      ({type:"Feature", geometry, properties:{job,pair,building_id,...props}}));
    const a = document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify({type:"FeatureCollection",features})],{type:"application/geo+json"}));
    a.download=job+"-reviews.geojson"; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  return <section className="review-card">
    <strong>Inspection review · {id}</strong>
    <select aria-label="Review decision" value={decision} onChange={e=>{setDecision(e.target.value);setMessage("")}}>
      <option>Needs another look</option><option>Request field inspection</option>
      <option>Imagery unclear or misaligned</option><option>Possible detection error</option><option>Reviewed</option>
    </select>
    <textarea aria-label="Observation" maxLength={600} placeholder="Visible change, obstruction or reason for follow-up" value={reason}
      onChange={e=>{setReason(e.target.value);setMessage("")}}/>
    <div><button disabled={!reason.trim()} onClick={save}>Save review</button>{" "}
    <button disabled={!Object.keys(entries).length} onClick={download}>Export reviews ({Object.keys(entries).length})</button></div>
    <small>{message || "Export before leaving this job. Decisions stay separate from AI scores."}</small>
  </section>;
}
