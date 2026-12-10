'use strict';

/**
 * Convert legacy multi-work locations into one map_pin per attached work.
 * Idempotent: skips works that already have a pin. Empty locations (no works)
 * are deleted. Legacy location rows with converted works are removed after
 * their links are migrated.
 */
async function tableExists(db, name) {
  if (db.dialect === 'postgres') {
    const row = await db
      .prepare(
        `SELECT 1 AS ok FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = ?`
      )
      .get(name);
    return Boolean(row);
  }
  const row = await db
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(name);
  return Boolean(row);
}

async function migrateLocationsToPins(db) {
  if (!(await tableExists(db, 'map_pins'))) {
    return { converted: 0, skipped: 0, droppedEmpty: 0, removedLocations: 0 };
  }
  if (!(await tableExists(db, 'locations')) || !(await tableExists(db, 'location_works'))) {
    return { converted: 0, skipped: 0, droppedEmpty: 0, removedLocations: 0 };
  }

  const linked = await db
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
  let emptyCount = 0;
  let removedLocations = 0;

  await db.transaction(async (tx) => {
    const txPinExists = tx.prepare(`SELECT id FROM map_pins WHERE work_id = ?`);
    const txInsertPin = tx.prepare(
      `INSERT INTO map_pins
        (work_id, place_name, address, latitude, longitude, status, note, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    );
    const deleteLocation = tx.prepare(`DELETE FROM locations WHERE id = ?`);

    for (const row of linked) {
      if (await txPinExists.get(row.work_id)) {
        skipped += 1;
        continue;
      }
      await txInsertPin.run(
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

    const empty = await tx
      .prepare(
        `SELECT l.id FROM locations l
         WHERE NOT EXISTS (
           SELECT 1 FROM location_works lw WHERE lw.location_id = l.id
         )`
      )
      .all();
    for (const row of empty) {
      await deleteLocation.run(row.id);
    }
    emptyCount = empty.length;
    removedLocations = empty.length;

    const leftovers = await tx.prepare(`SELECT id FROM locations`).all();
    for (const loc of leftovers) {
      const works = await tx
        .prepare(`SELECT work_id FROM location_works WHERE location_id = ?`)
        .all(loc.id);
      let allPinned = works.length > 0;
      for (const w of works) {
        if (!(await txPinExists.get(w.work_id))) {
          allPinned = false;
          break;
        }
      }
      if (allPinned) {
        await deleteLocation.run(loc.id);
        removedLocations += 1;
      }
    }
  });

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