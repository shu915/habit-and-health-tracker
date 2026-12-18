import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/current-user", () => ({ getCurrentUserId: vi.fn() }));
vi.mock("@/lib/ai-limit", () => ({ consumeAiRequest: vi.fn() }));
vi.mock("@/lib/recording-gate", () => ({ requireRecordingProfile: vi.fn() }));
vi.mock("@/lib/meals", () => ({
  deleteMeal: vi.fn(),
  getMeal: vi.fn(),
  saveMeal: vi.fn(),
  updateMeal: vi.fn(),
  MealLimitError: class MealLimitError extends Error {},
}));
// 本物の入力の検証(checkEstimateInput)は使い、AI を呼ぶ estimateMeal だけ差し替える
vi.mock("@/lib/estimate-meal", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/estimate-meal")>()), estimateMeal: vi.fn() }));

import { consumeAiRequest } from "@/lib/ai-limit";
import { getCurrentUserId } from "@/lib/current-user";
import { estimateMeal } from "@/lib/estimate-meal";
import { estimateMealAction } from "./actions";

const getUser = vi.mocked(getCurrentUserId);
const consume = vi.mocked(consumeAiRequest);
const estimate = vi.mocked(estimateMeal);

const bytes = (...values: number[]) => Buffer.from(values).toString("base64");
const distinctJpeg = (n: number) => ({ dataUrl: `data:image/jpeg;base64,${bytes(0xff, 0xd8, 0xff, 0xe0, n, n)}` });

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue("user-1");
  consume.mockResolvedValue({ ok: false, message: "1 日の上限に達しました。" });
});

describe("estimateMealAction のダミー(AI を呼ばず、回数に数えない)", () => {
  it("ダミーは、回数の上限に達していても成功し、AI も回数の消費も呼ばない", async () => {
    const result = await estimateMealAction({ text: "ダミー、病院の朝食、600" });

    expect(result.ok && result.estimate.totals.kcal).toBe(600);
    expect(consume).not.toHaveBeenCalled();
    expect(estimate).not.toHaveBeenCalled();
  });

  it("ダミーで始まるのに形が違う入力は、書き方を案内し、AI も回数も使わない", async () => {
    const result = await estimateMealAction({ text: "ダミー、病院の朝食" });

    expect(result.ok).toBe(false);
    expect(consume).not.toHaveBeenCalled();
    expect(estimate).not.toHaveBeenCalled();
  });

  it("ふつうの食事は、回数を数えてから AI を呼ぶ(ダミーの処理に取られない)", async () => {
    consume.mockResolvedValue({ ok: true, release: vi.fn() });
    estimate.mockResolvedValue({ ok: false, message: "失敗" });

    await estimateMealAction({ text: "焼鮭定食" });

    expect(consume).toHaveBeenCalledTimes(1);
    expect(estimate).toHaveBeenCalledTimes(1);
  });

  it("未ログインなら、ダミーでも何も実行されない", async () => {
    getUser.mockRejectedValue(new Error("NEXT_REDIRECT:/login"));

    await expect(estimateMealAction({ text: "ダミー、600" })).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(consume).not.toHaveBeenCalled();
  });

  it("入力の検証が先: 写真が 5 枚、文章が長すぎるダミーは弾く", async () => {
    const tooManyPhotos = await estimateMealAction({ text: "ダミー、600", images: [1, 2, 3, 4, 5].map(distinctJpeg) });
    expect(tooManyPhotos.ok).toBe(false);

    const tooLong = await estimateMealAction({ text: `ダミー、${"あ".repeat(2000)}、600` });
    expect(tooLong.ok).toBe(false);
  });
});
