'use strict';

/**
 * Homey's `ev_charging_state` for a car, from what the app already tracks.
 *
 * Homey Energy (12.4.5+) lists a device of class `car` with
 * `energy.electricCar` as an electric vehicle, showing its state of charge
 * (`measure_battery`) and this enum: plugged_out, plugged_in,
 * plugged_in_charging, plugged_in_discharging, plugged_in_paused.
 *
 * Inputs are the values the device already keeps up to date:
 * - connected: onoff_connector (charge coupler is anything but Disconnected)
 * - charging:  onoff_charging (chargingactive, else chargingstatus, else power)
 * - status:    the raw Mercedes chargingstatus code, when the car sent one
 *
 * Returns null when nothing is known yet, so the tile is not filled with a
 * guess before the car's first report.
 */

// Mercedes chargingstatus codes (see the statusMap in device.js)
const STATUS_UNPLUGGED = '3';
const STATUS_CHARGE_BREAK = '2';
const STATUS_DISCHARGING = '7';

function evChargingState({ connected, charging, status } = {}) {
  const code = status === undefined || status === null ? null : String(status);

  if (charging === true) return 'plugged_in_charging';
  if (code === STATUS_DISCHARGING) return 'plugged_in_discharging';

  if (connected === false || code === STATUS_UNPLUGGED) return 'plugged_out';
  if (connected !== true) return null;

  if (code === STATUS_CHARGE_BREAK) return 'plugged_in_paused';
  return 'plugged_in';
}

module.exports = { evChargingState };
