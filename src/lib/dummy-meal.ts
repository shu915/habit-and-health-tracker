import { DISH_NAME_MAX_LENGTH, MEAL_LIMITS } from "@/lib/meal-limits";
import { buildEstimate, type ParseResult } from "@/lib/meal-estimate";
import { mealEstimateSchema, type MealEstimateResponse } from "@/lib/meal-estimate-schema";

// 「ダミー、病院の朝食、600」のように書くと、AI を呼ばずに、カロリーだけの食事を作る(入院中の病院食など、品目を記録しても仕方がないとき)。
// 栄養素は、一般的な比率(たんぱく質 15%・脂質 25%・炭水化物 60%)で割って決める。食物繊維と食塩は、1000 kcal あたり 7 g・5 g(普通の食事の目安)。
// 本物の推定と区別できるよう、料理名を「ダミー(…)」にする(列は足さない)。AI を呼ばないので、回数制限には数えない

const PREFIX = "ダミー";
const LABEL_MAX_LENGTH = DISH_NAME_MAX_LENGTH - PREFIX.length - 2; // 「ダミー(」と「)」の分
const KCAL_UNITS = ["キロカロリー", "カロリー", "kcal"];

export const DUMMY_FORMAT_MESSAGE = "ダミーの食事は「ダミー、600」か「ダミー、病院の朝食、600」の形で書いてください(最後がカロリーの数字)。";

// 「ダミー」で始まる入力か(形が正しいかは問わない)。始まりだけを見て、AI に回さず、書き方の案内を返すために使う
export function isDummyInput(text: string): boolean {
  return text.normalize("NFKC").trimStart().startsWith(PREFIX);
}

// 最後の区切りの語から、カロリーの数字を取り出す(「600」「600kcal」「600 カロリー」)。数字だけの語を、ここでは正規表現を使わずに調べる
function parseKcal(segment: string): number | null {
  let text = segment.trim().toLowerCase();
  for (const unit of KCAL_UNITS) {
    if (text.endsWith(unit)) {
      text = text.slice(0, -unit.length).trim();
      break;
    }
  }
  if (text === "" || text.length > 5) return null;
  for (const char of text) if (char < "0" || char > "9") return null;
  return Number(text);
}

const round1 = (value: number) => Math.round(value * 10) / 10;

// 入力が「ダミー」で始まるときだけ、結果を返す(始まらなければ null。AI で推定する)。形が違う・範囲外なら、理由つきの失敗
export function parseDummyMeal(text: string): ParseResult | null {
  if (!isDummyInput(text)) return null;

  // 全角の数字・読点・コンマをそろえる(「、」は NFKC で変わらないので、コンマと並べて扱う)
  const segments = text
    .normalize("NFKC")
    .trim()
    .split(/[、,]/)
    .map((segment) => segment.trim());
  if (segments[0] !== PREFIX || segments.length < 2) return { ok: false, message: DUMMY_FORMAT_MESSAGE };

  const kcal = parseKcal(segments[segments.length - 1]);
  if (kcal === null) return { ok: false, message: DUMMY_FORMAT_MESSAGE };
  const max = MEAL_LIMITS.kcal.app.max;
  if (kcal < 1 || kcal > max) return { ok: false, message: `カロリーは 1〜${max} の範囲で書いてください。` };

  const label = segments.slice(1, -1).filter((segment) => segment !== "").join("、").replace(/\s+/g, " ");
  if (label.length > LABEL_MAX_LENGTH) return { ok: false, message: `ダミーの名前は ${LABEL_MAX_LENGTH} 文字までです。` };

  const dishName = label === "" ? PREFIX : `${PREFIX}(${label})`;
  const carbohydrateG = round1((kcal * 0.6) / 4);
  const response: MealEstimateResponse = {
    dishName,
    // 画面は、推定のあと入力欄を description に置き換える。「推定し直す」でもう一度読めるよう、入力と同じ書き方(正規形)にする
    description: label === "" ? `${PREFIX}、${kcal}` : `${PREFIX}、${label}、${kcal}`,
    items: [
      {
        name: dishName,
        amount: "",
        kcal,
        proteinG: round1((kcal * 0.15) / 4),
        fatG: round1((kcal * 0.25) / 9),
        carbohydrateG,
        fiberG: round1((kcal * 7) / 1000), // 1000 kcal あたり 7 g(1 日 2000 kcal で 14 g 前後。日本人の平均的な摂取量)
        saltG: round1((kcal * 5) / 1000), // 1000 kcal あたり 5 g(1 日 2000 kcal で 10 g 前後。同上)
        assumption: "カロリーだけを入力。栄養素は一般的な比率で計算",
      },
    ],
  };
  // 保存のときと同じ検証を通す(NUL 文字など、確認画面まで進んでから失敗しないように)
  if (!mealEstimateSchema.safeParse(response).success) return { ok: false, message: "使えない文字が含まれています。" };
  return buildEstimate(response);
}
