import express from 'express';
import { createServer as createViteServer } from 'vite';
import { initializeApp as initAdminApp, getApps as getAdminApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import firebaseConfig from './firebase-applet-config.json';

// Initialize Firebase Admin for secure ID token verification
if (getAdminApps().length === 0) {
  try {
    initAdminApp({
      projectId: firebaseConfig.projectId,
    });
  } catch (err) {
    console.warn('[FirebaseAdmin] Init warning:', err);
  }
}

const AUTHORIZED_ADMIN_UID = 'VX25QiJsTyOdgqhjtdLeIlWQmDi2';
const OFFICER_UID = 'JSNHBxBRlxXWdQcdwYfctRF2du63';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ limit: '10mb', extended: true }));

  // Trusted server time endpoint in Sri Lankan Standard Time (Asia/Colombo, UTC+05:30)
  app.get('/api/server-time', (_req, res) => {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const map: Record<string, string> = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }

    const year = map.year || String(now.getUTCFullYear());
    const month = map.month || '01';
    const day = map.day || '01';
    const hour = map.hour === '24' ? '00' : (map.hour || '00');
    const minute = map.minute || '00';
    const second = map.second || '00';

    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.json({
      year,
      date: `${year}-${month}-${day}`,
      time: `${hour}:${minute}:${second}`,
      timeZone: 'Asia/Colombo',
      isoUtc: now.toISOString(),
    });
  });

  // Admin-only Officer password management endpoint.
  // Hardcoded fallback passwords and plaintext disk storage (.officer_pwd) have been removed.
  app.post('/api/admin/set-officer-password', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized: Missing or malformed Bearer token' });
      }

      const token = authHeader.slice(7).trim();
      if (!token) {
        return res.status(401).json({ error: 'Unauthorized: Empty Bearer token' });
      }

      let decodedToken;
      try {
        decodedToken = await getAdminAuth().verifyIdToken(token);
      } catch {
        return res.status(401).json({
          error: 'Unauthorized: Invalid or expired Firebase ID token',
        });
      }

      if (decodedToken.uid !== AUTHORIZED_ADMIN_UID) {
        return res.status(403).json({
          error: 'Forbidden: Only the Council Administrator can manage Officer credentials.',
        });
      }

      const { password } = req.body || {};
      if (!password || typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({
          error: 'Bad Request: Password must be at least 8 characters long.',
        });
      }

      // Option 1: Proxy to configured external Cloud Function endpoint if set in server env
      const functionUrl = process.env.OFFICER_PASSWORD_FUNCTION_URL?.trim();
      if (functionUrl) {
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(functionUrl);
        } catch {
          return res.status(500).json({ error: 'Server configuration error: Invalid function URL.' });
        }
        if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
          return res.status(500).json({ error: 'Server configuration error: Unsupported URL protocol.' });
        }
        const upstream = await fetch(parsedUrl.toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ password }),
        });
        const upstreamData = await upstream.json().catch(() => ({}));
        return res.status(upstream.status).json(upstreamData);
      }

      // Option 2: Direct Firebase Admin Auth update (requires project IAM permissions)
      try {
        await getAdminAuth().updateUser(OFFICER_UID, { password });
        return res.json({
          success: true,
          message: 'Officer password updated successfully via Firebase Admin Authentication.',
          officerUid: OFFICER_UID,
        });
      } catch (adminErr) {
        console.warn('[AdminAuth] Direct Admin SDK updateUser unavailable:', adminErr instanceof Error ? adminErr.message : String(adminErr));
        return res.status(501).json({
          error:
            'Secure password updates require deploying the manageOfficerPassword Cloud Function (or setting OFFICER_PASSWORD_FUNCTION_URL / IAM service credentials). Insecure hardcoded fallback passwords and plaintext disk storage have been disabled.',
        });
      }
    } catch (err) {
      console.error('[AdminAuthServer] Unhandled error in set-officer-password:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({
        error: 'Internal Server Error while updating Officer password.',
      });
    }
  });

  // Unused unauthenticated local-disk signed PDF routes are disabled for security.
  // Signed agreement PDFs are managed via authenticated Firestore ('agreementPdfs') / central DMS.
  // Existing files in data/signed_agreements (if any) are never deleted or modified.
  const disabledPdfRouteHandler = (_req: express.Request, res: express.Response) => {
    return res.status(410).json({
      error:
        'Local-disk signed PDF endpoints are disabled. Signed agreement PDFs are served through authenticated Firestore storage.',
    });
  };

  app.get('/api/agreements/signed-pdfs/summary', disabledPdfRouteHandler);
  app.get('/api/agreements/:id/signed-pdf/meta', disabledPdfRouteHandler);
  app.get('/api/agreements/:id/signed-pdf', disabledPdfRouteHandler);
  app.post('/api/agreements/:id/signed-pdf', disabledPdfRouteHandler);
  app.delete('/api/agreements/:id/signed-pdf', disabledPdfRouteHandler);

  // Serve built static frontend in production when dist/ exists; mount Vite middleware in development.
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distIndex)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(distIndex);
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  let port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  let host = '0.0.0.0';

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) {
      const p = parseInt(args[i + 1], 10);
      if (!isNaN(p)) port = p;
      i++;
    } else if (args[i] === '--host' && args[i + 1]) {
      host = args[i + 1];
      i++;
    }
  }

  app.listen(port, host, () => {
    console.log(`Server running on http://${host}:${port}`);
  });
}

startServer();
