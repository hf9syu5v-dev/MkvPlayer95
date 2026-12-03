import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // DeepL API proxy (avoids browser CORS and forwards client abort signals immediately)
  app.post('/api/translate/deepl', async (req, res) => {
    const { texts, apiKey, endpoint } = req.body as {
      texts?: string[];
      apiKey?: string;
      endpoint?: 'free' | 'pro';
    };

    if (!Array.isArray(texts) || texts.length === 0) {
      res.status(400).json({ error: 'Missing texts array' });
      return;
    }
    if (!apiKey || !apiKey.trim()) {
      res.status(401).json({ error: 'Missing DeepL API key' });
      return;
    }

    const controller = new AbortController();
    const onClientClose = () => {
      if (!res.writableFinished) {
        controller.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      const host = endpoint === 'pro' ? 'api.deepl.com' : 'api-free.deepl.com';
      const params = new URLSearchParams();
      params.append('target_lang', 'ZH');
      params.append('source_lang', 'EN');
      for (const text of texts) {
        params.append('text', text);
      }

      const upstream = await fetch(`https://${host}/v2/translate`, {
        method: 'POST',
        headers: {
          Authorization: `DeepL-Auth-Key ${apiKey.trim()}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
      });

      const retryAfter = upstream.headers.get('retry-after');
      if (retryAfter) {
        res.setHeader('Retry-After', retryAfter);
      }

      const bodyText = await upstream.text();
      if (!upstream.ok) {
        res.status(upstream.status).send(bodyText || upstream.statusText);
        return;
      }

      res.status(200).type('application/json').send(bodyText);
    } catch (err: unknown) {
      if (controller.signal.aborted) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      if (!res.writableEnded) res.status(502).json({ error: message });
    } finally {
      res.off('close', onClientClose);
    }
  });

  // Google Translate public fallback proxy (forwards abort immediately so closing video stops upstream calls)
  app.post('/api/translate/google', async (req, res) => {
    const { text } = req.body as { text?: string };
    if (!text || !text.trim()) {
      res.status(400).json({ error: 'Missing text' });
      return;
    }

    const controller = new AbortController();
    const onClientClose = () => {
      if (!res.writableFinished) {
        controller.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(
        text
      )}`;

      const upstream = await fetch(url, {
        headers: {
          Accept: 'application/json, text/plain, */*',
        },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
      });

      const retryAfter = upstream.headers.get('retry-after');
      if (retryAfter) {
        res.setHeader('Retry-After', retryAfter);
      }

      const bodyText = await upstream.text();
      if (!upstream.ok) {
        const cleanMsg = bodyText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
        res.status(upstream.status).send(cleanMsg || upstream.statusText);
        return;
      }

      const data = JSON.parse(bodyText);
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0].map((item: unknown[]) => String(item?.[0] ?? '')).join('');
        res.json({ text: translated });
      } else {
        res.status(502).json({ error: 'Unexpected Google Translate payload' });
      }
    } catch (err: unknown) {
      if (controller.signal.aborted) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      if (!res.writableEnded) res.status(502).json({ error: message });
    } finally {
      res.off('close', onClientClose);
    }
  });

  if (isProd) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MkvPlayer95 server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
