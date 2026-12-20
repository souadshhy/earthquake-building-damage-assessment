"""Single-machine QuakeInspect launcher."""
import os,sys,time,threading,webbrowser,urllib.request,json,socket
from pathlib import Path
os.chdir(Path(__file__).resolve().parent)
os.environ["QUAKE_RUNTIME"]=str(Path("runtime/professor").resolve())
os.environ["QUAKE_INFERENCE"]="backend.deferred:provider"
os.environ["QUAKE_HAITI_ONLY"]="1"
import uvicorn
port=8091
check="--check" in sys.argv
if check:
    port=18091
    os.environ["QUAKE_RUNTIME"]=str(Path("runtime/selftest").resolve())
url=f"http://127.0.0.1:{port}"
server=uvicorn.Server(uvicorn.Config("backend.local:app",host="127.0.0.1",port=port,access_log=False))
passed=False
def launch():
    global passed
    while not server.started:
        time.sleep(.25)
    if not check:
        webbrowser.open(url)
        return
    def call(path,body=None):
        req=urllib.request.Request(url+"/api"+path,json.dumps(body).encode() if body else None,{"Content-Type":"application/json"})
        return json.load(urllib.request.urlopen(req,timeout=60))
    try:
        health=call("/health")
        print(health)
        assert health["inference_ready"]
        pairs=call("/pairs")["pairs"]
        print(pairs)
        for pair in pairs[:2]:
            job=call("/jobs",dict(input_type="prepared",pair_id=pair["pair_id"]))
            path="/jobs/"+job["job_id"]
            for _ in range(600):
                status=call(path)
                if status["status"] in ["completed","failed"]:break
                time.sleep(1)
            print(status)
            assert status["status"]=="completed"
            result=call(path+"/buildings")
            features=result["buildings"]["features"]
            print(len(features),"regions")
            for row in features:
                r=row["properties"]
                assert len(r["resnet_probabilities"])==len(r["native_probabilities"])==4
                assert abs(1-max(r["native_probabilities"])-r["uncertainty"])<1e-6
            for endpoint in ["/exports/csv","/exports/geojson","/imagery/before","/imagery/after"]:
                assert urllib.request.urlopen(url+"/api"+path+endpoint).read()
        assert pairs
        passed=True
    finally:
        server.should_exit=True
print("Starting QuakeInspect. Keep this window open.",url,flush=True)
threading.Thread(target=launch,daemon=True).start()
server.run()
if check and not passed:sys.exit(1)

