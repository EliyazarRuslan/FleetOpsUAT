/** A complete, signable statement (every field on the GIA SAS that the CCR fills). */
export function fullForm() {
  return {
    accident: {
      occurredAt: '2026-10-22T08:15:00+08:00',
      country: 'Singapore',
      location: 'PIE towards Changi, after Exit 9',
      gps: { lat: 1.3402, lng: 103.8721, accuracyM: 12 },
      vehicleNo: 'sba 1234-a',
    },
    driver: {
      name: 'Tan Ah Kow',
      nric: 's1234567d',
      dob: '1985-03-14',
      occupation: { kind: 'OUTDOOR', title: 'Technician' },
      licenceDate: '2005-06-01',
      gender: 'MALE',
      mobile: '+65 9123 4567',
      address: '1 Example Road #01-01 S123456',
      email: 'driver@example.com',
      relationshipToInsured: 'Employee of hirer',
      ownsOtherVehicle: true,
      otherVehicle: { plate: 'SGX1A', insurer: 'NTUC Income' },
    },
    conditions: {
      weather: 'RAINY',
      roadSurface: 'WET',
      injury: true,
      ambulanceCalled: false,
      foreignVehicle: false,
      videoAvailable: true,
      videoLink: 'https://example.com/clip.mp4',
      policeReport: true,
      policeStation: 'Bedok NPC',
      policeReportNo: 'E/20261022/1234',
      noticeOfIntendedProsecution: false,
      approachedByTouts: false,
      vehiclesInvolved: 2,
      passengers: [{ id: 'p1', name: 'Lim Mei', contact: '91234568' }],
    },
    parties: {
      thirdParties: [{
        id: 't1', plate: 'SKA9876B', vehicleMakeModel: 'Toyota Corolla', driverName: 'Ali',
        driverNric: 'T1234567J', address: '2 Other Road', contact: '98765432', insurer: 'AIG', other: '',
      }],
      injured: [{ id: 'i1', name: 'Ali', contact: '98765432', injury: 'Neck pain', hospital: 'CGH' }],
    },
    sketch: { mode: 'DRAWN', url: '/uploads/accidents/sketch-1.png', circumstances: 'TP rear-ended us at the lights.' },
    declaration: { pdpaAcknowledged: true, declarationAccepted: true, witnessedBy: 'CCR Ahmad' },
  };
}
