'use strict';

/**
 * Seed one demo pin per sample work. Never updates an existing work_id pin,
 * so admin unpublish/delete wins across Render /tmp resets.
 *
 * W004 and W008 intentionally share the same coordinates so the public map
 * can demo separate overlapping pins.
 */
const SAMPLE_PINS = [
  {
    workExternalId: 'W001',
    place_name: 'Sample · Bristol Park Street',
    address: 'Park Street, Bristol, UK',
    latitude: 51.4545,
    longitude: -2.6005,
    status: 'published',
  },
  {
    workExternalId: 'W002',
    place_name: 'Sample · Bristol Stokes Croft',
    address: 'Stokes Croft, Bristol, UK',
    latitude: 51.4628,
    longitude: -2.5895,
    status: 'published',
  },
  {
    workExternalId: 'W004',
    place_name: 'Sample · London Finsbury Park',
    address: 'Hornsey Road, London, UK',
    latitude: 51.5612,
    longitude: -0.117,
    status: 'published',
  },
  {
    workExternalId: 'W008',
    place_name: 'Sample · London Finsbury Park (overlap demo)',
    address: 'Hornsey Road, London, UK',
    latitude: 51.5612,
    longitude: -0.117,
    status: 'published',
  },
  {
    workExternalId: 'W011',
    place_name: 'Sample draft · São Paulo',
    address: 'Centro Histórico, São Paulo, Brazil',
    latitude: -23.5505,
    longitude: -46.6333,
    status: 'draft',
  },
];

function seedMapPins(db, options = {}) {
  if (process.env.SEED_LOCATIONS === '0' || process.env.SEED_MAP_PINS === '0' || options.disabled) {
    return { inserted: 0, skipped: 0 };
  }

  const samples = options.samples || SAMPLE_PINS;
  const findWork = db.prepare(`SELECT id FROM works WHERE external_id = ?`);
  const pinExists = db.prepare(`SELECT 1 AS ok FROM map_pins WHERE work_id = ?`);
  const insert = db.prepare(
    `INSERT INTO map_pins
      (work_id, place_name, address, latitude, longitude, status, note, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  );

  let inserted = 0;
  let skipped = 0;

  const tx = db.transaction(() => {
    for (const sample of samples) {
      const work = findWork.get(sample.workExternalId);
      if (!work) {
        skipped += 1;
        continue;
      }
      if (pinExists.get(work.id)) {
        skipped += 1;
        continue;
      }
      insert.run(
        work.id,
        sample.place_name || null,
        sample.address || null,
        sample.latitude,
        sample.longitude,
        sample.status === 'published' ? 'published' : 'draft',
        sample.note || null
      );
      inserted += 1;
    }
  });

  tx();

  if (inserted > 0) {
    console.log(`[db] Seeded ${inserted} map pin${inserted === 1 ? '' : 's'}`);
  }

  return { inserted, skipped, samples: samples.length };
}

module.exports = {
  seedMapPins,
  SAMPLE_PINS,
  // Back-compat for older require sites during the transition.
  seedLocations: seedMapPins,
  SAMPLE_LOCATIONS: SAMPLE_PINS,
};
