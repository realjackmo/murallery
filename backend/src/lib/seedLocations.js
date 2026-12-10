'use strict';

/**
 * Insert demo map locations when missing. Never updates an existing slug, so
 * admin unpublish/delete/edit wins across Render /tmp resets.
 */
const SAMPLE_LOCATIONS = [
  {
    slug: 'sample-bristol-park-street',
    name: 'Sample · Bristol Park Street',
    description:
      'Demo pin for the public map. Banksy works around Park Street and the city centre. Marked as a sample so you can unpublish or delete it safely.',
    address: 'Park Street, Bristol, UK',
    latitude: 51.4545,
    longitude: -2.6005,
    status: 'published',
    workExternalIds: ['W001', 'W002', 'W003'],
  },
  {
    slug: 'sample-london-shoreditch',
    name: 'Sample · London street art walk',
    description:
      'Demo cluster for London. Attach or detach works in admin; this seed only runs when the slug is missing.',
    address: 'Shoreditch High Street, London, UK',
    latitude: 51.5246,
    longitude: -0.078,
    status: 'published',
    workExternalIds: ['W004', 'W008'],
  },
  {
    slug: 'sample-sao-paulo-draft',
    name: 'Sample draft · São Paulo centro',
    description:
      'Unpublished demo location. Seeds as draft so a cold start cannot push it live after an admin left it unpublished (slug already present) or while still draft.',
    address: 'Centro Histórico, São Paulo, Brazil',
    latitude: -23.5505,
    longitude: -46.6333,
    status: 'draft',
    workExternalIds: ['W011', 'W012'],
  },
];

function seedLocations(db, options = {}) {
  if (process.env.SEED_LOCATIONS === '0' || options.disabled) {
    return { inserted: 0, skipped: 0 };
  }

  const samples = options.samples || SAMPLE_LOCATIONS;
  const exists = db.prepare(`SELECT 1 AS ok FROM locations WHERE slug = ?`);
  const insertLocation = db.prepare(
    `INSERT INTO locations
      (slug, name, description, address, latitude, longitude, status, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  );
  const findWork = db.prepare(`SELECT id FROM works WHERE external_id = ?`);
  const linkWork = db.prepare(
    `INSERT OR IGNORE INTO location_works (location_id, work_id, note, sort_order)
     VALUES (?, ?, ?, ?)`
  );

  let inserted = 0;
  let skipped = 0;

  const tx = db.transaction(() => {
    for (const sample of samples) {
      if (exists.get(sample.slug)) {
        skipped += 1;
        continue;
      }

      const info = insertLocation.run(
        sample.slug,
        sample.name,
        sample.description || '',
        sample.address || null,
        sample.latitude,
        sample.longitude,
        sample.status === 'published' ? 'published' : 'draft'
      );
      const locationId = info.lastInsertRowid;
      const refs = Array.isArray(sample.workExternalIds) ? sample.workExternalIds : [];
      refs.forEach((externalId, index) => {
        const work = findWork.get(externalId);
        if (!work) return;
        linkWork.run(locationId, work.id, null, index);
      });
      inserted += 1;
    }
  });

  tx();

  if (inserted > 0) {
    console.log(`[db] Seeded ${inserted} map location${inserted === 1 ? '' : 's'}`);
  }

  return { inserted, skipped, samples: samples.length };
}

module.exports = {
  seedLocations,
  SAMPLE_LOCATIONS,
};
