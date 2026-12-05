// @vitest-environment jsdom
// InsurerTile: an approved logo file only for a safe slug that has a file, otherwise the insurer's name in a tile (D8, E14, E15).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { InsurerTile } from "@/components/logos";

afterEach(cleanup);

describe("InsurerTile", () => {
  it("shows the approved logo file for a slug that has one", () => {
    const { container } = render(<InsurerTile slug="synthetic-insurer" name="Synthetic Insurer" files={{ "synthetic-insurer": "insurer-synthetic-insurer.svg" }} />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/logos/insurer-synthetic-insurer.svg");
    expect(img?.getAttribute("alt")).toBe("Synthetic Insurer");
  });

  it("shows the name tile when no logo file is approved", () => {
    const { container } = render(<InsurerTile slug="synthetic-insurer" name="Synthetic Insurer" files={{}} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Synthetic Insurer")).toBeTruthy();
  });

  it("shows the name tile when the slug is missing", () => {
    const { container } = render(<InsurerTile slug={null} name="Synthetic Insurer" files={{ x: "insurer-x.svg" }} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Synthetic Insurer")).toBeTruthy();
  });

  for (const slug of ["../x", "A B", "a".repeat(61)]) {
    it(`an unsafe slug (${slug.length > 20 ? "61 chars" : slug}) gives the name tile and no img, even if a file is listed`, () => {
      const { container } = render(<InsurerTile slug={slug} name="Synthetic Insurer" files={{ [slug]: "insurer-evil.svg" }} />);
      expect(container.querySelector("img")).toBeNull();
      expect(screen.getByText("Synthetic Insurer")).toBeTruthy();
    });
  }

  it("a 60-char slug is still safe", () => {
    const slug = "a".repeat(60);
    const { container } = render(<InsurerTile slug={slug} name="N" files={{ [slug]: `insurer-${slug}.png` }} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(`/logos/insurer-${slug}.png`);
  });
});
