'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolvePowertrain,
  capabilityPlan,
  EV_CAPABILITIES,
  POWERTRAIN_INFO
} = require('../lib/powertrain');

/**
 * A diesel GLC 220d was paired as a battery device sitting at 0% and Homey
 * raised a low-battery alert for it (#79). The owner says which kind of car it
 * is, in the Powertrain setting; nothing is detected.
 */

test('Petrol / diesel is combustion, everything else is electric', () => {
  assert.equal(resolvePowertrain('ice'), 'ice');
  assert.equal(resolvePowertrain('ev'), 'ev');
  // A device paired before the setting existed has none.
  assert.equal(resolvePowertrain(undefined), 'ev');
  assert.equal(resolvePowertrain(null), 'ev');
  // 'auto' is what a test build with detection left behind.
  assert.equal(resolvePowertrain('auto'), 'ev');
});

test('a combustion car loses the EV capabilities and the battery declaration', () => {
  const plan = capabilityPlan('ice');
  assert.deepEqual(plan.add, []);
  assert.deepEqual(plan.remove, EV_CAPABILITIES);
  assert.ok(plan.remove.includes('measure_battery'));
  assert.equal(plan.batteries, false);
});

test('an electric car keeps them and is declared battery-powered', () => {
  const plan = capabilityPlan('ev');
  assert.deepEqual(plan.add, EV_CAPABILITIES);
  assert.deepEqual(plan.remove, []);
  assert.equal(plan.batteries, true);
});

test('the setting explanation exists in every language the app ships', () => {
  for (const language of ['en', 'nl', 'de']) {
    assert.equal(typeof POWERTRAIN_INFO[language], 'string', language);
    assert.ok(POWERTRAIN_INFO[language].length > 0, language);
  }
});

test('the manifest carries the English explanation and no automatic option', () => {
  const manifest = require('../app.json');
  const settings = [];
  const walk = (list) => list.forEach((s) => { settings.push(s); if (s.children) walk(s.children); });
  walk(manifest.drivers.find((d) => d.id === 'mercedes-vehicle').settings);

  const powertrain = settings.find((s) => s.id === 'powertrain');
  assert.deepEqual(powertrain.values.map((v) => v.id), ['ev', 'ice']);
  assert.equal(powertrain.value, 'ev');

  const info = settings.find((s) => s.id === 'powertrain_info');
  assert.equal(info.type, 'label');
  assert.equal(info.value, POWERTRAIN_INFO.en);
});
