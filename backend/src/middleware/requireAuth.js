'use strict';

function requireAuth(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated() && req.user) {
    return next();
  }

  if (req.accepts('html') && !req.path.startsWith('/api/')) {
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl || '/admin'));
  }

  return res.status(401).json({ error: 'Authentication required.' });
}

function requireAdmin(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated() && req.user && req.user.role === 'admin') {
    return next();
  }

  if (req.accepts('html') && !req.path.startsWith('/api/')) {
    if (req.isAuthenticated && req.isAuthenticated()) {
      // Signed in but not admin — send to login without bouncing back into admin.
      return res.redirect('/login');
    }
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl || '/admin'));
  }

  if (req.isAuthenticated && req.isAuthenticated()) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  return res.status(401).json({ error: 'Authentication required.' });
}

module.exports = { requireAuth, requireAdmin };
