'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { evChargingState } = require('../lib/ev-charging-state');

/**
 * Homey Energy: an electric Mercedes is listed as an EV (class car,
 * energy.electricCar, ev_charging_state) when the owner turns on the
 * `energy_ev` setting - off by default.
 */

// Homey's own enum for ev_charging_state (homey-lib, minCompatibility 12.4.5)
const EV_STATES = ['plugged_in_charging', 'plugged_in_discharging', 'plugged_in_paused', 'plugged_in', 'plugged_out'];

test('evChargingState maps connector, charging and status to Homey values', () => {
  assert.equal(evChargingState({ connected: true, charging: true }), 'plugged_in_charging');
  assert.equal(evChargingState({ connected: true, charging: false, status: '7' }), 'plugged_in_discharging');
  assert.equal(evChargingState({ connected: true, charging: false, status: '2' }), 'plugged_in_paused');
  assert.equal(evChargingState({ connected: true, charging: false, status: '1' }), 'plugged_in');
  assert.equal(evChargingState({ connected: true, charging: false }), 'plugged_in');
  assert.equal(evChargingState({ connected: false, charging: false }), 'plugged_out');
  assert.equal(evChargingState({ connected: null, charging: null, status: 3 }), 'plugged_out');
});

test('evChargingState returns null before anything is known', () => {
  assert.equal(evChargingState({}), null);
  assert.equal(evChargingState({ connected: null, charging: null }), null);
});

test('every value it can return is a valid ev_charging_state', () => {
  const inputs = [];
  for (const connected of [true, false, null]) {
    for (const charging of [true, false, null]) {
      for (const status of [undefined, '0', '1', '2', '3', '7', '12', '16']) {
        inputs.push({ connected, charging, status });
      }
    }
  }
  for (const input of inputs) {
    const state = evChargingState(input);
    assert.ok(state === null || EV_STATES.includes(state), `${JSON.stringify(input)} -> ${state}`);
  }
});

function makeDevice({ caps: initial = {}, settings = {}, cls = 'other', version = '12.5.0' } = {}) {
  const homeyPath = require.resolve('homey');
  require.cache[homeyPath] = { id: homeyPath, filename: homeyPath, loaded: true, exports: { Device: class {} } };
  const MercedesVehicleDevice = require('../drivers/mercedes-vehicle/device');
  const device = Object.create(MercedesVehicleDevice.prototype);

  const caps = new Map(Object.entries({ measure_battery: null, onoff_connector: null, onoff_charging: null, ...initial }));
  device.caps = caps;
  device.settings = { powertrain: 'ev', energy_ev: false, ...settings };
  device.cls = cls;
  device.energy = { batteries: ['OTHER'] };
  device.homey = { version };
  device.hasCapability = (id) => caps.has(id);
  device.addCapability = async (id) => { caps.set(id, null); };
  device.removeCapability = async (id) => { caps.delete(id); };
  device.getCapabilityValue = (id) => (caps.has(id) ? caps.get(id) : null);
  device.setCapabilityValue = async (id, value) => {
    if (!caps.has(id)) throw new Error(`Invalid Capability: ${id}`);
    if (id === 'ev_charging_state' && !EV_STATES.includes(value)) throw new Error(`invalid enum value ${value}`);
    caps.set(id, value);
  };
  device.getSetting = (k) => device.settings[k];
  device.getClass = () => device.cls;
  device.setClass = async (c) => { device.cls = c; };
  device.setEnergy = async (e) => { device.energy = e; };
  device.log = () => {};
  device.error = () => {};
  return device;
}

test('off by default: the car stays class other with its battery declaration', async () => {
  const device = makeDevice();
  await device._applyEnergyListing('ev');

  assert.equal(device.cls, 'other');
  assert.deepEqual(device.energy, { batteries: ['OTHER'] });
  assert.equal(device.hasCapability('ev_charging_state'), false);
});

test('turned on: listed as an EV in Homey Energy', async () => {
  const device = makeDevice({ settings: { energy_ev: true } });
  device.caps.set('onoff_connector', true);
  device.caps.set('onoff_charging', true);
  await device._applyEnergyListing('ev');

  assert.equal(device.cls, 'car');
  assert.deepEqual(device.energy, { electricCar: true });
  assert.equal(device.getCapabilityValue('ev_charging_state'), 'plugged_in_charging');
});

test('the value passed by onSettings wins over the saved one', async () => {
  const device = makeDevice({ settings: { energy_ev: false } });
  await device._applyEnergyListing('ev', true);
  assert.equal(device.cls, 'car');

  await device._applyEnergyListing('ev', false);
  assert.equal(device.cls, 'other');
  assert.deepEqual(device.energy, { batteries: ['OTHER'] });
  assert.equal(device.hasCapability('ev_charging_state'), false);
});

test('never listed for a petrol / diesel car', async () => {
  const device = makeDevice({ settings: { energy_ev: true, powertrain: 'ice' } });
  await device._applyEnergyListing('ice');

  assert.equal(device.cls, 'other');
  assert.deepEqual(device.energy, {});
  assert.equal(device.hasCapability('ev_charging_state'), false);
});

test('older Homey: listed without ev_charging_state', async () => {
  const device = makeDevice({ settings: { energy_ev: true }, version: '12.4.4' });
  await device._applyEnergyListing('ev');

  assert.deepEqual(device.energy, { electricCar: true });
  assert.equal(device.hasCapability('ev_charging_state'), false);
});

test('_updateEvChargingState follows the connector and keeps the last status', async () => {
  const device = makeDevice({ caps: { ev_charging_state: null } });

  device.caps.set('onoff_connector', true);
  device.caps.set('onoff_charging', false);
  await device._updateEvChargingState({ chargingstatus: 2 });
  assert.equal(device.getCapabilityValue('ev_charging_state'), 'plugged_in_paused');

  // A later partial update without chargingstatus keeps the pause.
  await device._updateEvChargingState({});
  assert.equal(device.getCapabilityValue('ev_charging_state'), 'plugged_in_paused');

  device.caps.set('onoff_charging', true);
  await device._updateEvChargingState({ chargingstatus: 0 });
  assert.equal(device.getCapabilityValue('ev_charging_state'), 'plugged_in_charging');

  device.caps.set('onoff_charging', false);
  device.caps.set('onoff_connector', false);
  await device._updateEvChargingState({ chargingstatus: 3 });
  assert.equal(device.getCapabilityValue('ev_charging_state'), 'plugged_out');
});

test('_updateEvChargingState leaves a car without the capability alone', async () => {
  const device = makeDevice();
  device.caps.set('onoff_connector', true);
  await device._updateEvChargingState({ chargingstatus: 0 });
  assert.equal(device.hasCapability('ev_charging_state'), false);
});

test('the setting is in the manifest, off by default', () => {
  for (const file of ['../app.json', '../drivers/mercedes-vehicle/driver.compose.json']) {
    const manifest = require(file);
    const driver = manifest.drivers ? manifest.drivers[0] : manifest;
    const setting = driver.settings.flatMap((g) => g.children || [g]).find((s) => s.id === 'energy_ev');
    assert.ok(setting, `${file} has energy_ev`);
    assert.equal(setting.type, 'checkbox');
    assert.equal(setting.value, false);
  }
});

test('no Norwegian left over in the manifest', () => {
  const text = JSON.stringify(require('../app.json'));
  assert.equal(/"no":/.test(text), false);
});

test('every translated text in the manifest is also in French', () => {
  const missing = [];
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    if (typeof o.en === 'string' && ('nl' in o || 'de' in o) && !o.fr) missing.push(o.en);
    Object.values(o).forEach(walk);
  };
  walk(require('../app.json'));
  assert.deepEqual(missing, []);
});

test('French locale has every key the English one has', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
  assert.deepEqual(keys(require('../locales/fr.json')).sort(), keys(require('../locales/en.json')).sort());
});
