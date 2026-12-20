import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  HealthResponse,
  JobStatusResponse,
  PreparedPair,
  fetchHealth,
  fetchJobResult,
  fetchJobStatus,
  fetchPreparedPairs,
  getExportUrl,
  submitPreparedPairJob,
  submitUploadJob,
} from "../api/client";
import { AssessmentResult } from "../types/assessment";

export type DataSourceMode = "fixture" | "live";
export type ResultFetchState = "idle" | "loading" | "loaded" | "error";

interface BackendJobPanelProps {
  mode: DataSourceMode;
  onModeChange: (mode: DataSourceMode) => void;
  activeAssessment: AssessmentResult | null;
  visibleCount: number;
  onLiveResultLoaded: (result: AssessmentResult) => void;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export default function BackendJobPanel({
  mode,
  onModeChange,
  activeAssessment,
  visibleCount,
  onLiveResultLoaded,
}: BackendJobPanelProps) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [pairs, setPairs] = useState<PreparedPair[]>([]);
  const [pairsError, setPairsError] = useState<string | null>(null);
  const [pairsLoading, setPairsLoading] = useState(false);
  const [selectedPairId, setSelectedPairId] = useState<string>("");
  const [submissionTab, setSubmissionTab] = useState<"prepared" | "upload">(
    "prepared"
  );
  const [beforeFile, setBeforeFile] = useState<File | null>(null);
  const [afterFile, setAfterFile] = useState<File | null>(null);

  const [activeJob, setActiveJob] = useState<JobStatusResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  // Separate result-retrieval state from backend job status
  const [resultTargetJobId, setResultTargetJobId] = useState<string | null>(
    null
  );
  const [resultFetchState, setResultFetchState] =
    useState<ResultFetchState>("idle");
  const [resultError, setResultError] = useState<string | null>(null);
  const [resultRetryNonce, setResultRetryNonce] = useState(0);

  const modeRef = useRef<DataSourceMode>(mode);
  modeRef.current = mode;

  const generationRef = useRef(0);
  const onLiveResultLoadedRef = useRef(onLiveResultLoaded);
  onLiveResultLoadedRef.current = onLiveResultLoaded;

  const invalidateInFlightWork = useCallback(() => {
    generationRef.current += 1;
  }, []);

  // Load health & prepared pair registry when in live mode
  useEffect(() => {
    if (mode !== "live") {
      invalidateInFlightWork();
      setSubmitting(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    async function loadBackendMeta() {
      setPairsLoading(true);
      try {
        const h = await fetchHealth(controller.signal);
        if (!cancelled) {
          setHealth(h);
          setHealthError(null);
        }
      } catch (err) {
        if (!cancelled && !isAbortError(err)) {
          setHealth(null);
          setHealthError(
            err instanceof Error
              ? err.message
              : "Backend unreachable on http://127.0.0.1:8000"
          );
        }
      }

      try {
        const registry = await fetchPreparedPairs(controller.signal);
        if (!cancelled) {
          setPairs(registry.pairs);
          setPairsError(null);
          setSelectedPairId((prev) =>
            registry.pairs.some((p) => p.pair_id === prev)
              ? prev
              : (registry.pairs[0]?.pair_id ?? "")
          );
        }
      } catch (err) {
        if (!cancelled && !isAbortError(err)) {
          setPairs([]);
          setSelectedPairId("");
          setPairsError(
            err instanceof Error
              ? err.message
              : "Failed to load prepared pairs from registry."
          );
        }
      } finally {
        if (!cancelled) setPairsLoading(false);
      }
    }

    loadBackendMeta();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [mode, invalidateInFlightWork]);

  // Serial polling loop while activeJob is queued or running
  const activeJobId = activeJob?.job_id ?? null;
  const activeJobStatus = activeJob?.status ?? null;

  useEffect(() => {
    if (
      mode !== "live" ||
      !activeJobId ||
      (activeJobStatus !== "queued" && activeJobStatus !== "running")
    ) {
      return;
    }

    const gen = generationRef.current;
    const controller = new AbortController();
    let cancelled = false;
    let timeoutId: number | null = null;

    async function pollOnce() {
      if (cancelled || generationRef.current !== gen || modeRef.current !== "live") {
        return;
      }

      try {
        const statusRes = await fetchJobStatus(activeJobId!, controller.signal);
        if (
          cancelled ||
          generationRef.current !== gen ||
          modeRef.current !== "live"
        ) {
          return;
        }

        setActiveJob(statusRes);
        setSubmissionError(null);

        if (statusRes.status === "completed") {
          setResultTargetJobId(statusRes.job_id);
          setResultFetchState("loading");
          setResultError(null);
          return;
        }

        if (statusRes.status === "failed") {
          setSubmissionError(
            statusRes.error || "Inference job failed on backend."
          );
          return;
        }

        timeoutId = window.setTimeout(pollOnce, 2000);
      } catch (err) {
        if (
          cancelled ||
          isAbortError(err) ||
          generationRef.current !== gen ||
          modeRef.current !== "live"
        ) {
          return;
        }
        setSubmissionError(
          `${err instanceof Error ? err.message : "Error polling job status."} Retrying job status automatically...`
        );
        timeoutId = window.setTimeout(pollOnce, 2000);
      }
    }

    timeoutId = window.setTimeout(pollOnce, 2000);

    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [mode, activeJobId, activeJobStatus]);

  // Single unified result-retrieval path for both polled & immediate completions + retries
  useEffect(() => {
    if (
      mode !== "live" ||
      !resultTargetJobId ||
      resultFetchState !== "loading"
    ) {
      return;
    }

    const targetJobId = resultTargetJobId;
    const gen = generationRef.current;
    const controller = new AbortController();
    let cancelled = false;

    async function retrieveResult() {
      try {
        const result = await fetchJobResult(targetJobId, controller.signal);
        if (
          cancelled ||
          generationRef.current !== gen ||
          modeRef.current !== "live"
        ) {
          return;
        }

        if (result.job_id !== targetJobId) {
          setResultFetchState("error");
          setResultError(
            `Result job mismatch: expected ${targetJobId}, got ${result.job_id}.`
          );
          return;
        }

        setResultError(null);
        setResultFetchState("loaded");
        onLiveResultLoadedRef.current(result);
      } catch (err) {
        if (
          cancelled ||
          isAbortError(err) ||
          generationRef.current !== gen ||
          modeRef.current !== "live"
        ) {
          return;
        }
        const detail =
          err instanceof Error ? err.message : "Failed to fetch job buildings.";
        setResultFetchState("error");
        setResultError(detail);
      }
    }

    retrieveResult();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [mode, resultTargetJobId, resultFetchState, resultRetryNonce]);

  const isPolling =
    activeJob?.status === "queued" || activeJob?.status === "running";
  const isResultLoading = resultFetchState === "loading";
  const isBusy = submitting || isPolling || isResultLoading;
  const inferenceReady = Boolean(health?.inference_ready);

  const canSubmitPrepared =
    inferenceReady && !isBusy && Boolean(selectedPairId);
  const canSubmitUpload =
    inferenceReady && !isBusy && Boolean(beforeFile && afterFile);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!inferenceReady || isBusy) return;

    invalidateInFlightWork();
    const gen = generationRef.current;

    setSubmissionError(null);
    setResultError(null);
    setResultTargetJobId(null);
    setResultFetchState("idle");
    setSubmitting(true);

    try {
      let job: JobStatusResponse;
      if (submissionTab === "prepared") {
        if (!selectedPairId) {
          setSubmissionError("No valid prepared pair selected.");
          setSubmitting(false);
          return;
        }
        job = await submitPreparedPairJob(selectedPairId);
      } else {
        if (!beforeFile || !afterFile) {
          setSubmissionError("Please select both a Before and After GeoTIFF file.");
          setSubmitting(false);
          return;
        }
        job = await submitUploadJob({
          beforeFile,
          afterFile,
        });
      }

      if (generationRef.current !== gen || modeRef.current !== "live") {
        return;
      }

      setActiveJob(job);
      if (job.status === "completed") {
        setResultTargetJobId(job.job_id);
        setResultFetchState("loading");
      } else if (job.status === "failed") {
        setSubmissionError(job.error || "Job failed immediately.");
      }
    } catch (err) {
      if (generationRef.current === gen && modeRef.current === "live") {
        setSubmissionError(
          err instanceof Error ? err.message : "Failed to submit assessment job."
        );
      }
    } finally {
      if (generationRef.current === gen) {
        setSubmitting(false);
      }
    }
  }

  function handleRetryResultLoad() {
    if (!resultTargetJobId || isResultLoading) return;
    invalidateInFlightWork();
    setResultError(null);
    setResultFetchState("loading");
    setResultRetryNonce((n) => n + 1);
  }

  function handleFixtureExport(format: "geojson" | "csv") {
    if (!activeAssessment) return;
    let content = "";
    let mime = "application/json";
    if (format === "geojson") {
      content = JSON.stringify(activeAssessment.buildings, null, 2);
    } else {
      mime = "text/csv";
      const header = [
        "building_id",
        "object_kind",
        "footprint_source",
        "native_class",
        "display_category",
        "suggested_tier",
        "p_no_damage",
        "p_minor",
        "p_major",
        "p_destroyed",
      ].join(",");
      const rows = activeAssessment.buildings.features.map((f) => {
        const p = f.properties;
        return [
          p.building_id,
          p.object_kind,
          p.footprint_source,
          p.native_class,
          p.display_category,
          p.suggested_tier,
          ...p.native_probabilities,
        ].join(",");
      });
      content = [header, ...rows].join("\n");
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeAssessment.job_id}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const jobTotalCount = activeAssessment?.counts.total ?? 0;
  const showingPreviousAssessment =
    mode === "live" &&
    Boolean(activeAssessment) &&
    Boolean(resultTargetJobId) &&
    activeAssessment?.job_id !== resultTargetJobId;

  return (
    <section className="backend-panel" aria-label="Data source and exports">
      <div className="backend-panel-top">
        <div className="mode-toggle" role="group" aria-label="Data source mode">
          <button
            type="button"
            className={`mode-btn ${mode === "fixture" ? "mode-btn-active" : ""}`}
            onClick={() => onModeChange("fixture")}
          >
            Fixture Mode (Demo)
          </button>
          <button
            type="button"
            className={`mode-btn ${mode === "live" ? "mode-btn-active" : ""}`}
            onClick={() => onModeChange("live")}
          >
            Live Backend Mode
          </button>
        </div>

        <div className="export-group">
          {activeAssessment ? (
            <>
              <span className="muted-small">
                Download whole job{" "}
                {showingPreviousAssessment ? (
                  <>
                    (previous result <code>{activeAssessment.job_id}</code>:{" "}
                    {jobTotalCount} total &middot; {visibleCount} visible):
                  </>
                ) : (
                  <>
                    ({jobTotalCount} total &middot; {visibleCount} visible):
                  </>
                )}
              </span>
              {activeAssessment.is_fixture ? (
                <>
                  <button
                    type="button"
                    className="export-btn"
                    onClick={() => handleFixtureExport("geojson")}
                  >
                    GeoJSON
                  </button>
                  <button
                    type="button"
                    className="export-btn"
                    onClick={() => handleFixtureExport("csv")}
                  >
                    CSV
                  </button>
                </>
              ) : (
                <>
                  <a
                    className="export-btn"
                    href={getExportUrl(activeAssessment.job_id, "geojson")}
                    download
                  >
                    GeoJSON
                  </a>
                  <a
                    className="export-btn"
                    href={getExportUrl(activeAssessment.job_id, "csv")}
                    download
                  >
                    CSV
                  </a>
                </>
              )}
            </>
          ) : (
            <span className="muted-small">
              Download whole job: unavailable until a live job completes
            </span>
          )}
        </div>
      </div>

      {mode === "live" && (
        <div className="live-controls">
          <div className="health-strip">
            {health ? (
              <span
                className={`status-pill ${
                  health.inference_ready ? "status-ok" : "status-err"
                }`}
              >
                
                <strong>{health.inference_ready ? "Ready for assessment" : "Unavailable"}</strong>
                {!health.inference_ready && health.inference_reason
                  ? ` — ${health.inference_reason}`
                  : ""}
              </span>
            ) : (
              <span className="status-pill status-err">
                {healthError ?? "Connecting to local models…"}
              </span>
            )}

            {activeJob && (
              <span className={`status-pill status-job-${activeJob.status}`}>
                Assessment{" "}
                <strong>{activeJob.status.toUpperCase()}</strong>
                {typeof activeJob.progress === "number"
                  ? ` (${Math.round(activeJob.progress * 100)}%)`
                  : ""}
              </span>
            )}
          </div>

          {isBusy && <div className="busy" role="status"><progress/> {isResultLoading?"Loading building groups":submitting?"Validating imagery":"Analyzing the pair on this computer. Allow several minutes. Keep this page open."}</div>}
          <form className="job-form" onSubmit={handleSubmit}>
            <div className="sub-tabs">
              <button
                type="button"
                className={`sub-tab ${
                  submissionTab === "prepared" ? "sub-tab-active" : ""
                }`}
                onClick={() => setSubmissionTab("prepared")}
              >
                Sample images
              </button>
              <button
                type="button"
                className={`sub-tab ${
                  submissionTab === "upload" ? "sub-tab-active" : ""
                }`}
                onClick={() => setSubmissionTab("upload")}
              >
                Upload GeoTIFFs
              </button>
            </div>

            {submissionTab === "prepared" ? (
              <div className="job-form-row">
                {pairsError ? (
                  <span className="job-error" role="alert">
                    Registry error: {pairsError}
                  </span>
                ) : pairsLoading ? (
                  <span className="muted-small">Loading prepared pairs...</span>
                ) : pairs.length === 0 ? (
                  <span className="muted-small">
                    No valid prepared pairs registered on backend.
                  </span>
                ) : (
                  <select
                    aria-label="Sample image pair" value={selectedPairId}
                    onChange={(e) => setSelectedPairId(e.target.value)}
                    disabled={isBusy}
                  >
                    {pairs.map((p) => (
                      <option key={p.pair_id} value={p.pair_id}>
                        {p.label ?? p.pair_id.replace("haiti-earthquake_0000","Haiti 2010 · Tile ")}
                        {p.width && p.height ? ` (${p.width}×${p.height})` : ""}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={!canSubmitPrepared}
                >
                  {submitting
                    ? "Submitting..."
                    : isPolling
                      ? "Analyzing images…"
                      : isResultLoading
                        ? "Loading Results..."
                        : "Run Assessment"}
                </button>
              </div>
            ) : (
              <div className="job-form-row">
                <label className="file-input-label">
                  <span>Pre-Event (.tif):</span>
                  <input
                    type="file"
                    accept=".tif,.tiff"
                    onChange={(e) => setBeforeFile(e.target.files?.[0] ?? null)}
                    disabled={isBusy}
                  />
                </label>
                <label className="file-input-label">
                  <span>Post-Event (.tif):</span>
                  <input
                    type="file"
                    accept=".tif,.tiff"
                    onChange={(e) => setAfterFile(e.target.files?.[0] ?? null)}
                    disabled={isBusy}
                  />
                </label>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={!canSubmitUpload}
                >
                  {submitting
                    ? "Uploading..."
                    : isPolling
                      ? "Analyzing images…"
                      : isResultLoading
                        ? "Loading Results..."
                        : "Upload & Assess"}
                </button>
              </div>
            )}
          </form>

          {resultFetchState === "loading" && resultTargetJobId && (
            <p className="muted-small" role="status">
              Job <code>{resultTargetJobId}</code> completed; loading results...
              {activeAssessment &&
              activeAssessment.job_id !== resultTargetJobId ? (
                <>
                  {" "}
                  (Still showing previous result{" "}
                  <code>{activeAssessment.job_id}</code>)
                </>
              ) : null}
            </p>
          )}

          {resultFetchState === "error" && resultTargetJobId && (
            <div className="job-error" role="alert">
              <p>
                Job <code>{resultTargetJobId}</code> completed, but its result
                could not be loaded ({resultError ?? "request error"}).
                {activeAssessment &&
                activeAssessment.job_id !== resultTargetJobId ? (
                  <>
                    {" "}
                    Still showing previous result{" "}
                    <code>{activeAssessment.job_id}</code>.
                  </>
                ) : null}
              </p>
              <button
                type="button"
                className="export-btn"
                onClick={handleRetryResultLoad}
                disabled={isResultLoading}
              >
                Retry loading result
              </button>
            </div>
          )}

          {submissionError && (
            <p className="job-error" role="alert">
              {submissionError}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
