// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import InspectionMap from "../components/InspectionMap";
import App from "../App";
import { AssessmentResult, BuildingFeature } from "../types/assessment";

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    value: 800,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    value: 600,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeFeature(
  id: string,
  lngOffset: number,
  category: "no_apparent_damage" | "damaged" | "destroyed" = "damaged"
): BuildingFeature {
  const baseLng = -72.34 + lngOffset;
  const baseLat = 18.55;
  return {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [baseLng, baseLat],
          [baseLng + 0.001, baseLat],
          [baseLng + 0.001, baseLat + 0.001],
          [baseLng, baseLat + 0.001],
          [baseLng, baseLat],
        ],
      ],
    },
    properties: {
      building_id: id,
      object_kind: "building",
      footprint_source: "predicted",
      native_probabilities:
        category === "destroyed"
          ? [0.05, 0.05, 0.1, 0.8]
          : [0.1, 0.5, 0.3, 0.1],
      native_class: category === "destroyed" ? "destroyed" : "minor-damage",
      display_probabilities:
        category === "destroyed" ? [0.05, 0.15, 0.8] : [0.1, 0.8, 0.1],
      display_category: category,
      suggested_tier: category === "destroyed" ? "high" : "medium",
    },
  };
}

function makeAssessment(
  jobId: string,
  pairId: string,
  lngOffset: number,
  empty = false
): AssessmentResult {
  const features = empty
    ? []
    : [
        makeFeature("controlled-region-1", lngOffset, "destroyed"),
        makeFeature("controlled-region-2", lngOffset + 0.002, "damaged"),
        makeFeature("controlled-region-3", lngOffset + 0.004, "no_apparent_damage"),
      ];

  return {
    schema_version: "0.1",
    is_fixture: false,
    job_id: jobId,
    pair_id: pairId,
    model_version: "controlled-test-v1",
    status: "completed",
    image_ids: { before: `${pairId}_pre`, after: `${pairId}_post` },
    counts: {
      total: features.length,
      no_apparent_damage: features.filter(
        (f) => f.properties.display_category === "no_apparent_damage"
      ).length,
      damaged: features.filter(
        (f) => f.properties.display_category === "damaged"
      ).length,
      destroyed: features.filter(
        (f) => f.properties.display_category === "destroyed"
      ).length,
    },
    buildings: {
      type: "FeatureCollection",
      features,
    },
  };
}

describe("Bug 1: Repeated building IDs across consecutive jobs", () => {
  it("replaces Leaflet GeoJSON SVG path geometry when job_id changes with identical building IDs and selection", () => {
    const jobAFeatures = [
      makeFeature("controlled-region-1", 0.0),
      makeFeature("controlled-region-2", 0.002),
      makeFeature("controlled-region-3", 0.004),
    ];
    const jobBFeatures = [
      makeFeature("controlled-region-1", 0.1),
      makeFeature("controlled-region-2", 0.102),
      makeFeature("controlled-region-3", 0.104),
    ];

    const { container, rerender } = render(
      <InspectionMap
        assessmentKey="live:job-a"
        features={jobAFeatures}
        selectedId="controlled-region-1"
        onSelectFeature={() => {}}
      />
    );

    const pathsBefore = Array.from(
      container.querySelectorAll("svg path.leaflet-interactive")
    ).map((el) => el.getAttribute("d"));
    expect(pathsBefore).toHaveLength(3);
    expect(pathsBefore.every((d) => d && d !== "M0 0")).toBe(true);

    // Rerender with Job B: identical building IDs & selectedId, shifted 0.1 deg east
    rerender(
      <InspectionMap
        assessmentKey="live:job-b"
        features={jobBFeatures}
        selectedId="controlled-region-1"
        onSelectFeature={() => {}}
      />
    );

    const pathsAfter = Array.from(
      container.querySelectorAll("svg path.leaflet-interactive")
    ).map((el) => el.getAttribute("d"));
    expect(pathsAfter).toHaveLength(3);
    expect(pathsAfter.every((d) => d && d !== "M0 0")).toBe(true);
    expect(pathsAfter).not.toEqual(pathsBefore);

    // Rerender with completed 0-building result: removes all polygons
    rerender(
      <InspectionMap
        assessmentKey="live:job-empty"
        features={[]}
        selectedId={null}
        onSelectFeature={() => {}}
      />
    );
    expect(
      container.querySelectorAll("svg path.leaflet-interactive")
    ).toHaveLength(0);
  });
});

describe("Bug 2: Recoverable result loading after transient buildings failure", () => {
  it("recovers a completed job on Retry without sending another POST /jobs, and isolates mode switches", async () => {
    const assessmentA = makeAssessment("job-a", "controlled-normal", 0.0);
    const assessmentB = makeAssessment("job-b", "controlled-shifted", 0.1);

    let postJobsCount = 0;
    let jobBBuildingsAttempts = 0;

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();

        if (url.endsWith("/api/health")) {
          return new Response(
            JSON.stringify({ status: "ok", inference_ready: true }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        if (url.endsWith("/api/pairs")) {
          return new Response(
            JSON.stringify({
              pairs: [
                { pair_id: "controlled-normal" },
                { pair_id: "controlled-shifted" },
              ],
              rejected: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        if (url.endsWith("/api/jobs") && method === "POST") {
          postJobsCount += 1;
          const jobId = postJobsCount === 1 ? "job-a" : "job-b";
          const pairId =
            postJobsCount === 1 ? "controlled-normal" : "controlled-shifted";
          return new Response(
            JSON.stringify({
              job_id: jobId,
              pair_id: pairId,
              status: "completed",
            }),
            { status: 202, headers: { "Content-Type": "application/json" } }
          );
        }

        if (url.endsWith("/api/jobs/job-a/buildings")) {
          return new Response(JSON.stringify(assessmentA), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }

        if (url.endsWith("/api/jobs/job-b/buildings")) {
          jobBBuildingsAttempts += 1;
          if (jobBBuildingsAttempts === 1) {
            return new Response(
              JSON.stringify({ detail: "Controlled temporary result failure" }),
              { status: 503, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response(JSON.stringify(assessmentB), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }

        return new Response(JSON.stringify({ detail: "Not found" }), {
          status: 404,
        });
      }
    );

    render(<App />);

    // Switch to Live Backend Mode
    fireEvent.click(screen.getByRole("button", { name: "Live Backend Mode" }));

    const select = await screen.findByRole("combobox");
    expect(select).toHaveValue("controlled-normal");

    // 1. Submit Job A -> succeeds
    fireEvent.click(screen.getByRole("button", { name: "Run Assessment" }));
    await waitFor(() => {
      expect(screen.getByText(/Displaying job/i)).toHaveTextContent("job-a");
    });
    expect(postJobsCount).toBe(1);

    // 2. Submit Job B -> completes, but first /buildings returns 503
    fireEvent.change(select, { target: { value: "controlled-shifted" } });
    fireEvent.click(screen.getByRole("button", { name: "Run Assessment" }));

    const retryBtn = await screen.findByRole("button", {
      name: "Retry loading result",
    });
    expect(retryBtn).toBeInTheDocument();
    expect(screen.getByText(/Displaying job/i)).toHaveTextContent("job-a");
    expect(
      screen.getByText(/Still showing previous result/i)
    ).toHaveTextContent("job-a");
    expect(postJobsCount).toBe(2);

    // 3. Click Retry loading result -> recovers job-b without another POST /jobs
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText(/Displaying job/i)).toHaveTextContent("job-b");
    });
    expect(postJobsCount).toBe(2);
    expect(jobBBuildingsAttempts).toBe(2);
    expect(
      screen.queryByRole("button", { name: "Retry loading result" })
    ).not.toBeInTheDocument();

    fetchMock.mockRestore();
  });
});
