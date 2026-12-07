'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { EV_CAPABILITIES, POWERTRAIN_INFO } = require('../lib/powertrain');

function loadDeviceClass() {
  const homeyPath = require.resolve('homey');
  require.cache[homeyPath] = {
    id: homeyPath, filename: homeyPath, loaded: true, exports: { Device: class {} },
  };
  return require('../drivers/mercedes-vehicle/device');
}

/**
 * A device as Homey hands it to onSettings(): the settings it has saved are
 * still the old ones, because Homey stores the new values only after
 * onSettings() resolves.
 */
function makeDevice({ saved, language = 'en' }) {
  const MercedesVehicleDevice = loadDeviceClass();
  const device = Object.create(MercedesVehicleDevice.prototype);
  const caps = new Set(EV_CAPABILITIES);
  const settings = { powertrain: saved, powertrain_info: POWERTRAIN_INFO.en };
  device.energy = { batteries: ['OTHER'] };
  device.homey = { i18n: { getLanguage: () => language } };
  device.log = () => {};
  device.error = () => {};
  device.getSetting = (key) => settings[key];
  device.setSettings = async (values) => { Object.assign(settings, values); };
  device.hasCapability = (cap) => caps.has(cap);
  device.addCapability = async (cap) => { caps.add(cap); };
  device.removeCapability = async (cap) => { caps.delete(cap); };
  device.setCapabilityOptions = async () => {};
  device.registerCapabilityListener = () => {};
  device.setEnergy = async (energy) => { device.energy = energy; };
  device.caps = caps;
  device.settings = settings;
  return device;
}

test('choosing petrol/diesel takes effect at once, though Homey has not saved it yet', async () => {
  const device = makeDevice({ saved: 'ev' });

  await device.onSettings({
    oldSettings: { powertrain: 'ev' },
    newSettings: { powertrain: 'ice' },
    changedKeys: ['powertrain'],
  });

  assert.ok(!device.caps.has('measure_battery'), 'measure_battery should be removed');
  assert.deepStrictEqual([...device.caps], []);
  assert.deepStrictEqual(device.energy, {});
});

test('going back to electric uses the new choice, not the saved one', async () => {
  const device = makeDevice({ saved: 'ice' });
  for (const cap of EV_CAPABILITIES) device.caps.delete(cap);
  device.energy = {};

  await device.onSettings({
    oldSettings: { powertrain: 'ice' },
    newSettings: { powertrain: 'ev' },
    changedKeys: ['powertrain'],
  });

  assert.ok(device.caps.has('measure_battery'), 'measure_battery should be back');
  assert.deepStrictEqual(device.energy, { batteries: ['OTHER'] });
});

test('a device left on auto by the detection test build is treated as electric', async () => {
  const device = makeDevice({ saved: 'auto' });
  assert.strictEqual(device._resolvePowertrain(), 'ev');
  // ...and its dropdown is set to a value it still offers.
  await device._showPowertrainInfo();
  assert.strictEqual(device.settings.powertrain, 'ev');
});

test('the explanation under the dropdown is written in the owner\'s language', async () => {
  const device = makeDevice({ saved: 'ev', language: 'nl' });
  await device._showPowertrainInfo();
  assert.strictEqual(device.settings.powertrain_info, POWERTRAIN_INFO.nl);

  const english = makeDevice({ saved: 'ev', language: 'en' });
  let writes = 0;
  english.setSettings = async () => { writes++; };
  await english._showPowertrainInfo();
  assert.strictEqual(writes, 0, 'nothing to save when the text is already right');

  const other = makeDevice({ saved: 'ev', language: 'sv' });
  other.settings.powertrain_info = 'stale';
  await other._showPowertrainInfo();
  assert.strictEqual(other.settings.powertrain_info, POWERTRAIN_INFO.en);
});
