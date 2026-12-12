import { describe, expect, it } from "vitest";
import Page from "@/app/(app)/help/page";

describe("/help", () => {
  it("redirects to Emergency, the first page of the Help space", () => {
    let digest = "";
    try {
      Page();
    } catch (e) {
      digest = String((e as { digest?: string }).digest);
    }
    expect(digest).toMatch(/^NEXT_REDIRECT;\w+;\/emergency;/);
  });
});
