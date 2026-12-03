'use strict';

/**
 * #95: a lock/unlock command the car refuses after Mercedes accepted it must
 * not leave the `locked` capability showing the refused state.
 *
 * Drives the real device code: the lock status arrives through
 * _applyCapabilityUpdate as it would from the push connection, and the
 * failure through onCommandFailed as the session delivers it.
 */

const test = require('node:test');
const assert = require('node:assert');

function loadDeviceClass() {
  const homeyPath = require.resolve('homey');
  require.cache[homeyPath] = {
    id: homeyPath, filename: homeyPath, loaded: true, exports: { Device: class {} },
  };
  return require('../drivers/mercedes-vehicle/device');
}

function makeDevice() {
  const MercedesVehicleDevice = loadDeviceClass();
  const device = Object.create(MercedesVehicleDevice.prototype);
  const capabilities = {};
  const store = {};
  device.capabilities = capabilities;
  device.triggered = [];
  device.logs = [];
  device.log = (...args) => device.logs.push(args.join(' '));
  device.error = (...args) => device.logs.push(args.join(' '));
  device.hasCapability = () => true;
  device.addCapability = async () => {};
  device.getCapabilityValue = (id) => capabilities[id];
  device.setCapabilityValue = async (id, value) => { capabilities[id] = value; };
  device.getStoreValue = (key) => store[key];
  device.setStoreValue = async (key, value) => { store[key] = value; };
  device.getSettings = () => ({});
  device.setWarning = async () => {};
  device.unsetWarning = async () => {};
  device.homey = {
    __: (key) => key,
    app: { log() {}, error() {} },
    flow: {
      getDeviceTriggerCard: (id) => ({
        trigger: async () => { device.triggered.push(id); },
      }),
    },
  };
  return device;
}

const failure = (commandName) => ({
  requestId: 'req-1', commandName, code: 'RIS_INACTIVE_SERVICES', message: '',
});

test('a refused lock puts back the unlocked state the car reported', async () => {
  const device = makeDevice();
  await device._applyCapabilityUpdate({ doorlockstatusvehicle: 0 });
  assert.strictEqual(device.capabilities.locked, false);

  // The lock path sets the capability as soon as Mercedes accepts.
  await device.setCapabilityValue('locked', true);
  device.triggered.length = 0;

  await device.onCommandFailed(failure('doorsLock'));

  assert.strictEqual(device.capabilities.locked, false);
  assert.deepStrictEqual(device.triggered, ['command_failed'],
    'the car did not change state, so no vehicle_locked/unlocked trigger');
});

test('a refused unlock puts back the locked state the car reported', async () => {
  const device = makeDevice();
  await device._applyCapabilityUpdate({ doorlockstatusvehicle: 2 });
  assert.strictEqual(device.capabilities.locked, true);

  await device.setCapabilityValue('locked', false);
  device.triggered.length = 0;

  await device.onCommandFailed(failure('doorsUnlock'));

  assert.strictEqual(device.capabilities.locked, true);
  assert.deepStrictEqual(device.triggered, ['command_failed']);
});

test('with no lock status ever reported, a refused command is undone', async () => {
  const lockDevice = makeDevice();
  await lockDevice.setCapabilityValue('locked', true);
  await lockDevice.onCommandFailed(failure('doorsLock'));
  assert.strictEqual(lockDevice.capabilities.locked, false);

  const unlockDevice = makeDevice();
  await unlockDevice.setCapabilityValue('locked', false);
  await unlockDevice.onCommandFailed(failure('doorsUnlock'));
  assert.strictEqual(unlockDevice.capabilities.locked, true);
});

test('another command failing leaves the lock state alone', async () => {
  const device = makeDevice();
  await device._applyCapabilityUpdate({ doorlockstatusvehicle: 0 });
  await device.setCapabilityValue('locked', true);

  await device.onCommandFailed(failure('windowsClose'));

  assert.strictEqual(device.capabilities.locked, true);
});

test('a failure to restore the lock state does not stop the trigger', async () => {
  const device = makeDevice();
  device.setCapabilityValue = async () => { throw new Error('capability gone'); };
  device.capabilities.locked = true;

  await device.onCommandFailed(failure('doorsLock'));

  assert.deepStrictEqual(device.triggered, ['command_failed']);
});
