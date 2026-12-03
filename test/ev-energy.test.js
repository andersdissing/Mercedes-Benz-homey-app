'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { evChargingState } = require('../lib/ev-charging-state');

/**
 * Homey Energy: an electric Mercedes is listed as an EV (class car,
 * energy.electricCar, ev_charging_state) when the owner turns on the
 * list_in_energy setting - off by default.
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

function makeDevice({ caps: initial = {}, settings: saved = {}, cls = 'car' } = {}) {
  const homeyPath = require.resolve('homey');
  require.cache[homeyPath] = { id: homeyPath, filename: homeyPath, loaded: true, exports: { Device: class {} } };
  const MercedesVehicleDevice = require('../drivers/mercedes-vehicle/device');
  const device = Object.create(MercedesVehicleDevice.prototype);

  const caps = new Map(Object.entries({ measure_battery: null, onoff_connector: null, onoff_charging: null, ...initial }));
  device.caps = caps;
  device.settings = { powertrain: 'ev', ...saved };
  device.cls = cls;
  device.energy = { batteries: ['OTHER'] };
  device.homey = { i18n: { getLanguage: () => 'en' } };
  device.hasCapability = (id) => caps.has(id);
  device.addCapability = async (id) => { caps.set(id, null); };
  device.removeCapability = async (id) => { caps.delete(id); };
  device.setCapabilityOptions = async () => {};
  device.registerCapabilityListener = () => {};
  device.getCapabilityValue = (id) => (caps.has(id) ? caps.get(id) : null);
  device.setCapabilityValue = async (id, value) => {
    if (!caps.has(id)) throw new Error(`Invalid Capability: ${id}`);
    if (id === 'ev_charging_state' && !EV_STATES.includes(value)) throw new Error(`invalid enum value ${value}`);
    caps.set(id, value);
  };
  device.getSetting = (k) => device.settings[k];
  device.setSettings = async (v) => { Object.assign(device.settings, v); };
  device.getClass = () => device.cls;
  device.setClass = async (c) => { device.cls = c; };
  device.setEnergy = async (e) => { device.energy = e; };
  device.log = () => {};
  device.error = () => {};
  return device;
}

test('the Homey Energy listing is off by default', () => {
  const manifest = require('../app.json');
  const settings = [];
  const walk = (list) => list.forEach((s) => { settings.push(s); if (s.children) walk(s.children); });
  walk(manifest.drivers.find((d) => d.id === 'mercedes-vehicle').settings);

  const toggle = settings.find((s) => s.id === 'list_in_energy');
  assert.ok(toggle, 'list_in_energy setting exists');
  assert.equal(toggle.type, 'checkbox');
  assert.equal(toggle.value, false);
});

test('an electric car is not listed as an EV until the owner turns it on', async () => {
  const device = makeDevice();
  await device._applyPowertrainCapabilities(device._resolvePowertrain());

  assert.deepEqual(device.energy, { batteries: ['OTHER'] });
  assert.equal(device.hasCapability('ev_charging_state'), false);
});

test('turning the setting on lists the car at once, though Homey has not saved it yet', async () => {
  const device = makeDevice({ settings: { list_in_energy: false } });
  await device.onSettings({
    oldSettings: { powertrain: 'ev', list_in_energy: false },
    newSettings: { powertrain: 'ev', list_in_energy: true },
    changedKeys: ['list_in_energy'],
  });

  assert.deepEqual(device.energy, { electricCar: true });
  assert.ok(device.hasCapability('ev_charging_state'));
  assert.ok(device.hasCapability('measure_battery'));
});

test('turning it off again takes the car out of Homey Energy', async () => {
  const device = makeDevice({ settings: { list_in_energy: true }, caps: { ev_charging_state: 'plugged_in' } });
  device.energy = { electricCar: true };
  await device.onSettings({
    oldSettings: { powertrain: 'ev', list_in_energy: true },
    newSettings: { powertrain: 'ev', list_in_energy: false },
    changedKeys: ['list_in_energy'],
  });

  assert.deepEqual(device.energy, { batteries: ['OTHER'] });
  assert.equal(device.hasCapability('ev_charging_state'), false);
});

test('a petrol / diesel car is never listed, even with the setting on', async () => {
  const device = makeDevice({ settings: { powertrain: 'ice', list_in_energy: true } });
  await device._applyPowertrainCapabilities(device._resolvePowertrain());

  assert.deepEqual(device.energy, {});
  assert.equal(device.hasCapability('ev_charging_state'), false);
  assert.equal(device.hasCapability('measure_battery'), false);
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
