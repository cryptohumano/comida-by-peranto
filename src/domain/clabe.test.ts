import assert from "node:assert/strict";
import test from "node:test";
import { formatClabe, parseClabe } from "./clabe.ts";

test("parseClabe acepta CLABE válida", () => {
  assert.equal(parseClabe("002010077777777771"), "002010077777777771");
  assert.equal(parseClabe("002 010 077777777771"), "002010077777777771");
});

test("parseClabe rechaza formato inválido", () => {
  assert.throws(() => parseClabe("123"), /18 dígitos/);
  assert.throws(() => parseClabe("002010077777777772"), /verificación/);
});

test("formatClabe agrupa para lectura", () => {
  assert.equal(formatClabe("002010077777777771"), "002 010 07777777777 1");
});
