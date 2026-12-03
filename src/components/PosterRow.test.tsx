import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PosterRow } from "./PosterRow";
import type { AnimeWithEps } from "@/lib/anime";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useNavigate: () => vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u-1" },
    requireAuth: vi.fn(),
  }),
}));

vi.mock("@/lib/i18n", () => ({
  AUDIO_LABEL: { japanese: "Japanese", english: "English" },
  useI18n: () => ({ t: (k: string) => k }),
}));

function makeAnime(i: number): AnimeWithEps {
  return {
    id: `anime-${i}`,
    title: `Anime Title ${i}`,
    description: "Description",
    thumbnail_url: null,
    banner_url: null,
    genres: ["Action"],
    status: "ongoing",
    release_year: 2025,
    published: true,
    featured: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    episodes: [],
  };
}

describe("PosterRow horizontal scrolling", () => {
  afterEach(cleanup);

  it("renders all posters in a horizontally scrollable row and scrolls on button clicks", () => {
    const items = Array.from({ length: 8 }, (_, i) => makeAnime(i + 1));
    const { container } = render(<PosterRow title="Latest anime" items={items} />);

    expect(screen.getByText("Latest anime")).toBeInTheDocument();
    expect(screen.getByText("Anime Title 1")).toBeInTheDocument();
    expect(screen.getByText("Anime Title 8")).toBeInTheDocument();

    const scroller = container.querySelector(".overflow-x-auto") as HTMLDivElement;
    expect(scroller).toBeTruthy();

    Object.defineProperty(scroller, "clientWidth", { value: 360, configurable: true });
    Object.defineProperty(scroller, "scrollWidth", { value: 1600, configurable: true });
    Object.defineProperty(scroller, "scrollLeft", {
      value: 200,
      writable: true,
      configurable: true,
    });

    const scrollBySpy = vi.fn();
    scroller.scrollBy = scrollBySpy;

    fireEvent.scroll(scroller);

    const leftBtn = screen.getByRole("button", { name: "Scroll left" });
    const rightBtn = screen.getByRole("button", { name: "Scroll right" });
    expect(leftBtn).not.toBeDisabled();
    expect(rightBtn).not.toBeDisabled();

    fireEvent.click(rightBtn);
    expect(scrollBySpy).toHaveBeenCalledWith(
      expect.objectContaining({ left: expect.any(Number), behavior: "smooth" }),
    );
    expect(scrollBySpy.mock.calls[0]?.[0]?.left).toBeGreaterThan(0);

    fireEvent.click(leftBtn);
    expect(scrollBySpy.mock.calls[1]?.[0]?.left).toBeLessThan(0);
  });

  it("renders nothing when items list is empty", () => {
    const { container } = render(<PosterRow title="Empty" items={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
