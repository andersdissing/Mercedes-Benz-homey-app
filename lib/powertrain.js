'use strict';

/**
 * Whether a car is electric or combustion, and which capabilities follow.
 *
 * Kept out of device.js so it can be tested: requiring a driver or device file
 * outside Homey fails with `Class extends value undefined`.
 *
 * Every car used to be paired as an EV - `measure_battery` in the manifest and
 * `energy.batteries` on the driver - so a diesel GLC was modelled as a battery
 * device sitting at 0% and Homey raised a low-battery alert for it (#79).
 *
 * The owner says which it is, in the `powertrain` device setting. Detecting it
 * was tried - from what `/v1/vehicle/{vin}/capabilities` says the car can be
 * commanded to do - and called the reporter's diesel GLC 220d electric, so it
 * was taken out. Electric is the default because it is what every car was
 * before: it keeps every capability, and a petrol or diesel owner switches to
 * Petrol / diesel once.
 */

const EV = 'ev';
const ICE = 'ice';

/**
 * The capabilities only an electric or plug-in hybrid car has. This is the
 * only set the powertrain gates: fuel, AdBlue and auxheat stay on every car,
 * because this issue is a diesel showing a battery and stripping fuel tiles
 * off a BEV is a separate, riskier change.
 *
 * `measure_battery` is deliberately not in the driver manifest either: Homey's
 * publish validation demands a driver-level `energy.batteries` for any driver
 * declaring it, which is exactly the declaration that makes every car a
 * battery device. The device adds the capability and calls `setEnergy()` for
 * itself once this module has said which kind of car it is.
 */
const EV_CAPABILITIES = [
  'measure_battery',
  'measure_max_soc',
  'measure_range_electric',
  'measure_battery_temperature',
  'measure_charge_power',
  'onoff_charging',
  'onoff_connector',
  'text_charging_status',
  'text_charge_program',
  'text_end_charge_time',
  'text_connector_status'
];

/**
 * The read-only text under the Powertrain dropdown. A `label` setting's value
 * must be a plain string in the manifest, so the manifest carries the English
 * one and the device writes the owner's language over it on start - see
 * MercedesVehicleDevice._showPowertrainInfo().
 */
const POWERTRAIN_INFO = {
  en: 'Takes effect when you save. Petrol / diesel removes the battery level, electric range and charging values and stops low-battery alerts; fuel, AdBlue and the 12 V battery stay. Their Insights history is deleted and flows using them stop working. Switching back to Electric brings them back, empty.',
  nl: 'Wordt toegepast zodra u opslaat. Benzine / diesel verwijdert accuniveau, elektrische actieradius en laadwaarden en stopt waarschuwingen voor een lage accu; brandstof, AdBlue en de 12V-accu blijven. Hun Insights-geschiedenis wordt gewist en flows die ze gebruiken werken niet meer. Terug naar Elektrisch brengt ze terug, zonder eerdere waarden.',
  de: 'Wird beim Speichern übernommen. Benzin / Diesel entfernt Batteriestand, elektrische Reichweite und Ladewerte und beendet Warnungen wegen niedriger Batterie; Kraftstoff, AdBlue und die 12V-Batterie bleiben. Ihr Insights-Verlauf wird gelöscht und Flows damit funktionieren nicht mehr. Zurück auf Elektro bringt sie zurück, ohne frühere Werte.',
  fr: "Appliqué à l'enregistrement. Essence / diesel retire le niveau de batterie, l'autonomie électrique et les valeurs de recharge, et arrête les alertes de batterie faible ; le carburant, l'AdBlue et la batterie 12 V restent. Leur historique Insights est supprimé et les Flows qui les utilisent ne fonctionnent plus. Repasser en Électrique les rétablit, sans les valeurs précédentes."
};

/**
 * The `powertrain` setting as a verdict. Anything but Petrol / diesel is
 * electric, including `auto`, which devices set up by an earlier test build
 * still carry from when detection was an option.
 *
 * @param {string} [setting]
 * @returns {'ev'|'ice'}
 */
function resolvePowertrain(setting) {
  return setting === ICE ? ICE : EV;
}

/**
 * Which capabilities belong on the device, and whether Homey should treat it
 * as a battery-powered device - the declaration that raises the low-battery
 * alert.
 *
 * @param {'ev'|'ice'} powertrain
 * @returns {{add: string[], remove: string[], batteries: boolean}}
 */
function capabilityPlan(powertrain) {
  const ev = powertrain !== ICE;

  return {
    add: ev ? [...EV_CAPABILITIES] : [],
    remove: ev ? [] : [...EV_CAPABILITIES],
    batteries: ev
  };
}

module.exports = {
  EV,
  ICE,
  EV_CAPABILITIES,
  POWERTRAIN_INFO,
  resolvePowertrain,
  capabilityPlan
};
