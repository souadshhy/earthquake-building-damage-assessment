import { resolveApiAssetUrl } from "../api/client";
import { useEffect, useState } from "react";
import { MapContainer, ImageOverlay, TileLayer, GeoJSON, useMap } from "react-leaflet";
import L from "leaflet";
import {
  BuildingFeature,
  DISPLAY_CATEGORY_META,
  DisplayCategory,
} from "../types/assessment";

interface InspectionMapProps {
  assessmentKey: string;
  overlay?: [[number,number],[number,number]];
  features: BuildingFeature[];
  selectedId: string | null;
  onSelectFeature: (buildingId: string) => void;
}

function FitBoundsToFeatures({ features }: { features: BuildingFeature[] }) {
  const map = useMap();

  useEffect(() => {
    if (features.length === 0) return;

    const latLngs: [number, number][] = [];
    for (const feature of features) {
      for (const ring of feature.geometry.coordinates) {
        for (const [lng, lat] of ring) {
          latLngs.push([lat, lng]);
        }
      }
    }

    if (latLngs.length > 0) {
      const bounds = L.latLngBounds(latLngs);
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 21 });
    }
  }, [features, map]);

  return null;
}

function Follow({target}:{target?:BuildingFeature}){
 const map=useMap();
 useEffect(()=>{
  if(!target)return;
  const center=L.geoJSON(target as any).getBounds().getCenter();
  if(!map.getBounds().pad(-.12).contains(center))map.panTo(center);
 },[target,map]);
 return null;
}
export default function InspectionMap({
  assessmentKey,
  overlay,
  features,
  selectedId,
  onSelectFeature,
}: InspectionMapProps) {
  const [show,setShow]=useState(true);
  const [side,setSide] = useState("after");
  const featureCollection = {
    type: "FeatureCollection" as const,
    features,
  };

  const layerKey = JSON.stringify([
    assessmentKey,
    features.map((feature) => feature.properties.building_id),
    selectedId,
  ]);

  return (
    <div className="map-wrapper">
      {overlay && <div className="image-switch">{["before","after"].map(k=><button key={k} aria-pressed={side===k} onClick={()=>setSide(k)}>{k==="before"?"Before":"After"}</button>)}
        <button aria-pressed={show} onClick={()=>setShow(!show)}>{show?"Hide outlines":"Show outlines"}</button>
      </div>}
      <MapContainer
        key={assessmentKey}
        bounds={overlay}
        center={[18.55, -72.34]}
        zoom={16} maxZoom={23} zoomSnap={0.25}
        className="leaflet-container-box"
      >
        {overlay ? <ImageOverlay bounds={overlay} url={assessmentKey.endsWith(":example-haiti-02")?"/example/"+side+".jpg":resolveApiAssetUrl("/jobs/"+assessmentKey.split(":")[1]+"/imagery/"+side)!}/> : <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />}

        <FitBoundsToFeatures features={features} /><Follow target={features.find(f=>f.properties.building_id===selectedId)}/>

        {show && features.length > 0 && (
          <GeoJSON
            key={layerKey}
            data={featureCollection}
            style={(feature) => {
              const props = feature?.properties as
                | BuildingFeature["properties"]
                | undefined;
              const category: DisplayCategory =
                props?.display_category ?? "no_apparent_damage";
              const isSelected = props?.building_id === selectedId;
              const isReference = props?.footprint_source === "reference";
              const color = props ? colors[props.native_class] : DISPLAY_CATEGORY_META[category].color;

              return {
                color: isSelected ? "#ffffff" : color,
                weight: isSelected ? 4 : 2,
                dashArray: isReference ? "5, 5" : undefined,
                fillColor: color,
                fillOpacity: isSelected ? 0.65 : 0.4,
              };
            }}
            onEachFeature={(feature, layer) => {
              const props = feature.properties as BuildingFeature["properties"];
              layer.on({
                click: () => onSelectFeature(props.building_id),
              });
              layer.bindTooltip(
                `${props.building_id} — ${
                  props.native_class
                }`
              );
            }}
          />
        )}
      </MapContainer>

    </div>
  );
}
export const colors = {"no-damage":"#158764","minor-damage":"#d5a100","major-damage":"#eb631b","destroyed":"#bd244c"};
