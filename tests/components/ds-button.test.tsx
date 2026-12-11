// @vitest-environment jsdom
/*
 * Button kinds for the app control layer (ARCH-DS T-DS2): Button and SwButton expose their kind as data attributes,
 * so one scoped stylesheet can style them without knowing which component rendered them.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Button } from "@/components/ui/Button";
import { SwButton } from "@/components/sw/SwButton";

afterEach(cleanup);

describe("ARCH-DS button kinds", () => {
  it("Button maps primary/outline/quiet to data-btn primary/secondary/ghost", () => {
    render(<><Button>Main</Button><Button variant="outline">Side</Button><Button variant="quiet">Soft</Button></>);
    expect(screen.getByRole("button", { name: "Main" }).getAttribute("data-btn")).toBe("primary");
    expect(screen.getByRole("button", { name: "Side" }).getAttribute("data-btn")).toBe("secondary");
    expect(screen.getByRole("button", { name: "Soft" }).getAttribute("data-btn")).toBe("ghost");
    expect(screen.getByRole("button", { name: "Main" }).getAttribute("data-ctl")).toBe("primary");
  });

  it("Button tone danger sets data-btn-tone", () => {
    render(<><Button tone="danger" variant="outline">Delete</Button><Button>Keep</Button></>);
    expect(screen.getByRole("button", { name: "Delete" }).getAttribute("data-btn-tone")).toBe("danger");
    expect(screen.getByRole("button", { name: "Keep" }).hasAttribute("data-btn-tone")).toBe(false);
  });

  it("SwButton sets data-btn on button, link and soon branches", () => {
    render(<><SwButton>Plain</SwButton><SwButton href="/x" variant="secondary">Link</SwButton><SwButton soon variant="primary">Later</SwButton></>);
    expect(screen.getByRole("button", { name: "Plain" }).getAttribute("data-btn")).toBe("primary");
    expect(screen.getByRole("link", { name: "Link" }).getAttribute("data-btn")).toBe("secondary");
    expect(screen.getByRole("button", { name: /Later/ }).getAttribute("data-btn")).toBe("primary");
  });

  it("SwButton quiet maps to ghost", () => {
    render(<><SwButton variant="quiet" tone="danger">Quiet</SwButton><SwButton variant="quiet" href="/q">QuietLink</SwButton></>);
    const button = screen.getByRole("button", { name: "Quiet" });
    expect(button.getAttribute("data-btn")).toBe("ghost");
    expect(button.getAttribute("data-btn-tone")).toBe("danger");
    expect(screen.getByRole("link", { name: "QuietLink" }).getAttribute("data-btn")).toBe("ghost");
  });

  it("tone is not forwarded as a DOM attribute", () => {
    render(<><Button tone="danger">A</Button><SwButton tone="danger">B</SwButton><SwButton tone="danger" href="/b">C</SwButton><SwButton tone="danger" soon>D</SwButton></>);
    for (const el of [...document.querySelectorAll("button, a")]) expect(el.hasAttribute("tone")).toBe(false);
  });
});
