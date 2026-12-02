import type { KpiDirection } from "../constants/kpi-definitions.js";

export const KPI_FORMULA_VERSION = 1;

export interface KpiCalculationInput {
  criterionCode: string;
  targetValue: number;
  actualValue: number | null;
  weight: number;
  direction: KpiDirection;
  isApplicable: boolean;
  exclusionReason?: string;
}

export interface KpiCalculationItem extends KpiCalculationInput {
  score: number | null;
  weightedScore: number | null;
  effectiveWeight: number;
}

export interface KpiCalculationResult {
  totalScore: number | null;
  totalWeight: number;
  applicableCount: number;
  excludedCount: number;
  formulaVersion: number;
  items: KpiCalculationItem[];
}

export class KpiCalculationService {
  private round(value: number): number {
    return Math.round(value * 10000) / 10000;
  }

  private clamp(value: number): number {
    return Math.max(0, Math.min(100, value));
  }

  calculateCriterion(
    input: KpiCalculationInput,
  ): KpiCalculationItem {
    if (!input.isApplicable || input.actualValue === null) {
      return {
        ...input,
        isApplicable: false,
        exclusionReason:
          input.exclusionReason ?? "NOT_APPLICABLE_OR_NO_DATA",
        score: null,
        weightedScore: null,
        effectiveWeight: 0,
      };
    }

    const target = input.targetValue;
    const actual = input.actualValue;
    const weight = input.weight;

    if (
      !Number.isFinite(target) ||
      !Number.isFinite(actual) ||
      !Number.isFinite(weight) ||
      target < 0 ||
      actual < 0 ||
      weight < 0 ||
      weight > 100
    ) {
      throw new Error(`Invalid KPI values: ${input.criterionCode}`);
    }

    let score: number;

    if (input.direction === "HIGHER_IS_BETTER") {
      if (target === 0) {
        return {
          ...input,
          isApplicable: false,
          exclusionReason: "ZERO_TARGET",
          score: null,
          weightedScore: null,
          effectiveWeight: 0,
        };
      }

      score = (actual / target) * 100;
    } else {
      if (target === 0) {
        score = actual === 0 ? 100 : 0;
      } else if (actual <= target) {
        score = 100;
      } else {
        score = (target / actual) * 100;
      }
    }

    return {
      ...input,
      score: this.round(this.clamp(score)),
      weightedScore: null,
      effectiveWeight: 0,
    };
  }

  calculate(
    inputs: KpiCalculationInput[],
  ): KpiCalculationResult {
    const codes = new Set<string>();

    for (const input of inputs) {
      if (codes.has(input.criterionCode)) {
        throw new Error(
          `Duplicate KPI criterion: ${input.criterionCode}`,
        );
      }

      codes.add(input.criterionCode);
    }

    const items = inputs.map((input) =>
      this.calculateCriterion(input),
    );

    const applicable = items.filter(
      (item) =>
        item.isApplicable &&
        item.score !== null &&
        item.weight > 0,
    );

    const totalWeight = applicable.reduce(
      (sum, item) => sum + item.weight,
      0,
    );

    if (totalWeight === 0) {
      return {
        totalScore: null,
        totalWeight: 0,
        applicableCount: 0,
        excludedCount: items.length,
        formulaVersion: KPI_FORMULA_VERSION,
        items,
      };
    }

    let totalScore = 0;

    for (const item of applicable) {
      const effectiveWeight =
        (item.weight / totalWeight) * 100;

      const weightedScore =
        ((item.score ?? 0) * effectiveWeight) / 100;

      item.effectiveWeight = this.round(effectiveWeight);
      item.weightedScore = this.round(weightedScore);

      totalScore += weightedScore;
    }

    return {
      totalScore: this.round(this.clamp(totalScore)),
      totalWeight: this.round(totalWeight),
      applicableCount: applicable.length,
      excludedCount: items.length - applicable.length,
      formulaVersion: KPI_FORMULA_VERSION,
      items,
    };
  }
}

export const kpiCalculationService =
  new KpiCalculationService();