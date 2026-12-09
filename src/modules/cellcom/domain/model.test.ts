import { describe, expect, it } from "vitest";
import { familyOfLabel, groupModels, keyForText, matchModel, normalizeModelKey, variantOfLabel } from "./model";

describe("מפתח דגם", () => {
  it("הטופס וקובץ קומקס מגיעים לאותו מפתח", () => {
    const form = normalizeModelKey("iPhone 17 Pro Max 256 — Silver");
    const comax = normalizeModelKey("iPhone17ProMax | 256GB | רשמי | כסוף");
    expect(form).toBe("iphone_17_promax_256_silver");
    expect(comax).toBe(form);
  });

  it("צבע בעברית ובאנגלית שווים", () => {
    expect(normalizeModelKey("iPhone 16 128 — ורוד")).toBe(normalizeModelKey("iPhone 16 128 — Pink"));
    expect(normalizeModelKey("iPhone 17 256 — Mist Blue")).toBe("iphone_17_256_mistblue");
    expect(normalizeModelKey("iPhone 17 256 — כחול ערפילי")).toBe("iphone_17_256_mistblue");
  });

  it("צבע של שתי מילים גובר על צבע של מילה אחת", () => {
    expect(normalizeModelKey("iPhone Air 256 Sky Blue")).toBe("iphone_air_256_skyblue");
    expect(normalizeModelKey("iPhone Duo 512 — Space Black")).toBe("iphone_duo_512_spaceblack");
    expect(normalizeModelKey("iPhone Duo 512 — Light Gold")).toBe("iphone_duo_512_lightgold");
  });

  it("בסדרות Pro כחול עמוק הוא כחול וכתום קוסמי הוא כתום", () => {
    expect(normalizeModelKey("iPhone 17 Pro 256 — Deep Blue")).toBe("iphone_17_pro_256_blue");
    expect(normalizeModelKey("iPhone17Pro | 256GB | רשמי | כחול")).toBe("iphone_17_pro_256_blue");
    expect(normalizeModelKey("iPhone 17 Pro Max 512 — Cosmic Orange")).toBe("iphone_17_promax_512_orange");
    expect(normalizeModelKey("iPhone17ProMax|512GB|רשמי|כתום")).toBe("iphone_17_promax_512_orange");
  });

  it("מחוץ לסדרות Pro הצבעים נשארים נפרדים", () => {
    expect(normalizeModelKey("iPhone 17 256 Deep Blue")).toBe("iphone_17_256_deepblue");
  });

  it("נפח בטרה נשמר עם היחידה", () => {
    expect(normalizeModelKey("iPhone 18 Pro Max 1TB — Glacier")).toBe("iphone_18_promax_1tb_glacier");
    expect(normalizeModelKey("iPhone18ProMax | 1 TB | רשמי | קרחון")).toBe("iphone_18_promax_1tb_glacier");
    expect(normalizeModelKey("iPhone 18 Pro 2TB — Burgundy")).toBe("iphone_18_pro_2tb_burgundy");
  });

  it("מספר הדגם אינו נחשב נפח", () => {
    expect(normalizeModelKey("iPhone 16 — Black")).toBeNull();
    expect(normalizeModelKey("iPhone 16 128 — Black")).toBe("iphone_16_128_black");
  });

  it("דגם מתקפל נבדל מהדגם הרגיל", () => {
    expect(normalizeModelKey("iPhone Duo מתקפל 256 — Cloud White")).toBe("iphone_duo_fold_256_cloudwhite");
    expect(normalizeModelKey("iPhone Duo 256 — Cloud White")).toBe("iphone_duo_256_cloudwhite");
  });

  it("דגם שלא היה ברשימה הסגורה של הישן מזוהה", () => {
    expect(normalizeModelKey("Galaxy S30 256GB שחור")).toBe("galaxy_s_30_256_black");
  });

  it("אחר, ריק, וחסר נפח או צבע אינם מזוהים", () => {
    expect(normalizeModelKey("אחר")).toBeNull();
    expect(normalizeModelKey("other")).toBeNull();
    expect(normalizeModelKey("")).toBeNull();
    expect(normalizeModelKey(null)).toBeNull();
    expect(normalizeModelKey("iPhone 17 256")).toBeNull();
    expect(normalizeModelKey("256 שחור")).toBeNull();
  });

  it("רווחים ואותיות גדולות לא משנים", () => {
    expect(normalizeModelKey("  IPHONE   17  PRO   256   SILVER ")).toBe("iphone_17_pro_256_silver");
  });

  it("כל מפתח עומד באילוץ של המסד", () => {
    for (const raw of ["iPhone 17 Pro 256 — Silver", "אחר", "מגן מסך", "USB-C cable", "  ", "123"]) {
      expect(keyForText(raw)).toMatch(/^[a-z0-9][a-z0-9_]*$/);
    }
  });

  it("מפתח לטקסט לא מזוהה יציב ושונה בין טקסטים", () => {
    expect(keyForText("מגן מסך")).toBe(keyForText(" מגן  מסך "));
    expect(keyForText("מגן מסך")).not.toBe(keyForText("כיסוי"));
    expect(keyForText("iPhone 17 256 — Black")).toBe("iphone_17_256_black");
  });
});

describe("התאמה לרשימת הדגמים", () => {
  const catalog = new Set(["iphone_17_promax_512_white", "iphone_17_256_black"]);
  const aliases = new Map([["iphone_17_promax_512_silver", "iphone_17_promax_512_white"]]);

  it("התאמה ישירה", () => {
    expect(matchModel("iPhone17 | 256GB | רשמי | שחור", catalog, aliases)).toEqual({
      modelKey: "iphone_17_256_black",
      aliasKey: "iphone_17_256_black",
      via: "direct",
    });
  });

  it("התאמה דרך כינוי: כסוף בטופס הוא לבן בקובץ", () => {
    const m = matchModel("iPhone 17 Pro Max 512 — Silver", catalog, aliases);
    expect(m.modelKey).toBe("iphone_17_promax_512_white");
    expect(m.via).toBe("alias");
  });

  it("בלי התאמה מחזיר מפתח שאפשר להגדיר לו כינוי", () => {
    const m = matchModel("iPhone 17 256 — Sage", catalog, aliases);
    expect(m).toEqual({ modelKey: null, aliasKey: "iphone_17_256_sage", via: "none" });
  });

  it("כינוי שמפנה לדגם שנמחק מהרשימה אינו התאמה", () => {
    const m = matchModel("x 64 red", catalog, new Map([["x_64_red", "gone"]]));
    expect(m.modelKey).toBeNull();
  });
});

describe("קיבוץ למשפחות", () => {
  it("שם המשפחה הוא מה שלפני הנפח", () => {
    expect(familyOfLabel("iPhone 17 Pro Max 256 — Silver")).toBe("iPhone 17 Pro Max");
    expect(familyOfLabel("iPhone 18 Pro 1TB — Black")).toBe("iPhone 18 Pro");
    expect(familyOfLabel("iPhone Duo מתקפל 256 — Sky Blue")).toBe("iPhone Duo מתקפל");
    expect(familyOfLabel("מגן מסך")).toBe("אחר");
  });

  it("מקבץ לפי סדר ההופעה", () => {
    const groups = groupModels([
      { key: "a", label: "iPhone 17 Pro 256 — Silver" },
      { key: "b", label: "iPhone 17 256 — Black" },
      { key: "c", label: "iPhone 17 Pro 512 — Silver" },
    ]);
    expect(groups.map((g) => g.family)).toEqual(["iPhone 17 Pro", "iPhone 17"]);
    expect(groups[0]?.options.map((o) => o.key)).toEqual(["a", "c"]);
  });

  it("החלק שאחרי המשפחה", () => {
    expect(variantOfLabel("iPhone 17 Pro 256 — Silver")).toBe("256 — Silver");
    expect(variantOfLabel("מגן מסך")).toBe("מגן מסך");
  });

  it("רשימה ריקה", () => {
    expect(groupModels([])).toEqual([]);
  });
});
