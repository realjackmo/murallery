'use strict';

const bcrypt = require('bcrypt');
const passport = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { BCRYPT_ROUNDS } = require('./db');

function configurePassport(db) {
  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser((id, done) => {
    try {
      const user = db.prepare(
        `SELECT id, email, name, role, google_id FROM users WHERE id = ?`
      ).get(id);
      done(null, user || false);
    } catch (err) {
      done(err);
    }
  });

  passport.use(
    new LocalStrategy(
      { usernameField: 'email', passwordField: 'password' },
      (email, password, done) => {
        try {
          const user = db
            .prepare(`SELECT * FROM users WHERE email = ? COLLATE NOCASE`)
            .get(String(email || '').trim().toLowerCase());

          if (!user || !user.password_hash) {
            return done(null, false, { message: 'Invalid email or password.' });
          }

          const ok = bcrypt.compareSync(password, user.password_hash);
          if (!ok) {
            return done(null, false, { message: 'Invalid email or password.' });
          }

          return done(null, {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
          });
        } catch (err) {
          return done(err);
        }
      }
    )
  );

  const clientID = process.env.GOOGLE_CLIENT_ID || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
  const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

  if (clientID && clientSecret) {
    passport.use(
      new GoogleStrategy(
        {
          clientID,
          clientSecret,
          callbackURL: `${baseUrl}/auth/google/callback`,
        },
        (accessToken, refreshToken, profile, done) => {
          try {
            const googleId = profile.id;
            const email = (profile.emails && profile.emails[0] && profile.emails[0].value
              ? profile.emails[0].value
              : ''
            ).toLowerCase();
            const name = profile.displayName || null;

            if (!email) {
              return done(null, false, { message: 'Google account has no email.' });
            }

            let user = db
              .prepare(`SELECT * FROM users WHERE google_id = ?`)
              .get(googleId);

            if (!user) {
              user = db
                .prepare(`SELECT * FROM users WHERE email = ? COLLATE NOCASE`)
                .get(email);

              if (user) {
                db.prepare(
                  `UPDATE users SET google_id = ?, name = COALESCE(name, ?) WHERE id = ?`
                ).run(googleId, name, user.id);
                user.google_id = googleId;
              } else {
                // Only allow Google login for existing admin accounts.
                // First-time Google users are rejected unless they match ADMIN_EMAIL
                // and no users exist yet (bootstrap edge), or an admin already exists
                // with that email.
                const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
                const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

                if (userCount === 0 && adminEmail && email === adminEmail) {
                  const info = db
                    .prepare(
                      `INSERT INTO users (email, google_id, name, role)
                       VALUES (?, ?, ?, 'admin')`
                    )
                    .run(email, googleId, name);
                  user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(info.lastInsertRowid);
                } else {
                  return done(null, false, {
                    message:
                      'No admin account for this Google email. Ask an existing admin to add you, or sign in with email/password.',
                  });
                }
              }
            }

            return done(null, {
              id: user.id,
              email: user.email,
              name: user.name || name,
              role: user.role,
            });
          } catch (err) {
            return done(err);
          }
        }
      )
    );
  } else {
    console.warn(
      '[auth] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set — Google OAuth disabled.'
    );
  }

  return passport;
}

function hashPassword(password) {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

function googleOAuthEnabled() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

module.exports = {
  configurePassport,
  hashPassword,
  googleOAuthEnabled,
};
