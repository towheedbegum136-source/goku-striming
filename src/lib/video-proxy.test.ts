import { describe, expect, it } from "vitest";
import { extractDriveId, handleVideoApiRequest } from "./video-proxy.server";

describe("video-proxy.server", () => {
  it("extracts Google Drive file IDs from share URLs", () => {
    expect(extractDriveId("https://drive.google.com/file/d/1AbC_xyz123/view?usp=sharing")).toBe(
      "1AbC_xyz123",
    );
    expect(extractDriveId("https://drive.google.com/open?id=1AbC_xyz123")).toBe("1AbC_xyz123");
    expect(extractDriveId("https://youtube.com/watch?v=abcDEF12345")).toBeNull();
  });

  it("rejects unauthenticated /api/playback-ticket requests with 401", async () => {
    const req = new Request("http://localhost:3000/api/playback-ticket", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        episodeId: "ep-1",
        url: "https://drive.google.com/file/d/1AbC_xyz123/view",
      }),
    });
    const res = await handleVideoApiRequest(req);
    expect(res?.status).toBe(401);
  });

  it("rejects tampered or missing tickets on /api/video-proxy with 401", async () => {
    const req = new Request("http://localhost:3000/api/video-proxy?ticket=invalid.ticket", {
      method: "GET",
    });
    const res = await handleVideoApiRequest(req);
    expect(res?.status).toBe(401);
  });
});
