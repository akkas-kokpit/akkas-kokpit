import assert from "node:assert/strict";
import { test } from "node:test";

import { isBirthdayOn } from "../src/utils/birthday.js";

const born = (day: string) => new Date(`${day}T00:00:00.000Z`);

test("yalnız ay ve gün karşılaştırılır", () => {
    assert.equal(isBirthdayOn(born("1990-12-25"), "2026-12-25"), true);
    assert.equal(isBirthdayOn(born("1990-12-25"), "2026-12-26"), false);
    assert.equal(isBirthdayOn(born("1990-12-25"), "2026-11-25"), false);
});

test("doğum tarihi boşsa kutlama yok", () => {
    assert.equal(isBirthdayOn(null, "2026-12-25"), false);
});

test("29 Şubat: artık yılda 29'unda, diğer yıllarda 28'inde, yılda bir kez", () => {
    const leap = born("1992-02-29");
    assert.equal(isBirthdayOn(leap, "2027-02-28"), true);
    assert.equal(isBirthdayOn(leap, "2027-03-01"), false);
    assert.equal(isBirthdayOn(leap, "2028-02-28"), false);
    assert.equal(isBirthdayOn(leap, "2028-02-29"), true);
});
