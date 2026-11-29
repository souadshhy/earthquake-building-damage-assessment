// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BackendJobPanel, { DataSourceMode } from "../components/BackendJobPanel";
import * as api from "../api/client";

vi.mock("../api/client", () => ({
  fetchHealth: vi.fn(),
  fetchPreparedPairs: vi.fn(),
  submitPreparedPairJob: vi.fn(),
  submitUploadJob: vi.fn(),
  fetchJobStatus: vi.fn(),
  fetchJobResult: vi.fn(),
  getExportUrl: vi.fn(),
}));

const queued: api.JobStatusResponse = {
  job_id: "job-recovery", pair_id: "pair", status: "queued",
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(api.fetchHealth).mockResolvedValue({ status: "ok", inference_ready: true });
  vi.mocked(api.fetchPreparedPairs).mockResolvedValue({ pairs: [{ pair_id: "pair" }] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function panel(mode: DataSourceMode) {
  return <BackendJobPanel mode={mode} onModeChange={() => {}}
    activeAssessment={null} visibleCount={0} onLiveResultLoaded={() => {}} />;
}

it("releases submission on mode switch and ignores an old response during a new submission", async () => {
  let resolveOld!: (job: api.JobStatusResponse) => void;
  let resolveNew!: (job: api.JobStatusResponse) => void;
  vi.mocked(api.submitPreparedPairJob)
    .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { resolveNew = resolve; }));
  const view = render(panel("live"));
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Run Assessment" }));
  expect(screen.getByRole("button", { name: "Submitting..." })).toBeDisabled();
  view.rerender(panel("fixture"));
  view.rerender(panel("live"));
  await act(async () => {});
  expect(screen.getByRole("button", { name: "Run Assessment" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Run Assessment" }));
  await act(async () => { resolveOld(queued); });
  expect(screen.getByRole("button", { name: "Submitting..." })).toBeDisabled();
  expect(api.fetchJobStatus).not.toHaveBeenCalled();
  await act(async () => { resolveNew({ ...queued, status: "failed", error: "New job failed" }); });
  expect(screen.getByRole("alert")).toHaveTextContent("New job failed");
  expect(screen.getByRole("button", { name: "Run Assessment" })).toBeEnabled();
});

it("retries transient polling errors, clears the error on recovery, and stops at completion", async () => {
  vi.mocked(api.submitPreparedPairJob).mockResolvedValue(queued);
  vi.mocked(api.fetchJobStatus)
    .mockRejectedValueOnce(new Error("Temporary connection failure"))
    .mockResolvedValueOnce({ ...queued, status: "running" })
    .mockResolvedValueOnce({ ...queued, status: "completed" });
  vi.mocked(api.fetchJobResult).mockRejectedValue(new Error("Result unavailable"));
  render(panel("live"));
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Run Assessment" }));
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.getByRole("alert")).toHaveTextContent("Retrying job status automatically");
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(api.fetchJobResult).toHaveBeenCalledWith(queued.job_id, expect.any(AbortSignal));
  expect(screen.getByRole("button", { name: "Run Assessment" })).toBeEnabled();
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  expect(api.fetchJobStatus).toHaveBeenCalledTimes(3);
  expect(api.submitPreparedPairJob).toHaveBeenCalledTimes(1);
});

it("cancels a scheduled polling retry when leaving live mode", async () => {
  vi.mocked(api.submitPreparedPairJob).mockResolvedValue(queued);
  vi.mocked(api.fetchJobStatus).mockRejectedValue(new Error("Offline"));
  const view = render(panel("live"));
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Run Assessment" }));
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  view.rerender(panel("fixture"));
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  expect(api.fetchJobStatus).toHaveBeenCalledTimes(1);
});
