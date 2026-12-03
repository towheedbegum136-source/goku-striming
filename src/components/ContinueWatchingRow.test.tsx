import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContinueWatchingRow } from "./ContinueWatchingRow";
import type { WatchHistoryItem } from "@/lib/watch-history";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    params,
    search,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    params?: { episodeId?: string };
    search?: { t?: number };
  }) => {
    const href = `${to.replace("$episodeId", params?.episodeId ?? "")}${search?.t ? `?t=${search.t}` : ""}`;
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));

const sampleItems: WatchHistoryItem[] = [
  {
    id: "u1_a1",
    user_id: "u1",
    anime_id: "a1",
    episode_id: "ep-12",
    anime_title: "Your Name",
    episode_title: "Full Movie",
    episode_number: 1,
    thumbnail_url: null,
    progress_seconds: 630,
    duration_seconds: 6300,
    updated_at: "2026-11-25T12:00:00.000Z",
  },
  {
    id: "u1_a2",
    user_id: "u1",
    anime_id: "a2",
    episode_id: "ep-4",
    anime_title: "Black Clover",
    episode_title: "Magic Knights Exam",
    episode_number: 4,
    thumbnail_url: null,
    progress_seconds: 0,
    duration_seconds: 0,
    updated_at: "2026-11-25T11:00:00.000Z",
  },
];

describe("ContinueWatchingRow", () => {
  afterEach(cleanup);

  it("renders recently played items with resume link timestamp, progress info, and remove action", () => {
    const onRemove = vi.fn();
    render(
      <ContinueWatchingRow title="Continue watching" items={sampleItems} onRemove={onRemove} />,
    );

    expect(screen.getByText("Continue watching")).toBeInTheDocument();
    expect(screen.getByText("Your Name")).toBeInTheDocument();
    expect(screen.getByText("Full Movie")).toBeInTheDocument();
    expect(screen.getByText("10:30 / 1:45:00")).toBeInTheDocument();
    expect(screen.getByText("Ep 1")).toBeInTheDocument();
    expect(screen.getByText("Resume")).toBeInTheDocument();

    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveAttribute("href", "/watch/ep-12?t=630");
    expect(links[1]).toHaveAttribute("href", "/watch/ep-4");

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Your Name from Continue Watching" }),
    );
    expect(onRemove).toHaveBeenCalledWith("u1_a1");
  });

  it("renders nothing when items list is empty", () => {
    const { container } = render(<ContinueWatchingRow title="Continue watching" items={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
