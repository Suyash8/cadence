import { describe, expect, it } from "vitest";
import { BRIDGE_TEMPLATES, generateModeForTemplate } from "@/domain/engine/bridge-templates-v2";

describe("Item 3: generateModeForTemplate", () => {
  it("maps TPL_COMPANY_SPRINT to jd_sprint and every other template to drill_pack", () => {
    expect(generateModeForTemplate("TPL_COMPANY_SPRINT")).toBe("jd_sprint");
    for (const tpl of BRIDGE_TEMPLATES) {
      if (tpl.id === "TPL_COMPANY_SPRINT") continue;
      expect(generateModeForTemplate(tpl.id)).toBe("drill_pack");
    }
  });
});
