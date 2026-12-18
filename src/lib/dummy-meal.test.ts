import { describe, expect, it } from "vitest";
import { DUMMY_FORMAT_MESSAGE, isDummyInput, parseDummyMeal } from "./dummy-meal";
import { mealEstimateSchema } from "./meal-estimate-schema";

function ok(text: string) {
  const result = parseDummyMeal(text);
  if (!result || !result.ok) throw new Error(`成功のはずが失敗: ${JSON.stringify(result)}`);
  return result.estimate;
}

describe("parseDummyMeal", () => {
  it("「ダミー」で始まらない入力は null(AI で推定する)", () => {
    expect(parseDummyMeal("焼鮭定食")).toBeNull();
    expect(parseDummyMeal("朝のダミー、600")).toBeNull();
    expect(parseDummyMeal("")).toBeNull();
  });

  it("ダミー、700 → カロリーだけの食事", () => {
    const estimate = ok("ダミー、700");
    expect(estimate.dishName).toBe("ダミー");
    expect(estimate.totals.kcal).toBe(700);
    expect(estimate.items).toHaveLength(1);
  });

  it("ダミー、病院の朝食、600 → 名前つき", () => {
    const estimate = ok("ダミー、病院の朝食、600");
    expect(estimate.dishName).toBe("ダミー(病院の朝食)");
    expect(estimate.totals.kcal).toBe(600);
  });

  it("栄養素は、たんぱく質 15%・脂質 25%・炭水化物 60% の比率。食物繊維は 1000 kcal あたり 7 g、食塩は 5 g", () => {
    const { totals } = ok("ダミー、700");
    expect(totals.proteinG).toBe(26.3); // 700 × 0.15 ÷ 4
    expect(totals.fatG).toBe(19.4); // 700 × 0.25 ÷ 9
    expect(totals.netCarbG).toBe(100.1); // 炭水化物 105 − 食物繊維 4.9
    expect(totals.fiberG).toBe(4.9);
    expect(totals.saltG).toBe(3.5);
  });

  it("全角の数字・コンマ・単位・空白を受け付ける", () => {
    expect(ok("ダミー、７００").totals.kcal).toBe(700);
    expect(ok("ダミー,700").totals.kcal).toBe(700);
    expect(ok("ダミー、病院の昼食、700kcal").totals.kcal).toBe(700);
    expect(ok("ダミー、病院の夕食、700 カロリー").totals.kcal).toBe(700);
    expect(ok("  ダミー 、 700 ").totals.kcal).toBe(700);
  });

  it("名前に読点があっても、最後をカロリーとして読む", () => {
    expect(ok("ダミー、病院、夕食、700").dishName).toBe("ダミー(病院、夕食)");
  });

  it("作った推定は、保存のときの検証(zod)を通る", () => {
    const estimate = ok("ダミー、病院の朝食、600");
    expect(mealEstimateSchema.safeParse({ dishName: estimate.dishName, description: estimate.description, items: estimate.items }).success).toBe(true);
  });

  it.each(["ダミー", "ダミー、", "ダミー、病院の朝食", "ダミー、abc", "ダミー、6.5", "ダミー、-100", "ダミー 700"])("形が違う入力は、書き方を案内する: %s", (text) => {
    expect(parseDummyMeal(text)).toEqual({ ok: false, message: DUMMY_FORMAT_MESSAGE });
  });

  it("カロリーが範囲外(0・5000 超)なら失敗", () => {
    for (const text of ["ダミー、0", "ダミー、5001", "ダミー、99999"]) {
      const result = parseDummyMeal(text);
      expect(result && !result.ok && result.message).toContain("1〜5000");
    }
    expect(ok("ダミー、5000").totals.kcal).toBe(5000);
  });

  it("名前が長すぎるときは失敗(料理名の上限を超えない)", () => {
    const result = parseDummyMeal(`ダミー、${"あ".repeat(100)}、600`);
    expect(result && !result.ok).toBe(true);
    expect(ok(`ダミー、${"あ".repeat(91)}、600`).dishName.length).toBeLessThanOrEqual(100);
  });

  it("推定の description を入力欄に戻して「推定し直す」しても、同じ食事になる(往復)", () => {
    for (const text of ["ダミー、700", "ダミー、病院の朝食、600", "ダミー、病院、夕食、700"]) {
      const first = ok(text);
      const again = ok(first.description);
      expect(again.dishName).toBe(first.dishName);
      expect(again.totals).toEqual(first.totals);
      expect(again.description).toBe(first.description);
    }
    // 説明のカロリーを書き換えて推定し直せる
    expect(ok(ok("ダミー、病院の朝食、600").description.replace("600", "550")).totals.kcal).toBe(550);
  });

  it("NUL 文字は、確認画面の前に弾く", () => {
    const result = parseDummyMeal("ダミー、a\u0000b、600");
    expect(result && !result.ok).toBe(true);
  });

  it("名前が 95 文字ちょうどなら通る", () => {
    expect(ok(`ダミー、${"あ".repeat(95)}、600`).dishName.length).toBe(100);
  });

  it("名前の改行は空白にする(料理名に改行を入れない)", () => {
    expect(ok("ダミー、病院の\n朝食、600").dishName).toBe("ダミー(病院の 朝食)");
  });
});

describe("isDummyInput", () => {
  it("先頭が「ダミー」(全角の揺れ・前の空白を含む)", () => {
    expect(isDummyInput("ダミー、600")).toBe(true);
    expect(isDummyInput("  ダミー")).toBe(true);
    expect(isDummyInput("焼鮭")).toBe(false);
  });
});
