'use strict';

const fs = require('fs');
const path = require('path');
const { resolveDbPath } = require('../db');

function resolveUploadsDir() {
  const dir = path.join(path.dirname(resolveDbPath()), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'artists'), { recursive: true });
  return dir;
}

module.exports = { resolveUploadsDir };
