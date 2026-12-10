'use strict';

const express = require('express');
const passport = require('passport');
const { googleOAuthEnabled } = require('../auth');

function createAuthRouter() {
  const router = express.Router();

  router.get('/status', async (req, res, next) => {
    res.json({
      authenticated: Boolean(req.isAuthenticated && req.isAuthenticated()),
      user: req.user
        ? { id: req.user.id, email: req.user.email, name: req.user.name, role: req.user.role }
        : null,
      googleOAuth: googleOAuthEnabled(),
    });
  });

  router.post('/login', (req, res, next) => {
    passport.authenticate('local', (err, user, info) => {
      if (err) return next(err);
      if (!user) {
        return res.status(401).json({ error: (info && info.message) || 'Login failed.' });
      }
      req.logIn(user, (loginErr) => {
        if (loginErr) return next(loginErr);
        return res.json({
          ok: true,
          user: { id: user.id, email: user.email, name: user.name, role: user.role },
        });
      });
    })(req, res, next);
  });

  router.post('/logout', (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err);
      req.session.destroy(() => {
        res.clearCookie('murallery.sid');
        res.json({ ok: true });
      });
    });
  });

  router.get('/google', (req, res, next) => {
    if (!googleOAuthEnabled()) {
      return res.status(503).send('Google OAuth is not configured.');
    }
    passport.authenticate('google', {
      scope: ['profile', 'email'],
      prompt: 'select_account',
    })(req, res, next);
  });

  router.get(
    '/google/callback',
    (req, res, next) => {
      if (!googleOAuthEnabled()) {
        return res.redirect('/login?error=google_disabled');
      }
      passport.authenticate('google', {
        failureRedirect: '/login?error=google_denied',
      })(req, res, next);
    },
    (req, res) => {
      res.redirect('/admin');
    }
  );

  return router;
}

module.exports = { createAuthRouter };
