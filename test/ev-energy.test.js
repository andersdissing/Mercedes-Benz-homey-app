'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { evChargingState } = require('../lib/ev-charging-state');

/**
 * Homey Energy: an electric Mercedes is listed as an EV (class car,
 * energy.electricCar, ev_charging_state) once it reports a state of charge.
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

function makeDevice({ caps: initial = {}, store = {}, cls = 'other' } = {}) {
  const homeyPath = require.resolve('homey');
  require.cache[homeyPath] = { id: homeyPath, filename: homeyPath, loaded: true, exports: { Device: class {} } };
  const MercedesVehicleDevice = require('../drivers/mercedes-vehicle/device');
  const device = Object.create(MercedesVehicleDevice.prototype);

  const caps = new Map(Object.entries({ measure_battery: null, onoff_connector: null, onoff_charging: null, ...initial }));
  device.caps = caps;
  device.store = { ...store };
  device.cls = cls;
  device.energy = { batteries: ['OTHER'] };
  device.hasCapability = (id) => caps.has(id);
  device.addCapability = async (id) => { caps.set(id, null); };
  device.getCapabilityValue = (id) => (caps.has(id) ? caps.get(id) : null);
  device.setCapabilityValue = async (id, value) => {
    if (!caps.has(id)) throw new Error(`Invalid Capability: ${id}`);
    if (id === 'ev_charging_state' && !EV_STATES.includes(value)) throw new Error(`invalid enum value ${value}`);
    caps.set(id, value);
  };
  device.getStoreValue = (k) => device.store[k];
  device.setStoreValue = async (k, v) => { device.store[k] = v; };
  device.getClass = () => device.cls;
  device.setClass = async (c) => { device.cls = c; };
  device.getEnergy = () => device.energy;
  device.setEnergy = async (e) => { device.energy = e; };
  device.log = () => {};
  device.error = () => {};
  return device;
}

test('_enableElectricCar lists the car as an EV and remembers it', async () => {
  const device = makeDevice();
  await device._enableElectricCar();

  assert.equal(device.cls, 'car');
  assert.deepEqual(device.energy, { electricCar: true });
  assert.ok(device.hasCapability('ev_charging_state'));
  assert.equal(device.store.electricCar, true);

  // A second call in the same run does nothing more.
  device.energy = 'untouched';
  await device._enableElectricCar();
  assert.equal(device.energy, 'untouched');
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
