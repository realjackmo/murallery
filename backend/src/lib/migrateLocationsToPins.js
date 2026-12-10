'use strict';

/**
 * Convert legacy multi-work locations into one map_pin per attached work.
 * Idempotent: skips works that already have a pin. Empty locations (no works)
 * are deleted. Legacy location rows with converted works are removed after
 * their links are migrated.
 */
function tableExists(db, name) {
  const row = db
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(name);
  return Boolean(row);
}

function migrateLocationsToPins(db) {
  if (!tableExists(db, 'map_pins')) {
    return { converted: 0, skipped: 0, droppedEmpty: 0, removedLocations: 0 };
  }
  if (!tableExists(db, 'locations') || !tableExists(db, 'location_works')) {
    return { converted: 0, skipped: 0, droppedEmpty: 0, removedLocations: 0 };
  }

  const pinExists = db.prepare(`SELECT id FROM map_pins WHERE work_id = ?`);
  const insertPin = db.prepare(
    `INSERT INTO map_pins
      (work_id, place_name, address, latitude, longitude, status, note, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  );
  const linked = db
    .prepare(
      `SELECT lw.work_id, lw.note AS link_note, lw.sort_order,
              l.id AS location_id, l.name, l.address, l.latitude, l.longitude, l.status
       FROM location_works lw
       JOIN locations l ON l.id = lw.location_id
       ORDER BY l.id ASC, lw.sort_order ASC, lw.id ASC`
    )
    .all();

  let converted = 0;
  let skipped = 0;

  const tx = db.transaction(() => {
    for (const row of linked) {
      if (pinExists.get(row.work_id)) {
        skipped += 1;
        continue;
      }
      insertPin.run(
        row.work_id,
        row.name || null,
        row.address || null,
        row.latitude,
        row.longitude,
        row.status === 'published' ? 'published' : 'draft',
        row.link_note || null
      );
      converted += 1;
    }

    // Drop empty locations (no attached works).
    const empty = db
      .prepare(
        `SELECT l.id FROM locations l
         WHERE NOT EXISTS (
           SELECT 1 FROM location_works lw WHERE lw.location_id = l.id
         )`
      )
      .all();
    const deleteLocation = db.prepare(`DELETE FROM locations WHERE id = ?`);
    for (const row of empty) {
      deleteLocation.run(row.id);
    }

    // Remove locations that were fully represented as pins (all their works
    // now have pins). Keeps migration re-runnable and clears multi-work model.
    const leftovers = db.prepare(`SELECT id FROM locations`).all();
    let removedLocations = empty.length;
    for (const loc of leftovers) {
      const works = db
        .prepare(`SELECT work_id FROM location_works WHERE location_id = ?`)
        .all(loc.id);
      const allPinned = works.every((w) => pinExists.get(w.work_id));
      if (allPinned) {
        deleteLocation.run(loc.id);
        removedLocations += 1;
      }
    }

    return { emptyCount: empty.length, removedLocations };
  });

  const { emptyCount, removedLocations } = tx();

  if (converted > 0 || removedLocations > 0) {
    console.log(
      `[db] Migrated ${converted} map pin${converted === 1 ? '' : 's'} from locations` +
        ` (skipped ${skipped}, removed ${removedLocations} legacy location row${
          removedLocations === 1 ? '' : 's'
        })`
    );
  }

  return {
    converted,
    skipped,
    droppedEmpty: emptyCount,
    removedLocations,
  };
}

module.exports = { migrateLocationsToPins, tableExists };
